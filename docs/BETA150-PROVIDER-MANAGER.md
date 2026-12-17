# Provider Manager · Android STAGING 141020

In Online catalogues open “Поставщики · Stremio и Torznab”. No setup is
required for the built-in adapters. The separate Public Domain Movies
shortcut contacts the [Stremio public catalogue](https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json)
only after selection. An enabled source sees requests for the selected work.
Use only suppliers authorized to distribute the work in your jurisdiction.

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
lost. Use HTTPS with CORS and X-Api-Key support. For Jackett installations
requiring apikey in a URL use the optional bridge.py or Prowlarr.
Do not expose administration UIs.

## Compatibility limits

* Declarative [Stremio streams](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/stream.md)
  only. No plugin scripts, redirects, proxy headers or arbitrary trackers.
  Catalog search and skip pagination, 40 local matches per page.
  Exact IMDb via local index, target, TMDB external IDs with a local token
  or a unique Wikidata P4947/P4983 and P345 match. Series search uses
  indexed show names and exact [TVmaze](https://www.tvmaze.com/api)
  cross-IDs (CC BY-SA, series-imdb.json). No title-only matches. Series require the standard
  IMDb:season:episode identifier. If advertised, meta must agree.
  Outside the public preset each stream requires an explicit recognized
  open license. Trust the distributor, a license label is not legal proof.
  Same-origin MP4, WebM and HLS URLs only. TorrServer confirms files
  independently of untrusted Stremio fileIdx. No automatic fileIdx conversion.
* Torznab caps, movie and tvsearch, IMDb-capable feeds, up to three pages. Generic title matches only enrich
  peer counts for an independently authorized hash. New releases require
  matching TMDB, media type, episode coordinates and license attributes.
  Priority cannot bypass compatibility or recovery safeguards.

## Reproducing live checks

Separate local [Jackett](https://github.com/Jackett/Jackett) v0.25.176
on loopback 9117 with the Internet Archive definition and
[Prowlarr](https://github.com/Prowlarr/Prowlarr) 3.1.0.5799 on loopback
19796 with indexer 1 pointing only at that Jackett feed. Run
`node tools/provider_live_check.cjs` with process-only WATCHLIST_TEST_JACKETT_KEY,
WATCHLIST_TEST_PROWLARR_KEY and WATCHLIST_TEST_BROWSER (Chromium executable).
This tests real XML through the APK parser in an isolated browser. It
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
