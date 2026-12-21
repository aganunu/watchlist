# Provider Manager · Android STAGING 141033

In Online catalogues open “Поставщики · Stremio и Torznab”. No setup is
required for the built-in adapters. The separate Public Domain Movies
shortcut contacts the [Stremio public catalogue](https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json)
only after selection. An enabled source sees requests for the selected work.
Use only suppliers authorized to distribute the work in your jurisdiction.

## Finding releases with the TV remote

Open a film or episode, select «Смотреть» → «Торренты» → «Парсеры».
Choose JacRed (Jackett JSON, title and year) or Torrentio (Stremio, IMDb
and season/episode). Each connection is optional, local to this profile
and removable. The two presets require neither a PC nor API credentials.
The check contacts the provider directly. The JacRed probe uses the
search box or Night of the Living Dead. After connecting, return to the
same title. Open the quality/audio/size controls to narrow the list.
An enabled provider sees the requested work and device IP. No background
activation on other devices and no transfer of these two presets via sync.

Watchlist combines matching hashes, prefers verified entries and exposes
up to 40 releases per page. A seed count in a search response is an
estimate. Review the release, approve P2P and confirm the video shown
from TorrServer's actual file list. A pack can contain multiple seasons.
Opening a provider or a search result never adds a torrent by itself.
Other peers can see the client's IP during P2P. Use only works you may
share. If the built-in engine cannot retrieve metadata, Auto can retry
the same release on an already configured loopback server after explicit
confirmation. This is also available after reopening a pending release.

## Optional global title lookup

Open «Парсеры» and enable «Включить резервный поиск Cinemeta». Watchlist
checks the [manifest](https://v3-cinemeta.strem.io/manifest.json) first.
When TMDB is unavailable or finds no work, the app checks the local index.
Without an exact match it can look up an IMDb ID or query both Cinemeta
catalogues. It merges cards by type and TMDB ID. The optional connection
sees the query. It can be disabled in this profile. Library searches stay
local. This switch is separate from importing a catalogue for inspection.

At most three details per type are fetched per query. The eight-second
budget includes queueing. The 24-card lookup cache is in memory. A usable
card needs a consistent IMDb identity and a numeric TMDB ID. TV entries
require an exact IMDb:season:episode video identifier. Existing sources,
file checks, consent and playback apply. A card may require another
lookup after restart if TMDB is unavailable. The TV search field now
takes focus on opening without stealing it back from a poster.

## Device configuration

Paste the public HTTPS manifest.json or /api URL without credentials or
query, or select a JSON file such as
`{"url":"https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json"}`.
An image of a QR encoding just the URL can be imported with an image picker and offline jsQR. Review and confirm the URL. No automatic
connection from a file. No camera permission. Use Update to recheck the
manifest or caps without replacing the APK.

The per-profile configuration budget is 64 KiB with at most 32 entries
and three extension lookups in flight. Optional profile transfer stores
two public preset selections and priorities only. The receiver reviews
and connects each explicitly. Private URLs never travel in this payload.
Torznab keys are encrypted with Android Keystore AES-GCM with owner and
endpoint bound as authenticated data. Re-enter the key if device keys are
lost. XML and Stremio require HTTPS with CORS. For the native JSON
search clients select the protocol and enter the base HTTPS URL or import
`{"parser":"jackett","url":"https://example.org"}`. Jackett appends the
credential only in the native GET. Prowlarr uses X-Api-Key. Keep access
logs private. The bridge refuses redirects, caps the response at 1.5 MiB
and accepts only fixed search paths. For existing services on the same
device, HTTP is limited to 127.0.0.1 with ports 9117 for Jackett, 9696
for Prowlarr and 8090 for the two TorrServer searches. These require
the corresponding feature to be active on that server. Watchlist never
switches it on. Do not expose administration UIs.

## Compatibility limits

* Declarative [Stremio streams](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/stream.md)
  only. No plugin scripts, redirects, proxy headers or arbitrary trackers.
  Catalog search and skip pagination, 40 local matches per page.
  Exact IMDb via local index, target, TMDB external IDs with a local token
  or a unique Wikidata P4947/P4983 and P345 match. Series search uses
  indexed show names and exact [TVmaze](https://www.tvmaze.com/api)
  cross-IDs (CC BY-SA, series-imdb.json). No title-only matches. Series require the standard
  IMDb:season:episode identifier. If advertised, meta must agree.
  Outside Public Domain Movies the default requires a recognized license.
  User-selected manual results allow additional torrent hashes without
  trusting a provider's URLs. A license label is not legal proof.
  Same-origin MP4, WebM and HLS URLs only. TorrServer confirms files
  independently of untrusted Stremio fileIdx. No automatic fileIdx conversion.
* Torznab caps, movie and tvsearch, IMDb-capable feeds, up to three pages.
  Signed feeds and default XML use generic results only as peer hints.
  New verified releases require matching TMDB, type, episode and rights.
* JSON search follows the [Jackett protocol used by Lampa](https://github.com/jacred-fdb/jacred/blob/main/docs/api-reference/jackett.mdx),
  Prowlarr, and the two MatriX search routes. User-enabled manual results
  can match by title. Validate identifiers, year and explicit season or
  episode markers when supplied. Manual rows never gain managed provider
  status, automatic file verification, automatic playback, or a trusted
  mirror. No arbitrary tracker, download URL or executable provider code
  is imported. Stremio results use the existing 1 MiB response limit,
  inspect at most 1,000 streams and retain up to 500 per provider.

## Reproducing live checks

Separate local [Jackett](https://github.com/Jackett/Jackett) v0.25.176
on loopback 9117 with the Internet Archive definition and
[Prowlarr](https://github.com/Prowlarr/Prowlarr) 3.1.0.5799 on loopback
19796 with indexer 1 pointing only at that Jackett feed. Run
`node tools/provider_live_check.cjs` with process-only WATCHLIST_TEST_JACKETT_KEY,
WATCHLIST_TEST_PROWLARR_KEY and WATCHLIST_TEST_BROWSER (Chromium executable).
This tests real XML and JSON through the APK parsers in an isolated browser. It
does not establish Android connectivity to those local services.

2026-12-15 · Both returned 20 matching hashes for Night of the Living Dead,
zero authorized by title alone. Fresh browser context exercised import,
reload, stream filtering, catalog, cloud exclusion and disable. Xiaomi
upgrade 141016 → 141017 preserved installation time and signature. Public
Domain Movies yielded 31 exact matches on page one. Night of the Living
Dead and House on Haunted Hill returned 1080p hashes but did not confirm
files during the waiting window. The former resumed via the separately
selected Internet Archive mirror, HTTP 206 and Media3 first frame at
362396 ms. Not a successful P2P playback. Next verify actual metadata
availability, provider-specific series and QR image import on hardware.

## Xiaomi · 2026-12-17

The 141018 device upgrade succeeded but the foreground check timed out
under the TV screensaver. The automatic 141019 upgrade check passed.
WebView accepted JSON and decoded a generated QR PNG via file-input events.
System document picker interaction was not exercised. A synthetic credential
round-tripped through the Android Keystore bridge and failed under another
owner. Cinemeta search resolved The Beverly Hillbillies. S01E02 timed out
on P2P, then optional HTTPS fallback opened the resume prompt and Media3
rendered at 25085 ms. This was HTTPS only.

Public Domain Movies matched The Last Man on Earth (1964), 1080p.
The embedded MatriX.152 engine with OpenTrackr stayed at zero files
before the metadata deadline. External loopback MatriX.142 (the host APK
advertises 141.FOSS) reported two files and a seeder for the same hash.
The external engine was separately primed with an unsaved add request.
After switching to local mode, Watchlist selected the exact 1322969681-byte
MP4, Media3 logged source=torrserver and first-frame, and Back showed a
24-second checkpoint. Profile mode was restored to Auto. This establishes
external playback, not embedded success for this swarm.

External settings reported 200 MiB cache, 50% preload and retrackers mode 1.
The embedded build uses 32/64 MiB cache, no uploads or UPnP, loopback peer
binding and retrackers mode 0. Both allow 25 connections. Cache size alone
cannot explain missing metadata. The experiment did not isolate DHT, peer
binding or tracker differences. Do not expose the control port or turn on
automatic port forwarding to debug a missing swarm.

141020 adds a retry in Auto when the user already has a loopback profile.
It revalidates the profile and exact work/hash, checks existing files, and
asks permission before submitting the same release on that server. A new
source search still starts with the embedded engine. No extra service
is required for startup or to use built-in sources.

Physical 141020 retry on Xiaomi stayed in Auto. The embedded engine timed
out on the same Public Domain Movies release. The local retry control was
visible, confirmed via D-pad, and MatriX.142 reported three seeds. Focus
was explicitly set on the suggested MP4 during automation. Resume from
24367 ms returned HTTP 206 at byte 6272746 and first-frame at 24367 ms
about 29 seconds after launch. Back updated the card to 0:38. This test
used a previously exercised swarm. Cold-start performance is unverified.
The isolated browser profile passed the manifest, paging, identity and
rights checks. No clean physical reinstall or live multi-account sync was
performed. Local test totals were 376 Node, 69 Python and 245 browser
checks plus the separate 18 Worker checks.

## Android TV and parser coverage · 2026-12-19 to 20

On Xiaomi, STAGING upgrades through 141026 preserved the signing certificate
and installation time. The profile retained JacRed, Torrentio and Cinemeta.
The Cinemeta card for The Wizard of Oz (1939) returned 218 Torrentio and
18 JacRed candidates. Naruto returned five seasons with 220 episodes.
Selecting S02E03 returned 75 and 8 candidates respectively. These are
provider counts before deduplication. Neither title was played.

On 141024, Search → Night of the Living Dead (1968) → Continue →
Torrents showed 140 Torrentio and 12 JacRed results. The selected 720p
torrent stalled before receiving metadata on embedded MatriX.152.
Explicit local retry used the same hash in the already configured
MatriX.142 on this TV. Its MP4 was selected with the remote. Media3
logged source=torrserver, HTTP 206 at offset 62800318 and first frame
at 399713 ms after 29 s. Back updated Continue to 6:50. This was a
previously exercised torrent. No HTTPS movie mirror was involved.

The Beverly Hillbillies S01E02 returned eight results. A 276-file pack
offered the correct MP4, but the stream timed out before first frame.
A second pack had 287 files. The earlier app incorrectly hid all AVI
files and reported that metadata was still pending. Android now passes
AVI from the real file list to [Media3](https://developer.android.com/reference/androidx/media3/extractor/avi/AviExtractor)
for format detection. Codec and seek support depend on the device and
file. Web playback still excludes AVI. Watchlist recognizes both 1x02
and S01E02, excluding ranges, previews and ambiguous matches. Automatic
continuation requires the same prefix and numbering style in the approved pack.

### Switching after a failed episode

On 141026, the TV selected the correct file (index 2, 1x02) and opened
it at 80,207 ms. MatriX.142 returned HTTP 206 and both tracks. The
MPEG-4 Part 2 video (560×416) failed before first frame with Media3
error 4003. Both the MStar hardware decoder and a separate software
decoder experiment failed. The latter also failed at zero.

141028 restores normal Media3 decoder selection. On a failed or stalled
torrent, «Другая раздача» opens the chooser for the same work. It puts
the last failed hash at the end and excludes it from quick play. The
selection stays manual. The failure indicator lives only in the current
playback attempt. Tests cover S01E02 with an 80,207 ms checkpoint and
a late callback from the old source.

On Xiaomi 141028 the AVI stalled. Its position survived the return to
the chooser. All live providers except one empty catalogue initially
failed. Refresh restored nine choices including the last failed pack at
the end. The third pack contained s01e02 - Getting Settled.mp4. After
embedded metadata retrieval stalled, the user-visible retry on MatriX.142
on the same TV found the file. Media3 reported source=torrserver, HTTP
206 at 15,675,330 bytes, first frame at 80,207 ms after 29 seconds, then
STATE_READY. Back persisted 110,225 ms after another 30 seconds of play.
No HTTPS fallback. This run used the second engine, not embedded .152.

On 141029 a stalled TV stream moves focus to the recovery actions once
when controls are hidden. Up can return there. While a button has focus,
OK and arrows belong to the buttons. On an explicit switch of release,
the chooser can reuse manual hash suggestions from the previous ten
minutes while that provider is pending or unavailable. They are marked
«Из предыдущего поиска» without an old seed estimate. This is in-memory
only, scoped to the same account, provider configuration and exact work.
A fresh empty reply removes them. No automatic download or file selection.

On Xiaomi 141029 the update preserved the original installation time.
The first foreground check raced app startup. A second launch passed
and the installed APK digest matched the local build. Continue displayed
1:50 for S01E02. During the AVI stall the TV selected «Другая раздача»
without a simulated tap. D-pad OK returned to nine choices for S01E02,
with the failed release last. Selecting the MP4 from the other pack via
the local engine opened Media3 at 110,286 ms.
HTTP 206 at 19,014,292 bytes and both tracks were followed by a first
frame after 50 seconds, then STATE_READY. Back returned to Watchlist and
wrote 115,929 ms. The test used a previously opened swarm. This is not
a measurement of cold-start time. The remote activated the focused action.
Automation also assisted with locating specific WebView test cards.

Local 141029 checks passed (382 Node, 69 Python, 247 browser).
The Android checks and offline APK build passed separately.

### TV playback · 141030

In Auto the picker can offer «Смотреть с ТВ» directly for a release
already present in the configured TV loopback engine. Its file must match
the requested episode or be unambiguous. The normal embedded option
remains available. Watchlist rechecks the entry at launch. The Android
player receives the stream without a second full prebuffer or a requirement
for GStreamer on local MKV. Browser playback retains the original checks.

After successful native torrent playback, select the same Continue card
and confirm the position with OK. One read of the existing engine list
checks the original release, file number, name and size. No repeat search,
magnet submission or change of profile. Local choice memory uses the
existing bounded, expiring digest store, scoped to owner, target and
engine. «Забыть этот источник» removes only this choice. An absent or
changed entry requires a fresh choice. The shortcut is local to one TV
and needs a previous successful playback on this version.

On Xiaomi on 2026-12-20 the signed 141029 → 141030 upgrade preserved the
original installation date. Reading the installed APK over Wi-Fi timed out.
Its on-device digest matched the local 141029 artifact, both APK signers
matched and the installed 141030 digest matched the build. The foreground
check raced cold startup, then passed on a second launch.

The Beverly Hillbillies S01E02 had nine candidates. We selected the exact
MP4 on the TV's existing MatriX.142 using the local action. The embedded
.152 engine had previously returned no files for this hash during a 49 s
observation. Both plays used .142 and Media3, without HTTPS. The first
frame took 175 s at 115,982 ms. Back recorded 120,123 ms. The same card
opened with «Продолжить с 2:00» focused. D-pad OK reopened the exact file
at 120,123 ms without the provider chooser. The second first frame took
74 s and Back recorded 124,747 ms. Both reached READY and buffered again
after about four seconds. A sample during the first start showed two
peers at 49–66 kB/s, below the file's average rate of 168 kB/s. The
player fetched a 1,305,342-byte MP4 index at the end on both launches.
These are observations of one swarm, not an estimate for all titles.
Local checks passed (382 Node, 69 Python, 250 browser) plus Android.

### Xiaomi · 141031

On Android a verified torrent MP4 can reuse a complete trailing `moov`
box of at most 2 MiB after a HTTP 206 response and a rendered frame.
The player checks the total size using a fresh response. The engine,
owner, target, file URL digest (including hash and file number) and exact
offset must match. A soft reference permits early eviction. Lookups
expire after five minutes. Errors invalidate the entry. This memory
does not store a video body on disk or change HTTPS or HLS playback.

If only one suitable file is already on the TV, the top action displays
its name and uses the same checked selection as the release list.
A failed hash is excluded from that shortcut. Playback requires OK.

On the TV the first attempt to reopen The Beverly Hillbillies S01E02
stalled at 124,747 ms. After a timeout the extractor requested offset
4,293,002,134 in a file of 258,111,777 bytes, then two other impossible
offsets. The failed attempt did not overwrite the checkpoint. Separately
the top action showed the matching Night of the Living Dead (1968) file
on MatriX.142. D-pad OK and resume opened the MP4 at 422,589 ms. Media3
confirmed HTTP 206 at offset 64,702,925, both tracks, first frame at
54 s and READY. Back saved 7:09. This file required no trailing index.

### Xiaomi · 141032

For an identified torrent MP4 seek within a previously measured file,
one timeout waiting for the HTTP response retries the same byte offset.
Read timeouts for these requests are 45 seconds. A second header timeout,
invalid range or HTTP 416 stops extractor retries. Offsets beyond the
verified end are rejected before making a request. Verified EOF handling
and HTTP 429 backoff remain in place.

An isolated Java transport exercise used ScopedMediaDataSource with a
simulated connection. After a timeout the same offset 256,806,435
returned HTTP 206. Two timeouts stopped the seek. A past-end request
made no connection. On the second open of a simulated complete MP4
index the bytes matched without another request. The Android suite also
covers the policy and index independently.

On Xiaomi on 2026-12-21 the installed digest matched the signed APK and
the first-install timestamp was unchanged. For The Beverly Hillbillies
S01E02 the first play resumed at 124,747 ms on local MatriX.142. Media3
read the index at byte 256,806,435, decoded in 77.3 s and reached READY.
The next launch started at 132,176 ms. The log confirmed an index hit,
no second index transfer, HTTP 206 at byte 21,039,796 and first frame
after 2.68 s. Playback buffered again about 4.6 s later. Both tests used
a known swarm. Peer speed and server cache can affect these timings.
The previous timeout did not recur on the TV. Only the controlled
transport test forced it.

After a provider refresh the same episode was also available via a verified
Internet Archive HTTPS file. At 136,815 ms it rendered in 7.9 s, ran for
26 s without a buffering event, sought forward by five seconds and saved
173,012 ms. Its duration was 1,494 s versus 1,540 s for the torrent, so
the same time does not imply the exact same scene. Focus on the test
card and relevant source controls was assisted through the WebView.
Activation, seek and exit used the TV remote keys. Local 141032 checks
passed (382 Node, 69 Python, 250 browser) plus Android and all three CI jobs.

### Xiaomi · 141033

The TV continue prompt now also works for an exact, previously played
HTTPS file from a bundled direct provider. After successful native playback
the existing profile-scoped device memory records only two digests and a
timestamp. It stores neither a playable URL nor a torrent hash. No source
is added to cloud state or backup. A manual link, unverified parser
candidate or third-party endpoint cannot enter this shortcut.

Within two minutes the app can reuse the last successful selection in RAM.
After restart or expiry the OK action asks only the original adapter for
the same work. A unique matching file and hash are required. No result
offers «Повторить поиск» on the remote. A different file requires selection
again. «Выбрать другой источник» and «Забыть этот источник» stay available.
The torrent route still checks the exact file against the live local engine.

On 2026-12-21 the same-signer in-place update from 141032 preserved the
first-install time and the 173,012 ms position of The Beverly Hillbillies
S01E02. The installed APK matched SHA-256
`54b1656aff899ff6181aa3a1ec9286be3f1e1984d89ebcc75aea97c5d0ff5f7f`.
The TV source chooser offered the verified Internet Archive MP4. First
frame took 6.37 s. After Back, the focused Continue action opened the
same episode at 186,280 ms and rendered in 5.08 s. After normal exit
and relaunch, Android reused the process but rebuilt the WebView. The
in-memory selection was absent. The revalidated file returned HTTP 206
at byte 14,875,488, rendered at 195,307 ms in 5.42 s and reached READY.
Back preserved 220,132 ms. Times start at Media3 handoff, excluding
provider search and remote input. These three launches used HTTPS,
not P2P. The test used assisted focus for the card and first source,
then remote key events for confirmation and Back. The local suite passed
382 Node, 69 Python and 251 browser checks, plus Android policy checks.
The isolated browser test covers provider outage, Retry, changed media,
forgetting the source and omission from cloud and backup.

### Fixed 140-title sample

The sample is the original `integrations/torznab/coverage-panel.txt`.
It contains 90 films and 50 series. The only episode queried per series
was S01E01. Each work counts once if the app parsers returned at least
one candidate hash. Both passes used the same sample.

| Pass | Films | Series | Total |
| --- | ---: | ---: | ---: |
| Reviewed identifiers and bundled mappings | 85/90 | 39/50 | 124/140 |
| Above plus Cinemeta on the 16 misses | 88/90 | 47/50 | 135/140 |

This is a browser measurement of provider responses using the app
adapters. It does not measure playback, peers or a clean install.
Torrentio accounted for all 135 positive results. JacRed supplied
candidates for 27 of them. Many JacRed requests failed on the PC with
connection errors or timeouts. The TV uses a different native transport.
The unresolved sample entries were Jurassic Park, Snow White (1937),
Doctor Who, Naruto and Death Note. The panel lacks a unique ID or
unambiguous adaptation year for some titles. For example, the Naruto
reference is dated 1999 while the TV version starts in 2002. The separate
successful TV lookup above does not change this benchmark.

To reproduce with public metadata only, set `WATCHLIST_TEST_BROWSER` to a
Chromium executable and use the ordered metadata format produced by
`integrations/torznab/coverage_metadata.py`. Review the identity fields
(`ids` for TMDB, optional `imdb` array and `ambiguous` boolean). Keep
input and reports outside Git. Each command resumes its own output file.

```sh
node tools/provider_coverage.cjs ../review-meta.json ../pass1.json
node tools/provider_coverage.cjs ../review-meta.json ../pass2.json ../pass1.json
```

The live probe permits only the named read endpoints, pauses between
works and stops on HTTP 429. It does not connect to a swarm or collect
release links. Use new output paths for a fresh comparison.

### Separate on-device checks

On Xiaomi 141026, Russian title queries went through global search and
both connected parsers. The TMDB ID checked the selected card and was
not part of the search text. Counts are distinct release candidates for
each work. These checks complement the fixed panel without changing its score.

| Query | TMDB | Target | Candidates |
| --- | ---: | --- | ---: |
| Парк Юрского периода | 329 | Film | 488 |
| Белоснежка и семь гномов | 408 | Film | 193 |
| Доктор Кто | 121 | S01E01 | 80 |
| Наруто | 46260 | S01E01 | 151 |
| Тетрадь смерти | 13916 | S01E01 | 163 |

The TV metadata returned 1938 for Snow White. The fixed reference says
1937. The TV check used the same TMDB work (408), keeping the strict
year comparison for the original sample.
