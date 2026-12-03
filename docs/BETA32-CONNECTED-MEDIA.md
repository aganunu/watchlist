# Beta 32 integration

Beta 32 can request a fresh URL for the same catalog variant after a playback error and resume from the playback checkpoint. It refuses to pick an ambiguous replacement. Provider endpoints and media URLs remain outside the cloud snapshot and backup. Media3 supports manual selection of supported audio tracks, including tracks with the same language, and device-local speed. The manual track override applies only to the current player.

## Android update channel

The fixed staging routes are `/watchlist-staging/updates/android-staging.json` and `/watchlist-staging/updates/watchlist-<versionCode>.apk`. The Beta 31 APK was signed with an Android Debug certificate. Beta 32 uses the same signer for compatibility in the emulator. Debug signing blocks publishing a public channel, and changing the key in place would break updates to the installed APK.

Use `android/prepare_update.py ... --isolated-test` for controlled testing, or `--public-signer <approved SHA-256>` for a release-signed channel. Public preparation verifies both APKs against the approved certificate and rejects Android Debug. Before introducing a release signer, agree on the transition for existing installations and validate backup and restore with synthetic data. Keep signing keys outside the repository.

Publish only the versioned APK to the staging site first. Verify exact HTTPS HTTP 200 without redirects, length, SHA-256, package, version and signer. Then publish the matching manifest and verify the updater fetches it without a stale response. Keep previously published APKs during acceptance. To disable a bad offer, retract the manifest or restore the previous working manifest. Devices already updated must receive a corrected, higher version with the same signer.

## Scope of this candidate

The existing connected-device protocol, hosted backend and staged site did not change. Native remote commands while the WebView is paused, persistent device trust, casting by identity, unified provider management and cross-provider next-episode prefetch remain future stages. Still verify the public installer flow, real Companion/Jellyfin and TorrServer playback, and physical TV D-pad and Back. Test on a synthetic account or local fixture before using a personal library.
