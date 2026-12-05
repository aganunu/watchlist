# Beta 111 integration candidate

## Readiness matrix

| Scenario | Automated | Xiaomi | Real server | Remaining gate |
| --- | --- | --- | --- | --- |
| PWA install, update and rollback | Beta 80 forward and back in an isolated profile | Android package upgrade verified separately | Public Pages worker and offline launch verified | iPhone installed PWA smoke |
| Library, progress and Back | Regression suite | Existing staging library retained; series card Back restores poster focus | Staging access recovered without wiping the profile | Physical episode fixture and end-to-end library sync between PC, phone and TV |
| Public provider import | Fixture import, exact TMDB identity, expiry and unknown-size handling | Text import and exact source chooser verified; Android document picker exposed the staged file but did not accept the selected row | Six titles from the published HTTPS catalogue | Physical JSON file picker |
| Movie playback | Source lifecycle and position tests | Media3 rendered Tears of Steel from the imported Xiph variant, offered resume at 0:10 and sought from 0:12 to 0:17 | Xiph video over HTTPS; Wikimedia Sprite Fright hit rate limiting after reaching Media3 | Title and year preserved on the physically verified RC checkpoint. Availability of third-party origins varies |
| Series seasons and episodes | Exact episode/file, checkpoints, Next and Back are covered with a simulated native bridge | Card and Back only | — | Controlled series with two real files through the normal picker on Xiaomi |
| Home Engine Companion and Jellyfin | Contract, exact identity and Range tests | — | Private TLS setup remains open | Tailscale steps below, then native chooser, seek, resume, signed-link refresh and Retry |
| Account sync and device ecosystem | CAS, overlap, pairing, revocation and receipts in test PostgreSQL/PostgREST | A signed-in staging TV opened its trusted-device list | Three RPCs deployed in staging; anonymous requests denied | Live two-account and three-device acceptance for writes, casts, physical remote, revoke and sync |

## STAGING deployment and rollback

The only backend target is `wrzzovcutvugibduwwjm` (`watchlist-staging`). The existing CAS, `watchlist_state` and the Home Engine invite migration remain intact. Three additive migrations were applied in dependency order: device remote control, native remote receipts, trusted devices and casts. `authenticated` can execute the RPCs and `anon` cannot. The private schema denies direct `anon`/`authenticated` access to all three tables. Trusted receivers and casts also have RLS. Remote sessions reside in the closed private schema and are filtered by `auth.uid()` in the RPC. Read-only calls ran under the authenticated role with a synthetic claim and returned the expected empty or invalid responses. The public gateway returned 401 to all three anonymous calls.

Pages lives in the separate `aganunu/watchlist-staging` repository. Final deployment source is `862e8ed93db4958467909877b6a7c5b2b5325506`, with marker `beta111-staging-cinema-rc-2` and app source `cd7a03cd7e32cb32185c6344c55a9b7433abf85c`. Xiaomi is installed in place at versionCode `111002`. The rollback baseline is `2023b38cda3aad19d87049ae7c910521eecfdf5c` (Beta 80). Revert the Beta 111 deployment commits in staging, starting with the newest, and wait for Pages to report the rollback deployment. Verify the old marker and an offline reload from a disposable profile. The additive staging database changes can remain in place. Do not clear browser or Android data. Android upgrades keep the same package and signer. Treat any rollback APK as a newly numbered signed build of the prior source, so no uninstall is required.

## Provider types

- Built-in open titles and Wikimedia search can be used without configuring a provider; a successful lookup does not prove that the media origin will allow playback on every device.
- The public [open-film provider pack](https://aganunu.github.io/watchlist-staging/open-film-provider.json) is a working six-title HTTPS catalogue. Import through **Источники видео → Онлайн-каталоги → Перенос каталогов между устройствами**. It contains no credentials or private addresses. Sprite Fright and Sintel metadata includes verified byte size and each title carries source attribution.
- Jellyfin, Companion, TorrServer and Torznab adapters require separately configured services. Their presence in settings does not imply a deployed catalogue.

## Private HTTPS on Xiaomi

The PC has a running Tailscale client and MagicDNS. The tailnet has no HTTPS certificate domains and the Xiaomi currently has no Tailscale Android package. The shortest route is to enable HTTPS Certificates in the tailnet DNS settings, install Tailscale on the Xiaomi and join the same private tailnet. Allow the TV to reach only the two intended Serve endpoints, keep backends bound to loopback and use separate HTTPS ports for the services. Verify trusted TLS plus a Range request from the TV, then run each source through Watchlist. No router forwarding, Funnel or global Android trust modification is required. If a custom domain and DNS-01 are already available, private DNS provides an alternative. See [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) and [HTTPS certificate setup](https://tailscale.com/docs/how-to/set-up-https-certificates).

## Regression details

The historical SW fixture now models one registration with explicit update/activation and fails closed at browser DNS for external traffic, including requests initiated by workers. It waits for app readiness after offline navigation. The separate staging upgrade tool uses real release URLs and verifies changing registration URLs, preserving synthetic storage and offline rollback. The final full Windows regression suite passed all 629 checks (345 Node, 49 Python and 235 browser). The final release-source GitHub Actions run 47529170448 passed all three jobs. The earlier Android run needed one retry after Maven Central returned 429. On the final Xiaomi build, the actual Xiph stream resumed at 0:16. A new Media3 checkpoint restored Tears of Steel and its year 2012 in Continue Watching after Back.
