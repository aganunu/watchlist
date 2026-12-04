# Beta 107.5 — open-media compatibility and stream verification

- Base: Codex `2689c0729329c2039e1415bec4c70dde0f88779c`, cumulative through 107.4.
- Wikidata exact full-film claim and Commons license remain mandatory. Ogg/MPEG originals are not sent to the player: only an explicitly advertised, same-file WebM rendition is eligible. VP8 and VP9 renditions are distinct.
- The open-video check requests bytes 0–63 from Wikimedia only, omits credentials/referrer, rejects redirects, checks MIME and initial binary signature, and treats range support separately from decode success. A CORS/network failure does not prohibit manual playback. The button checks the first currently filtered Wikimedia rendition, not all renditions.
- Local synthetic VP8/VP9 media was decoded by Chromium with intercepted HTTPS responses. This is not a real Wikimedia network or Media3 acceptance test. `node tests/commons-media-browser.cjs` requires FFmpeg, Playwright and Chromium.
- Live test `node tools/check_commons_live.cjs 10378` returned `fetch failed` before playback. No live title or new physical-TV playback is claimed.
- Node 324/326 (two PGlite-dependent test files could not load), Python 46/46, Commons 23/23, Android policy runner passed, synthetic WebM browser check 6/6. Some targeted tests overlap the total.
- VersionCode 107005. Build locally with the trusted 107.2 STAGING APK via `BUILD_CANDIDATE.cmd`; no changes to Codex, GitHub or hosted Supabase in this pass. No APK produced here.
