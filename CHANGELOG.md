# Changelog

## Beta 31 media experience candidate

- Android staging updater verifies the archive and installed signer before system confirmation.
- Media3 exposes supported video settings and reuses Watchlist episode transitions.
- Older journal entries cannot restore an explicitly cleared position or a deleted library card.

## Beta 30 Native Playback candidate

- Durable Media3 checkpoints and a scoped HTTPS or approved loopback media transport.
- Browser fallback from Media3 errors and temporary single-file APK transfer for Downloader.

## Beta 29 Native Media candidate

- Imported the local Beta 28 Alpha 3 Android project and pinned the Gradle wrapper.
- Connected Android Media3 readiness and position to the shared playback checkpoint path.
- Integrated Beta 23 browser TV remote and nested dialogs with the published Beta 25.2 source.

## Beta 22 Media experience

- Add on-demand external Discovery and related titles with local ranking.
- Refresh detail artwork, ratings and episode resume.
- Restore stacked Tonight dialogs and refresh signed Home Engine source URLs without switching media versions.

## Beta 21+ integration

- Combine Identity, release discovery and modal focus under one PWA marker. Add editable display titles, a duplicate preview, a series release calendar and terminal CAS rejection handling.

## Beta 21 Integration

- Combine Organizer, Viewing Events, TMDB Discovery and Layout in one release candidate with a single PWA build marker.

## Beta 21 TMDB Discovery

- Add paged Popular and Weekly Trends lists for movies and series, backed by authenticated, rate-limited Edge requests.
## Beta 21 Layout

- Personalize Home poster sizes and library row spacing with local device preferences.

## Beta 21 Viewing Events

- Add rewatch events, date correction and deletion to the calendar without changing watched flags or progress.

## Beta 21 Organizer

- Sync signed-in collections, memberships, queue order and recommendation exclusions through the existing CAS operation.
- Keep device preferences local, preserve legacy records and retain tombstones against stale snapshots.

## Beta 20 integration

- Combined the Beta 15 RC with verified staging work on Discovery, Watch History, Media and TV UX, Organizer and Experience.
- Retained production backup, Auth and synchronization contracts, while keeping staged namespace and fixtures in the staging build.
- Kept companion deployment separate. The companion indexes selected folders and serves authenticated HTTPS ranges with the existing catalogue contract.

## Beta 33 integration

Beta 33: connected-source chooser, source management, shared URL expiration, Android JSON import/export, release signing and Media3 subtitle preferences.

## Beta 34 integration

Beta 34 adds Media3 remote commands with a separate receiver receipt, catalog-aware native Retry and opt-in single-source opening.


## Beta 35 integration

Added a Home Engine shelf based on actual catalogue entries and TTL, direct source settings on Home, earlier playback controls in details, optional resolution sorting, phone remote progress and distinct TorrServer diagnostics. The Windows runner and pinned TV browser fixtures are integrated into regression CI.
