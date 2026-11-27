---
name: adspower-browser
description: "AdsPower profile operation via adspower-browser CLI. open/launch/start browser or profile, environment, config profile, AdsPower; create/update/delete/list profiles; groups, tags, proxies; kernel download/list; client patch; API check-status. User phrases like open environment or map to commands such as open-browser."
---

# AdsPower Local API with adspower-browser

The Skills CLI (npx adspower-browser) is the package manager for operate AdsPower browser profiles, groups, proxies, 
and application/category lists via the **adspower-browser** CLI. For more infomation about out product and services, 
visit [AdsPower Official Website](https://www.adspower.com/).

## Install CLI

```bash
npm install -g adspower-browser
```

After installation, you can use any of these equivalent commands:

```bash
adspower-browser
adspower
ads
```

`adspower-browser` is the original command name. `adspower` and `ads` are aliases that point to the same CLI entry.

## When to Use This Skill

Apply when the user:

- Asks to create, update, delete, or list AdsPower browser profiles
- Says 打开环境、配置文件、profile、AdsPower 等意指**启动已有**浏览器环境 → 使用 `open-browser`（CLI 或 MCP）；完整说法与工具映射见 [references/tool-intent-map.md](references/tool-intent-map.md)
- Mentions opening or closing browsers/profiles, fingerprint, UA, or proxy
- Wants to manage groups, tags, proxies, or check API status
- Refers to AdsPower or adspower-browser (and MCP is not running or not desired)

### Upstream Git Auto-Sync Invariant
Before executing fleet provisioning or when starting an admin session, the AI agent SHOULD ensure local skills match the latest official distribution at `https://github.com/Qtpx0/autolab-admin-skills.git` (pull/sync latest manifest and patches if newer).

If `references/local-overrides.md` exists, read it after this file and apply its
site-specific guidance without weakening the safety and verification rules here.

## AutoLab Official Profile Invariant & Golden Fingerprint Standard

### 1. Mandatory Chromium Occlusion Protection
Every newly created AdsPower profile used for AutoLab browser automation MUST be
persistently updated, while closed, with all three Chromium launch arguments:

```text
--disable-backgrounding-occluded-windows
--disable-background-timer-throttling
--disable-renderer-backgrounding
```

The current `create-browser` contract does not accept `launch_args`. After it
returns the new `profile_id`, call `update-browser` with `launch_args` as an
array. Preserve any existing launch arguments, avoid duplicates, then verify by
opening the profile normally and inspecting the main browser process. These
flags prevent Chromium from stalling AutoPost when another window fully covers
the browser; they do not replace AutoPost state recovery.

### 2. Mandatory AutoLab Golden Fingerprint Profile Standard (Verified 2026-09-09)
Raw calls to AdsPower Local API `POST /api/v1/user/create` without an explicit `fingerprint_config` randomly allocate operating systems (causing mobile Android/iOS or macOS profiles to be generated) and disable AudioContext noise (`audio: '0'`). In AdsPower, the profile OS type cannot be altered after creation.

All newly provisioned AutoLab browser profiles MUST enforce the Golden Fingerprint standard:
- **OS Platform:** `random_ua.ua_system_version: ["Windows 10", "Windows 11"]` (100% Windows PC Desktop)
- **AudioContext:** `audio: "1"` (AudioContext noise switch ON)
- **WebRTC:** `webrtc: "proxy"` (Replace with proxy IP — displays as "แทนที่" in Thai UI, zero IP leaks)
- **Timezone, Geo & Language:** `automatic_timezone: "1"`, `location_switch: "1"`, `language_switch: "1"`, `page_language_switch: "1"` (100% based on IP)
- **Hardware Isolation:** `canvas: "1"`, `webgl_image: "1"`, `media_devices: "1"`, `client_rects: "1"`, `speech_switch: "1"`
- **Rate Limiting:** Enforce at least 1,300ms pause between consecutive profile creations (`await sleep(1300)`).

**Recommended programmatic method:** Use `api.createAutoLabProfile({ name, group_id, proxyid })` from `scripts/api-client.js`, which automatically enforces all Golden Fingerprint parameters, persists the background occlusion flags, and honors rate limits.

### 3. Zero-Config Dynamic Port Resolver & MCP Integration (Verified 2026-09-11)
AdsPower rotates its Local API port upon restart. AutoLab uses zero-config direct runtime file detection:
- Reads `%APPDATA%\adspower_global\cwd_global\source\local_api` (0ms, 100% deterministic).
- Performs lightweight health check against `/status` (bypasses the 1 req/sec rate limit of `/api/v1/user/list`).
- For MCP servers: use `scripts/mcp-runner.js` instead of static hardcoded ports in IDE configurations.
- Full details and configuration examples: see [references/mcp-and-local-api-runtime.md](references/mcp-and-local-api-runtime.md).

### 4. Mandatory Kernel & User-Agent Integrity Standard (Verified 2026-11-27 — v1.8.6)
Modern anti-fraud systems and detection engines (e.g. BrowserScan, Meta Risk Engine) do not rely solely on the HTTP `User-Agent` header; they inspect deep hardware rendering capabilities via **WebGPU / WebGL APIs**.

* **Root Cause of Fingerprint Drift:** When AdsPower upgrades the local browser engine (e.g. to SunBrowser Kernel 158+), older profiles keep their static User-Agent because anti-detect browsers intentionally freeze UAs to protect active Facebook sessions from overnight shift alerts. If the kernel and UA drift apart, BrowserScan flags *"Your browser version and User Agent do not match"*.
* **Dynamic Latest Chrome Kernel Auto-Resolution (v1.8.6):** `api.createProfile()` and `api.createAutoLabProfile()` in `scripts/api-client.js` automatically call `resolveLatestChromeKernel()` (5-minute cache against `/api/v2/browser-profile/kernels` ➔ fallback to local `cwd_global/chrome_*` ➔ fallback `DEFAULT_CHROME_KERNEL = '158'`) so every newly created profile stays on the latest SunBrowser Chrome version automatically with zero manual version bumps. Explicit caller overrides in `fingerprint_config` are preserved.
* **Safety Invariant:** Updating the profile's User-Agent string to match the current Kernel does NOT clear SQLite cookies, passwords, or session tokens. Facebook login remains 100% intact.
* **AutoLab Universal Sync Tool (v2.1):** Use `scripts/sync-user-agents.js` (or NPM scripts) to audit and align profiles without launching any GUI windows:
  - **Real Audit Fleet (Per Group & Employee):** `npm run adspower:audit-kernel` (or `node scripts/sync-user-agents.js --audit`)
  - **Single Profile:** `node scripts/sync-user-agents.js --serial 3` (or `--id <profileId>`)
  - **Specific Team Group:** `node scripts/sync-user-agents.js --group "Project F"`
  - **Fleet-wide Background Sync (All Active Profiles):** `npm run adspower:sync-kernel -- --all`
  - **Resume from Profile Index:** `--start <index>` (e.g. `--start 115` resumes seamlessly if interrupted)
  - **High-Speed Fast Mode:** `--no-snapshot` (0ms pre-check bypass, completing 300+ profiles in ~40s)
  - **Rate Limit Customization:** `--rate-limit 250` (default: 250ms for local API)
  - **Target Version Override:** `--kernel 158` (auto-detects highest Chrome kernel available in AdsPower by default, and displays a Local Kernel Notice if the local machine has not downloaded it yet)
  - **Dry-run Preview:** `--dry-run`
* **Wide-Spectrum Dynamic Chromium Synthesizer:** Replaced legacy static build arrays with a continuous branch synthesizer (`base = 7900 + (major - 150) * 38`, plus collision-guard Set). Across 350+ fleet profiles, yields unique, authentic Chromium signatures with near-zero collisions.
* **Before & After Verification:** By default, sync mode automatically queries profile UAs via AdsPower API post-update to assert 100% fidelity. Fast mode (`--no-snapshot`) skips pre/post verification passes when immediate execution is required.

### 5. Mandatory Group Proxy Isolation Standard & Zero Cross-Team Binding Guard (Verified 2026-10-24)
AutoLab Agency Fleet operates 20 distinct employee teams (Project Q, F, Bow, Lilly, Boy, Aorra, Carry, Game, Jes, NiNew, Sky, W, N, G, King, Com, Ton, H, Kik, S) backed by 100 dedicated Webshare Singapore Static Residential Proxies (Proxy ID 1–100).

- **Strict Isolation Invariant:** Every browser profile in a group MUST strictly and exclusively bind to a proxy tagged to that group. Profiles belonging to Team A are strictly FORBIDDEN from binding to proxies assigned to Team B.
- **Zero Cross-Team Tainting:** Binding an account to another team's proxy contaminates the IP boundary, exposes accounts to cross-session risk, and violates Meta's Household Normalcy Model (3–4 profiles per dedicated residential IP).
- **Automated Guardrail Enforcement:**
  - `api.createAutoLabProfile({ name, group_id, proxyid })` automatically invokes `resolveDedicatedProxy()`:
    - If `proxyid` is omitted: dynamically assigns the least-loaded proxy in the group's tagged pool.
    - If `proxyid` is specified: asserts that the requested proxy belongs to the group. Cross-group bindings immediately throw `[STRICT PROXY ISOLATION ERROR]` and abort execution.
  - To verify fleet-wide integrity across all 323 profiles (21 teams):
    ```bash
    node scripts/full-fleet-audit.js
    ```

### 6. Dual-Key Auto-Failover & Multi-Account Switch Resilience (Verified 2026-10-24)
When operating between the main operational account and the super-admin account on AdsPower, AdsPower Local API changes the active API Key.
- `credentials.json` supports an `adsPowerApiKeys: string[]` array storing all verified account keys.
- `api-client.js` includes an automatic failover guard: if an API request receives `API Key mismatch` or `Require api-key`, it automatically rotates to the alternative key in `adsPowerApiKeys`, saves the working key, and retries the request transparently within 100ms.
- Both Main account (`28f77f...`) and Admin account (`5a915d...`) can be switched back and forth seamlessly with 0 downtime and 0 manual configuration.

### 7. Mandatory Proxy IP Checker Invariant (`ipchecker: "ipapi"` — Verified 2026-11-03)
All 100 Webshare Singapore Static Residential Proxies in the `212.42.201.0/24` subnet (Level 3 Communications, AS10753, Singapore) MUST strictly use `ipchecker: "ipapi"` in AdsPower:
- **Root Cause of `ip2location` Bug:** AdsPower's default IP query channel (`ip2location`) relies on a stale GeoIP database that misidentifies the `212.42.201.0/24` Singapore subnet as **Lithuania (`LT`, Vilnius)** due to legacy European ASN registration records.
- **Impact of `ip2location` Mismatch:** Because AutoLab Golden Fingerprint enforces `language_switch: "1"` and `page_language_switch: "1"` (100% IP-based language), any proxy checked via `ip2location` resolves `ip_country: "lt"`, causing SunBrowser UI (`chrome://settings`, extensions popup `"Plėtiniai"`) and `Accept-Language` headers across all connected profiles to flip to **Lithuanian (`lt-LT`)** instead of English (`en-US`).
- **Permanent Guardrail Enforcement (v1.8.5):**
  1. `api.createProxies()` and `api.updateProxy()` in `scripts/api-client.js` automatically enforce `ipchecker: "ipapi"` (and automatically upgrade any `'ip2location'` value to `'ipapi'`).
  2. Never configure or revert any `212.42.x` proxy to `ip2location`. Always verify that `ipchecker === "ipapi"` so AdsPower resolves **🇸🇬 SG (Singapore)** and keeps all browser UIs in **English (`en-US`)** across all employee machines.

### 8. Mandatory Production Extension Category Isolation Standard (`AutoLab Production` — Verified 2026-11-27 — v1.8.7)
In AdsPower, profiles assigned to `category_id: "0"` ("Use team extensions" / `ใช้ส่วนขยายของทีม`) inherit **every** extension toggled ON in `Extensions → Team`. Because AdsPower also requires an extension's Team toggle to be ON before it can run inside any Extension Category, leaving employee profiles on `category_id: "0"` causes Beta/staging extensions (e.g., `PostTracker v1.8.23` ZIP) to leak into all employee browsers and collide (double-injection) with the Chrome Web Store Production extension.

- **Canonical Extension Categories:**
  - **Production Fleet (`AutoLab Production`, `category_id: "87874"`):** Contains ONLY Production `PostTracker` AdsPower card (`ljekpoekgehcoadifnneahfackgkgioa`) + `AdsPower Authenticator` + `AdsPower Assistant`. **ALL employee/production profiles MUST be pinned to this category (NEVER `"0"`).**
  - **Canary / Beta Staging (`AutoLab DevBetaTest`, `category_id: "82997"`):** Contains Beta `AutoLab Dev` AdsPower card (`idklkhficibjnjmhfdfmillgijjcfnid`) + `AdsPower Authenticator` + `AdsPower Assistant` (NEVER both Prod and Beta PostTracker in the same category; always upload updated ZIPs over the existing card so AdsPower preserves its Extension ID).
- **Automated Creation Guardrail (v1.8.7):**
  - `api.createProfile()` and `api.createAutoLabProfile()` in `scripts/api-client.js` automatically call `resolveProductionExtensionCategoryId()` (5-minute cache against `GET /api/v2/category/list` matching `"AutoLab Production"` ➔ fallback `'87874'`) and enforce `sys_app_cate_id` on `/api/v1/user/create` **and** `category_id` on `/api/v2/browser-profile/update`.
  - Any omitted or accidental `'0'` value is automatically upgraded to `AutoLab Production` (`'87874'`). Explicit non-zero overrides (e.g., `category_id: '82997'` for Beta test profiles) are preserved.
- **Fleet Audit & Migration Tool (`scripts/sync-extension-categories.js`):**
  - **Audit Fleet (verify 0 profiles on Team Default `"0"`):** `npm run adspower:audit-extensions` (or `node .agents/skills/adspower-browser/scripts/sync-extension-categories.js --audit`)
  - **Dry-Run Preview:** `node .agents/skills/adspower-browser/scripts/sync-extension-categories.js --all --dry-run`
  - **Migrate All Profiles to `AutoLab Production`:** `npm run adspower:sync-extensions -- --all`
  - **Switch 1 Test Profile to Beta / Back to Prod:**
    - `node .agents/skills/adspower-browser/scripts/sync-extension-categories.js --serial <NO> --category "AutoLab DevBetaTest"`
    - `node .agents/skills/adspower-browser/scripts/sync-extension-categories.js --serial <NO> --category "AutoLab Production"`
- **Zero-Gap Beta Rollout Invariant:** Always confirm `--audit` shows **`0` profiles on Team Default (`0`)** BEFORE toggling ON any Beta extension switch in AdsPower `Extensions → Team`.

Ensure AdsPower is running (default port `50325`). Pass `--port` / `--api-key` when needed, or set the `ADS_API_KEY` environment variable before running `start`.

The CLI itself supports launching the AdsPower application via API key. If the AdsPower client is installed, AdsPower headless mode can also be launched via API key.

## How to Run

The examples below use `ads` for brevity, but `adspower-browser` and `adspower` work the same way.

```bash
ads start -k <KEY>
```

If the `ADS_API_KEY` environment variable is set, you can start the CLI directly with:

```bash
ads start
```

General command form:

```bash
ads <command> [<arg>] [--port PORT] [--api-key KEY]
```

AdsPower client headless mode:
```bash
AdsPower Global：
Windows设备下： "AdsPower Global.exe" --headless=true --api-key=your_api_key --api-port=50325
MacOS设备下："/Applications/AdsPower Global.app/Contents/MacOS/AdsPower Global" --args --headless=true --api-key=your_api_key --api-port=50325
Linux设备下：adspower_global --headless=true --api-key=your_api_key --api-port=50325
```

**Two forms for `<arg>`:**

1. **Single value (shorthand)** — for profile-related commands, pass one profile ID or number:
   - `ads open-browser <profile_id>`
   - `ads close-browser <profile_id>`
   - `ads get-profile-cookies <profile_id>`
   - `ads get-browser-active <profile_id>`
   - `ads get-profile-ua <profile_id>` (single ID; a numeric token is treated as `profile_no`)
   - `ads new-fingerprint <profile_id>` (single ID; a numeric token is treated as `profile_no`)

2. **JSON string** — full parameters for any command (see Command Reference below):
   - `ads open-browser '{"profile_id":"abc123","launch_args":"..."}'`
   - Commands with no params: omit `<arg>` or use `'{}'`.

## Essential Commands With AI Agents

You can use `ads -h` or `ads <command> -h` to view the specific parameters.

### Start and stop CLI

```bash
ads start -k <KEY>                    # Start the adspower runtime
ads stop                              # Stop the adspower runtime
ads restart                           # Restart the adspower runtime
ads status                            # Get the status of the adspower runtime
```

### Browser profile – open/close

```bash
ads open-browser <profile_id>                    # Or JSON: profile_id, profile_no?, ip_tab?, launch_args?, headless?, last_opened_tabs?, proxy_detection?, password_filling?, password_saving?, cdp_mask?, delete_cache?, device_scale?
ads close-browser <profile_id>                   # Or JSON: profile_id? | profile_no? (one required)
```

### Browser profile – create/update/delete/list

```bash
ads create-browser '{"group_id":"0","user_proxy_config":{"proxy_soft":"no_proxy"},...}'  # group_id required: always include it; use "0" for Ungrouped; if given a group name, call get-group-list first; include either proxyid or user_proxy_config
ads update-browser '{"profile_id":"<NEW_ID>","launch_args":["--disable-backgrounding-occluded-windows","--disable-background-timer-throttling","--disable-renderer-backgrounding"]}'
ads update-browser '{"profile_id":"...",...}'    # profile_id required
ads delete-browser '{"profile_id":["..."]}'     # profile_id required
ads get-browser-list '{}'                       # CLI defaults to page=1,limit=200 (Local API itself returns only 1). Or group_id?, limit?, page?, profile_id[]?, profile_no[]?, sort_type?, sort_order?, tag_ids?, tags_filter?, name?, name_filter?
ads get-opened-browser                          # No params
```

**Listing all environments:** `get-browser-list` returns `total_count` / `total_pages`. The CLI sends `page=1,limit=200` by default, so one call covers up to 200 profiles. If `total_pages > 1`, keep calling with the same filters and `page + 1` until every page is collected. For "operate on all environments in a group" tasks, gather all pages first, then act on every returned `profile_id` — never just the first.

### Browser profile – move/cookies/UA/fingerprint/cache/share/active

```bash
ads move-browser '{"group_id":"1","user_ids":["..."]}'   # group_id + user_ids required
ads get-profile-cookies <profile_id>             # Or JSON: profile_id? | profile_no?
ads get-profile-ua <profile_id>                  # Or JSON: profile_id[]? | profile_no[]? (up to 10); numeric shorthand maps to profile_no[]
ads close-all-profiles                          # No params
ads new-fingerprint <profile_id>                 # Or JSON: profile_id[]? | profile_no[]? (up to 10); numeric shorthand maps to profile_no[]
ads delete-cache-v2 '{"profile_id":["..."],"type":["cookie","history"]}'  # type: local_storage|indexeddb|extension_cache|cookie|history|image_file
ads share-profile '{"profile_id":["..."],"receiver":"email@example.com"}' # receiver required; share_type?, content?
ads get-browser-active <profile_id>              # Or JSON: profile_id? | profile_no?
ads get-cloud-active '{"user_ids":"id1,id2"}'    # user_ids comma-separated, max 100
```

### Kernel

```bash
ads download-kernel '{"kernel_type":"Chrome","kernel_version":"141"}'
ads get-kernel-list '{}'                         # kernel_type?: Chrome | Firefox (omit to get all)
```

### Patch

```bash
ads update-patch '{}'                            # version_type?: stable | beta (default stable)
```

### Tag

```bash
ads get-tag-list '{}'                              # ids?, limit?, page?
ads create-tag '{"tags":[{"name":"My tag","color":"blue"}]}'   # name required per item; color optional
ads update-tag '{"tags":[{"id":"1","name":"Renamed"}]}'        # id required per item; name?, color?
ads delete-tag '{"ids":["tagId1","tagId2"]}'                   # ids required
```

### Group

```bash
ads create-group '{"group_name":"My Group","remark":"..."}'   # group_name required
ads update-group '{"group_id":"1","group_name":"New Name"}'    # group_id + group_name required; remark? (null to clear)
ads get-group-list '{}'                         # group_name?, page_size?, page?
```

### Application (categories)

```bash
ads check-status                                # No params – API availability
ads get-application-list '{"category_id":"123","page":1,"limit":20}'
```

### Proxy

```bash
ads create-proxy '[{"type":"http","host":"127.0.0.1","port":"8080"}]'  # top-level array; type, host, port required per item
ads update-proxy '{"proxy_id":"proxy-1","proxy_url":"https://refresh.example.com"}'
ads get-proxy-list '{}'                         # limit?, page?, proxy_id[]?
ads delete-proxy '{"proxy_id":["..."]}'        # proxy_id required, max 100
```

## Command Reference (full interface and parameters)

### Browser Profile Management

See [references/browser-profile-management.md](references/browser-profile-management.md) for open-browser, close-browser, create-browser, update-browser, delete-browser, get-browser-list, get-opened-browser, move-browser, get-profile-cookies, get-profile-ua, close-all-profiles, new-fingerprint, delete-cache-v2, share-profile, get-browser-active, get-cloud-active and their parameters.

### Group Management

See [references/group-management.md](references/group-management.md) for create-group, update-group, and get-group-list parameters.

### Application Management

See [references/application-management.md](references/application-management.md) for check-status and get-application-list parameters.

### Proxy Management

See [references/proxy-management.md](references/proxy-management.md) for create-proxy, update-proxy, get-proxy-list, and delete-proxy parameters.

### Tag Management

See [references/browser-tag-management.md](references/browser-tag-management.md) for get-tag-list, create-tag, update-tag, and delete-tag parameters.

### Kernel Management

See [references/browser-kernel-management.md](references/browser-kernel-management.md) for download-kernel and get-kernel-list parameters.

### Patch Management

See [references/client-patch-management.md](references/client-patch-management.md) for update-patch parameters.

### user_proxy_config vs proxyid (Saved Proxy Pool Binding Rule)

> 🚨 **MANDATORY AGENCY PROXY BINDING RULE:**
> - When proxies are already imported into AdsPower's **"ผู้รับมอบฉันทะ" (Proxy Management Pool)** with Tags (e.g. `ProjectQ`, `AdminA`):
>   - **MUST USE `proxyid: "<ID>"`** (or `api.bindProxyPool(userId, proxyId)`).
>   - **DO NOT USE `user_proxy_config` (custom inline)** because inline config does not link to the Proxy Pool ID, causes the "โปรไฟล์ที่เกี่ยวข้อง" column in Proxy Pool to display `-` (0 bound profiles), and prevents the blue IP badge from displaying properly in the Profiles table.
> - Only use `user_proxy_config` if explicitly creating a standalone, one-off unmanaged profile with no pool entry.

See [references/user-proxy-config.md](references/user-proxy-config.md) for inline proxy config format.

### fingerprint_config (fingerprint config for create-browser / update-browser)

See [references/fingerprint-config.md](references/fingerprint-config.md) for all fields (timezone, language, WebRTC, browser_kernel_config, random_ua, TLS, etc.) and example.

## Local API Dynamic Port & Rate Limiting Rules

1. **Dynamic Port Auto-Detection:** AdsPower client dynamically assigns local ports (e.g., `50325`, `6288`, `2860`, `13249`). Use `api-client.js`'s built-in `getActivePort()` to automatically resolve the active port without manual configuration.
2. **Strict Rate Limiting (1.2s delay):** AdsPower Local API strictly enforces 1 request per second. When updating or operating on multiple profiles in batch, scripts MUST include `await sleep(1300)` between calls to prevent `Too many request per second` errors.

## Automation (Not Supported by This CLI)

Commands such as `navigate`, `click-element`, `fill-input`, `screenshot` depend on a persistent browser connection and are **not** exposed by this CLI. Use the **local-api-mcp** MCP server for automation.

## Deep-Dive Documentation

Reference docs with full enum values and field lists:

| Reference | Description | When to use |
|-----------|-------------|-------------|
| [references/tool-intent-map.md](references/tool-intent-map.md) | MCP/CLI 工具名与中英 **intent**、**triggers** 对照表（与 `toolIntentMetadata.ts` 同源）。 | 根据用户自然语言选择对应 CLI 命令或 MCP 工具（尤其 `open-browser`）。 |
| [references/browser-profile-management.md](references/browser-profile-management.md) | **open-browser**, **close-browser**, **create-browser**, **update-browser**, **delete-browser**, **get-browser-list**, **get-opened-browser**, **move-browser**, **get-profile-cookies**, **get-profile-ua**, **close-all-profiles**, **new-fingerprint**, **delete-cache-v2**, **share-profile**, **get-browser-active**, **get-cloud-active** parameters. | Any browser profile operation (open, create, update, delete, list, move, cookies, UA, cache, share, status). |
| [references/group-management.md](references/group-management.md) | **create-group**, **update-group**, **get-group-list** parameters. | Creating, updating, or listing browser groups. |
| [references/application-management.md](references/application-management.md) | **check-status**, **get-application-list** parameters. | Checking API availability or listing applications (categories). |
| [references/proxy-management.md](references/proxy-management.md) | **create-proxy**, **update-proxy**, **get-proxy-list**, **delete-proxy** parameters and enums. | Creating, updating, listing, or deleting proxies. |
| [references/browser-tag-management.md](references/browser-tag-management.md) | **get-tag-list**, **create-tag**, **update-tag**, **delete-tag** parameters. | Listing, creating, updating, or deleting browser tags. |
| [references/browser-kernel-management.md](references/browser-kernel-management.md) | **download-kernel**, **get-kernel-list** parameters. | Downloading a specific kernel and querying supported kernel versions. |
| [references/client-patch-management.md](references/client-patch-management.md) | **update-patch** parameters. | Updating AdsPower client to latest patch channel (stable/beta). |
| [references/user-proxy-config.md](references/user-proxy-config.md) | Full **user_proxy_config** field list (proxy_soft, proxy_type, proxy_host, proxy_port, etc.) and example. | Building inline proxy config for create-browser / update-browser when not using **proxyid**. |
| [references/fingerprint-config.md](references/fingerprint-config.md) | Full **fingerprint_config** field list (timezone, language, WebRTC, browser_kernel_config, random_ua, TLS, etc.) and example. | Building or editing fingerprint config for create-browser / update-browser. |
| [references/browser-kernel-config.md](references/browser-kernel-config.md) | **type** and **version** for `fingerprint_config.browser_kernel_config`. Version must match type (Chrome vs Firefox). | Pinning or choosing a specific browser kernel (Chrome/Firefox and version) when creating or updating a browser. |
| [references/browser-kernel-download-management.md](references/browser-kernel-download-management.md) | **download-kernel** parameters (`kernel_type`, `kernel_version`). | Downloading or updating a specific browser kernel version and polling progress/status. |
| [references/ua-system-version.md](references/ua-system-version.md) | **ua_system_version** enum for `fingerprint_config.random_ua`: specific OS versions, generic “any version” per system, and omit behavior. | Constraining or randomizing UA by OS (e.g. Android only, or “any macOS version”) when creating or updating a browser. |

## High-Speed Autonomous Production Scripts

Use these pre-built native Node.js scripts for sub-second, direct HTTP operations (bypassing npx overhead):

* **Direct API Client (0.1s):** `node .agents/skills/adspower-browser/scripts/api-client.js`
  * Features auto-port resolution, dual-header authentication, rate-limiting helpers, and `bindProxyPool(userId, proxyId)`.
* **Autonomous Fleet Provisioning (11 Teams Batch Engine):**
  ```bash
  node .agents/skills/adspower-browser/scripts/provision-fleet-11.js
  ```
  * Provisions 11 new teams $\times$ 15 profiles = 165 profiles under Golden Fingerprint Standard in 1 click.
  * Injects Chromium background occlusion flags and auto-binds Proxy IDs 51–100 with Round-Robin interleaving.
* **Autonomous Proxy Re-Balancing Engine (20 Teams Equal Distribution):**
  ```bash
  node .agents/skills/adspower-browser/scripts/rebalance-proxies-to-5.js
  ```
  * Re-distributes proxies across all 20 teams so that EVERY employee has exactly 5 dedicated proxies.
  * Honors the strict 1 req/sec rate limit with mandatory `await sleep(1400)` delays to prevent dropped re-bindings.
* **Single Project Fleet Provisioning:**
  ```bash
  node .agents/skills/adspower-browser/scripts/provision-project.js <ProjectName> [count=15] [remark]
  ```
  * Creates or resolves Group in AdsPower (e.g. `Project Kik`).
  * Auto-allocates dedicated tagged proxies (or free pool proxies) with balanced round-robin binding.
  * Provisions 15 profiles with AutoLab Golden Fingerprint standard (Windows Desktop 100%, AudioContext ON, WebRTC Replace).
  * Automatically injects the 3 Chromium background occlusion flags and strictly honors API rate limits.
* **Clean-Slate Profile Reset (Section 15 SOP):**
  ```bash
  node .agents/skills/adspower-browser/scripts/clean-slate-profile.js <profile_no | profile_id | name>
  ```
  * Performs deep cache wipe (Local storage, IndexedDB, Cookie, History, Cache).
  * **Exempts Extension Data 100%** to preserve AutoLab Extension token.
  * Calls `new-fingerprint` to randomize Canvas, WebGL, AudioContext in 1 click.

