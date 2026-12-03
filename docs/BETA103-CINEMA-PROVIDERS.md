# Beta 103 Cinema Providers

## Baseline and implementation

Beta 103 builds on `994d91f26e9744102875f6a6a8e3e28d71092765` in the
independent `codex/beta103-cinema-providers` worktree. The Beta 102 APK and
staging ZIP were verified against the handoff SHA-256 values.

- **Free cinema.** Five licensed Blender Foundation films are exposed through
  the existing shelf and playback target pipeline. The three older Google
  sample URLs returned HTTP 403. The smaller Wikimedia variants for Big Buck
  Bunny, Sintel and Tears of Steel returned genuinely ranged WebM responses.
  Spring and Cosmos Laundromat also returned ranged WebM. Available version
  rows show actual format, reported quality and attribution.
- **Source choice.** TV shows title and available metadata alongside the existing
  Source Engine. The combined mode retains a known exact TorrServer result
  and runs the other configured lookups. Each online catalogue reports its
  own loading, results, empty, partial or failed state. Search quality,
  language or title within returned variants without sending another request.
  The published provider contract continues to use exact TMDB identity and
  exact season and episode. Other matches require a trusted mapping.
- **Discovery.** Genre and optional movie duration use the existing
  `catalog/theme` allowlist. The catalogue restores these filters and its
  previous results after detail. The flow needs a deployment supporting the
  existing operation.
- **Artwork.** The worker caches successful JPEG, PNG and WebP responses only
  after MIME, size and image-signature checks. Cache namespace v2 has a
  seven-day read TTL and a limit of 48 entries of at most 1 MiB. Android's
  bounded memory cache keeps its own TTL. The native diagnostic also gives
  Android release, WebView version, MIME and elapsed time where available.
- **Player.** Media3 video information includes provided bitmap dimensions,
  codecs, bitrate and audio channel count. Existing track, checkpoint and
  controller visibility behaviour continues to use the current stack.

Lampa influenced the division between media context, a version list and a
separate file selection workflow. Kodi and Stremio use explicit integration
contracts. Jellyfin identifies films and episodes separately from media
delivery. Watchlist retains its existing restricted declarative catalogue
protocol. The release includes no third-party executable plugins, and no
Lampa code was imported.

## Network and media evidence

Big Buck Bunny and Spring played real public video in isolated desktop
Chromium, with decoded dimensions and advancing position. The other three
films have HTTP Range evidence. Volume, resolution and device compatibility
depend on the actual track and browser.

An isolated MatriX.152 run used a locally generated H.264/AAC MP4, a local
tracker and a separate loopback address for the seeder. Registration and
file metadata passed. The tracker received one announce, while the seeder
received zero handshakes and blocks. The Range request timed out. This is a
blocked video data path before Media3. The cause of the missing handshake
and the state of MatriX.142 on the Xiaomi remain unverified.

The staged artwork endpoint reports HTTP 404. The staging relay source is
present and existing tests cover auth, CORS, exact allowed paths, bounded
response size, MIME, redirect prohibition and image signature. The reserved
smoke target is only the test Supabase project. Verify a signed synthetic
account and unauthorized access before publishing the web build. The current
production project, schemas and signing credentials are unaffected.

## Acceptance matrix

| Scenario | Status | Evidence |
| --- | --- | --- |
| A. Real posters in Android WebView | PARTIAL | Probe and diagnostics are in the APK. Desktop Chrome and relay fixtures decode real image bytes. Xiaomi verification remains. |
| B. Direct artwork failure to decoded fallback | PASS locally | Browser relay test covers real decoded bytes and cleanup after sign-out. Hosted relay remains blocked by HTTP 404. |
| C. Home to popular shelf to detail and Back | PASS | Real keyboard events at 960×540, 1280×720 and 1920×1080 with fixture catalogue data. |
| D. Discovery filters, paging and focus | PASS | Browser checks for genre + duration and progressive pages and Back. |
| E. Person or franchise to a related work | BLOCKED | No new person/franchise operation this release. |
| F. Calendar to a particular episode | PARTIAL | Existing calendar, episode and retry coverage. No new physical combined test. |
| G. Provider failure to remaining version and playback | PARTIAL | Chromium browser test uses fixture providers and the existing player flow. Real public video was checked separately. |
| H. Genuine TorrServer bytes through Media3 | FAIL in local fixture | No peer blocks, Range timeout. |
| I. Real Jellyfin or Companion into Media3 | PARTIAL | Bridge and existing source lifecycle tests. Real end-to-end playback pending. |
| J. In-place APK update and retained data | See build acceptance report | Keep the current staging signer and verify the installed package before transfer. |
| K. Embedded updater invokes system installer | PARTIAL | Existing updater verification tests, physical installation pending. |
| L. Hosted staging auth, RPC and account isolation | BLOCKED | Browser and isolated database checks are separate. Hosted gate requires deployed relay and dedicated synthetic accounts. |

## Physical acceptance

1. On Xiaomi install the verified APK over Beta 100. Confirm D-pad from
   Home to a free film, through the version picker and back to the same
   action after playback.
2. Run the poster diagnostic. Record Android and WebView version and each
   direct and relay result after the staging relay is available.
3. Use a known, permitted file with a working seed for the TorrServer test.
   Confirm first frame and a seek, then close and resume. If the range stalls,
   record peer count, buffered bytes and API status before retrying.

For rollback instructions use the existing [Beta 102 acceptance notes](BETA102-FULL-CINEMA.md).
