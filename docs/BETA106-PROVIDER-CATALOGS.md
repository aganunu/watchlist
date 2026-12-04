# Beta 106 Provider Catalogues and TV

Beta 106 is a cumulative staging candidate based on Beta 105 `c8cc1ce`. It keeps the existing Media3, playback journal, backup, account sync and TorrServer contracts. The Xiaomi Beta 105 acceptance confirmed a signed APK update, preserved progress, source selection with the remote and real playback of Spring at 2048×858 with a reported 22-second buffer. That device also reported missing artwork, empty metadata cache and a Wikimedia rate limit. Physical results belong to Beta 105.

## Provider contract

The Sources centre accepts a device-local version-1 JSON declaration. A provider has `id`, `name`, `kind` (`snapshot` or `lookup`), `url` and an enable/disable control. A snapshot is one bounded HTTPS JSON document (`{version:1,items:[…]}`). Each item declares its TMDB film ID or its TMDB series ID with both positive season and episode numbers, along with playable versions. Catalog browsing can filter metadata but never uses a name to select a playback identity. The legacy lookup sends the existing exact media identity only. Snapshot requests use GET and send no target, cookies, account or history. Response size, entries and variants are capped, and redirects are refused. Provider URLs, signed media, artwork sprites and catalog contents are excluded from cloud and backup. Explicit Retry can fetch a fresh response and keeps the existing playback target and checkpoint.

Optional `seekPreview` is a small, same-origin HTTPS PNG sprite atlas. The browser validates the actual PNG dimensions against the declared grid and releases its temporary URL on exit. The ordinary seek bar works without the atlas. Media3 still displays the current and target times.

## TV controls and artwork

Use the rail to enter Home or open another section. Down from the Home action reaches the first available shelf. Detail puts focus on Watch or Continue, with the remaining actions under a disclosure. Continue Watching uses compact posters and a context menu for reset and quick resume. Open films remain accessible through discovery and may be opted back into TV Home. The full-screen source chooser has separate tabs, a compact filter disclosure and the existing connections centre. Down reaches the first available version; Up reaches filters or the selected tab. Back restores the source Detail and then the original poster. Media3 uses the same seek interval in both directions. Center reveals the controls and pauses if they were hidden.

The profile offers a poster probe with separate direct and relay results. Diagnostics identify the native shell as Android APK. The hosted staging shell served `beta80-staging-unified-1` during the check. The unauthenticated GET to staging `tmdb-artwork` returned HTTP 404. The authenticated POST in the physical WebView remains a separate gate. TMDB metadata credentials remain device-local, and the staging artwork relay needs an authenticated staging session. Use the same staging account on phone or PC to verify access before diagnosing TV. No token is copied to the TV by sync.

## Acceptance

| Gate | Evidence | Remaining |
|---|---|---|
| A. Automatic source search | The browser selects a declared episode, passes it through the version picker and sends it to the native bridge fixture. | A real signed remote provider through Media3 on TV. |
| B. Declarative provider | Real loopback HTTPS snapshot, HTTP video bytes and Chromium decode. Mocked browser import, disabled provider and stale response paths. | Hardware playback with a trusted LAN or remote certificate. |
| C. Open cinema | Eight built-in titles. The new CC0 Nosferatu copy returned HTTP 206 and Chromium rendered a frame. | Availability varies by CDN and native codec support. |
| D. TorrServer | Synthetic MatriX.152 playback and native controller on the emulator. | Repeat alongside a physical Xiaomi update. |
| E. Adjacent episode | Two native first frames on the same torrent, followed by completion and explicit selection of S01E02. | Physical confirmation. |
| F. Partial provider failure | Independent mock catalogs and partial results, with the successful provider still selectable. | Fault injection against a controlled remote provider. |
| G. Jellyfin | Jellyfin 12.4, non-admin account, exact film and S01E01, two AAC languages and mov_text metadata. Real trusted HTTPS bridge delivered byte-identical HTTP 206 ranges. | Play the HTTPS stream in Media3 and switch audio/subtitles on TV. |
| H. Companion | Real HTTPS with scoped test CA, expired link rejected, renewed link served the correct bytes. Browser verifies native Retry and the saved checkpoint with a fixture. | Actual Media3 retry with the HTTPS Companion. |
| I. Seek previews | Chromium decodes the atlas and checks cue timing and Blob cleanup. | Physical Vidstack presentation and native Media3 thumbnails. |
| J. TV navigation | Real Chromium key presses at 960×540, 961×541, 1280×720 and 1920×1080, with focus return from source and Player. Media3 Center, ±5s and Back verified separately on an Android emulator. | Xiaomi end-to-end including poster diagnosis and all nested panels. |
| K. APK update | APK retains the staging package and signer. Validate the installed update with a synthetic sentinel on the emulator. | Physical upgrade from Beta 105. |
| L. Staging | Bundled local candidate verified; hosted staging left intact. | Hosted staging auth, relay and updater with an isolated account. |

## Next task

First verify authenticated artwork relay status on the isolated staging backend, then retest the two trusted HTTPS paths in Media3 on the TV. Keep fallback diagnostics per device. After that, extend the native seek preview surface only for explicitly provided preview metadata, with the normal timeline as the no-preview path. Retain the previous signed APK and keep production, the active hosted staging build and user data outside these checks.
