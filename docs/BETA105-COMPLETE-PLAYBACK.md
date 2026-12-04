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
a journaled return to Detail at 17.596 seconds. The synthetic series Detail
then opened S01E02, selected the matching second file and saved 18.083 of 65
seconds after Back. In the follow-up, it requested a nonzero byte range
(HTTP 206), rendered the first frame at exactly 18.083 seconds and saved
20.619 seconds on return. A separate emulator test received two 429 responses,
retried after 2.011 and 4.007 seconds, and rendered a frame. Back cancelled
a pending 4-second retry in a fresh test.

Diagnostic builds record only stages, booleans, clocks, status codes and
lengths. The browser refreshes the matching visible Detail after applying
native progress. HTTP 429 retries at most twice per player load policy, honors
Retry-After seconds or HTTP dates. Longer waits disable retry and preserve Back to choose a different source. Same-URL web fallback is suppressed on 429. Seek validation uses verified response lengths and rejects
a changed direct resource size within a single native attempt.

The built-in Wikimedia source now offers two public-domain films identified
by exact TMDB movie ID: [A Trip to the Moon](https://commons.wikimedia.org/wiki/File:Le_Voyage_dans_la_Lune_(1902).webm)
and [The Cabinet of Dr. Caligari](https://commons.wikimedia.org/wiki/File:The_Cabinet_of_Dr._Caligari_(1920).webm).
Both delivered verified VP9 640 × 480 ranges and rendered a frame in Chromium.
The actual Android guest-card route selected the first film, read its WebM
index and selected the VP9 track. Wikimedia returned HTTP 429 on the next
range before a frame. The public request was not repeated.

Reproduce the two-file torrent with licensed synthetic fixtures:

```powershell
python -B tools/test_torrserver_media.py <TorrServer.exe> <S01E01.mp4> --second-clip <S01E02.mp4>
```

## Acceptance matrix

| Item | Result | Scope |
|---|---|---|
| A Automatic search to Media3 | PARTIAL | Real Wikimedia decodes in Chromium; native lookup reached the VP9 track, with 429 before first frame |
| B TorrServer to first frame | PASS | Real MatriX.152, native video and audio tracks, frame and READY |
| C TorrServer seek, Back, resume | PASS | Native S01E02 retained 18.083 s; resumed first frame at the same time and advanced to 20.619 s |
| D Exact episode file | PASS | S01E02 selected from a synthetic series card, matched distinct file and rendered in Media3 |
| E Partial provider failure | PARTIAL | Isolated browser provider regression; live parallel endpoints not provisioned |
| F HTTP 416 | PASS | Real fixture EOF/beyond and actual native policy tests; previous public failure remains unclassified |
| G HTTP 429 | PASS | Real Media3 respected bounded delay, started after two mock 429 responses, and cancelled pending retry on Back |
| H Jellyfin to Media3 | BLOCKED | No trusted HTTPS fixture server provisioned this cycle |
| I Companion signed refresh in Media3 | PARTIAL | Browser coverage of native retry/refresh; no real HTTPS signed source |
| J Quality and tracks | PARTIAL | Version filters and real H.264/AAC selection; no physical multi-track acceptance |
| K Full D-pad flow | PARTIAL | Browser/TV matrix and nested Back; native seek used on-screen controls |
| L APK update | PASS | Original staging signer retained; isolated app data survived update |

An isolated Beta 104 → 105 browser update preserved storage and used the
new shell offline. Published staging reports Beta 80 and its artwork endpoint
returned HTTP 404. Physical TV and iPhone remain separate acceptance gates.
No production service or private library participated.
