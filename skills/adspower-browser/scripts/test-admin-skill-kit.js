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
    AUTOLAB_GOLDEN_FINGERPRINT,
    pickLatestChromeKernel,
    getLocalInstalledChromeKernels,
    buildGoldenFingerprint
} = require('./api-client');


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

fs.rmSync(tempRoot, { recursive: true, force: true });
console.log('PASS admin skill kit contract');

