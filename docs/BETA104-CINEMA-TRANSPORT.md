# Beta 104 Cinema Transport

Beta 104 is the cumulative local staging candidate over Beta 103. Its web
markers are `beta104-cinema-transport-1` and `beta104-staging-transport-1`.
The Android update uses version code `104001` with the existing staging ID
and signing key.

## Transport

Media3 includes numerical diagnostics for HTTP 416. The diagnostic only
reports the requested offset, server-reported length when available and
whether the request started at the verified end of the file. The Jellyfin
Bridge preserves a valid upstream `Content-Range: bytes */N` on HTTP 416.
The public Spring replay returned HTTP 429 on the isolated Android emulator,
so the earlier public HTTP 416 remains unclassified.

The controlled TorrServer test uses isolated loopback TCP, a synthetic clip,
a temporary profile and an active handoff from the seed to MatriX.152. An
independent BitTorrent client and TorrServer each returned the exact requested
bytes. The TorrServer HTTP response was 206 for bytes 8192–12287. Media3 reached
the native activity, but the seek/Back probe produced no saved checkpoint.
That is an open end-to-end playback gate.

Run the fixture with a local MatriX binary and a generated MP4:

```powershell
python -B tools/test_torrserver_media.py <TorrServer.exe> <synthetic.mp4>
```

## Source selection

The video-file picker retains its parent chooser and verifies hash, file ID,
size and name before playback. It ranks exact catalogue matches and labels a
unique matching episode filename for manual confirmation. Provider rows show
HDR, size, codec and track metadata only when explicitly supplied. HDR and file
size can be compared without guessing from a title or a stream address.

## Release gates

Physical Xiaomi TV and iPhone, Media3 over TorrServer through seek and resume,
and authenticated staging artwork are separate gates. The local candidate
does not replace deployed staging, production, Supabase or user storage.
