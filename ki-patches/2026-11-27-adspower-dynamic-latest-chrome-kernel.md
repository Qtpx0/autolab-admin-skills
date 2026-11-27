# AutoLab KI Patch: Dynamic Latest Chrome Kernel Auto-Resolution & Zero-Hardcode Profile Provisioning (v1.8.6)
**Date:** 2026-11-27  
**Applies to:** `adspower-browser` (v1.8.6), `api-client.js`, `sync-user-agents.js`, `test-admin-skill-kit.js`

---

## 1. Problem Statement & Drift Risk
Previously, `AUTOLAB_GOLDEN_FINGERPRINT` in `adspower-browser/scripts/api-client.js` hardcoded a static Chrome kernel version (`browser_kernel_config.version: '156'`, `random_ua.ua_version: ['156']`). Whenever AdsPower released a newer SunBrowser Chromium kernel (e.g., Chrome 157 → Chrome 158 → future Chrome 159+), any newly created profile would silently fall back to the stale hardcoded version until someone remembered to manually edit `api-client.js`, requiring another fleet-wide sync pass afterwards.

Additionally, `sync-user-agents.js` previously filtered `listKernels()` by `is_downloaded: true` and fell back to legacy `'153'` / `'154'` constants. If a new SunBrowser version (e.g., Chrome 158) was released in AdsPower Cloud before being downloaded locally on the operator machine, auto-detect silently targeted the previous local version (`157`) unless `--kernel 158` was explicitly passed.

---

## 2. Permanent Architectural Resolution (v1.8.6)
1. **Single-Source Dynamic Kernel Resolver (`api-client.js`):**
   - Added `pickLatestChromeKernel(kernelList)`, `getLocalInstalledChromeKernels()`, `buildGoldenFingerprint(kernelVersion, overrides)`, and `resolveLatestChromeKernel({ forceRefresh, preferDownloaded, fallback })` with a 5-minute in-memory TTL cache.
   - **Primary Path:** Queries live AdsPower Local API (`GET /api/v2/browser-profile/kernels`) and selects the highest numeric Chrome kernel supported by AdsPower (e.g., `158`, automatically advancing to `159`, `160`, ... on future releases).
   - **Fallback Chain:** If the Local API query fails or returns an empty list, falls back to the highest locally installed `cwd_global/chrome_*` directory, and finally to `DEFAULT_CHROME_KERNEL` (`'158'`).
   - **Automatic Profile Provisioning:** Both `api.createProfile()` and `api.createAutoLabProfile()` automatically resolve the latest Chrome kernel via `resolveLatestChromeKernel()` and assemble a deep-safe `fingerprint_config` via `buildGoldenFingerprint()` (preserving explicit caller overrides without mutating `AUTOLAB_GOLDEN_FINGERPRINT`).
2. **Unified Fleet Sync Auto-Detect (`sync-user-agents.js`):**
   - Reuses `api.pickLatestChromeKernel()`, `api.getLocalInstalledChromeKernels()`, and `api.DEFAULT_CHROME_KERNEL` as the single source of truth.
   - Auto-detects the latest Chrome kernel released in AdsPower and prints a **Local Kernel Notice** whenever the local machine has not yet downloaded that version.
3. **Contract Verification (`test-admin-skill-kit.js`):**
   - Added deterministic unit assertions covering numeric Chrome version sorting (`158` > `99`, ignoring Firefox), local `cwd_global/chrome_*` scanning, non-mutating `buildGoldenFingerprint()`, and explicit caller overrides.
   - Fleet rollout verified on 2026-11-27: all 352 active AdsPower profiles migrated cleanly from Chrome 157 to Chrome 158 with 100% Before & After API verification and zero cookie/session/proxy loss.
