# Comparative architecture audit

The baselines below are immutable source references checked during integration. License labels come from the repositories. Kodi has per-file licensing, and Lampa Store had no declared SPDX license in the inspected metadata. Treat strong copyleft and unclear licensing as architectural references; port implementation only after a separate license decision. No third-party implementation was added to the integration.

| Reference | Evidence | Watchlist comparison |
|---|---|---|
| Lampa, GPL-2.0 | [Controller add/run](https://github.com/yumata/lampa-source/blob/96be3c50c44ed4fb7dae677821d1a8814cc78bd1/src/core/controller.js), [Keyboard](https://github.com/yumata/lampa-source/blob/96be3c50c44ed4fb7dae677821d1a8814cc78bd1/src/interaction/keyboard/keyboard.js) | Adopt the idea of explicit focus ownership. Watchlist already has a spatial controller and virtual keyboard. The remaining gain is one predictable focus/overlay contract. |
| Stremio web, GPL-2.0 | [Keyboard seek](https://github.com/Stremio/stremio-web/blob/ca699404c8668c19e0fa9ad21be8a20a04ad297a/src/routes/Player/useKeyboardSeek.ts) | Watchlist already separates playback and source resolution. Preserve signed-source lifetime and target identity when adding version selection. |
| Stremio SDK, MIT | [Manifest resources, types and ID-prefix contract](https://github.com/Stremio/stremio-addon-sdk/blob/796ca01c87496df18315e73aab30fa7d87227296/docs/api/responses/manifest.md) | A capability-advertising descriptor suits controlled provider adapters. Watchlist must keep an explicit source allowlist rather than unrestricted URL resolution. |
| Jellyfin, GPL-2.0 | [QuickConnectManager expiry and AuthorizeRequest](https://github.com/jellyfin/jellyfin/blob/ce2884c0efbe3e973d757504a418900fc83671b5/Emby.Server.Implementations/QuickConnect/QuickConnectManager.cs), [useQuickConnect](https://github.com/jellyfin/jellyfin-web/blob/67920ed5ab89eb497b8b04ce773d5cae86876148/src/hooks/useQuickConnect.ts) | Watchlist already has expiring two-direction pairing. Authenticated device registration and local revocation are separate future capabilities. |
| Kodi, per-file | [VideoInfoScanner Process/Start/Stop](https://github.com/xbmc/xbmc/blob/faeba95c546f04086447bef4a5300b030f6cdab2/xbmc/video/VideoInfoScanner.cpp), [VideoPlayer](https://github.com/xbmc/xbmc/blob/faeba95c546f04086447bef4a5300b030f6cdab2/xbmc/cores/VideoPlayer/VideoPlayer.cpp) | Native indexing and playback have fewer browser constraints. Keep Companion indexing local and consider incremental scans only after measuring large collections. |
| Chorus2, GPL-2.0 | [Video player entry](https://github.com/xbmc/chorus2/blob/7d0585a1d611725c57cf49d7d0873aa472d50538/dist/videoPlayer.html) | A Kodi remote UI is precedent for an optional authenticated controller. It does not remove browser HTTPS and local-network restrictions. |
| Seerr, MIT | [useDiscover fetchMore and filtering](https://github.com/seerr-team/seerr/blob/f9be06872644eb780888add2119a27a490bd365c/src/hooks/useDiscover.ts) | Compare its paginated discovery to the existing library-only recommendations. Expand via targeted TMDB routes with budgets and exclusions. |
| Watcharr, GPL-3.0 | [WatchedEpisode identity](https://github.com/sbondCo/Watcharr/blob/fc33a4ba73aa2be83ac5df931cb0d9a0daaad0fb/server/database/entity/watched_episode.go) | Stable series + season + episode agrees with current progress. Watchlist needs immutable episode identities in notes and history migration when TMDB mappings change. |
| Ryot, GPL-3.0 | [Seen item mutation and cache invalidation](https://github.com/IgnisDa/ryot/blob/9f11143fb4f5a86f44ef8b8425a1b386e14aca48/crates/services/miscellaneous/progress/src/lib.rs) | A separate viewing-event model supports rewatch analytics, while Beta 20 tracks the latest dated mark. Keep existing progress independent. |
| Lampa Store, no declared SPDX label verified | [Repository README](https://github.com/lampaplugins/store/blob/cbf6825e1ba9cb9a0e3ec3f4e04c8e802951f6f3/README.md) | An extension catalogue offers discovery, while Watchlist should prefer explicit adapter consent and defined capabilities over arbitrary scripts. Individual plugin licensing would require separate review. |

## Ranked next improvements

| Priority | Improvement | Effort and compatibility | Ready when |
|---|---|---|---|
| 1 | TV overlay and focus ownership | Medium, browser-only | Modal background and previous focus are correct on physical TV, without regressions on phones |
| 2 | Staging-aware portable preference backups | Low, no server | Device data round-trips without copying credentials or the other environment's state |
| 3 | Structured bounded Discovery | Medium, uses current Supabase/TMDB | Authorized allowlisted queries honor pagination, budgets and watched exclusion |
| 4 | Stable collection and queue entries | Medium, client first | IDs survive rematches and a stale device does not resurrect a removed entry |
| 5 | Cloud queue and collections | High, additive migrations | CAS tests cover two devices and deletion/merge semantics |
| 6 | Rewatch event ledger | High, storage cost to measure | Multiple dated views and an undo survive backup and sync |
| 7 | Source versions and reliable Retry | Medium, current player | Source expiry, track controls and multiple encodes pass all player tests |
| 8 | Companion incremental scan | Medium, local | A large library scan is measurable, cancellable and still restricted to explicit folders |
| 9 | Optional Jellyfin adapter | High, needs a user-operated server | Verified TLS, consent and capabilities with no cloud credential transport |
| 10 | Trusted reconnect and TV phone controller | High, subject to LAN and PWA limits | Scoped, revocable device identity and replay tests on a real network |
