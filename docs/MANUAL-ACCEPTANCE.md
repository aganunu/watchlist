# Lean physical acceptance

For the latest build use the [Beta 103 physical acceptance](BETA103-CINEMA-PROVIDERS.md#physical-acceptance).

For the cumulative candidate, use the [Beta 102 targeted physical checks](BETA102-FULL-CINEMA.md#focused-physical-acceptance).

## Beta 101 TV Cinema delta

Previously passed on the physical Xiaomi TV with Beta 100: in-place APK upgrade,
sign-in, global TMDB search, detail, MP4 and HLS playback, TorrServer MatriX.142,
pause, audio, seek, player Back, and Big Buck Bunny resume through the catalogue.
Repeat only the changed paths below.

1. Update over the installed Beta 100 APK without uninstalling. With one existing
   Continue Watching card, start on “Что посмотреть?” and press Down. Navigate
   through poster, title, quick resume when offered, and reset. Open the source picker,
   press Back and confirm focus returns to the same action. Check the rail and search grid.
2. On the same TV, open one known TMDB poster and view artwork diagnostics. Use an
   authorised test account to compare direct artwork with the staging relay after the
   relay has been deployed. Record the category or status and whether a poster rendered.
3. On a title with a working local or TorrServer variant and a failed online catalogue,
   confirm the results describe the partial search and allow choosing the working source.

Use the separately verified APK and the corresponding staging web ZIP. Keep the
Beta 100 APK and an app backup before installation. Android rejects an ordinary APK
downgrade; if rollback is needed, rebuild the known-good Beta 100 source with the same
signer and a higher version code or restore that source to the staging web path.

For the Beta 31 delta, test one staging update from Profile through installer cancellation and confirmation on TV after a manifest is published. Verify the video options and next-episode countdown using a multilingual series with two playable episodes.

Beta 30 delta for Xiaomi TV: update over Beta 29 from Downloader, play an episode and force-close during playback, then reopen and check its resume position. Check one configured source with captions and verify the existing hardware Back behavior.

For Beta 29, verify in-place update from Alpha 3, an episode launched from its source card, and resume on a second staging device. Recheck overlay Back visibility only for this changed playback path. Test browser QR remote after the isolated migration is applied.

## Beta 22 acceptance additions

- On iPhone and TV, verify the detail artwork and resume CTA in both orientations, then navigate Discovery cards and return focus.
- On physical TV, verify nested season Back, scroll and both keyboard modes.
- With trusted Companion HTTPS, expire a source and confirm Retry keeps the position for the unchanged version. Confirm a replaced file requires explicit version selection.

## Beta 21+ acceptance additions

- On iPhone and TV, check calendar focus, date labels and return to the same Home control, plus rename, duplicate preview and offline update.
- In isolated synthetic Staging accounts, check CAS refusal, release discovery and both QR directions. Companion remains independently releasable.

## Beta 21 integration additions

1. Update the installed iPhone PWA from Beta 20 with synthetic state. Check the offline shell, a retained queue and two dated viewings.
2. At TV width, switch poster size, navigate Discovery into a detail card and verify Back and focus. Repeat the previously unresolved shelf-editor scroll test on the physical TV.
3. On two synthetic accounts and isolated browser contexts, verify Organizer CAS, a conflict, account isolation, rewatch events and a one-use QR. Test Companion seek and expiry only with approved synthetic media.

- Verify Popular and Weekly Trends on hosted staging after the matching Edge deploy. Check filtering, an expired account session and focus return from Detail on TV.
- On TV and iPhone, change Home poster size and library spacing, exercise D-pad or touch, and verify the chosen sizes after restart.

- On two synthetic accounts/devices, update in place from Beta 20. Add a film to two collections, move it offline, remove it on another device and reconnect. Check that independent edits combine, two different reorders require a choice, and signing out or switching accounts hides the prior Organizer.

Prior user reports on Opera GX, iPhone PWA and Xiaomi Android TV are retained as evidence for the original staging builds. Chromium emulation and mocked Auth are recorded as automated checks only.

1. TV on the isolated staging build. Open **Настроить главную**, navigate down with the remote/cursor and confirm only the modal scrolls. Reorder a shelf, close and verify exact focus return. Briefly check the keyboard, source tabs, one queue action and one collection action.
2. One TV and one phone on the same trusted LAN. Pair in each QR direction using synthetic accounts and an approved Companion folder. Seek and retry a signed source, verify expiry and restore through a refreshed catalogue. Stop Companion and confirm access ends.
3. On installed iPhone staging PWA, update in place with saved synthetic data. Verify online and offline launch, library, session, progress, and the manual update control.
4. On two test devices, round-trip ratings, notes, latest episode marks and progress. Verify CAS with concurrent changes and account isolation. Verify collections and queue through their own backups. Repeat the cross-device test if their future cloud migration lands.

- On the Viewing Events build, replay one film and one episode, edit a date, remove an incorrect event and check the calendar and two-device sync without changing the watched flag.

Perform production rollout only after the separate release approval described in [the RC guide](BETA15-RELEASE-CANDIDATE.md).

## Beta 33 integration

Beta 33: verify backup and import on a clean emulator, then on one physical acceptance build check source navigation, track preferences and the installer flow once a release signer is approved.

## Beta 34 integration

After isolated migration tests, pair a phone on a TV, verify actual play/pause/seek during Media3, revoke access, and retry an expired catalog URL.


## Beta 35 integration

Use one staging APK to check the Home Engine shelf, source shortcut, primary detail actions and remote progress on a TV and phone. Repeat server workflows only for outstanding endpoints or formats. Keep the final signer and live updater acceptance separate.
