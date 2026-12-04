# Agent handoff

## Beta 104 continuation

The cumulative candidate is on `codex/beta103-cinema-providers` in the permanent
Beta 103 worktree. See [the transport acceptance notes](BETA104-CINEMA-TRANSPORT.md).
Resume with the Media3 checkpoint gate for real TorrServer media and the hosted
staging Auth/artwork gate. Keep the public Spring HTTP result separate from the
synthetic HTTP Range test. The next physical gates are Xiaomi TV and iPhone.

## Beta 103 continuation

Branch `codex/beta103-cinema-providers` in the permanent Beta 103 worktree.
Base `994d91f26e9744102875f6a6a8e3e28d71092765`. The previous checkpoint is
`62b4ab8ed8a1f94b2b446f5c315e6f460fe7db80`. See [the release notes](BETA103-CINEMA-PROVIDERS.md).

Prior evidence: 277 Node tests, 13 Python tests, 210 Chromium checks and
97 TV layout checks passed. Big Buck Bunny and Spring decoded in desktop
Chromium, and Android WebView decoded the real TMDB poster. A synthetic
MP4 streamed over isolated loopback to Media3 and persisted 7.485 of 18
seconds after Back. TorrServer registered the same synthetic format, received
an announce and exposed file metadata, but the seed saw no handshake or blocks.
Public Spring reached Media3 and received HTTP 416 before progress could be
saved. The previous checkpoint only accepts a verified exact-EOF 416. The
final public replay at that checkpoint was interrupted.

Next: capture the requested offset, announced range and response length in
the Android error path, then replay one public source on an isolated
emulator. Validate the synthetic play, seek, Back, and resume independently.
Do not rerun the previous homemade peer/tracker experiment unchanged.
