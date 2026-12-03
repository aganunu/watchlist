# Known issues and release gates

The Android updater currently uses the staging channel only. The public staging update manifest still must be published. Native Media3 quality controls appear only for supported adaptive tracks. Native source-origin restrictions continue to apply.

Beta 30 Media3 requires same-origin HLS resources and rejects redirects. Media3 errors can fall back explicitly to the browser player. Hosted Auth and device-RPC acceptance are still pending. The LAN APK helper starts only on demand.

Beta 29 browser control requires the scoped remote RPC in staging. The Android bridge reports a checkpoint on Activity return. Process-death recovery, hosted cloud checks and Android TV physical acceptance remain separate gates.

Beta 22 personalised recommendations require useful local signals and TMDB access. The Edge budget is per isolate. The nested controller currently manages the Tonight series/season flow. JQuery or external modal code was not imported. Jellyfin credentials and playback integrations remain outside this build.

The release calendar uses the existing TMDB next/last episode fields for up to 24 favourites and therefore omits series without dates or an identity. Unknown or contradictory duplicate IDs require correction first. Hosted SQL compatibility still needs verification before applying the guard.

Hosted authenticated acceptance requires dedicated synthetic accounts. The merged feature set is available for automated acceptance. Public staging has advanced to Beta 25.2.

The TMDB Discovery Edge quota is per isolate. It does not provide a global project-wide cap and resets when the isolate restarts.

The Organizer tombstones protect upgraded clients using CAS and stable record IDs. A pre-upgrade client explicitly replacing the entire snapshot can still remove an unknown field. The app keeps tombstones and does not garbage-collect them without a safe retention policy. Title/year edits and duplicate consolidation still need a general identity alias model.

- A physical Xiaomi TV previously scrolled the page behind the home shelf editor. The integrated modal freezes its backdrop, keeps focus inside, and exposes pagination and explicit scroll actions. Repeat only that changed route during physical acceptance.
- The earlier manifest HTTP 401 belonged to the private preview host. The two GitHub Pages paths serve different manifests. The managed runtime still needs a real-device update test.
- The built-in keyboard, themes and PWA behaviors have prior physical staging reports. Those reports do not verify the integrated build.
- Viewing-event retention and cross-device duplicate detection remain open. The staged implementation suppresses repeated local completion signals for one target within a minute.
- The next-episode view uses known seasons and counts. Actual release date and playable source must be checked separately.
- Use trusted certificates and exact origins for Companion. Android TV trust stores, browser Local Network Access and native codecs can restrict use.

## Beta 33 integration

Beta 33: Android Debug cannot be published as a trusted update channel. Native remote execution, real media servers and hosted backend acceptance remain open.

## Beta 34 integration

Beta 34: native remote requires the new staging RPC. Trusted devices and title requests require the companion registry migration on the same backend. A receiver that is playing natively does not accept incoming titles until it is available again.


## Beta 35 integration

Catalogue presence and a valid expiry time do not prove that the media server can deliver bytes. Mismatched or unavailable resources still fail at source validation. The TV fixture exercises packaged navigation logic in Chromium and does not replace physical Xiaomi TV acceptance.
