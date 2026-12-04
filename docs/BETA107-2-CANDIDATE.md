# Watchlist Beta 107.2 — Cinema & Providers, isolated cumulative candidate

Base: `2689c0729329c2039e1415bec4c70dde0f88779c` from the supplied Git archive, branch `codex/beta106-provider-catalogs` at the time of export. The current local Codex branch may have advanced; this snapshot has not been merged with changes after that commit.

## Included

- Previous cumulative TorrServer metadata waiting, cancellation, exact file verification, Torznab gateway (up to six configured servers), provider diagnostics, gateway acceptance tests and declarative online provider packs (up to three online catalogs).
- Detail page configuration route, manual fresh search, independent partial-error reporting, stale-account cancellation and explicit offline/no-provider/no-episode states. Fresh lookup bypasses underlying static snapshot and exact torrent caches. Partial responses are not cached as healthy.
- Native TV card-centric layout and focus: compact shelves, one focus stop for poster/title, stable identity restoration after shelf redraw, predictable rail entry and up/down navigation, access to Continue Watching action menu and shelf All action, no sticky source tabs hiding the active result.
- Artwork fallback placeholder, stale-result guard and deferred retry after a network reconnect. Real staging relay deployment is not performed.
- Candidate staging markers `.2`, package ID unchanged, versionCode 107002 (Beta 107 installed baseline 107001). This is an isolated local test candidate, not an official release or a merge of newer Codex work.

## Validation in the container

- 301/303 Node checks (two SQL test files cannot load PGlite; test runner reports them as failures).
- 46/46 Python integration/local server tests.
- Android policy, updater, native bundle, TV JS patch and transfer-helper suite passed with Java 21; including 97 original TV layout checks and 76 new multi-shelf tests.
- 10 isolated detail-provider renderer checks and 7 isolated artwork renderer checks in Chromium. Synthetic endpoints only; no live catalog, Supabase or TV requests.
- 4 local snapshot builder extraction/guard checks.
- Real staging shell compilation and native bundle stamp plus five embedded asset hashes verified against a synthetic ZIP fixture (not an Android APK).
- Full browser regression cannot navigate to the test HTTP origin in this environment (Chromium `ERR_BLOCKED_BY_ADMINISTRATOR`). The installed Playwright runtime (1.57 beta bundled with Python) was used for isolated Chromium checks because the pinned npm dependency cannot be downloaded here. Full historical PWA upgrade tests also need original Git objects absent from the source ZIP.
- Android SDK 35, Gradle distribution and the user's matching local APK signer are unavailable in this container; Google download DNS failed. No APK assembled or signed in the container. Live Jackett/Prowlarr/Torznab configuration, real playback, Android hardware and hosted artwork acceptance remain pending.

## Local build (Windows, no publication)

Extract the cumulative ZIP into its own new folder, not into the Codex checkout. Run `BUILD_CANDIDATE.cmd`. It reads the prior trusted `C:\Users\gmtr2\Watchlist-Beta107-final\Watchlist-Beta107-STAGING.apk`, verifies its package/version/certificate and extracts its bounded public staging configuration and synthetic base. It creates a temporary local-only Git commit for actual source provenance, runs the existing staging native build, validates the candidate package/certificate/version/embedded marker and digest, and only then exposes the APK under `%USERPROFILE%\Watchlist-107.2-candidate-output` with `verification.json`. It does not publish, install, change the existing Codex checkout or export signing keys.

Requirements: existing JDK 17/21, Android SDK Platform 35 and Build Tools 35.0.0, Git, Node.js, Python 3.11+, Gradle 8.9 dependencies, and the same local debug signer as the trusted previous test APK. The old APK must correspond to the installed version. If signing differs, the build must stop; do not uninstall the existing application to force an update. If TV already runs a newer version, do not install this candidate. The original source SHA and snapshot commit are separately recorded in the verification report.

For integration, compare the actual current Codex HEAD with the base and review conflicts in a separate worktree. No main/production/staging publication was done by this candidate.
