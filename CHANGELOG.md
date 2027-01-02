# Changelog

## 1.1.0 (candidate)

- Replace mutable per-entry cache with validated atomic snapshots, legacy disk restore, backup recovery and age-based expiry.
- Skip individually malformed phone fields and count them safely without dropping valid numbers for the same contact; retain structural, empty and shrink guards.
- Continue running during Breeze outage; retry with bounded backoff and distinguish authoritative misses from unavailable directory data.
- Add structured privacy-safe UTC logs, request metrics and truthful health/readiness/refresh outcomes.
- Disable directory export and manual refresh by default; protect enabled administrative requests with loopback and bearer token.
- Preserve FreePBX lookup contract for fresh results and successful known lookups.
- Add synthetic tests, Windows/Linux CI, reproducible packaging, config template and operational guidance.
- PM2 rotation is documented for separate approval, not automatically installed or changed. Windows staging, dependency advisory audit and FreePBX integration verification are required before release.
