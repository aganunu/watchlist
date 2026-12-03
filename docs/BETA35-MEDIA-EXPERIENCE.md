# Beta 35 media experience

This candidate is based on Beta 34 (`920ce6149474852bdc0d141f16a22867fa36af90`, Draft #48). It uses the same staging package, signer and backend contracts.

## User changes

- Home shows library titles with live entries in the connected Home Engine catalogue. Expiration, disconnection and account changes remove unavailable entries. The shelf keeps its order and visibility preferences and shares the existing Continue Watching, Favorites and Top identity deduplication.
- The full catalogue action opens the existing library filter. It uses the in-memory catalogue index and issues no per-card requests. Its counts describe known catalogue entries. Actual playback still validates the source.
- The source center opens directly from Home. Film and series details place playback actions ahead of long descriptions and show exact Home Engine availability. Online variants can be sorted by reported resolution. Default preference ordering and opt-in autoplay eligibility are unchanged.
- The phone remote shows elapsed and total time only when recent telemetry contains valid values. TorrServer uses distinct feedback for a missing torrent, a server that does not answer, a known zero peer count and a stalled download.

## Prior work and automation

Foundation V1 (`231a9a7`, based on `78ed2b5`) supplied the dependency lock, local runner, pure-Java policies, four TV viewport fixtures and the decomposition plan. The runner now forwards failures, shares npm targets with CI, and uses the existing local PostgREST contract. The TV regression also checks the actual sidebar ancestor. Media Experience V2 (`ca3ec5f`) contained the same port with unresolved documentation conflicts. The Harness branch was based on Beta 34 and contained no independent application changes. Original worktrees were preserved.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/test_local.ps1 -Android
npm run test:node
npm run test:python
npm run test:browser
npm run test:android
npm run test:postgrest
```

The PostgREST command expects the disposable fixtures from the existing regression workflow and a local test JWT key. For APK build, emulator, bundle and signer checks use [Android Native](ANDROID-NATIVE.md). Keep the release and production gates described in [Beta 34](BETA34-NATIVE-CONTROL.md).

## Rollout boundary

The Android backup handoff enforces the 4 MiB limit in UTF-8 bytes before opening a new file. Larger exports show the existing browser fallback. The PWA and Android shell carry distinct Beta 35 build markers. Storage namespaces, manifest identity and existing pairing APIs are preserved. Install only over the same staging signer. Public APK publishing and hosted migrations require separate acceptance.


## TorrServer observation

An isolated MatriX.152 registered a private synthetic MP4 and returned its file ID. A local tracker received an announce. The engine did not fetch a peer block or request the local web seed before the Range request timed out. The failure occurs before Android receives any bytes, and the exact cause of the engine declining this test source remains open. LAN discovery was disabled in the repeat fixture.
