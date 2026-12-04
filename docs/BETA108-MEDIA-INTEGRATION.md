# Beta 108 Media Integration

## Provenance

The working branch at `2689c0729329c2039e1415bec4c70dde0f88779c` was clean. The 107.7 archive SHA-256 was `727c0f85f3dab1cd88a7c4e4fdf52791b8b95d0c61ba800a41d21cb83e3e9228`. All 233 source files and the patch matched the supplied digest manifest. The raw patch used a mixture of LF and CRLF, and its old blob hash for index.html was the exact CRLF equivalent of the checked-in LF blob. A normalized copy passed `git apply --check` and an indexed apply in a separate detached worktree. All 49 changed files matched the archive snapshot after EOL normalization. Integration commit `c6224df` preserves the earlier provider discovery commit as its parent.

## Included work

- The existing detail discovery, short-lived availability cache, explicit version selection and fresh Retry remain the only playback path. The handoff adds the Provider Pack, editable declarative providers and allowlisted HTTPS catalogues, plus a separate operator-configured Torznab gateway. The gateway is loopback-only by default and emits exact candidate identifiers for the client. Credentials stay with the operator and never enter the Watchlist snapshot. CORS is not authentication. Use an appropriately access-controlled HTTPS endpoint if fronting the gateway.
- Exact TorrServer metadata polling, preparation cancel and multifile selection join the existing resolver, file revalidation and Media3 controls. The app preserves any torrent already added before cancellation; cancelling stops the local wait. Starting discovery alone does not add a torrent.
- Native TV card navigation removes duplicate title stops while preserving distinct actions. It retains the artwork fallback and TV Home refinements seen on the device. Active provider failures do not hide another provider's results.
- Open Cinema supports verified exact film claims, advertised qualities and an explicit choice after a bounded content check. This cycle adds shared search cooldown after HTTP 429, respecting Retry-After, and stops per-pick quality probes at the first 429.
- The integrated release is Beta 108, code 108001, built with the normal staging builder against the real Git revision. The archived snapshot helper remains a record of the 107.7 build method.

## Real acceptance and remaining evidence

Xiaomi Beta 107.2 previously passed the Home, posters, live search, library scrolling, Movie Detail, Spring and local MatriX.142 Big Buck Bunny scenarios, and retained user data after update. The 107.7 handoff contains subsequent source changes, with 107.2 as the physical baseline.

The received CHECK_OPEN_MEDIA command verified byte-range prefixes for Sprite Fright (480p), Charge (480p), and Nosferatu (240p). The public discovery endpoints returned HTTP 429. A separate FFmpeg probe decoded the first two Sprite Fright frames on Windows. The later seek failed, and Charge and Nosferatu decoder requests received 429. No Media3 claim follows from those checks. Avoid repeating these requests while the provider rate limit is active.

A newly registered synthetic two-file torrent completed on actual MatriX.152. Its indices were verified against distinct bytes over HTTP 206. Both files reached a real Media3 first frame at the requested 5 s point, then responded to Center, +5 s, −5 s and Back on the isolated Android emulator. This native instrumentation starts the exact validated file; catalog selection is exercised separately by the browser regressions. Installation over the actual signed 107.2 APK preserved a synthetic app-private sentinel.

The Torznab tests use synthetic upstreams. Real user-installed Prowlarr and Jackett are not part of this acceptance. An isolated Jellyfin 12.4 non-admin session returned exact film and S01E01 matches, two AAC languages and mov_text subtitles. The bridge returned byte-identical HTTP 206 over verified TLS. FFmpeg decoded both titles from the bridge at startup and after seeking to 12 s. Companion HTTPS renewal was verified during Beta 106. Native Media3 decoding through a real Jellyfin or Companion endpoint remains open. A live, trusted, user-authorized HTTPS provider or Jellyfin playing multiple works in Media3 remains the next acceptance gate, along with confirmed native Retry/resume and end-to-end catalogued episode selection. The minimum new physical check is one newly discovered licensed multifile torrent and returning to the exact file and position with the TV remote.
