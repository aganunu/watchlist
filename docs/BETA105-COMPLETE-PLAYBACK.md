# Beta 105 Complete Playback

Local candidate on `codex/beta105-complete-playback`, based on Beta 104
`43c09a2a56fe323739c11717865d92b1d049880c`. Android update code `105001`,
web build `beta105-staging-playback-1`. Playback and watchlist state formats are unchanged.

## Evidence

With the original test seed, Media3 stayed in buffering before it received
HTTP headers. No duration, READY, frame or checkpoint existed. Independent
HTTP requests also stopped receiving ranges after the first reader closed.
The revised loopback BT seed reconnects and serves subsequent readers.
A real MatriX.152 session served the first range, last byte, exact EOF and
beyond EOF, and a distinct second file by its index. The final player code
decoded the 65-second second file in a real multi-file chooser flow; three
+5 controls produced three seek events, a frame at 15.494 seconds, READY, and
a journaled return to Detail at 17.596 seconds. The older trace independently
shows a first decoded frame at a resumed position of 33.067 seconds.

Diagnostic builds record only stages, booleans, clocks, status codes and
lengths. The browser refreshes the matching visible Detail after applying
native progress. HTTP 429 retries at most twice per player load policy, honors
Retry-After seconds or HTTP dates and leaves longer waits to an explicit retry
or source change. Seek validation uses verified response lengths and rejects
a changed direct resource size within a single native attempt.

Reproduce the two-file torrent with licensed synthetic fixtures:

```powershell
python -B tools/test_torrserver_media.py <TorrServer.exe> <S01E01.mp4> --second-clip <S01E02.mp4>
```

## Acceptance matrix

| Item | Result | Scope |
|---|---|---|
| A Automatic search to Media3 | PARTIAL | Browser provider lookup; native replay uses controlled TorrServer |
| B TorrServer to first frame | PASS | Real MatriX.152, native video and audio tracks, frame and READY |
| C TorrServer seek, Back, resume | PARTIAL | Seek/Back persisted and resumed frame observed in separate runs |
| D Exact episode file | PARTIAL | Distinct real files and second-file native decoding; episode-identity matching covered separately |
| E Partial provider failure | PARTIAL | Isolated browser provider regression; live parallel endpoints not provisioned |
| F HTTP 416 | PASS | Real fixture EOF/beyond and actual native policy tests; previous public failure remains unclassified |
| G HTTP 429 | PARTIAL | Delay, parsing and cap covered by deterministic native policy tests |
| H Jellyfin to Media3 | BLOCKED | No trusted HTTPS fixture server provisioned this cycle |
| I Companion signed refresh in Media3 | PARTIAL | Browser coverage of native retry/refresh; no real HTTPS signed source |
| J Quality and tracks | PARTIAL | Version filters and real H.264/AAC selection; no physical multi-track acceptance |
| K Full D-pad flow | PARTIAL | Browser/TV matrix and nested Back; native seek used on-screen controls |
| L APK update | PARTIAL | Package, version and signing continuity; check isolated AVD data retention |

Hosted staging artwork, TV and iPhone acceptance remain separate from this
local candidate. No production service or private library participated.
