# Beta 80 — Unified Media (candidate)

Base: exact Beta 65 local worktree, Git base `1b2e115a9c8414a464121895e90d8ab065a3a0f1`. The previously tested worktree, installed APK, primary repository, production backend, and hosted staging remain unchanged by APPLY. The Android package identity and existing signing workflow are retained; native version code 80001.

## Artwork regression

The existing page references `https://image.tmdb.org/t/p/...` directly; physical-TV failure could be network/CDN, WebView, or another layer, and has not been localized to one confirmed cause. Android now provides a bounded HTTPS artwork interceptor for exact TMDB image paths: no arbitrary origin, no redirects, no TLS exceptions, no session headers, validated MIME and signature, memory cache with size cap, bounded concurrent requests and a diagnostic counter/status in Media/APK → Diagnostics. On native failure normal WebView handling remains available. The TV can still fail if the CDN itself is unreachable.

There is also a separate `tmdb-artwork` Supabase Edge function prepared for staging, authenticated and limited to exact TMDB artwork paths, 2 MiB response, four concurrent requests, per-account and per-isolate request budgets. The staging client uses it only after a visible direct image fails; access tokens are sent only to the same staging backend, never to TMDB. It does not store image URLs or blobs in the cloud. The client caps temporary object URLs and abandons stale results. **The Edge function has not been deployed.** A staging-only deployment is needed for the relay to work; no production deployment is intended. Native direct loading is independent of the relay.

## Real media sources

Saved public HTTPS torrent JSON catalogues can refresh automatically when opening the torrent tab. The user explicitly opts in, may forget the address, and failed/aborted refresh preserves previous data. Matching is still exact TMDB identity + episode + hash/file ID/name; a torrent is never added or started by background discovery. Existing online catalogue and Jellyfin Bridge integrations remain supported. There is no new connected universal movie/series provider in this package. The user must have a lawful provider/library/catalogue with the requested media; TMDB itself supplies metadata, not video. Existing open films and manual sources are retained.

## TV changes

Compact existing native toolbar, tighter source tabs and dialog layout, online results above filters, local TorrServer tab prioritized for a known exact match or saved catalogue, explicit tab selection always respected, no new autoplay, hide redundant cast-to-TV button only on native TV. Native Media3 errors now include source host or TorrServer (never path/query/token). Real TV layout needs verification. Existing resume, retries, remote control, and hidden Back policy are preserved.

## Unified staging website and APK

Canonical marker `beta80-unified-media-1`, staging marker `beta80-staging-unified-1`, new service worker cache, unchanged staging/production namespace separation and installed PWA identity. Both outputs carry `watchlist-source-sha256` derived from exactly the same canonical source file. Native embeds a hash-verified bundle; web output includes the eight allowed static files plus separate verification report. The synthetic staging base is the same fixture used by earlier staging and native bundles, not production user data.

`APPLY.cmd` creates Beta80-native and Beta80-output, tests them and builds both the APK and the staging site package. `PUBLISH-STAGING.cmd` is a separate explicit opt-in: it checks exact tested APK/site pairing, file hashes, the known old staging commit, and the staging-only remote, prints a diff summary and requires `PUBLISH STAGING`. It never force-pushes, merges the primary repository or deploys a backend. `VERIFY-SITE.cmd` compares the actual public site's version/source digest after Pages deploys. A newer unexpected staging commit causes a safe stop. `VERIFY-AND-SHARE.cmd` verifies the installed APK reference and signer and binds the physical PC LAN address.

## Verification boundaries

New local checks executed: 22 Java policy checks, 14 Node catalogue/selection checks, 15 Node Edge handler fixture checks, 7 Python installer/export checks, and 4 isolated Chromium artwork checks. Existing 22 installer tests also rerun. Two new full-app browser scenarios are prepared (syntax checked only). The full Git worktree, real Android SDK compilation, live staging relay, real provider responses, published Pages and physical TV checks require the user's environment or explicitly approved staging actions. No universal playback claim is made.
