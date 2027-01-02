# Breeze CID Proxy 1.1.0

Preloads authorized Breeze CHMS people into an in-memory directory so FreePBX CID Superfecta lookups do not make a cloud request per call. Designed for a private trusted LAN. This candidate preserves the port (3000), PM2 name and successful /lookup contract of 1.0.0.

## Configuration and compatibility

Requires Node 22 or newer; verify the actual supported LTS version on BUMCDC01 before deploying. Copy .env.example to .env with real credentials locally (never commit, include in archives or share in logs). The app uses the existing Breeze filter and home/mobile/work fields. The runtime .env defaults to the application directory, or specify ENV_FILE externally. CACHE_FILE defaults to cache.json beside app.js; keep it and its .bak and .tmp-* variants private on one local NTFS volume. Restrict ACLs for service account, System and approved administrators. Backups must be protected too.

- GET /lookup/:number: 200 plain UTF-8 name; confirmed fresh unknown: 404 JSON {"error":"No match found"}; invalid number: 400; unavailable/uncertain miss: 503. No redirect or new PBX token. Fresh means age at most 6h15m, no known failed refresh, and validated non-legacy snapshot not recovered from backup. On degradation a known cached contact may still be returned until age reaches 24h; unknown numbers return 503 so the PBX does not negative-cache an outage. Positive PBX caching can extend recognition another 24h; directory matching does not authenticate callers.
- GET /health: HTTP 200 liveness with existing status/cacheSize/lastPreloadAt/refreshInProgress/error/uptimeSeconds plus state, age, timestamp, persistence and process-lifetime lookup metrics. Hit rate excludes invalid/unavailable. Warm PBX AstDB hits/misses never reach this server. /ready is 200 while a usable snapshot exists, 503 otherwise. A ready stale cache is not evidence of authoritative misses.
- GET /cache: disabled by default, optionally enabled with ENABLE_CACHE_INSPECTION=true and ADMIN_TOKEN. POST /refresh: requires ADMIN_TOKEN. Both require actual loopback socket (not forwarded header). Set a strong random secret of at least 32 bytes; send as Authorization: Bearer header. Never use URL/query secrets. Refresh is 409 if already running, 429 if manually triggered within 60s, 503 on failure, 200 with explicit persisted result on success. Do not expose these ports to untrusted networks.
- Default bind 0.0.0.0 preserves IPv4 LAN service; verify firewall scopes to the authorized PBX/monitoring IPs and IPv6 policy before deployment. No firewall changes are made by this repository.

## Cache and failure policy

Valid versioned last-good snapshot is loaded before listening; legacy {savedAt,entries} is supported with conservative misses until live refresh. The original data timestamp controls expiry across restarts. A successful complete refresh replaces the entire directory in one assignment, so removed keys disappear. A candidate is rejected if empty, malformed, or shrinks unique count by >25% vs previous snapshot. Verify real upstream response completeness/pagination, field formatting and collision behavior against sanitized fixtures in staging; if legitimate bulk removals are approved, change CACHE_MAX_SHRINK_FRACTION deliberately in the environment, restore the prior setting afterwards. Shared numbers preserve last-record-wins assignment order; review duplicate policy independently. An unusable scalar phone string (including placeholders or extension text) is skipped without extracting guessed digits; other valid numbers on that person are retained. The refresh logs aggregate skippedInvalidPhoneFields without logging any values. Unexpected phone types, malformed person records and invalid names still reject the candidate; empty-directory and shrink guards still apply. On a first snapshot there is no previous-size baseline, so review counts against the production baseline before cutover. A partial but plausible upstream response cannot be detected with certainty.

Save via exclusive same-directory temp, fsync, close and rename, retaining previous validated primary as backup. Memory may advance despite failed save; health reports degraded persistence. Failed writes retry independently after one minute; no duplicate API fetch is required. Disk failure never deliberately unlinks the last good file. Upstream outages do not exit; retries 1,2,5,10,15 minutes with jitter; 429 may defer up to 1h. One active refresh; no per-call cloud queries. If the old snapshot is expired it is not served. Validate actual Windows NTFS replace/ACL, failure recovery and restart on staging before production.

## Logging / PM2

Structured UTC lines to stdout/stderr, no caller numbers or names, raw upstream messages, headers or URL paths. Lookup outcome, request ID, HTTP status, duration; refresh result, unique/assignment/collision/skipped-field counts and persistence. Review using `pm2 logs breeze-cid-proxy --lines 200 --nostream`. Health counters reset with the process. No log flush or global PM2 changes. Official PM2 log guidance: https://pm2.keymetrics.io/docs/usage/log-management/

Rotation is an **operator deployment gate**, not installed by this app: BUMCDC01 also runs NDI and RustDesk, and pm2-logrotate can affect all apps. Inventory PM2_HOME and existing rotation settings first. If approved, test pm2-logrotate in a separate Windows PM2_HOME and agree policy (suggest 10M max_size, retain 14, daily rotateInterval, workerInterval 30, optional compression). Size thresholds are not hard caps; two streams x 15 x 10 MiB nominal, alert on free space and verify age retention separately. Confirm active log handles, retention, unchanged other PM2 apps, permissions and reboot behavior. Do not run pm2 install/set or modify shared daemon settings without separate approval. If shared rotation isn't approved, choose an independently tested Breeze-only mechanism. See https://github.com/keymetrics/pm2-logrotate.

## Development

```
npm ci
npm run lint
npm test
npm audit --omit=dev
```

Tests use synthetic contacts and fake Breeze/filesystem failures; the HTTP tests use loopback Express and no real upstream. CI tests Linux/Windows Node 22/24, runs audit and checks the release packaging on Windows. Review and resolve applicable dependency advisories before a release. No secrets needed.

Build in clean checkout on Windows:
```powershell
./build-release.ps1 -Version 1.1.0
```
Inspect archive and SHA-256; no actual .env, cache, logs or node_modules in output. Install dependencies with npm ci --omit=dev in a new release directory. Do not install in the production directory during staging.

## Staging and deployment — requires approval

1. Confirm production source path/working directory and installed Node/npm/PM2 versions, service account, existing process list, firewall and backups using read-only commands. Review log settings without dumping secrets. Verify full Breeze response semantics using approved sanitized fixtures.
2. Use separate staging directory, fixture upstream, separate cache/credentials, port 3001, isolated PM2 process name or daemon; do not share production cache/API traffic. Test actual successful and unsuccessful FreePBX lookup behavior via isolated PBX scheme. Validate latency, Windows NTFS/PM2 behavior, rotation, recovery and rollback.
3. Before cutover, obtain explicit authorization and schedule maintenance. Save protected copy of old app, original cache, config/env and PM2 process setup. Confirm Breeze available: v1.0.0 has a known disk restore bug, so rollback cannot rely on its snapshot alone. Preserve existing PBX scheme and port/name. Only stop/start target process; no global restart/flush, and no PBX cache purge.
4. Verify localhost health/readiness and PBX known/unknown/fallback using consented test numbers, other PM2 apps unchanged, first scheduled refresh, logs and metrics. Update saved PM2 process list only after review; pm2 save affects the daemon. Observe for 24–48 hours.
5. If contract/health/security regresses, stop only new target and restore verified original artifact/config/cache; confirm old service can reach Breeze, validate PBX and other processes. If upstream offline, rollback may not restore old lookup service; prefer tested last-good recovery or PBX fallback. Do not merge or deploy until staged gates pass.
