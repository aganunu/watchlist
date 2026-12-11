# Watchlist Torznab gateway — development candidate

Base: user-supplied export of commit 2689c07 (`codex/beta106-provider-catalogs`). Includes the previous local TorrServer lifecycle changes. This is not a signed APK or production deployment.

## Flow

Watchlist's existing Torrent catalogue setting accepts a trusted HTTPS base URL ending in `/torznab/v1/catalog.json`. The app requests `/torznab/v1/movie/<tmdbId>.json` or `/torznab/v1/tv/<tmdbId>/<season>/<episode>.json` instead of downloading a full catalogue. The bridge translates the exact identity to a configured Torznab `movie` or `tvsearch` request. Ordinary static JSON catalogue URLs continue to work unchanged. The client's cache is scoped by account and endpoint/target, not shared across identities.

The bridge supports an explicitly configured Jackett/Prowlarr-compatible Torznab endpoint that advertises `tmdbid` searches. `--check` queries `t=caps` and reports supported search parameters. Some indexers only support text or IMDb searches; those are not supported by this candidate. No real Jackett/Prowlarr server or indexer was tested in this environment.

Two result paths are available:

1. An optional private manifest of verified authorized releases in the existing Watchlist `{version:1, entries:[...]}` catalogue format. Exact TMDB identity, hash, file ID, name and rights are provided by the catalogue operator. Search results are intersected with these verified hashes. No file ID is inferred from a search result.
2. Optional dynamic discovery (`WATCHLIST_TORZNAB_OPEN_DISCOVERY=1`), only for an operator-selected catalogue with authorized releases. Each result must explicitly supply the `infohash`, `tmdbid`, `mediatype` (`movie` or `tv`), recognized `license` attribute (CC BY, CC BY-SA, CC0, Public Domain), and for an episode, `season` and `episode`/`ep`. The license is a provider declaration, not independently verified. These extra attributes are not standard on every Torznab indexer. A new result is marked `metadataPending` and **never auto-ready**. The user explicitly confirms adding the release in TorrServer, waits for metadata, then chooses a supported file. The existing player verifies live hash/file ID/name/length before playback.

The adapter neither downloads media nor returns arbitrary URLs/tracker links. It does not configure any external catalogue automatically. Hash-only magnet behavior is inherited; public releases still need available peers, and private tracker authenticated download URLs are not supported. No assumption of available seeders or actual playback is made from the reported seed estimate.

## Operator setup (not yet deployed)

- Run Python 3.10+ on a trusted host with access to the authorized Torznab service. Configure the environment outside the repository: `WATCHLIST_TORZNAB_URL` (full endpoint without a query), `WATCHLIST_TORZNAB_KEY` (API key), `WATCHLIST_APP_ORIGIN` (exact HTTPS app origin, no trailing slash). Optionally `WATCHLIST_TORZNAB_MANIFEST` (path to a private, operator-verified manifest) and `WATCHLIST_TORZNAB_OPEN_DISCOVERY=1`.
- `python integrations/torznab/bridge.py --check` reports advertised search modes without printing the key. `python integrations/torznab/bridge.py` starts a loopback-only read-only HTTP service on 127.0.0.1:8767.
- The service must stay private. The operator must supply a trusted HTTPS reverse proxy and network ACL (e.g. private network/VPN), with a valid certificate and DNS name accessible to Watchlist; do not expose the service to the public internet. Origin filtering is not authentication. No unrestricted network proxy is provided. Upstream endpoint is server-configured, not controlled by the app. No redirect following. Keep the gateway's API key in the server environment and out of the browser and logs. Existing Watchlist accepts the trusted HTTPS DNS URL without credentials or URL parameters.
- In Beta 108.1, open **Профиль → Настройки и TMDB → Источники видео → Каталог раздач / Torznab**. Paste the gateway URL ending in `/torznab/v1/catalog.json` and check connectivity. For TV, download the connection JSON from this screen on a PC or phone, transfer it to Downloads on the TV (for example with `adb -s <serial> push watchlist-torrent-connection.json /sdcard/Download/`) and open it from the same screen. The import fills the address. Select **Подключить автопоиск** to activate it. Forward only a non-secret address: the file is plain JSON.
- The existing TorrServer source chooser still accepts the same setting. This configuration is device-local. It does not configure TorrServer itself. Results are read-only until explicit confirmation. One gateway can aggregate authorized providers. Each new hash still needs available metadata and peers.

## Validation

`npm run test:torznab` uses standard-library Python and Node 18+ without external services. It exercises a real loopback HTTP upstream/gateway fixture, API capabilities, XML limits, identity and rights declarations, exact-file compatibility, metadata-pending behavior, route mapping, and target/account-scoped cache. It does not prove availability of third-party indexers, a real media swarm, trusted HTTPS deployment, or TV focus/Media3 playback. The full browser suite requires Playwright/Chromium; Android build and physical acceptance remain separate.

## Multi-provider gateway (cumulative follow-up)

Set `WATCHLIST_TORZNAB_CONFIG` to a private JSON file with a `providers` array (1–6 entries). Each entry has `id` (unique ASCII identifier), `url` (configured Torznab endpoint), `keyEnv` (name of the environment variable containing the API key), optional `manifest` (verified release manifest path) and optional `openDiscovery` (boolean, false by default). Only configure authorized catalogues. No provider URLs or secrets are returned to Watchlist. The old single-provider environment configuration remains supported.

The gateway queries up to three providers concurrently, accepts at most two concurrent lookup batches, and uses a three-second upstream socket timeout in multi-provider mode to fit the existing client search budget under normal conditions. Socket timeouts are not absolute wall-clock deadlines; slow trickle responses and DNS may take longer. Partial results survive upstream failures; all failed providers produce HTTP 502. Results are deduplicated by hash and exact file identity, verified file matches take precedence over metadata-pending results, and reported seed estimates are not summed. Output is limited to 200 rows and 256 KiB. JSON includes sanitized per-provider counts/status and provenance; the existing client ignores these extra fields, so per-provider diagnostics are currently available in the gateway response and `--check`, not yet in the TV interface.

No change to the client catalogue URL. The [deployment guide](deploy/README.md) includes the direct Internet Archive provider and managed HTTPS configuration, with separate acceptance for catalogue lookup and playback.

## Provider diagnostics (follow-up)

The source chooser now includes **Проверить подключение** for a configured Torznab gateway. It requests `/torznab/v1/health.json` explicitly, without adding torrents, and reports whether each provider advertises exact TMDB movie and/or episode search. The gateway must be upgraded together with the app. A successful capabilities check does not establish that any particular title is available or playable. Static JSON catalogues retain their existing load action; the health check applies only to the dynamic gateway. Search diagnostics are shown in the film detail and source chooser, partial failures remain visible, and failed refreshes identify previous results as unverified. No credentials or raw upstream errors are exposed in these diagnostics.

## Deployment acceptance command

After configuring the real authorized upstream and private HTTPS gateway, run the following from the repository root (replace the example hostname and IDs with your own):

```text
python integrations/torznab/acceptance.py --catalogue https://gateway.example/torznab/v1/catalog.json --origin https://watchlist.example --target movie/123 --target tv/456/1/2
```

This read-only probe checks the actual HTTP gateway, exact CORS origin, response format, advertised search support and exact target identities. It reports empty results separately from failures and counts pending file metadata. Exit 0 means discovery succeeded for all requested targets; exit 1 means acceptance failed, exit 2 invalid configuration. It never submits a torrent and never claims playback. Keep credentials server-side. HTTP is accepted only for loopback testing. Test with `python -B -m unittest discover -s integrations/torznab -p "test_*.py"`.

## Beta 150 search declarations

The signed Watchlist registry can declare this existing route with `adapter: "torznab"`. A declaration with `hints: true` sends title metadata on the exact movie or episode route. Enable `nameSearch: true` per configured provider, or `WATCHLIST_TORZNAB_NAME_SEARCH=1` for the single-provider setup, if the authorized indexer supports `q`. The bridge tries the exact ID first, then the original title and localized title when needed. It still verifies the exact TMDB identity, episode and rights for dynamic results. The bounded text fallback is opt-in. Ordinary clients continue to send only the exact route.

The adapter also accepts exact BTIH in a Torznab magnet field, while discarding its tracker URLs. It rejects conflicting hashes. A seed count is an index estimate. An episode file becomes a playback candidate only after TorrServer reports matching metadata. [Registry and discovery evidence](../../docs/BETA150-DYNAMIC-DISCOVERY.md)
