const fs = require('fs');
const http = require('http');
const path = require('path');
const {
    AUTOLAB_BACKGROUND_FLAGS,
    mergeLaunchArgs,
    requireCredential,
    getLiveAdsPowerPort,
    rotateAdsPowerKey
} = require('./admin-kit-core');

let CACHED_PORT = null;
const DEFAULT_PORTS = [14555, 13659, 50325, 6288, 2860, 13249];
const DEFAULT_CHROME_KERNEL = '158';
const KERNEL_CACHE_TTL_MS = 5 * 60 * 1000;
let CACHED_KERNEL_INFO = null;
let CACHED_KERNEL_AT = 0;

const DEFAULT_PRODUCTION_EXTENSION_CATEGORY_NAME = 'AutoLab Production';
const DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID = '87874';
const DEFAULT_BETA_EXTENSION_CATEGORY_NAME = 'AutoLab DevBetaTest';
const DEFAULT_BETA_EXTENSION_CATEGORY_ID = '82997';
const CATEGORY_CACHE_TTL_MS = 5 * 60 * 1000;
let CACHED_CATEGORIES = null;
let CACHED_CATEGORIES_AT = 0;

function getAdsPowerKey() {
    return requireCredential('adsPowerApiKey');
}

/**
 * Zero-Config Dynamic Port Resolver
 * Reads AdsPower runtime file (cwd_global/source/local_api) in 0ms.
 * Fallbacks to DEFAULT_PORTS only if runtime file is absent.
 */
async function getActivePort() {
    if (CACHED_PORT) {
        // Quick verification of cached port
        try {
            const alive = await testPort(CACHED_PORT);
            if (alive) return CACHED_PORT;
        } catch (e) {
            CACHED_PORT = null;
        }
    }

    // 1. Zero-Config Direct Read from AdsPower runtime file (0ms)
    try {
        const livePort = getLiveAdsPowerPort();
        if (livePort) {
            if (await testPort(livePort)) {
                CACHED_PORT = livePort;
                return livePort;
            }
        }
    } catch (e) {}

    // 2. Fallback to known common ports if runtime file is missing
    for (const p of DEFAULT_PORTS) {
        try {
            if (await testPort(p)) {
                CACHED_PORT = p;
                return p;
            }
        } catch (e) {}
    }

    return 50325; // fallback
}


function testPort(port) {
    return new Promise((resolve) => {
        const req = http.get({
            hostname: '127.0.0.1',
            port: port,
            path: '/status',
            timeout: 500
        }, res => {
            let d = '';
            res.on('data', c => d += c);
            res.on('end', () => {
                try {
                    const json = JSON.parse(d);
                    resolve(json.code === 0);
                } catch (e) {
                    resolve(false);
                }
            });
        });
        req.on('error', () => resolve(false));
        req.on('timeout', () => { req.destroy(); resolve(false); });
    });
}


/**
 * Direct High-Speed HTTP Client for AdsPower Local API
 * Executes in milliseconds with dual authentication headers.
 */
async function request(path, method = 'GET', body = null, retryCount = 0) {
    const activePort = await getActivePort();
    const adsPowerKey = getAdsPowerKey();
    return new Promise((resolve, reject) => {
        const postData = body ? JSON.stringify(body) : '';
        const req = http.request({
            hostname: '127.0.0.1',
            port: activePort,
            path: path,
            method: method,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adsPowerKey}`,
                'api-key': adsPowerKey,
                'x-mcp-client': 'mcp',
                'Content-Length': Buffer.byteLength(postData)
            },
            timeout: 10000
        }, res => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', async () => {
                try {
                    const parsed = JSON.parse(data);

                    // Dual-Key Auto-Failover Guard (Multi-Account Switch)
                    if (parsed.code === -1 && parsed.msg &&
                        (parsed.msg.includes('API Key mismatch') || parsed.msg.includes('Require api-key')) &&
                        retryCount < 2) {
                        const nextKey = rotateAdsPowerKey(adsPowerKey);
                        if (nextKey && nextKey !== adsPowerKey) {
                            console.log(`\n🔄 [AdsPower Key Guard] Detected Account Switch (${parsed.msg}). Auto-failing over to alternative key...`);
                            try {
                                const retryRes = await request(path, method, body, retryCount + 1);
                                return resolve(retryRes);
                            } catch (retryErr) {
                                return reject(retryErr);
                            }
                        }
                    }

                    if (parsed.code === 0 || parsed.data) {
                        resolve(parsed.data || parsed);
                    } else {
                        resolve(parsed);
                    }
                } catch (e) {
                    resolve(data);
                }
            });
        });

        req.on('error', reject);
        req.on('timeout', () => {
            req.destroy();
            reject(new Error(`AdsPower Local API timeout on port ${activePort}`));
        });

        if (postData) req.write(postData);
        req.end();
    });
}

const AUTOLAB_GOLDEN_FINGERPRINT = {
    automatic_timezone: '1',
    location_switch: '1',
    language_switch: '1',
    page_language_switch: '1',
    canvas: '1',
    webgl_image: '1',
    audio: '1',
    webrtc: 'proxy',
    media_devices: '1',
    client_rects: '1',
    speech_switch: '1',
    browser_kernel_config: {
        type: 'chrome',
        version: DEFAULT_CHROME_KERNEL
    },
    random_ua: {
        ua_system_version: ['Windows 10', 'Windows 11'],
        ua_version: [DEFAULT_CHROME_KERNEL]
    }
};

function pickLatestChromeKernel(kernelList = []) {
    if (!Array.isArray(kernelList)) {
        return { latest: null, latestDownloaded: null, isLatestDownloaded: false };
    }
    const chromeItems = kernelList
        .filter(k => k && String(k.kernel_type || '').toLowerCase() === 'chrome')
        .map(k => ({
            major: parseInt(k.kernel, 10),
            version: String(k.kernel),
            isDownloaded: Boolean(k.is_downloaded)
        }))
        .filter(k => !Number.isNaN(k.major))
        .sort((a, b) => b.major - a.major);

    if (chromeItems.length === 0) {
        return { latest: null, latestDownloaded: null, isLatestDownloaded: false };
    }

    const latest = chromeItems[0].version;
    const downloaded = chromeItems.find(k => k.isDownloaded);
    return {
        latest,
        latestDownloaded: downloaded ? downloaded.version : null,
        isLatestDownloaded: chromeItems[0].isDownloaded
    };
}

function getLocalInstalledChromeKernels(cwdGlobalPath = path.join(process.env.APPDATA || '', 'adspower_global', 'cwd_global')) {
    try {
        if (cwdGlobalPath && fs.existsSync(cwdGlobalPath)) {
            const entries = fs.readdirSync(cwdGlobalPath, { withFileTypes: true });
            const kernels = [];
            for (const ent of entries) {
                if (ent.isDirectory() && ent.name.startsWith('chrome_')) {
                    const ver = ent.name.replace('chrome_', '');
                    if (!Number.isNaN(parseInt(ver, 10))) {
                        kernels.push(ver);
                    }
                }
            }
            if (kernels.length > 0) {
                return kernels.sort((a, b) => parseInt(b, 10) - parseInt(a, 10));
            }
        }
    } catch (e) {}
    return [];
}

function buildGoldenFingerprint(kernelVersion = DEFAULT_CHROME_KERNEL, overrides = {}) {
    const ver = String(kernelVersion || DEFAULT_CHROME_KERNEL);
    const overrideKernel = overrides && overrides.browser_kernel_config ? overrides.browser_kernel_config : {};
    const overrideRandomUa = overrides && overrides.random_ua ? overrides.random_ua : {};
    return {
        ...AUTOLAB_GOLDEN_FINGERPRINT,
        ...(overrides || {}),
        browser_kernel_config: {
            ...AUTOLAB_GOLDEN_FINGERPRINT.browser_kernel_config,
            version: ver,
            ...overrideKernel
        },
        random_ua: {
            ...AUTOLAB_GOLDEN_FINGERPRINT.random_ua,
            ua_version: [ver],
            ...overrideRandomUa
        }
    };
}

async function resolveLatestChromeKernel({ forceRefresh = false, preferDownloaded = false, fallback = DEFAULT_CHROME_KERNEL } = {}) {
    const now = Date.now();
    if (!forceRefresh && CACHED_KERNEL_INFO && (now - CACHED_KERNEL_AT) < KERNEL_CACHE_TTL_MS) {
        if (preferDownloaded && CACHED_KERNEL_INFO.latestDownloaded) {
            return CACHED_KERNEL_INFO.latestDownloaded;
        }
        if (CACHED_KERNEL_INFO.latest) {
            return CACHED_KERNEL_INFO.latest;
        }
    }

    try {
        const res = await request('/api/v2/browser-profile/kernels', 'GET');
        const info = pickLatestChromeKernel(res && res.list ? res.list : []);
        if (info.latest) {
            CACHED_KERNEL_INFO = info;
            CACHED_KERNEL_AT = now;
            if (preferDownloaded && info.latestDownloaded) {
                return info.latestDownloaded;
            }
            return info.latest;
        }
    } catch (e) {}

    const local = getLocalInstalledChromeKernels();
    if (local.length > 0) {
        return local[0];
    }

    return String(fallback || DEFAULT_CHROME_KERNEL);
}

function pickExtensionCategoryId(categoryList = [], targetName = DEFAULT_PRODUCTION_EXTENSION_CATEGORY_NAME) {
    if (!Array.isArray(categoryList) || categoryList.length === 0) return null;
    const normTarget = String(targetName || '').trim().toLowerCase();
    if (!normTarget) return null;

    const exact = categoryList.find(c => {
        const name = String(c?.category_name || c?.name || '').trim().toLowerCase();
        return name === normTarget;
    });
    if (exact && (exact.category_id || exact.id)) {
        return String(exact.category_id || exact.id);
    }

    const partial = categoryList.find(c => {
        const name = String(c?.category_name || c?.name || '').trim().toLowerCase();
        return name.includes(normTarget);
    });
    return partial && (partial.category_id || partial.id)
        ? String(partial.category_id || partial.id)
        : null;
}

function normalizeExtensionCategoryId(
    explicitId,
    resolvedProductionId = DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID,
    { allowTeamDefault = false } = {}
) {
    const raw = explicitId !== undefined && explicitId !== null ? String(explicitId).trim() : '';
    if (raw && (raw !== '0' || allowTeamDefault)) {
        return raw;
    }
    return String(resolvedProductionId || DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID);
}

async function resolveProductionExtensionCategoryId({
    forceRefresh = false,
    targetName = DEFAULT_PRODUCTION_EXTENSION_CATEGORY_NAME,
    fallback = DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID
} = {}) {
    const now = Date.now();
    if (!forceRefresh && CACHED_CATEGORIES && (now - CACHED_CATEGORIES_AT) < CATEGORY_CACHE_TTL_MS) {
        const cached = pickExtensionCategoryId(CACHED_CATEGORIES, targetName);
        if (cached) return cached;
    }

    try {
        const res = await request('/api/v2/category/list?page=1&limit=100', 'GET');
        const list = Array.isArray(res?.list) ? res.list : [];
        if (list.length > 0) {
            CACHED_CATEGORIES = list;
            CACHED_CATEGORIES_AT = now;
            const found = pickExtensionCategoryId(list, targetName);
            if (found) return found;
        }
    } catch (e) {}

    return String(fallback || DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID);
}

module.exports = {
    getActivePort,
    sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    DEFAULT_CHROME_KERNEL,
    DEFAULT_PRODUCTION_EXTENSION_CATEGORY_NAME,
    DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID,
    DEFAULT_BETA_EXTENSION_CATEGORY_NAME,
    DEFAULT_BETA_EXTENSION_CATEGORY_ID,
    AUTOLAB_GOLDEN_FINGERPRINT,
    pickLatestChromeKernel,
    getLocalInstalledChromeKernels,
    buildGoldenFingerprint,
    resolveLatestChromeKernel,
    pickExtensionCategoryId,
    normalizeExtensionCategoryId,
    resolveProductionExtensionCategoryId,

    // 1. Profile Operations
    listProfiles: (query = {}) => request('/api/v1/user/list?' + new URLSearchParams(query).toString()),
    listProfilesV2: (payload = { page: 1, limit: 200 }) => request('/api/v2/browser-profile/list', 'POST', payload),
    getProfile: (profile_id) => request(`/api/v1/user/list?profile_id=${profile_id}`),
    createProfile: async (data = {}) => {
        const { allowTeamDefault = false, category_id, sys_app_cate_id, ...rest } = data || {};
        const fp = rest.fingerprint_config || {};
        const hasExplicitKernel = Boolean(fp.browser_kernel_config && fp.browser_kernel_config.version);
        const hasExplicitUaVer = Boolean(fp.random_ua && Array.isArray(fp.random_ua.ua_version) && fp.random_ua.ua_version.length > 0);
        const latestKernel = (hasExplicitKernel && hasExplicitUaVer)
            ? fp.browser_kernel_config.version
            : await resolveLatestChromeKernel();

        const explicitCat = category_id !== undefined && category_id !== null ? category_id : sys_app_cate_id;
        const needsProdResolve = !explicitCat || (String(explicitCat).trim() === '0' && !allowTeamDefault);
        const resolvedProdCatId = needsProdResolve ? await resolveProductionExtensionCategoryId() : DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID;
        const targetCategoryId = normalizeExtensionCategoryId(explicitCat, resolvedProdCatId, { allowTeamDefault });

        const payload = {
            ...rest,
            sys_app_cate_id: targetCategoryId,
            fingerprint_config: buildGoldenFingerprint(latestKernel, fp)
        };
        return request('/api/v1/user/create', 'POST', payload);
    },
    /**
     * Resolve Dedicated Group Proxy Pool (Strict Agency Isolation Guard)
     * AutoLab Multi-Account Invariant: Profiles in a group MUST only bind to proxies dedicated to that group.
     * If preferredProxyId is supplied, validates that it belongs to the group's tagged pool.
     * If not supplied, automatically selects the least-loaded proxy (lowest profile_count) in the group.
     */
    resolveDedicatedProxy: async function({ group_id, group_name = '', preferredProxyId = null, enforce = true } = {}) {
        let targetGroupName = group_name;
        if (!targetGroupName && group_id && group_id !== '0') {
            try {
                const gRes = await request('/api/v1/group/list?page_size=100');
                const g = (gRes?.list || []).find(x => String(x.group_id) === String(group_id));
                if (g) targetGroupName = g.group_name;
            } catch (e) {}
        }

        if (!targetGroupName) return preferredProxyId;

        const normG = targetGroupName.toLowerCase().replace(/\s+/g, '');
        const proxiesRes = await request('/api/v2/proxy-list/list', 'POST', { page: 1, limit: 100 });
        const allProxies = proxiesRes?.list || [];

        const matchedProxies = allProxies.filter(p => {
            const tagObj = (p.proxy_tags && p.proxy_tags[0]) || null;
            const tagName = tagObj ? tagObj.name.trim() : '';
            const remarkName = (p.remark || '').trim();

            if (tagName) {
                const normTag = tagName.toLowerCase().replace(/\s+/g, '');
                return normTag === normG ||
                       (normG.includes('aor') && normTag.includes('aor')) ||
                       (normG.includes('ninew') && normTag.includes('ninew'));
            }

            // Fallback to remark only if no tag exists (strictly anchored to project prefix)
            const cleanRemark = remarkName.toLowerCase();
            const prefixRegex = new RegExp(`^${normG}\\b`, 'i');
            const cleanNormRmk = cleanRemark.replace(/\s+/g, '');
            return prefixRegex.test(cleanNormRmk) && !cleanRemark.includes('ย้ายจาก');
        });

        if (matchedProxies.length === 0) {
            return preferredProxyId; // No dedicated pool found, allow fallback
        }

        const validIds = matchedProxies.map(p => String(p.proxy_id));

        if (preferredProxyId) {
            const prefStr = String(preferredProxyId);
            if (validIds.includes(prefStr)) {
                return prefStr;
            }
            if (enforce) {
                throw new Error(`[STRICT PROXY ISOLATION ERROR]: Proxy ID "${preferredProxyId}" does not belong to "${targetGroupName}". Dedicated Proxies for this group are: [${validIds.join(', ')}]`);
            }
        }

        // Auto-assign least-loaded proxy in dedicated pool (Household Normalcy 3-4 profiles/IP)
        matchedProxies.sort((a, b) => (parseInt(a.profile_count, 10) || 0) - (parseInt(b.profile_count, 10) || 0));
        return String(matchedProxies[0].proxy_id);
    },

    /**
     * AutoLab Golden Standard Profile Factory
     * Creates an AdsPower profile guaranteed to have Windows 10/11 Desktop OS, AudioContext noise ON,
     * WebRTC replace, IP-based Timezone/Location, and automatically persists the 3 Chromium occlusion flags.
     * Enforces Strict Group Proxy Isolation: automatically allocates from the group's dedicated proxy pool.
     * Includes built-in rate-limit safety pause (1300ms) for reliable batch operations.
     */
    createAutoLabProfile: async function({
        name,
        group_id = '0',
        proxyid = null,
        user_proxy_config = null,
        remark = '',
        tabs = [],
        fingerprint_config = null,
        category_id = null,
        sys_app_cate_id = null,
        allowTeamDefault = false
    }) {
        const fpOverrides = fingerprint_config || {};
        const hasExplicitKernel = Boolean(fpOverrides.browser_kernel_config && fpOverrides.browser_kernel_config.version);
        const hasExplicitUaVer = Boolean(fpOverrides.random_ua && Array.isArray(fpOverrides.random_ua.ua_version) && fpOverrides.random_ua.ua_version.length > 0);
        const latestKernel = (hasExplicitKernel && hasExplicitUaVer)
            ? fpOverrides.browser_kernel_config.version
            : await resolveLatestChromeKernel();

        const explicitCat = category_id !== undefined && category_id !== null ? category_id : sys_app_cate_id;
        const needsProdResolve = !explicitCat || (String(explicitCat).trim() === '0' && !allowTeamDefault);
        const resolvedProdCatId = needsProdResolve ? await resolveProductionExtensionCategoryId() : DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID;
        const targetCategoryId = normalizeExtensionCategoryId(explicitCat, resolvedProdCatId, { allowTeamDefault });

        const payload = {
            name,
            group_id: String(group_id),
            remark,
            sys_app_cate_id: targetCategoryId,
            fingerprint_config: buildGoldenFingerprint(latestKernel, fpOverrides)
        };

        // Enforce Strict Group Proxy Isolation Guard
        let resolvedProxyId = proxyid;
        if (group_id && group_id !== '0') {
            try {
                resolvedProxyId = await module.exports.resolveDedicatedProxy({
                    group_id: String(group_id),
                    preferredProxyId: proxyid,
                    enforce: true
                });
            } catch (err) {
                console.error(`[AutoLab Proxy Guard]: ${err.message}`);
                throw err;
            }
        }

        if (resolvedProxyId) {
            payload.proxyid = String(resolvedProxyId);
        } else if (user_proxy_config) {
            payload.user_proxy_config = user_proxy_config;
        } else {
            payload.user_proxy_config = { proxy_soft: 'no_proxy' };
        }

        if (tabs && tabs.length > 0) {
            payload.tabs = tabs;
        }

        const createRes = await request('/api/v1/user/create', 'POST', payload);
        const profileId = createRes?.id || createRes?.data?.id || createRes?.profile_id;
        
        if (profileId) {
            await new Promise(r => setTimeout(r, 600));
            try {
                await request('/api/v2/browser-profile/update', 'POST', {
                    profile_id: profileId,
                    category_id: targetCategoryId,
                    launch_args: mergeLaunchArgs([])
                });
            } catch (e) {
                // Non-fatal, profile still created successfully
            }
        }

        // Built-in rate limit safety guard for AdsPower API (1 req/sec limit)
        await new Promise(r => setTimeout(r, 1300));
        return createRes;
    },
    updateProfile: (data) => request('/api/v1/user/update', 'POST', data),
    listExtensionCategories: (page = 1, limit = 100) => request(`/api/v2/category/list?page=${page}&limit=${limit}`, 'GET'),
    setProfileExtensionCategory: (profile_id, category_id) => request(
        '/api/v2/browser-profile/update',
        'POST',
        { profile_id: String(profile_id), category_id: String(category_id) }
    ),
    persistAutoPostLaunchArgs: (profile_id, existingArgs = []) => request(
        '/api/v2/browser-profile/update',
        'POST',
        { profile_id, launch_args: mergeLaunchArgs(existingArgs) }
    ),
    autoPostLaunchArgs: [...AUTOLAB_BACKGROUND_FLAGS],
    deleteProfiles: (profile_ids) => request('/api/v1/user/delete', 'POST', { profile_ids }),
    
    // 2. Saved Proxy Pool Binding (Strict Agency Standard)
    bindProxyPool: async function(userId, proxyId, { group_id = null, enforce = false } = {}) {
        if (enforce && group_id) {
            await module.exports.resolveDedicatedProxy({ group_id, preferredProxyId: proxyId, enforce: true });
        }
        return request('/api/v1/user/update', 'POST', {
            user_id: userId,
            proxyid: String(proxyId)
        });
    },

    // 3. Browser Controls
    openBrowser: (profile_id, launchArgs = []) => {
        const query = new URLSearchParams({ profile_id });
        if (launchArgs && launchArgs.length > 0) {
            query.append('launch_args', JSON.stringify(launchArgs));
        }
        return request(`/api/v1/browser/start?${query.toString()}`);
    },
    closeBrowser: (profile_id) => request(`/api/v1/browser/stop?profile_id=${profile_id}`),
    
    // 4. Clean-Slate & Fingerprint
    deleteCache: (profile_ids, types = ['local_storage', 'indexeddb', 'cookie', 'history', 'image_file']) => 
        request('/api/v1/user/delete-cache-v2', 'POST', { profile_id: profile_ids, type: types }),
    newFingerprint: (profile_id) => request('/api/v1/user/new-fingerprint', 'POST', { profile_id }),

    // 5. Proxy Pool Management (Enforces 'ipapi' checker to prevent IP2Location stale LT GeoIP mismatch on 212.42.x SG subnet)
    listProxies: (page = 1, limit = 100) => request('/api/v2/proxy-list/list', 'POST', { page, limit }),
    createProxies: (proxies) => {
        const normalized = Array.isArray(proxies)
            ? proxies.map(p => ({ ...p, ipchecker: (p && p.ipchecker && p.ipchecker !== 'ip2location') ? p.ipchecker : 'ipapi' }))
            : proxies;
        return request('/api/v2/proxy-list/create', 'POST', normalized);
    },
    updateProxy: (data) => {
        const payload = (data && typeof data === 'object' && !Array.isArray(data))
            ? { ...data, ipchecker: (data.ipchecker && data.ipchecker !== 'ip2location') ? data.ipchecker : 'ipapi' }
            : data;
        return request('/api/v2/proxy-list/update', 'POST', payload);
    },
    deleteProxies: (proxy_ids) => request('/api/v2/proxy-list/delete', 'POST', { proxy_id: proxy_ids }),

    // 6. Group Management
    listGroups: () => request('/api/v1/group/list?page_size=100'),
    createGroup: (group_name, remark = '') => request('/api/v1/group/create', 'POST', { group_name, remark }),
    updateGroup: (group_id, group_name, remark = null) => request('/api/v1/group/update', 'POST', { group_id: String(group_id), group_name, remark }),
    regroupProfiles: (group_id, user_ids) => request('/api/v1/user/regroup', 'POST', { group_id: String(group_id), user_ids }),

    // 7. Kernel & Fingerprint Inspection
    listKernels: () => request('/api/v2/browser-profile/kernels', 'GET'),
    getProfilesUA: (profileIdsOrNos, isProfileNo = false) => {
        const list = Array.isArray(profileIdsOrNos) ? profileIdsOrNos : [profileIdsOrNos];
        const payload = isProfileNo ? { profile_no: list } : { profile_id: list };
        return request('/api/v2/browser-profile/ua', 'POST', payload);
    },

    // Low-level HTTP request helper
    request
};
