# Beta 101 TV Cinema

## Recovery baseline

The Beta 100 source snapshot is the uncommitted cumulative overlay in the
local `chatgpt/beta100-cinema` worktree on PR #49's head
`1b2e115a9c8414a464121895e90d8ab065a3a0f1`. Its canonical shell SHA-256 is
`45114d628311097f1b91ad32e7c0cf34423bad10664aa3e933eb02c8aa3680cf`.
The verified build that was installed on the Xiaomi TV has APK SHA-256
`0150154278f003961cef1c36bbc37c9168705fea7e2b96037ed5ad8455bff20e`.
The cumulative overlay was copied to an independent task worktree. Original
worktrees, including the historical worktrees and the OpenCode conflict states,
are retained.

The Harness worktree contributed no unique product changes. The useful tooling
from OpenCode's old port is already in PR #49's history. The standalone Beta 81
worker remains separate. Its two Creative Commons films, exact lookup, expiry
deduplication and partial-result handling are already represented in the app.
The standalone worker passed its 23 fixture tests. No worker was published.

## Television layout

Focus on Home follows the rendered shelf order. Down from the hero chooses an
actual content card. Within Continue Watching the remote moves through poster,
title, quick resume when present, and reset. The other directions still use the
carousel and rail. Search uses a poster grid and retains the actual TMDB detail
and add actions. Empty library shelves are suppressed on TV. The Home shortcuts
reuse the existing TMDB popular-film and series catalogue and the guest-accessible
open-film picker. Shelf preferences and storage remain compatible.

For reference, the design uses dedicated remote interaction and compact catalogue
cards. [Jellyfin Android TV](https://github.com/jellyfin/jellyfin-androidtv) and
[Lampa](https://github.com/yumata/lampa) were reviewed as references.

## Artwork and deployment

The direct route is checked only for visible images and uses a bounded in-memory
probe cache. The staging relay requires an active account. The UI only applies
an image after it decodes and drops cached object URLs on sign-out or owner
change. Diagnostics report categories and HTTP status without printing image
addresses or credentials. Chromium fixtures exercise the loading and decoding
of actual image bytes and account cleanup.

The public staging root reported `beta80-staging-unified-1`. The staging
`tmdb-artwork` preflight returned HTTP 404 and the staging function list
contained only `tmdb` v3. A public TMDB poster returned HTTP 200 on the PC.
This establishes the missing staging relay and leaves the TV's direct CDN
failure to be diagnosed on the device. It does not establish a TV network cause.

A staging deployment, if approved, uses only the existing exact-path handler
in `supabase/functions/tmdb-artwork`, with gateway JWT verification and the
handler's session validation enabled. Verify that OPTIONS succeeds, no JWT is
rejected, a signed-in test account can decode a served TMDB poster, and a
foreign path remains rejected. Keep production credentials and projects out of
that procedure.

## Matching artifacts

The app markers are `beta101-tv-cinema-1` and `beta101-staging-tv-1`.
The staging Android version is `101.0-native-staging.1`, version code 101001.
Both local artifacts are built from the same working-tree HTML and stamp
the source SHA-256. The recorded Git ref is the common base of the uncommitted
overlay. The APK embeds the staged shell and uses the existing Android Media3
and player/progress lifecycle. No staging publish is needed to install it.

## Verification

- 275 Node tests, 13 Python tests and 200 Chromium checks passed. The native
  layout suite passed 97 checks, plus Java media and artwork policy, update
  tests and launcher checks. JavaScript and Python syntax and Git whitespace
  checks passed.
- A separate offline Android emulator installed Beta 100 and upgraded in place
  to Beta 101. The package and signing certificate matched, the app started
  with the Beta 101 label, and a synthetic app-private file survived. This
  test does not stand in for physical D-pad or playback acceptance.
- A local Chromium loopback test served the actual staged artifacts in
  succession. After the new worker settled, only its shell cache remained. An
  offline reload showed Beta 101 with the synthetic library state and TMDB key intact.
- APK SHA-256: `8a49b6e79bcacb0c7e6bb1f2ca2c8e0025b3ace25d43e8d16e4302556ed45edf`.
- Staging ZIP SHA-256: `a4da163b5010370ee637f838075787968561af4c2040aeb0d2ff72c23654ee4e`.
- Canonical shell SHA-256 shared by both artifacts:
  `a9afc8e166a5eba68f0d202a0ae571883fb6133491174ce047d34e1954f10978`.

## Files changed from Beta 100

- App shell and worker: `index.html`, `sw.js`.
- Android TV and packaging: `android/app/build.gradle`, `android/app/src/main/assets/beta27-tv.js`,
  `android/app/src/main/assets/beta28-tv-layout.js`, `android/app/src/main/java/io/github/aganunu/watchlistnative/MainActivity.java`,
  `android/build_native.py`, `android/native_bundle.py`, `tools/build_staging.cjs`.
- Tests: `tests/browser-regression.cjs`, `tests/static-regression.test.cjs`, `android/tests/test_native_bundle.py`.
- Documentation: this file and `docs/MANUAL-ACCEPTANCE.md`.
