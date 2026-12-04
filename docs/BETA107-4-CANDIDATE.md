# Beta 107.4 — resilient open media discovery

- Previous confirmed TV Home and artwork behavior is preserved. No new deployment.
- When WDQS fails, exact TMDB identity is resolved using the Wikidata Action API search (`haswbstatement`) and independently validated in non-deprecated P4947 claims. Only P10 claims with a full-film role, not trailer, are used. The existing per-file license allowlist is unchanged. No general title matching.
- Wikidata queries are bounded, abortable, with credentials and referrers omitted. Commons metadata requests include `videoinfo/derivatives`; only explicitly returned same-file WebM VP9 variants up to 1080p on the official Wikimedia upload origin are accepted. Original remains selectable. No generated stream URLs in the dynamic provider.
- Browse is opt-in in the existing open-film picker. Up to ten pages of 24 candidate records, exact TMDB identity; no automatic playback and no claim that every candidate is playable. Per-file checks occur in the ordinary movie detail/online lookup. Returning to the picker restores page and focus.
- Documentation: https://www.wikidata.org/wiki/Wikidata:WikiProject_Movies/Properties and https://www.mediawiki.org/wiki/Extension:TimedMediaHandler/API .
- `CHECK_OPEN_MEDIA.cmd` invokes Node 18+ live diagnostics against the same embedded provider. Only a bounded prefix of video is read; the connection is canceled. No user data or external catalog keys are read. A successful response is not proof of decoder compatibility or TV playback.
- VersionCode 107004. Build locally against the trusted 107.2 staging APK; the existing signer and strict upgrade checks remain. No APK included, no main/production changes.
