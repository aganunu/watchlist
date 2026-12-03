# Beta 34 native playback and device control

Beta 34 starts from Beta 33 (`ca3ec5f`, Draft PR #47). The OpenCode worktrees remain separate.

## Android remote

The phone uses the existing QR, same-account join and explicit TV approval. During Media3 playback, the Android activity requests a bounded command through the WebView associated with that exact playback offer. Only the WebView holds the account session and receiver capability. Its usual browser poll is suspended for the playback offer. Leaving the activity, ending playback, changing account or navigating to another offer invalidates the native path.

The native player publishes position, duration and a limited title/episode/buffering summary. It accepts play, pause, seek, fixed five-second jumps, stop and adjacent-episode handoff. Play is acknowledged when Media3 reports actual playing. Pause and seek use Media3 state. Adjacent-episode receipt confirms the existing selector handoff. It says nothing about availability or readiness of the next media stream. Opening a different film during active native playback is rejected by this adapter.

`20261203135047_native_remote_receipts.sql` adds `watchlist_remote_media` to the existing temporary session. It checks account and the role-specific capability while holding the existing session lock. Delivery, receipt and expiry stay separate. Phone status gracefully falls back to the existing browser protocol on backends without the new RPC. Native commands require the migration. Test on isolated PostgREST before staging. Use `supabase/maintenance/rollback_native_remote_receipts.sql` to remove the extension while leaving existing browser pairing intact. No persistent trust registry or permanent capability is created by this migration.

## Sources and Retry

Native Retry returns the Media3 checkpoint to the existing source resolver. For an online catalog or a paired Home Engine, the resolver looks up the same film or episode and requires an unambiguous corresponding variant. It opens Media3 again with the recovered position. Direct files and URL-only sources still retry in place. The old attempt cannot apply a late result after navigation or a change of account.

Online settings can prioritize a configured provider. The picker ranks the last successful exact variant first during the current app session, without storing its stream URL. Optional automatic opening applies only when the online section is the sole applicable catalog type, its search succeeded, and exactly one still-valid compatible source is available. The resume prompt is preserved. The feature starts disabled. With auto-next enabled, playback can check the next exact episode during the last minute. It reuses the short-lived result only for the same account, provider configuration and variant. The countdown starts when the WebView is visible after Media3 hands back control. It remains cancellable and the link expires independently.

## Trusted receivers and sending a title

On the receiver, open Profile → «Доверенные устройства», pick a name and a device type, then allow incoming requests. On the sender, open a TMDB title and choose «Смотреть на телевизоре». The list shows availability, last contact and active remote sessions. The receiver must be awake, online and signed into the same account. Playback requires an explicit confirmation on the receiver.

The request carries the media type and TMDB ID. It expires after 60 seconds and can be cancelled before acceptance. The receiver looks up its own sources through the normal picker. A single exact imported Home Engine source can open directly if no competing catalog is configured. The existing online autoplay preference and resume prompt still apply. If a series is sent, the receiver chooses an episode. An accepted request confirms authorization to open the title. Media3 readiness is a separate event.

The browser keeps the receiver capability locally, isolated by origin and account. Neither cloud watchlist state nor backups include it. `20261203142244_trusted_devices_and_casts.sql` adds private RLS-enabled tables and a scoped RPC requiring the account and, for receiver operations, proof of possession. A row lock makes sending, cancelling and deciding a request atomic. Revoking a device removes its pending requests and linked remote sessions. Restarting restores the receiver registration only in the same account and browser. Use `clear_expired_trusted_device_sessions.sql` for maintenance of offline devices and `rollback_trusted_devices_and_casts.sql` to remove the feature. Roll back this migration before rolling back native receipts. Apply migrations first to an isolated backend or staging only.

## Staging and remaining acceptance

The staging builder rewrites only the audited storage keys and environment constants. The bundle test compares all API paths, keeps native bridge and provider identifiers, and checks that the production host cannot reach the Android bundle.

The hosted authentication stack, physical TV behavior and the system installer still require acceptance. A public release requires the signer and migration acceptance documented in [Beta 33](BETA33-MEDIA-PLATFORM.md).
