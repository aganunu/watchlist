# Beta 34 native playback and device control

Beta 34 starts from Beta 33 (`ca3ec5f`, Draft PR #47). The OpenCode worktrees remain separate.

## Android remote

The phone uses the existing QR, same-account join and explicit TV approval. During Media3 playback, the Android activity requests a bounded command through the WebView associated with that exact playback offer. Only the WebView holds the account session and receiver capability. Its usual browser poll is suspended for the playback offer. Leaving the activity, ending playback, changing account or navigating to another offer invalidates the native path.

The native player publishes position, duration and a limited title/episode/buffering summary. It accepts play, pause, seek, fixed five-second jumps, stop and adjacent-episode handoff. Play is acknowledged when Media3 reports actual playing. Pause and seek use Media3 state. Adjacent-episode receipt confirms the existing selector handoff. It says nothing about availability or readiness of the next media stream. Opening a different film during active native playback is rejected by this adapter.

`20261203135047_native_remote_receipts.sql` adds `watchlist_remote_media` to the existing temporary session. It checks account and the role-specific capability while holding the existing session lock. Delivery, receipt and expiry stay separate. Phone status gracefully falls back to the existing browser protocol on backends without the new RPC. Native commands require the migration. Test on isolated PostgREST before staging. Use `supabase/maintenance/rollback_native_remote_receipts.sql` to remove the extension while leaving existing browser pairing intact. No persistent trust registry or permanent capability is created by this migration.

## Sources and Retry

Native Retry returns the Media3 checkpoint to the existing source resolver. For an online catalog or a paired Home Engine, the resolver looks up the same film or episode and requires an unambiguous corresponding variant. It opens Media3 again with the recovered position. Direct files and URL-only sources still retry in place. The old attempt cannot apply a late result after navigation or a change of account.

Online settings can prioritize a configured provider. The picker ranks the last successful exact variant first during the current app session, without storing its stream URL. Optional automatic opening applies only when the online section is the sole applicable catalog type, its search succeeded, and exactly one still-valid compatible source is available. The resume prompt is preserved. The feature starts disabled.

## Remaining work

Persistent trusted devices, selection of an available TV and sending an identity to it remain separate from the current transient remote session. Real TorrServer, Companion, Jellyfin, the hosted backend and the system installer require dedicated acceptance. Keep the existing staging RPCs, signer and the PWA origin boundaries in place during this increment. A public release still requires the signer and migration acceptance documented in [Beta 33](BETA33-MEDIA-PLATFORM.md).
