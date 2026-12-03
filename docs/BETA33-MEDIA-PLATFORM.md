# Beta 33 Media Platform

| Block | Status | Scope |
|---|---|---|
| A. Signing and updates | Implemented, public channel blocked | Release build takes an external keystore and an independently recorded certificate fingerprint. Beta 32 is debug-signed. The installed certificate and package identity stay unchanged for the debug compatibility build. |
| B. Source selection | Implemented | One entry point for connected providers. Home Engine, online catalogs and TorrServer retain their own validators, cancellation and playback preparation. |
| C. Media3 | Implemented, physical acceptance pending | Audio focus, handling of audio output changes, and subtitle language or off preference. Built-in audio overrides still apply to the current source only. |
| D. Devices | Deferred | The existing browser remote and QR pairing remain. Native remote, permanent trust and casting require a separate end-to-end implementation and testing. |
| E. Interface | Implemented for sources | Settings expose the source center independently of the film picker. Existing Home rails retain their settings. |
| F. Integration | Partial | Local regression suite and isolated emulator. Hosted browser/backend combination remains unchanged. |

## Signing and release channel

The same package signed with a different certificate cannot be assumed to update the existing Beta 32 installation. Android supports certificate lineage on compatible platform versions. The current updater explicitly compares the candidate signer to the installed signer, and supported TV API levels and trust in the old Android Debug key are unresolved. Do not treat signing lineage as a way to make the old debug key trustworthy.

Use an external, access-controlled keystore and its offline encrypted backup. Keep the approved certificate fingerprint separately from the key. Set `WATCHLIST_RELEASE_KEYSTORE`, `WATCHLIST_RELEASE_ALIAS`, `WATCHLIST_RELEASE_STORE_PASSWORD`, `WATCHLIST_RELEASE_KEY_PASSWORD`, `WATCHLIST_RELEASE_CERT_SHA256` in the local process and run `python android/build_native.py <staging-base.js> --release` from a clean source revision. The build forwards signing credentials only to the signing step and verifies the resulting APK against the approved fingerprint. Clear the credentials from the environment after signing. The unflagged build remains compatible with the existing isolated debug channel.

The release-channel gate continues to require a known prior release APK and exact signer identity. Once approved, publish immutable versioned APK first, verify the HTTPS response, its full digest, package, signer and no redirects, then publish the manifest. Retain the current and previous supported version and remove older APKs only after acceptance. Roll back an offer by removing or restoring the previous manifest. Correct an already installed version by publishing a higher version with the same signer. Keep binaries in the dedicated staging channel, outside the application repository.

References: [Android app signing](https://developer.android.com/studio/publish/app-signing), [APK signer and rotation](https://developer.android.com/tools/apksigner), [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

## Migration across certificates

1. On a device using the debug signer, update to the compatible Beta 33 debug build. Use **Данные и резервная копия → Экспорт полной копии JSON**, leaving TMDB Token unchecked. Also export **Копия настроек устройства** if wanted. Android uses its document picker to save or open the existing JSON formats.
2. Keep the JSON files in an explicitly chosen private location. Verify the backup preview and counts for the library and progress before changing the installed package. Test the files on a disposable device or emulator first. Retain the original install and backup until acceptance.
3. In the release build, use the existing import preview and merge semantics. Verify counts, aliases, playlists or collections, watched state, history, progress and settings across a restart. Separate legacy device-only collections or queue backups may still be required if they were never migrated into organizer state.
4. Sign in again and re-pair private catalogs. Tokens, account sessions, temporary URLs and media files are excluded. Native Media3 settings and unacknowledged checkpoints in the Android private journal are device-local. Before export, return from playback and verify that the expected position is visible in the library. Re-select native preferences in the destination install.

The in-app exporter accepts the full backup and device preference JSON, with a 4 MiB character limit for native export. It refuses the option to add a TMDB token. For larger backups on WebView, resolve export before removing the source installation. Files written to a user-selected document provider follow that provider’s retention policy. The Android import allows one explicitly selected content URI, closes the request when the activity is destroyed and keeps global file URL access disabled.

## Sources

The combined chooser opens when at least two providers apply to the current target. Connected Home Engine catalogs refresh independently while online lookup and eligible TorrServer checks run. Existing source tabs remain available. TorrServer listing is read-only until the user explicitly confirms an operation. Expiration is computed per signed URL across descriptions. Format, audio and quality variants remain distinct. Retry requires an unambiguous corresponding variant from its configured provider.

Private connections remain device- or tab-scoped. No schema, RLS or production backend changes are part of Beta 33.
