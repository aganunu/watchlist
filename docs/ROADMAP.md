# Roadmap

1. Close Beta 20 integration gates, reproduce staging from a pinned source revision and finish the physical checks.
2. Stabilize focus and navigation on low-end TV browsers. Measure shell boot, modal open, list filter and poster-loading times on a representative large library before extracting or optimizing hot paths.
3. Design cloud collections, queue and preference contracts. Use stable identities, revision-based conflict tests and explicit deletion semantics before migration. Track repeat viewings separately from last-date markers.
4. Extend TMDB discovery with a small allowlist, authentication, budgets, caching and staging verification. Start with one independently useful endpoint, then add release and recommendation views.
5. Improve Player v2 source/version selection, subtitles, audio and quality using current backend capabilities. Test remote control consent and Jellyfin interoperability separately.
6. Consider device registry, trusted discovery and reconnect only after measuring real LAN, certificate and Local Network Access constraints. Keep integrations with legal providers optional and avoid a universal proxy.
