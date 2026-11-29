# Beta 15 release candidate

The integration branch starts at PR #28 (`ffa18bb21bc0bacd03b94d9f735a14dd82ba2eff`) and merges the exact PR #23 head (`c6bc568e74b1d1f68a08ae7b6edbfe3aa24f6c7b`). PRs #24–28 are ancestors. Use this integration branch as the release candidate for review against `main`. The individual PRs and production remain intact.

## Verification

- The browser matrix covers library and TMDB search/details, backup import, cloud snapshot/revision handling, player resume/source changes, Home Engine source selection, both QR directions and TV navigation. The pairing dialog owns its vertical focus order, while the general TV controller still handles the rest of the app.
- The isolated upgrade test serves the installed shell and worker from production commit `9d0134d24061d295f3d8adab850f8b856b2d8209` before switching to `beta15-pwa-rc1`. It checks the offline shell, removal of obsolete app caches, retention of unrelated cache entries and exact preservation of the saved watchlist, token, session, device ID and import-undo entry. Network fixtures replace the external catalogues and Auth in the test.
- CI applies both pairing migrations to a disposable PostgreSQL database and tests them through real PostgREST HTTP under RLS. Hosted Auth, the managed gateway and production-origin client data are outside the automatic test environment.
- Build the isolated HTTPS demo with `node tools/build_rc_preview.cjs <empty-directory-outside-the-checkout>` from a clean RC checkout. It includes an isolated service worker, a synthetic catalogue, demo TMDB and an explicit demo account. Demo sync and pairing share state between tabs on one browser only. Use a designated staging backend for cross-device checks. Do not import personal backups or enter real credentials in the demo.
- There are no new production CDN dependencies in the integration diff. The QR renderer is lazy-loaded. The existing TV-ready polling remains user-initiated, visible-only and time-limited. This run does not establish codec, power-use or performance baselines for physical TVs or iPhones.

## Deferred device and staging acceptance

1. On a synthetic staging account, verify Auth login/logout/refresh and recovery callback through the staging gateway, TMDB Edge operations, first sync, two-device revision conflicts, and backup export/import/undo. Confirm access from a second staging account is denied for both invitation directions.
2. On desktop Chromium, iPhone Safari and installed iPhone PWA, open an existing installation and upgrade without clearing storage. Check online then offline launch, back/forward, reduced width, signed-in account, saved items, token and playback progress.
3. On Android TV, navigate Home shelves, list, search, detail, player and pairing with a physical remote. Check focus indicators, modal Back, receiver QR, both confirmations, expiry/cancellation, replay and manual HTTPS fallback. Test the same flow with iPhone opening QR in Safari from a standalone install.
4. Validate native MP4/WebM/MOV where supported, HLS with quality variants and stream errors/retry, track selection when provided, fullscreen/theater, and safe teardown. Use trusted public fixtures or synthetic files. Verify HTTPS, CORS, local-network permissions and reachability from the receiving device.

## Future release order

1. Freeze the approved RC and identify the current production deployment SHA. Export test backups. Complete the staging and physical-device checks above.
2. In the isolated staging project, apply `20261129101501_home_engine_device_invites.sql` then `20261129102820_home_engine_receiver_pairing.sql`. Check Auth, REST grants/RLS, one-use behavior, cleanup, and a missed/expired reply. Review the hosted gateway and Auth allowlists for that staging origin. Never seed the staging project from production data.
3. With separate release approval, roll out the two additive production migrations in this order before deploying the integrated client. Leave the existing state, sync RPC and TMDB Edge Function in place. Schedule the bounded retention statement separately under the DB owner if approved.
4. Publish the shell and worker with matching build markers, preserving manifest identity and scope. Check Pages versions and update/activation on an existing client before broad acceptance. Monitor storage, auth, sync and pairing error rates. Keep the prerequisite branches until the release and rollback window close.

## Rollback

Restore the last verified client assets as a new deployment with a fresh, matching build marker, worker version and cache name. Preserve origin, manifest identity and storage keys. Verify the superseded worker releases the client and the previous UI starts offline after one successful online load. Leave the additive pairing tables and policies in place during client rollback. Disable any separately scheduled cleanup if needed. Do not reverse production migrations, clear storage, or re-import a user's backup as a routine rollback step.

## Remaining roadmap

Supported in this RC are runtime URL/file playback, explicit HTTPS catalogue connection, account-scoped one-time QR pairing in both directions, progress and Continue Watching, and TV navigation. The original Home Engine direction still has no zero-configuration LAN discovery, companion service, persistent device registry, unattended catalogue reconnect, or legal provider integration. A separate progress RPC remains conditional on measured sync contention. Physical acceptance and hosted staging verification remain release gates.
