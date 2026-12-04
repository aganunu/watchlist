# Beta 107.7 — discovery recovery, explicit quality selection and integration handoff

This is an isolated cumulative test candidate for eventual Codex integration, not the official next release. Base export: `2689c0729329c2039e1415bec4c70dde0f88779c`, branch `codex/beta106-provider-catalogs` at export. The live Codex worktree may have advanced. Use the root `CODEX-HANDOFF.md` before applying anything.

## Changes after 107.6

- Exact Wikimedia lookup now falls back on a successful empty/unusable SPARQL response as well as a failed response. The alternate `haswbstatement:P4947=...` search uses the documented unquoted syntax; each entity's P4947 and full-film P10 qualifier are still checked. Trailer and deprecated claims are excluded. No title-only matches.
- Wiki-only JSON payload limit is 512 KiB (other catalogues retain 128 KiB). Timers, cancellation, allowed endpoints and no-credential requests remain in force. Sanitized stage codes report SPARQL, entity search, claims, metadata and final eligible rows; API errors are not mistaken for an empty result. CLI output never contains raw exception strings, credentials, titles or returned URLs.
- New explicit action in the Online source pane checks up to three safe currently visible Wikimedia variants, prioritizes 480p, then 360p, then 720p. On failure it tries the next one. A successful byte-prefix probe offers a separate Play button and passes the exact source to the existing playback position flow. It is not a decoder test or automatic playback. Cancellation/filter changes/source list changes/closing the pane invalidate the result. Provider credentials and other source types are not sent to Wikimedia.
- The confirmed Home navigation layout and artwork pipeline were not changed (build labels only).
- Candidate versionCode 107007, staging applicationId unchanged. The local builder still expects the known good 107.2 APK (107002), not intermediate unpublished builds. Do not install over a higher version or use a different signing key.

## Evidence and limits

- User's Windows live check of 107.6: three published video prefixes passed, including HTTP Range (Sprite Fright 480p, Charge 480p, Nosferatu 240p); dynamic discovery gave two empty responses and one network/API error. No decoder or Xiaomi playback verification from that test.
- 107.7 automated tests: 336/338 Node cases (two blocked by missing PGlite), 46/46 Python, 35/35 focused Commons tests (included in Node total), 11/11 isolated Chromium online-pane assertions; Android policy runner passed. Browser runtime is installed Playwright rather than npm-pinned runtime. Full application browser suite and full SQL/hosted auth suite not completed; no Android SDK/Gradle full APK build in this environment.
- See `handoff/evidence/` for logs. Actual external dynamic-search improvement still needs a network-enabled acceptance run. The available catalog remains open movies plus user-configured authorized sources; there is no general commercial film catalogue.
- Prior staging deployment: `tmdb-artwork` v1 was deployed to `watchlist-staging`; `tmdb` v3 left unchanged. User confirmed posters appeared on 107.2. No further hosted mutation in this pass. Production Supabase and GitHub unchanged throughout the local candidate work.

References for exact Wikidata search and qualification:
- https://www.wikidata.org/wiki/Help:Navigating_Wikidata/en
- https://www.wikidata.org/wiki/Wikidata:WikiProject_Movies/Properties/en
- https://www.mediawiki.org/wiki/Extension:TimedMediaHandler/API
