# Provider Manager · Android STAGING 141017

In Online catalogues open “Поставщики · Stremio и Torznab”. No setup is
required for the built-in adapters. The separate Public Domain Movies
shortcut contacts the [Stremio public catalogue](https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json)
only after selection. An enabled source sees requests for the selected work.
Use only suppliers authorized to distribute the work in your jurisdiction.

## Device configuration

Paste the public HTTPS manifest.json or /api URL without credentials or
query, or select a JSON file such as
`{"url":"https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json"}`.
An image of a QR encoding just the URL can be imported where BarcodeDetector
and the file picker support it. Review and confirm the URL. No automatic
connection from a file. No camera permission. Use Update to recheck the
manifest or caps without replacing the APK.

Up to four extensions per device profile. Endpoints and capabilities remain
local. Only the public preset priority (0/1) travels in the existing user
state. It cannot authorize connection on another device. API keys are held
in memory only, cleared on logout and not in URLs, files or cloud payloads.
A locked provider requires re-entry after restart. Never paste secrets into
URL paths. Private servers need trusted HTTPS, CORS for the client and,
for header authentication, permission to send X-Api-Key. Jackett installations
requiring apikey in the URL should use the existing optional server-side
integrations/torznab/bridge.py or Prowlarr. Do not expose administration UIs.

## Compatibility limits

* Declarative [Stremio streams](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/stream.md)
  only. No plugin scripts, redirects, proxy headers or arbitrary trackers.
  Movie catalog first page, up to 60 matched cards. Exact IMDb via local
  index, TVmaze show mapping or target IMDb. Series require the standard
  IMDb:season:episode identifier. If advertised, meta must agree.
  Outside the public preset each stream requires an explicit recognized
  open license. Trust the distributor, a license label is not legal proof.
  Same-origin MP4, WebM and HLS URLs only. TorrServer confirms files
  independently of untrusted Stremio fileIdx. No automatic fileIdx conversion.
* Torznab caps, movie and tvsearch. Generic title matches only enrich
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
