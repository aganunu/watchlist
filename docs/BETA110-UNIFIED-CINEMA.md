# Beta 110 Unified Cinema release gates

## Aligned builds

The web marker is `beta110-staging-unified-cinema-1`. The STAGING APK uses the same canonical source ref and device-local namespace. Android never registers the web worker for the native bundle. The TV title comes from the current web build marker and the native diagnostic title comes from the installed Android package. The staging identity, recovery redirect, signing identity and Android package ID are kept.

1. Keep the Pages deployment in the separate `aganunu/watchlist-staging` checkout. Capture its current deployment SHA and download the HTTPS files before promotion.
2. From the clean task source ref, build the web site with `node tools/build_staging.cjs <empty directory>`. Set the existing staging publishable key and `WATCHLIST_STAGING_SOURCE_REF` in the process. Copy the approved `staging-base.js` into the output. Build the matching Android artifact with `python -B android/build_native.py <path to staging-base.js>`. Compare the signer with the previously installed STAGING APK before upgrading.
3. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to an installed Chromium browser and run `node tools/check_staging_upgrade.cjs <previous site> <candidate site>`. It uses a fresh loopback origin, blocks external browser traffic and checks upgrade and rollback, offline fallback, storage and session continuity, and cache isolation. Never clear a real profile or device to run the test.
4. Before publishing, run `tools/staging_smoke.mjs` with two confirmed dedicated staging fixtures. Verify the expected project and audit the migration ledger and required RPCs with staging-only access. Confirm the Edge movie/season operations with a staging session. Use the private native playback routes below. An Auth settings response or a gateway status alone is not an authenticated acceptance result.
5. After approval to publish, update only the staging deployment repository. Verify the public marker and worker, exact provenance, account login, Back/reload, and an isolated offline reload before advancing. Roll back by reverting the deployment commit in that same repository; leave the staging backend's additive schema alone and keep all client storage. Confirm that the old marker and worker return online and offline.

## Private HTTPS for Android

Use a hostname reachable privately from both the PC and Xiaomi. Two supported approaches are a private tailnet with Tailscale Serve and an HTTPS certificate, or a controlled DNS domain with an ACME DNS-01 certificate and private DNS pointing at the LAN service. Use distinct origins for the Jellyfin gateway and Companion where necessary. Test certificate hostname, chain, full trust, authenticated catalogue response and a bounded media Range request before the UI tests. HTTPS links and subtitle/artwork references must be reachable directly on the same private network. Keep the router and global Android certificate trust unchanged. Do not use Tailscale Funnel. Tailnet certificate hostnames may appear in public certificate transparency logs.

The small prerequisite is either a TV and PC on an existing HTTPS-enabled tailnet with permission to serve both test services privately, or a trusted certificate for a controlled hostname that resolves from the TV to the test PC. In both cases use a redacted diagnostic report and a fixture library. Validate Jellyfin and Companion separately: detail → exact source → Media3 → seek → Back → resume → Retry. For series add season selection, exact file handoff, checkpoint and Next. The same setup supports importing the private open-film catalogue on the TV without entering a long address.

- [Tailscale HTTPS](https://tailscale.com/docs/how-to/set-up-https-certificates)
- [Private Tailscale Serve](https://tailscale.com/kb/1312/serve)
- [ACME DNS-01](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge)

## Test evidence and open gates

- The public Pages origin still serves `beta80-staging-unified-1`. The isolated Beta 80 → Beta 110 → Beta 80 check covers real deployed assets with synthetic library, session and settings. The staging Auth settings, Edge gateway and Data API responded. There were no confirmed staging account credentials in the local environment, so hosted Auth, migration-ledger verification, authenticated RPCs and three-device acceptance remain open.
- The private snapshot contains four credited films. HTTPS Range probes for Spring and Cosmos Laundromat both returned 206 with a WebM payload. The third candidate Charge returned HTTP 429 during probing and stays out of this snapshot. No new provider was enabled on the existing TV profile.
- Browser tests cover exact episode selection, file handoff and progress through the mocked Android bridge. Actual TV Media3 playback through Jellyfin, Companion and the normal series picker remains an acceptance gate. Build and TV evidence is kept outside Git.
