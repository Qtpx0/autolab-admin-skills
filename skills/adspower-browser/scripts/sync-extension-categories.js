/**
 * AutoLab Fleet Extension Category Sync & Audit Tool (v1.0)
 *
 * Keeps all production AdsPower profiles pinned to the dedicated
 * "AutoLab Production" extension category (never Team Default "0") so
 * Beta extensions (e.g. "AutoLab DevBetaTest") can be enabled safely
 * with zero leakage into employee browsers.
 *
 * Usage:
 *   node sync-extension-categories.js --audit
 *   node sync-extension-categories.js --all --dry-run
 *   node sync-extension-categories.js --all [--category "AutoLab Production"] [--rate-limit 350]
 *   node sync-extension-categories.js --group "Project Q" [--category 87874]
 *   node sync-extension-categories.js --serial 1 --category "AutoLab DevBetaTest"
 *   node sync-extension-categories.js --id k1gdvulw --category 87874
 */

const api = require('./api-client');

function parseCliArgs(argv = process.argv.slice(2)) {
    const options = {
        mode: 'help',
        targetCategory: api.DEFAULT_PRODUCTION_EXTENSION_CATEGORY_NAME,
        serial: null,
        id: null,
        group: null,
        excludeIds: new Set(),
        excludeSerials: new Set(),
        dryRun: false,
        force: false,
        noVerify: false,
        rateLimit: 350,
        start: 1
    };

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--audit' || arg === '-a') {
            options.mode = 'audit';
        } else if (arg === '--all') {
            options.mode = 'all';
        } else if (arg === '--dry-run') {
            options.dryRun = true;
        } else if (arg === '--force') {
            options.force = true;
        } else if (arg === '--no-verify') {
            options.noVerify = true;
        } else if (arg === '--category' || arg === '-c') {
            options.targetCategory = argv[++i];
        } else if (arg === '--serial' || arg === '--sn') {
            options.serial = String(argv[++i]);
            options.mode = 'single';
        } else if (arg === '--id' || arg === '--profile-id') {
            options.id = String(argv[++i]);
            options.mode = 'single';
        } else if (arg === '--group' || arg === '-g') {
            options.group = String(argv[++i]);
            options.mode = 'group';
        } else if (arg === '--exclude') {
            const items = String(argv[++i] || '').split(',').map(s => s.trim()).filter(Boolean);
            items.forEach(x => options.excludeIds.add(x));
        } else if (arg === '--exclude-serial') {
            const items = String(argv[++i] || '').split(',').map(s => s.trim()).filter(Boolean);
            items.forEach(x => options.excludeSerials.add(x));
        } else if (arg === '--rate-limit' || arg === '-r') {
            const parsed = parseInt(argv[++i], 10);
            if (!Number.isNaN(parsed) && parsed >= 100) options.rateLimit = parsed;
        } else if (arg === '--start' || arg === '-s') {
            const parsed = parseInt(argv[++i], 10);
            if (!Number.isNaN(parsed) && parsed >= 1) options.start = parsed;
        } else if (arg === '--help' || arg === '-h') {
            options.mode = 'help';
        }
    }

    return options;
}

function isRateLimitedResponse(res) {
    return Boolean(res && res.code === -1 && /too many|rate|limit|frequent/i.test(String(res.msg || '')));
}

async function callWithRetry(fn, { maxRetries = 6, retryDelayMs = 1300, label = 'API' } = {}) {
    let lastRes = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            const res = await fn();
            lastRes = res;
            if (isRateLimitedResponse(res)) {
                const waitMs = retryDelayMs + attempt * 300;
                await api.sleep(waitMs);
                continue;
            }
            return { ok: !(res && res.code === -1), res, retries: attempt };
        } catch (err) {
            if (attempt >= maxRetries) {
                return { ok: false, res: { code: -1, msg: err.message }, retries: attempt };
            }
            await api.sleep(retryDelayMs + attempt * 300);
        }
    }
    return { ok: false, res: lastRes || { code: -1, msg: `${label} retries exhausted` }, retries: maxRetries };
}

async function fetchCategories() {
    const { ok, res } = await callWithRetry(() => api.listExtensionCategories(1, 100), { label: 'listExtensionCategories' });
    if (!ok || !Array.isArray(res?.list)) {
        throw new Error(`Failed to fetch extension categories: ${JSON.stringify(res)}`);
    }
    return res.list;
}

async function fetchAllProfilesV2() {
    const all = [];
    let page = 1;
    let totalCount = null;
    while (true) {
        const { ok, res } = await callWithRetry(
            () => api.listProfilesV2({ page, limit: 200 }),
            { label: `listProfilesV2(page=${page})` }
        );
        if (!ok || !Array.isArray(res?.list)) {
            throw new Error(`Failed to list profiles page ${page}: ${JSON.stringify(res)}`);
        }
        const list = res.list;
        if (typeof res.total_count === 'number') totalCount = res.total_count;
        all.push(...list);
        if (list.length === 0 || (totalCount !== null && all.length >= totalCount)) {
            break;
        }
        page++;
        await api.sleep(1250);
    }
    if (totalCount !== null && all.length !== totalCount) {
        throw new Error(`Incomplete profile fetch: got ${all.length} of expected ${totalCount}`);
    }
    return all;
}

function resolveTargetCategory(targetSpec, categories) {
    const spec = String(targetSpec || '').trim();
    if (!spec) {
        throw new Error('Target extension category is empty.');
    }
    if (spec === '0') {
        return { id: '0', name: 'Team Default (0)' };
    }
    const byId = categories.find(c => String(c.category_id || c.id) === spec);
    if (byId) {
        return { id: String(byId.category_id || byId.id), name: byId.category_name || byId.name };
    }
    const byNameId = api.pickExtensionCategoryId(categories, spec);
    if (byNameId) {
        const matched = categories.find(c => String(c.category_id || c.id) === byNameId);
        return { id: byNameId, name: matched?.category_name || matched?.name || spec };
    }
    throw new Error(`Extension category "${spec}" not found in AdsPower. Available: ${categories.map(c => `${c.category_name || c.name} (${c.category_id || c.id})`).join(', ')}`);
}

function printAuditReport(profiles, categories) {
    const catNameMap = { '0': 'Team Default (ใช้ส่วนขยายของทีม — UNSAFE FOR BETA)' };
    for (const c of categories) {
        catNameMap[String(c.category_id || c.id)] = c.category_name || c.name;
    }

    const byCategory = {};
    const byGroup = {};
    const defaultProfiles = [];

    for (const p of profiles) {
        const cid = String(p.category_id ?? '0');
        byCategory[cid] = (byCategory[cid] || 0) + 1;

        const grp = p.group_name || 'Ungrouped';
        if (!byGroup[grp]) byGroup[grp] = { total: 0, onDefault: 0, onProd: 0, onOther: 0 };
        byGroup[grp].total++;
        if (cid === '0') {
            byGroup[grp].onDefault++;
            defaultProfiles.push(p);
        } else if (cid === api.DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID || catNameMap[cid] === api.DEFAULT_PRODUCTION_EXTENSION_CATEGORY_NAME) {
            byGroup[grp].onProd++;
        } else {
            byGroup[grp].onOther++;
        }
    }

    console.log('\n================================================================');
    console.log('🧩 [AutoLab] Fleet Extension Category Audit');
    console.log('================================================================');
    console.log(`Total Profiles Audited: ${profiles.length}`);
    console.log('\nAvailable Extension Categories:');
    for (const c of categories) {
        console.log(`  • [${c.category_id || c.id}] ${c.category_name || c.name} — ${c.remark || ''}`);
    }

    console.log('\nFleet Distribution by Extension Category:');
    for (const [cid, count] of Object.entries(byCategory)) {
        const icon = cid === '0' ? '🔴' : '🟢';
        console.log(`  ${icon} [${cid}] ${catNameMap[cid] || 'Unknown'}: ${count} profiles`);
    }

    const groupRows = Object.entries(byGroup)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([group, s]) => ({
            Group: group,
            Total: s.total,
            Production: s.onProd,
            'Team Default (0)': s.onDefault,
            'Other/Beta': s.onOther,
            Status: s.onDefault === 0 ? '🟢 Clean' : `🔴 ${s.onDefault} on Default(0)`
        }));
    console.log('\nPer-Group Breakdown:');
    console.table(groupRows);

    if (defaultProfiles.length === 0) {
        console.log('✅ ZERO profiles remain on Team Default (0). Safe to enable Beta extensions!');
    } else {
        console.log(`⚠️ ${defaultProfiles.length} profile(s) still on Team Default (0). DO NOT enable Beta toggle yet!`);
    }
    console.log('================================================================\n');

    return { total: profiles.length, defaultCount: defaultProfiles.length, byCategory, byGroup };
}

function selectTargetProfiles(profiles, options) {
    let selected = [];
    if (options.mode === 'all') {
        selected = profiles.slice();
    } else if (options.mode === 'group') {
        const norm = options.group.toLowerCase().trim();
        selected = profiles.filter(p => String(p.group_name || '').toLowerCase().trim() === norm);
    } else if (options.mode === 'single') {
        selected = profiles.filter(p =>
            (options.id && String(p.profile_id) === options.id) ||
            (options.serial && String(p.profile_no) === options.serial)
        );
    }

    return selected.filter(p => {
        if (options.excludeIds.has(String(p.profile_id))) return false;
        if (options.excludeSerials.has(String(p.profile_no))) return false;
        return true;
    });
}

async function run() {
    const options = parseCliArgs();
    if (options.mode === 'help') {
        console.log([
            'AutoLab Fleet Extension Category Sync & Audit Tool',
            'Usage:',
            '  node sync-extension-categories.js --audit',
            '  node sync-extension-categories.js --all [--dry-run] [--category "AutoLab Production"] [--rate-limit 350] [--exclude id1,id2] [--exclude-serial 1,2]',
            '  node sync-extension-categories.js --group "Project Q" [--category "AutoLab Production"]',
            '  node sync-extension-categories.js --serial <no> --category "AutoLab DevBetaTest"',
            '  node sync-extension-categories.js --id <profile_id> --category 87874'
        ].join('\n'));
        return;
    }

    const categories = await fetchCategories();
    await api.sleep(1250);
    const profiles = await fetchAllProfilesV2();

    if (options.mode === 'audit') {
        printAuditReport(profiles, categories);
        return;
    }

    const target = resolveTargetCategory(options.targetCategory, categories);
    const matched = selectTargetProfiles(profiles, options);
    const toUpdate = matched.filter(p => options.force || String(p.category_id ?? '0') !== target.id);
    const skipped = matched.length - toUpdate.length;

    console.log('\n================================================================');
    console.log(`🚀 [AutoLab] Extension Category Migration → [${target.id}] ${target.name}`);
    console.log('================================================================');
    console.log(`Mode: ${options.mode} | Dry-Run: ${options.dryRun} | Rate Limit: ${options.rateLimit}ms`);
    console.log(`Matched: ${matched.length} | Already on target (skip): ${skipped} | To update: ${toUpdate.length}`);

    if (options.dryRun) {
        console.log('\n[DRY-RUN] Sample profiles to update (first 10):');
        toUpdate.slice(0, 10).forEach((p, idx) => {
            console.log(`  ${idx + 1}. #${p.profile_no} (${p.profile_id}) [${p.group_name}] "${p.name}": ${p.category_id} -> ${target.id}`);
        });
        console.log(`\n[DRY-RUN] Total that would be updated: ${toUpdate.length}. No changes applied.`);
        return;
    }

    if (toUpdate.length === 0) {
        console.log('✅ Nothing to update — all selected profiles are already on target category!');
        return;
    }

    const startedAt = Date.now();
    let updated = 0;
    let totalRetries = 0;
    const failed = [];

    for (let i = options.start - 1; i < toUpdate.length; i++) {
        const p = toUpdate[i];
        const idx = i + 1;
        const { ok, res, retries } = await callWithRetry(
            () => api.setProfileExtensionCategory(p.profile_id, target.id),
            { label: `update(${p.profile_id})` }
        );
        totalRetries += retries;

        if (ok) {
            updated++;
            if (idx === 1 || idx % 25 === 0 || idx === toUpdate.length) {
                const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
                console.log(`  [${idx}/${toUpdate.length}] ✅ #${p.profile_no} (${p.profile_id}) [${p.group_name}] → ${target.id} (${elapsedSec}s, retries=${totalRetries})`);
            }
        } else {
            failed.push({
                profile_id: p.profile_id,
                profile_no: p.profile_no,
                group: p.group_name,
                name: p.name,
                error: res?.msg || JSON.stringify(res)
            });
            console.error(`  [${idx}/${toUpdate.length}] ❌ #${p.profile_no} (${p.profile_id}) FAILED: ${res?.msg || JSON.stringify(res)}`);
        }

        if (i < toUpdate.length - 1) {
            await api.sleep(options.rateLimit);
        }
    }

    const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log('\n----------------------------------------------------------------');
    console.log(`🏁 Migration Pass Finished in ${totalSec}s | Updated: ${updated}/${toUpdate.length} | Failed: ${failed.length} | Retries: ${totalRetries}`);
    if (failed.length > 0) {
        console.log('❌ Failed Profiles:');
        console.table(failed);
    }

    if (!options.noVerify) {
        console.log('\n🔍 Running Post-Migration Verification Audit...');
        await api.sleep(1300);
        const afterProfiles = await fetchAllProfilesV2();
        const audit = printAuditReport(afterProfiles, categories);
        if (options.mode === 'all' && target.id !== '0' && options.excludeIds.size === 0 && options.excludeSerials.size === 0 && audit.defaultCount > 0) {
            console.error(`❌ Verification failed: ${audit.defaultCount} profile(s) still on Team Default (0).`);
            process.exitCode = 1;
        }
    }

    if (failed.length > 0) {
        process.exitCode = 1;
    }
}

if (require.main === module) {
    run().catch(err => {
        console.error('[FATAL EXTENSION CATEGORY SYNC ERROR]:', err.message || err);
        process.exit(1);
    });
}

module.exports = {
    parseCliArgs,
    isRateLimitedResponse,
    resolveTargetCategory,
    selectTargetProfiles
};
