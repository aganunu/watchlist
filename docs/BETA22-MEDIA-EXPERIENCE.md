# Beta 22 media experience

Discovery uses on-demand requests from Home and Detail. Preference evidence stays in the current browser. A request contains only a bounded page plus a catalog media type, a single seed ID, or a theme genre and optional runtime limit. Exclusions use stable TMDB references. Rank combines favorite and viewing evidence, ratings, genre and year, then applies a repetition penalty to diversify a short list. Empty or unsupported evidence falls back to clearly labelled themes. This pipeline adds no stored preference schema.

The detail hero uses TMDB artwork paths only and keeps the Player, related titles and library management distinct. The top action resumes the most recent unfinished episode when it can match an existing entry. The layout is tested with synthetic metadata and Chromium emulation. Full device acceptance is separate.

The modal stack keeps live DOM, focus and scroll for opted-in child dialogs. Each rendering owns its async lifetime. Tonight seasons are the first migration. Explicit route/account changes discard the stacked context. Other workflows retain their existing callbacks.

A paired Companion URL may be refreshed only during Retry or explicit user action. The replacement must keep the target, protocol origin, pathname and media format before reusing the checkpoint. If the catalogue now points to another file, the existing picker takes over. TLS verification and existing source validation remain in force.

Jellyfin discovery reviewed the official UserViews, Items and authorization APIs. The browser adapter has no confirmed production credential authorization, CORS or native playback contract on this project. No Jellyfin credentials flow was included. Review the exact expected HTTPS origin and a bounded token-to-media mechanism before implementation.

References: [TMDB Movie Recommendations](https://developer.themoviedb.org/reference/movie-recommendations), [TMDB TV Recommendations](https://developer.themoviedb.org/reference/tv-series-recommendations), [TMDB Discover Movie](https://developer.themoviedb.org/reference/discover-movie), [Jellyfin UserViews](https://github.com/jellyfin/jellyfin/blob/master/Jellyfin.Api/Controllers/UserViewsController.cs), [Jellyfin reverse proxy](https://jellyfin.org/docs/general/post-install/networking/reverse-proxy/).

## Beta 22 isolated CAS sample

Measured against the existing RPC, ownership policy and Beta 21 snapshot trigger in one disposable PGlite database. Seven repeats after one warm-up used the same payload shape per run, with 2,000 synthetic library entries and a compact viewing-event fixture.

| Viewing events | UTF-8 payload | JSON encode median | Local CAS median |
|---|---:|---:|---:|
| 2,000 | 551,194 bytes | 2.63 ms | 19.72 ms |
| 10,000 | 2,006,314 bytes | 8.82 ms | 56.80 ms |

The result includes local database execution and transport. These payloads omit some fields present in the earlier full browser snapshot measurement. Hosted latency, simultaneous WAN clients, storage/memory quotas and production PostgreSQL load were outside this sample. No history or tombstones were pruned.

The independent Windows HTTPS stress check completed 96 Range requests while publishing 20 refreshed Companion catalogues (0.13 s for the activity, excluding fixture setup). Every unchanged-source range returned exact bytes and the retired source returned 404. A separate Chromium/Companion check played and sought a synthetic file.
