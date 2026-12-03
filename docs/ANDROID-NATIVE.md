# Android Native staging

Beta 31 adds a native staging updater. The exact metadata route is `/watchlist-staging/updates/android-staging.json`. `python android/prepare_update.py <build-tools> <installed.apk> <candidate.apk> <changelog.txt> <output-dir> --isolated-test` produces the manifest and the versioned APK for that directory. The updater checks bounds, digest, package, signer and increasing version, then grants the system installer read access to the single verified file.

Beta 30 adds a bounded app-private journal with a five-second write cadence during playback plus flushes on pause, seek, background and completion. Records survive process death and WebView reload and are acknowledged only after the canonical state accepts them or already contains a newer position. The queue holds up to 48 sessions for seven days. Local and signed-in profiles are handled independently. Media URLs and authentication material are excluded.

Beta 29 imports the local Beta 28 Alpha 3 application. It retains the Android TV rail, WebView keyboard, Media3 1.5.1, the staging origin and the package `io.github.aganunu.watchlistnative.staging`. Version code 29001 follows 28003. The Gradle 8.9 wrapper pins the distribution checksum and runs with JDK 17 or 21 and Android SDK Platform 35. Keep your existing signing configuration, as Android requires the same signer for an in-place update.

## Build and install

1. Check out the exact candidate commit. Set `WATCHLIST_STAGING_PUBLISHABLE_KEY` locally to the publishable key for the verified staging project. The script reads the key from the environment.
2. Run `python android/build_native.py <path-to-staging-base.js>` with the synthetic fixture from the separate staging repository. The script builds the canonical web shell, adds its source SHA, runs Gradle Wrapper and emits the APK path and SHA-256.
3. Inspect package, version code and version name with Android SDK `aapt dump badging`. Run `apksigner verify --print-certs` against the installed-version APK and the candidate. Both certificate digests must match before installing through Android’s system package installer.
4. On TV, transfer only the tested APK over USB or a temporary single-file LAN share, open the APK with a file manager or Downloader and confirm the update. Keep the installed app and its data in place.

The embedded staging shell is served by an allowlisted WebView request at the original staging origin. This retains the existing staging storage namespace. The embedded shell registers no new Service Worker. When no bundle is included, the debug wrapper loads the already published staging web build. Browser staging remains independently publishable from the same canonical source.

## Playback contract

The canonical page resolves the selected source and resume position. Android receives a bounded runtime offer through a one-use request ID and starts its non-exported Media3 Activity. The ID contains no media URI. Java validates the exact staging page, source form and bounds. Local cleartext uses the existing scoped TorrServer loopback policy. HTTP media data sources cannot open local file or content URIs from a playlist.

Media3 reports readiness, duration, position and completion back to the originating request. The page checks its request and account before passing the checkpoint to its existing progress, viewing-event and CAS logic. Play/Pause, ±5-second seek, Retry and track selection use Media3 controls. On TV the system Back key exits playback and the normal UI keeps the existing rule for hiding the overlay Back button.

The current checkpoint is retained during Activity recreation and Retry. Beta 30 can recover the last durable checkpoint after process termination. Up to one checkpoint interval can be lost while playing under ordinary conditions. Phone control targets browser playback in this candidate. Android background remote control, a persistent device registry, authenticated staging SQL acceptance and hosting the in-app APK update channel need separate verification before release.


`python android/verify_update.py <sdk-build-tools-dir> <trusted-installed.apk> <candidate.apk>` validates the installed signer, package, strictly increasing version and verified candidate SHA-256 before sharing. This is a local update gate.

An isolated API 37 emulator accepted a signed in-place update from Alpha 3 and retained an app-private test marker. Synthetic local MP4 and HLS advanced from 34 and 45 seconds in Media3. Their checkpoints survived a WebView reload.

For Downloader, verify the APK against the currently installed build using the update verifier below. Then run `python tools/share_apk.py <verified.apk> <sha256> [--bind <PC-LAN-IPv4> | --tv <TV-LAN-IPv4>]` and open the printed URL on the TV. The helper tries TCP ports 8888–8891 in order and stops after 15 minutes or Ctrl+C. It serves one file and leaves firewall settings intact. Confirm the update in Android Package Installer.

Instrumentation builds with :app:assembleDebugAndroidTest. On a disposable emulator, install the matching app and test APK, copy that candidate APK to the app-private cache/updater_fixture.apk, and run am instrument -w io.github.aganunu.watchlistnative.staging.test/io.github.aganunu.watchlistnative.UpdateVerifierFixture. The fixture checks the APK bytes, certificate path, version and package with the on-device verifier.

## Beta 33 integration

For Beta 33 release signing, migration and the source center, see [Beta 33 Media Platform](BETA33-MEDIA-PLATFORM.md).

## Beta 34 integration

The Beta 34 native remote and source retry use the existing WebView bridge. See [Beta 34](BETA34-NATIVE-CONTROL.md) for pairing, receipt semantics and lifecycle.
