# Agent handoff

## 2026-12-04 ChatGPT cumulative candidate (107.2–107.7)

Read [CODEX-HANDOFF.md](../CODEX-HANDOFF.md) and [BETA107-7-CANDIDATE.md](BETA107-7-CANDIDATE.md) before integrating. The package is based on the exact exported commit 2689c07, not necessarily the latest local Codex HEAD. The Xiaomi TV confirmed 107.2 Home navigation and restored posters after the staging relay was deployed. The later candidate code has not been installed. See the attached patch and verification manifest; do not overwrite or reset existing worktrees.

Beta 106 Provider Catalogues and TV is the current local staging candidate. See [the acceptance matrix](BETA106-PROVIDER-CATALOGS.md) for the Xiaomi results, test evidence and next gates.

## Beta 105 continuation

Branch `codex/beta105-complete-playback` starts at Beta 104
`43c09a2a56fe323739c11717865d92b1d049880c`. Read
[the playback acceptance matrix](BETA105-COMPLETE-PLAYBACK.md) before repeating
a device run. The old TorrServer fixture seeded only the first reader;
the new fixture redials after it disconnects and verifies two distinct files.
The remaining provider integrations require real isolated servers, trusted
TLS and licensed fixtures. Keep them separate from hosted staging artwork
and physical Xiaomi TV acceptance.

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
