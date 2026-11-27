# AutoLab KI Patch: Production Extension Category Isolation Standard (v1.8.7)
**Date:** 2026-11-27  
**Applies to:** `adspower-browser` (v1.8.7), `api-client.js`, `sync-extension-categories.js`, `test-admin-skill-kit.js`

---

## 1. Problem Statement & Beta Leakage Risk
In AdsPower, profiles left on `category_id: "0"` ("Use team extensions" / `ใช้ส่วนขยายของทีม`) automatically install **every** extension enabled in `Extensions → Team`. At the same time, AdsPower only loads extensions inside a custom Extension Category if those extensions are also enabled (toggled ON) in `Extensions → Team`.

Consequently, if employee production profiles remain on `category_id: "0"`, enabling a staging/beta extension (such as an uploaded `PostTracker` Beta ZIP in `AutoLab DevBetaTest`) immediately pushes the Beta extension into all employee browsers alongside the Chrome Web Store Production version — causing double content-script injection on `facebook.com`, Helper port `5027` contention, and duplicate post tracking.

---

## 2. Permanent Architectural Resolution (v1.8.7)
1. **Dedicated Extension Categories:**
   - **`AutoLab Production` (`category_id: "87874"`):** Production `PostTracker` AdsPower card (`ljekpoekgehcoadifnneahfackgkgioa`) + `AdsPower Authenticator` + `AdsPower Assistant`. Mandatory default for all production/employee profiles.
   - **`AutoLab DevBetaTest` (`category_id: "82997"`):** Beta `AutoLab Dev` AdsPower card (`idklkhficibjnjmhfdfmillgijjcfnid`) + `AdsPower Authenticator` + `AdsPower Assistant` (never both Production and Beta PostTracker in the same category; update ZIP in-place on the card to keep its Extension ID stable across all machines).
2. **Automatic Provisioning Guardrail (`api-client.js`):**
   - Added `pickExtensionCategoryId()`, `normalizeExtensionCategoryId()`, `resolveProductionExtensionCategoryId()` (5-minute TTL cache against `GET /api/v2/category/list` matching `"AutoLab Production"`, fallback `'87874'`), `listExtensionCategories()`, `listProfilesV2()`, and `setProfileExtensionCategory()`.
   - `api.createProfile()` and `api.createAutoLabProfile()` automatically enforce `sys_app_cate_id` on `/api/v1/user/create` and `category_id` on `/api/v2/browser-profile/update`. Omitted or accidental `'0'` values are automatically upgraded to `AutoLab Production` (`'87874'`), while explicit non-zero overrides (e.g., `'82997'`) are preserved.
3. **Zero-Gap Fleet Migration & Audit Tool (`sync-extension-categories.js`):**
   - Added `npm run adspower:audit-extensions` and `npm run adspower:sync-extensions` with `--dry-run`, `--all`, `--group`, `--serial`, `--id`, `--exclude`, automatic rate-limit retry, and post-migration verification confirming zero profiles remain on Team Default (`0`).
   - **Zero-Gap Migration Sequence:** Create `AutoLab Production` with Production extensions enabled (Beta OFF) → Migrate entire fleet from `"0"` → `"87874"` (zero extension downtime during migration) → Audit confirms `0` profiles on `"0"` → Enable Beta toggle safely for Canary test profiles only.
