# Watchlist project status

## Current local integration

Beta 106 Provider Catalogues and TV is the current local staging candidate. See [the acceptance matrix](BETA106-PROVIDER-CATALOGS.md) for the Xiaomi results, test evidence and next gates.

Beta 105 Complete Playback is the previous local candidate. See [the playback acceptance notes](BETA105-COMPLETE-PLAYBACK.md) and [the handoff](AGENT-HANDOFF.md). Published staging remains the separately verified Beta 80 build.

Beta 31 is stacked on Beta 30 (#44). It adds an Android staging updater, format-aware Media3 settings, episode navigation through the existing queue/source workflow and local journal reset protection.

Beta 30 is stacked on Beta 29 (#43). The Android candidate adds durable playback checkpoints, explicit browser fallback on Media3 error, scoped media transport and temporary APK transfer over a private LAN.

Beta 29 integrates the published Beta 25.2 source (`8c3bf3f`) with the recovered Beta 23 device work and the local Beta 28 Alpha 3 Android source. See [Android Native staging](ANDROID-NATIVE.md) for the build and playback contract.

Beta 22 candidate `codex/beta22-media-experience` is stacked on the exact Beta 21+ HEAD in #40. Companion stays in #41. The candidate combines Discovery, detail styling, the first managed nested flow and source renewal in one release.

Beta 21+ uses one integration branch, `codex/beta21-plus`, with exact ancestry from #36–39. The published Staging remains Beta 20 until the authenticated synthetic-account gate passes.

Beta 21 Integration incorporates the complete Beta 20 stack through #34 and the Layout change from #35. The stack remains separate from production. Both Discovery and Layout are present in the same application.

TMDB Discovery is stacked on Viewing Events. It needs a matching Edge version on the isolated staging backend before hosted acceptance.
The Layout branch is stacked on Viewing Events and can be reviewed independently of the proposed TMDB Edge change.

The Viewing Events branch is stacked on Organizer and tracks dated events separately from watched and progress.

Beta 21 Organizer is developed on a branch stacked on Beta 20 (#31). Collections, queue and recommendation exclusions now use the existing account CAS snapshot. Production and the published Beta 20 staging build are separate release gates.

Verified 2026-11-29.

| Line | Verified baseline | State |
|---|---|---|
| [Production](https://aganunu.github.io/watchlist/) | `9d0134d24061d295f3d8adab850f8b856b2d8209`, `beta15-pwa-1` | Main and Pages release unchanged |
| [Beta 15 RC](https://github.com/aganunu/watchlist/pull/29) | `1ea6a049c9559d2982cbe3b22dc2cd4f358e32aa` | Frozen Draft, 127 passing checks |
| [Companion v1](https://github.com/aganunu/watchlist/pull/30) | `22bfe54887e482805a284a592ea743f78632cef5` | Draft on RC; Chromium, Windows and PostgREST jobs passed |
| [Original Beta 20 staging](https://aganunu.github.io/watchlist-staging/) | `2c5cfade9e7ce7038b57e809f29e45bfe9e0250a`, `beta20-staging-experience1` | Published staging baseline, repository `aganunu/watchlist-staging` |
| [Beta 20 integration](https://github.com/aganunu/watchlist/pull/31) | `codex/beta20-staging-integration` | Separate line on RC; first full build passed 131 checks |

See [Feature inventory](FEATURE-INVENTORY.md), [Staging](STAGING.md), [Known issues](KNOWN-ISSUES.md), [Roadmap](ROADMAP.md), [Manual acceptance](MANUAL-ACCEPTANCE.md) and the [RC rollback guide](BETA15-RELEASE-CANDIDATE.md).

The Windows Chromium sample with 2,002 synthetic library items measured 137 ms for a rebuild and 6–31 ms for five filters, with 30 initial list rows. These are one-run local measurements, not physical TV benchmarks. The committed HTML increased from 369,453 bytes at the RC to 506,729 bytes at the integrated baseline.

## Beta 33 integration

Beta 33 is an integration candidate over Beta 32. The public updater is gated on release signer approval and a tested migration.

## Beta 34 integration

Beta 34 is based on Beta 33 Draft PR #47. Documentation, SQL and native control are in the Codex integration line.


## Beta 35 integration

Beta 35 is a stacked candidate over Draft #48. See [the Beta 35 notes](BETA35-MEDIA-EXPERIENCE.md) for restored work, implemented changes and reproducible test targets.
