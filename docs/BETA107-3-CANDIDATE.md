# Beta 107.3 — open-film discovery and artwork service

- Preserve the physically accepted Home navigation from 107.2.
- Optional, default-enabled Commons provider uses exact TMDB movie ID (P4947), full-video claim (P10/P3831 Q89347362), excludes trailer and deprecated claims. Read-only public requests, no identity/auth/referrer. Limited to 8 claims, 7 seconds total, existing bounded JSON parser. File metadata must match a requested title and disclose PD/CC0/CC BY/CC BY-SA. Only actual MP4/WebM URLs from upload.wikimedia.org are accepted. No guesses, no series, no arbitrary external scripts. Existing external catalogs remain independent.
- Dynamic provider runs with existing online discovery, detail retry and chooser. Failures are reported separately and never clear successful external sources. Device-local opt-out is included in staging storage isolation.
- Artwork relay `tmdb-artwork` v1 deployed to watchlist-staging only; JWT verification enabled, existing handler tests passed. No live authenticated image response verified from this environment (DNS unavailable). Existing APK 107.2 can already call this service after a fresh load, if signed into the staging account.
- Diagnostics link in source center and opaque TV modal backdrop; Home navigation unchanged.
- VersionCode 107003, uses 107.2 as local verification baseline. APK is not included; use BUILD_CANDIDATE.cmd. No production deployment, merge or APK signing change.
- Live Wikidata/Commons search and Media3 playback on the physical TV are still pending. No new commercial video provider was configured. This is not a universal streaming catalog.
