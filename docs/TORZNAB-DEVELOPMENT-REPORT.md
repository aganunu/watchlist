# Watchlist — cumulative TorrServer / Torznab development candidate

Base: original user-provided Git archive of 2689c07, from `codex/beta106-provider-catalogs`. Local development copy only; there is no new Codex commit, APK build, push or deployed service.

## Included work
- Earlier local TorrServer lifecycle improvements: metadata polling, cancellation without removing torrents, file revalidation, buffer statistics, provider cache and detail-page search.
- Torznab gateway in `integrations/torznab`, integrated into the existing catalogue setting and detail-page / source chooser flows; exact film/episode requests, backward-compatible static catalogues, server-held API key, bounded XML, disabled redirects, origin restriction, explicit operator authorization, pending metadata selection and separate catalog/live seed counts.
- Dynamic discovery only from a configured authorized catalogue with exact identity and recognized open-license declaration; otherwise use operator-verified manifest. No assumption that license claims establish actual rights, no guessed file IDs, no automatic torrent additions or playback. See `integrations/torznab/README.md` for prerequisites and setup.

## Verification
- JavaScript syntax: PASS.
- Targeted Node suite (Torznab, TorrServer, cinema): 59/59 passed.
- Python gateway: 16/16 passed, including a real loopback upstream and gateway HTTP test with synthetic metadata. No actual video bytes were fetched in that test.
- Configured full Node regression: 286 passed, 2 could not start (`cas-compatibility.test.cjs`, `home-pairing-policy.test.cjs` because `@electric-sql/pglite` is absent).
- Configured Python regression: 30/30 passed (3 local-server, 11 Jellyfin, 16 Torznab).
- `git -c core.whitespace=cr-at-eol diff --check`: PASS for local changes, preserving existing CRLF format.
- Browser/Android/physical TV: not executed. Playwright/PGlite dependencies could not be installed in this environment. No live Jackett/Prowlarr endpoint, authorized indexer, trusted HTTPS gateway or real TorrServer media stream was tested.

## Next acceptance milestone
Connect a trusted authorized catalogue in an isolated environment, confirm advertised Torznab capabilities, verify discovery of at least two films/episodes with exact identity, receive metadata from a real TorrServer, manually select a file and play it through Media3 on the TV. No claims of a universal free catalogue or support for arbitrary indexers. No changes to main, staging or production Supabase. Integrate with newer Codex work via review/diff rather than blindly replacing the working tree; compare against 2689c07.

## Diagnostics follow-up
- Added bounded, sanitized provider reports in detail and torrent chooser; cached reports remain scoped to account/target. Explicit health endpoint checks advertised TMDB search modes; no torrent addition or playback on health checks. Older static JSON remains compatible.
- Targeted tests: 9 Node + 27 Python = 36/36. Full configured regression: 289/291 Node (two blocked by missing PGlite), 41/41 Python. Browser focus, live upstream and physical playback remain unverified. No deployed service or APK.

## Deployment acceptance follow-up
- Added `integrations/torznab/acceptance.py` and five tests for two exact targets, empty results, origin rejection and invalid configuration. The actual loopback gateway is exercised, with synthetic provider responses; no external provider or media bytes are involved.
- Gateway tests: 32/32 passed. The CLI intentionally distinguishes discovery from playback. No real configured upstream or HTTPS gateway was supplied; no deployment or APK.
