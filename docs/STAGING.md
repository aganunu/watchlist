# Staging build and isolation

Beta 32 candidate marker is `beta32-staging-media-1`. The update channel remains unpublished for the Android Debug signer. See [Beta 32 integration](BETA32-CONNECTED-MEDIA.md) for the staging gate and rollout order.

Beta 30 candidate marker is `beta30-staging-playback-1`. The locally bundled Android artifact stays on the existing staging WebView namespace. Public Pages remains Beta 25.2 until authenticated synthetic-account acceptance.

Published source `8c3bf3f20e8bef112c3b5af9e23039af237eee60` reports `beta252-staging-playback-1`. The local Beta 29 candidate uses `beta29-staging-native-1`. Keep the web publication gate and apply the new remote RPC exclusively to an isolated backend before its hosted acceptance.

## Beta 22 hosted gate

The unified local marker is `beta22-staging-media-1`. The existing opt-in staging smoke also requires authenticated related and thematic operations on the staging Edge Function. Keep the published Beta 20 build until the authorized synthetic-account test, SQL compatibility and rollback prove the staging backend safe.

## Beta 21+ hosted smoke

Use two dedicated confirmed accounts named `watchlist-smoke-a@…` and `watchlist-smoke-b@…` exclusively on the staging project. Register them in Staging and confirm each address using the usual email link. Set `WATCHLIST_STAGE_A_EMAIL`, `WATCHLIST_STAGE_A_PASSWORD`, `WATCHLIST_STAGE_B_EMAIL` and `WATCHLIST_STAGE_B_PASSWORD` in a local secret manager or terminal environment. Set the staging publishable key as `WATCHLIST_STAGING_PUBLISHABLE_KEY` and opt in with `WATCHLIST_STAGE_RUN_WRITE=1`. Run `node tools/staging_smoke.mjs`. The script refuses an existing snapshot without the fixture marker, and never prints sessions or payloads.

The script tests Auth and logout, independent sessions and CAS, account isolation, fixture snapshots with organizer/history/aliases, the two pairing storage flows, and authenticated TMDB. Set `WATCHLIST_STAGE_REQUIRE_GUARD=1` only after validating and applying the guard on isolated Staging. The isolated rollback script is `supabase/maintenance/rollback_beta21_snapshot_guard.sql`. Browser UI still uses the separate mock suite.

The combined candidate build marker is `beta21-staging-plus-1`. Keep the Beta 20 production-adjacent staging release until the hosted matrix passes, and retain its build commit as the rollback reference.

## Beta 21 combined candidate

Build from `codex/beta21-integration` at an explicitly verified SHA. The candidate marker is `beta21-staging-integration-1`. The published Beta 20 source is `c1b43878105144f5b564a8fc6acfa71ec744004f` and the staging Pages rollback commit is `72072be23ed5592378de399ac556c8d4802188e5`.

Run the dry publication script, verify scoped manifest, production namespace exclusion and matching worker marker. Verify the staging Edge Auth and catalog contract with synthetic accounts before publishing. If application rollback is needed, restore the previous staging assets in a new staging commit using a new build marker so existing clients fetch the restored shell. Preserve storage keys and avoid changing production worker or schema.

The Discovery branch produces candidate marker `beta21-staging-discovery-1`. Do not publish it before the matching Edge build and hosted Auth/Discovery checks pass in staging.
The Layout branch produces candidate marker `beta21-staging-layout-1` and does not require the proposed Discovery Edge operation.

The Viewing Events branch has a separate candidate marker `beta21-staging-viewing-1`. Upgrade checks must preserve existing history and Organizer records.

The Organizer branch builds candidate marker `beta21-staging-organizer-1`. Publishing remains gated on CI and synthetic-account hosted checks. Verify an upgrade from `beta20-staging-integration-1` without clearing keys, including a pre-existing local Organizer and the offline shell.

The existing staging Pages root is [watchlist-staging](https://aganunu.github.io/watchlist-staging/), served by `aganunu/watchlist-staging` with a dedicated Supabase project. Its HTML and Service Worker use a separate marker. A build of the integration branch is generated using `tools/build_staging.cjs` and an explicit staging publishable key, and overlays a staging checkout's application assets. Keep `staging-base.js` and synthetic media in the staging repository only.

```powershell
# Provide the existing staging project's publishable key in this environment.
node tools/build_staging.cjs <empty-output-directory-outside-this-checkout>
```

The build keeps the existing `watchlist_staging_*` keys, including recovery, device ID, lease and local preferences. Stage cache lookups and deletion use its own named cache and `staging-watchlist-beta15-` prefix. Production and staging workers register relative to their paths, and production cleanup does not select stage caches. The staging manifest retains `./?staging=1` identity and start URL with scope `./`. Application code in this release uses neither IndexedDB nor BroadcastChannel. Never use those APIs on the shared origin without an explicit environment namespace and tests.

**Paths on the same origin do not grant a security boundary.** These namespaces prevent accidental data mixing in the current controlled code. They do not protect against arbitrary JS executing on the host. Use only synthetic data on Pages staging. A private RC on its separate Sites origin provides stronger browser isolation and simulated endpoints. Hosted staging is the environment for real Auth, gateway and account QR tests.

On Windows, run `pwsh -File tools/publish_staging.ps1 -StagingCheckout <separate-clean-clone>` to produce a dry build from the exact source commit. After the integration checks pass, add `-Publish`. The script only pushes `main` of the validated staging remote and copies an explicit asset list. It leaves synthetic data fixtures in place. GitHub Pages publishes from that repository as before. Confirm that staging Auth allows its exact root, then verify Pages marker, manifest, app launch and origin separation after deployment.

Read-only hosted checks reached Auth settings and the staging REST gateway. The deployed TMDB Edge Function is active with gateway JWT verification, and the pairing and watchlist ownership policies are present. Authenticated runtime tests against hosted staging still need a designated synthetic account. CI exercises authenticated RLS/CAS and pairing with isolated fixtures.

## Beta 34 integration

Beta 34 uses the native remote receipt migration only after isolated acceptance. The application and APK channel can be updated independently of the website.
