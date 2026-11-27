const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
    AUTOLAB_BACKGROUND_FLAGS,
    extractLegacyCredentials,
    loadCredentials,
    mergeLaunchArgs,
    saveCredentials,
    classifyManagedFile,
    getLiveAdsPowerUrl,
    getLiveAdsPowerPort
} = require('./admin-kit-core');
const {
    DEFAULT_CHROME_KERNEL,
    DEFAULT_PRODUCTION_EXTENSION_CATEGORY_NAME,
    DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID,
    DEFAULT_BETA_EXTENSION_CATEGORY_NAME,
    DEFAULT_BETA_EXTENSION_CATEGORY_ID,
    AUTOLAB_GOLDEN_FINGERPRINT,
    pickLatestChromeKernel,
    getLocalInstalledChromeKernels,
    buildGoldenFingerprint,
    pickExtensionCategoryId,
    normalizeExtensionCategoryId
} = require('./api-client');
const {
    parseCliArgs: parseExtSyncArgs,
    isRateLimitedResponse,
    resolveTargetCategory,
    selectTargetProfiles
} = require('./sync-extension-categories');


const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'autolab-admin-kit-'));
const credentialsPath = path.join(tempRoot, 'credentials.json');
fs.writeFileSync(credentialsPath, JSON.stringify({
    adsPowerApiKey: 'file-ads-key',
    webshareApiToken: 'file-webshare-token'
}));

assert.deepStrictEqual(AUTOLAB_BACKGROUND_FLAGS, [
    '--disable-backgrounding-occluded-windows',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding'
]);

assert.deepStrictEqual(
    mergeLaunchArgs(['--window-size=1280,720', AUTOLAB_BACKGROUND_FLAGS[0]]),
    ['--window-size=1280,720', ...AUTOLAB_BACKGROUND_FLAGS]
);

assert.deepStrictEqual(loadCredentials({ credentialsPath, env: {} }), {
    adsPowerApiKey: 'file-ads-key',
    adsPowerApiKeys: ['file-ads-key'],
    webshareApiToken: 'file-webshare-token'
});

assert.deepStrictEqual(loadCredentials({
    credentialsPath,
    env: { ADS_API_KEY: 'env-ads-key', WEBSHARE_API_TOKEN: 'env-webshare-token' }
}), {
    adsPowerApiKey: 'env-ads-key',
    adsPowerApiKeys: ['env-ads-key'],
    webshareApiToken: 'env-webshare-token'
});

assert.deepStrictEqual(extractLegacyCredentials({
    adsSource: "const ADSPOWER_KEY = 'legacy-ads';",
    webshareSource: "const WEBSHARE_TOKEN = 'legacy-webshare';"
}), {
    adsPowerApiKey: 'legacy-ads',
    webshareApiToken: 'legacy-webshare'
});

const migratedPath = path.join(tempRoot, 'nested', 'credentials.json');
saveCredentials({ adsPowerApiKey: 'saved-ads', webshareApiToken: 'saved-webshare' }, migratedPath);
assert.deepStrictEqual(JSON.parse(fs.readFileSync(migratedPath, 'utf8')), {
    migrationVersion: 1,
    adsPowerApiKey: 'saved-ads',
    adsPowerApiKeys: ['saved-ads'],
    webshareApiToken: 'saved-webshare'
});

assert.strictEqual(classifyManagedFile({ currentHash: null, previousHash: null, incomingHash: 'new' }), 'install');
assert.strictEqual(classifyManagedFile({ currentHash: 'old', previousHash: 'old', incomingHash: 'new' }), 'update');
assert.strictEqual(classifyManagedFile({ currentHash: 'custom', previousHash: 'old', incomingHash: 'new' }), 'conflict');
assert.strictEqual(classifyManagedFile({ currentHash: 'new', previousHash: 'old', incomingHash: 'new' }), 'current');

const mockRuntimeDir = path.join(tempRoot, 'adspower_global', 'cwd_global', 'source');
fs.mkdirSync(mockRuntimeDir, { recursive: true });
const mockRuntimeFile = path.join(mockRuntimeDir, 'local_api');
fs.writeFileSync(mockRuntimeFile, 'http://local.adspower.com:12345/\n');

assert.strictEqual(getLiveAdsPowerUrl({ runtimePath: mockRuntimeFile }), 'http://local.adspower.com:12345/');
assert.strictEqual(getLiveAdsPowerPort({ runtimePath: mockRuntimeFile }), 12345);
assert.strictEqual(getLiveAdsPowerUrl({ runtimePath: path.join(tempRoot, 'non_existent') }), null);
assert.strictEqual(getLiveAdsPowerPort({ runtimePath: path.join(tempRoot, 'non_existent') }), null);

// Dynamic Chrome kernel resolution & Golden Fingerprint invariants
assert.strictEqual(DEFAULT_CHROME_KERNEL, '158');
assert.strictEqual(AUTOLAB_GOLDEN_FINGERPRINT.browser_kernel_config.version, '158');
assert.deepStrictEqual(AUTOLAB_GOLDEN_FINGERPRINT.random_ua.ua_version, ['158']);

assert.deepStrictEqual(
    pickLatestChromeKernel([
        { kernel_type: 'Chrome', kernel: '99', is_downloaded: false },
        { kernel_type: 'Chrome', kernel: '157', is_downloaded: true },
        { kernel_type: 'Chrome', kernel: '158', is_downloaded: false },
        { kernel_type: 'Firefox', kernel: '159', is_downloaded: true }
    ]),
    { latest: '158', latestDownloaded: '157', isLatestDownloaded: false }
);
assert.deepStrictEqual(
    pickLatestChromeKernel([
        { kernel_type: 'Chrome', kernel: '159', is_downloaded: true }
    ]),
    { latest: '159', latestDownloaded: '159', isLatestDownloaded: true }
);
assert.deepStrictEqual(pickLatestChromeKernel([]), {
    latest: null,
    latestDownloaded: null,
    isLatestDownloaded: false
});

const mockCwdGlobal = path.join(tempRoot, 'cwd_global');
fs.mkdirSync(path.join(mockCwdGlobal, 'chrome_153'), { recursive: true });
fs.mkdirSync(path.join(mockCwdGlobal, 'chrome_158'), { recursive: true });
fs.mkdirSync(path.join(mockCwdGlobal, 'chrome_99'), { recursive: true });
fs.mkdirSync(path.join(mockCwdGlobal, 'firefox_159'), { recursive: true });
assert.deepStrictEqual(getLocalInstalledChromeKernels(mockCwdGlobal), ['158', '153', '99']);

const dynamicFp = buildGoldenFingerprint('159');
assert.strictEqual(dynamicFp.browser_kernel_config.version, '159');
assert.deepStrictEqual(dynamicFp.random_ua.ua_version, ['159']);
assert.strictEqual(AUTOLAB_GOLDEN_FINGERPRINT.browser_kernel_config.version, '158');

const overriddenFp = buildGoldenFingerprint('159', {
    browser_kernel_config: { version: '157' },
    random_ua: { ua_version: ['157'] }
});
assert.strictEqual(overriddenFp.browser_kernel_config.version, '157');
assert.deepStrictEqual(overriddenFp.random_ua.ua_version, ['157']);
assert.deepStrictEqual(overriddenFp.random_ua.ua_system_version, ['Windows 10', 'Windows 11']);

// Production Extension Category Isolation invariants (v1.8.7)
assert.strictEqual(DEFAULT_PRODUCTION_EXTENSION_CATEGORY_NAME, 'AutoLab Production');
assert.strictEqual(DEFAULT_PRODUCTION_EXTENSION_CATEGORY_ID, '87874');
assert.strictEqual(DEFAULT_BETA_EXTENSION_CATEGORY_NAME, 'AutoLab DevBetaTest');
assert.strictEqual(DEFAULT_BETA_EXTENSION_CATEGORY_ID, '82997');

const mockCategories = [
    { category_id: '82997', category_name: 'AutoLab DevBetaTest', remark: 'Beta' },
    { category_id: '87874', category_name: 'AutoLab Production', remark: 'Prod' }
];
assert.strictEqual(pickExtensionCategoryId(mockCategories, 'AutoLab Production'), '87874');
assert.strictEqual(pickExtensionCategoryId(mockCategories, 'autolab production'), '87874');
assert.strictEqual(pickExtensionCategoryId(mockCategories, 'devbetatest'), '82997');
assert.strictEqual(pickExtensionCategoryId(mockCategories, 'NonExistent'), null);
assert.strictEqual(pickExtensionCategoryId([], 'AutoLab Production'), null);

assert.strictEqual(normalizeExtensionCategoryId(undefined, '87874'), '87874');
assert.strictEqual(normalizeExtensionCategoryId(null, '87874'), '87874');
assert.strictEqual(normalizeExtensionCategoryId('', '87874'), '87874');
assert.strictEqual(normalizeExtensionCategoryId('0', '87874'), '87874');
assert.strictEqual(normalizeExtensionCategoryId('0', '87874', { allowTeamDefault: true }), '0');
assert.strictEqual(normalizeExtensionCategoryId('82997', '87874'), '82997');

assert.strictEqual(isRateLimitedResponse({ code: -1, msg: 'Too many request per second' }), true);
assert.strictEqual(isRateLimitedResponse({ code: 0, msg: 'Success' }), false);
assert.deepStrictEqual(resolveTargetCategory('AutoLab Production', mockCategories), { id: '87874', name: 'AutoLab Production' });
assert.deepStrictEqual(resolveTargetCategory('82997', mockCategories), { id: '82997', name: 'AutoLab DevBetaTest' });
assert.deepStrictEqual(resolveTargetCategory('0', mockCategories), { id: '0', name: 'Team Default (0)' });

const sampleProfiles = [
    { profile_id: 'p1', profile_no: '1', group_name: 'Project Com', category_id: '0' },
    { profile_id: 'p2', profile_no: '2', group_name: 'Project Q', category_id: '0' }
];
const parsedAll = parseExtSyncArgs(['--all', '--exclude', 'p2', '--rate-limit', '400']);
assert.strictEqual(parsedAll.mode, 'all');
assert.strictEqual(parsedAll.rateLimit, 400);
assert.deepStrictEqual(selectTargetProfiles(sampleProfiles, parsedAll).map(p => p.profile_id), ['p1']);

fs.rmSync(tempRoot, { recursive: true, force: true });
console.log('PASS admin skill kit contract');

