# Feature inventory

Beta 31 adds a staged Android update checker, cryptographic APK verification, manual adjacent-episode navigation in Media3, and optional continuation via the existing countdown. Player preferences include zoom, subtitle size, available HLS resolutions and languages. Online catalogues publish results as they arrive and retain device-local audio and quality filters.

Beta 30 journals Media3 positions privately and replays the newest applicable checkpoints into the existing Watchlist state. Media3 constrains playlist, segment and key requests to the approved origin. The Downloader helper serves one verified APK.

Beta 29 adds an opt-in same-account browser TV remote with approval, expiry and revocation, plus an Android Media3 hand-off to shared Watchlist progress. Beta 24–25.2 provider, queue, cinema and playback behavior remain in the integration history.

## Beta 22 additions

Home opens on-demand personalised and thematic Discovery. Detail can open related titles, display separate ratings, and resume the latest unfinished episode. Tonight seasons use layered dialogs. Retry can renew a signed URL for an unchanged paired Companion file.

## Beta 21+

The candidate supports display-only renaming, confirmed duplicate consolidation, and a separate release calendar for favourite series. It retains viewing history, Organizer, layout, Discovery and the Player.

## Beta 21 Integration

The same build provides signed-in Organizer sync, rewatch events, external TMDB catalog discovery and local layout preferences. The Companion remains independently released.

## Beta 21 TMDB Discovery

Global Search offers independent lists for Popular and Weekly Trends without changing the library search. The matching Edge operation is required.
## Beta 21 Layout

Settings include Home poster size and library row spacing. The values are device-local and transfer only through the explicit device preferences export.

## Beta 21 Viewing Events

The stacked Viewing Events branch adds separate dated viewings, rewatch counts and event-specific date correction/deletion.

## Beta 21 Organizer

On the Organizer branch, signed-in collections, memberships, ordered queue and hidden recommendations sync through the account CAS snapshot. Signed-out records, keyboard and TV/display settings remain on the device.

The original staging implementation was reviewed against the Beta 15 RC application, its inlined CSS and JS, the two manifests and workers, versioned migration files and test harness. Staging has no equivalent CI, migration history or Edge source in its Pages checkout. Runtime API and migration contracts come from the main repository.

| Version | Feature in source | Integrated status and boundaries |
|---|---|---|
| Beta 15 | Library, TMDB allowlist, Auth, CAS, backup, PWA, Player v2, Home Engine JSON and both pairing directions | Retained from RC; production keys, manifest and RLS migrations preserved |
| RC2–RC7 | Themes, TV keyboard with three layouts, safe areas, pairing feedback and offline handling | Ported application changes. Synthetic defaults, banner, test assets, credentials and staging Auth paths stay outside the production bundle |
| Beta 16 | Mood picker, local history per account, configurable shelves and library recommendations | Ported. History and shelf preferences remain device-local |
| Beta 17 | Per-episode and movie completion marks, calendar, monthly stats, timestamp merge | Ported and normalized in snapshot and backup. Keeps latest dated mark per position, lacks a rewatch event ledger |
| Beta 18 | Source tabs and availability, explicit modal scrolling, library filters and presets, diagnostics | Ported. Physical TV background-scroll acceptance still pending |
| Beta 19 | Collections, portable collection files, public comparison export, local search, analytics and update check | Ported. Collections remain account-scoped on each browser; no cloud replication |
| Beta 20 | Ordered queue, next episode, personal ratings and notes, recommendation controls and metadata audit | Ported. Ratings and notes use existing snapshot maps. Queue and hidden recommendations remain account-scoped on each browser |
| Companion | Local Windows scanner and HTTPS range server | Separate Draft PR #30. No Player v2 change required |

To move a synthetic dataset intentionally, use the app's full backup for library, history, progress, ratings and notes, and use the two separate device backups for collections and queue/recommendations. The new device-preferences file explicitly moves theme, keyboard mode, shelves and presets. It carries no session, library, search history or credentials. Same-origin namespace migration never reads the other environment's account or payload. Export a target backup before an intentional replace import.

## Beta 33 integration

Beta 33: source center, combined local and online discovery, shared URL expiry, Android backup document picker, subtitle language and audio focus.

## Beta 34 integration

Beta 34: scoped Media3 control and telemetry, signed source renewal at retry, provider ordering and automatic single-source selection.


## Beta 35 integration

The Home Engine shelf and library filter use the same local in-memory availability. Detail actions appear before long metadata. The online picker can sort by resolution. The phone remote shows a timestamped progress indication when current media telemetry is available.
