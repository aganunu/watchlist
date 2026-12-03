# Beta 102 Full Cinema

## Baseline and integration

Beta 101 was preserved in `dfc7c32b53358d27f2f1c7c65d804ae78f7cbc70`,
over PR #49 (`1b2e115a9c8414a464121895e90d8ab065a3a0f1`). The Beta 101
HTML hash and staging APK hash match the preceding handoff. Beta 36's
catalogue expiry, in-place detail indicator, filtered list expansion, focus,
modal deferral and playback guard are present in this base. The original
worktrees remain available.

The new rows plug into the existing Home shelf order, visibility settings,
poster-size CSS and carousel navigation. The local rows derive from the
existing queue, episode marks, viewing events and added items. Automatic
TMDB rows use the existing authenticated list operation, at most two
simultaneous requests near the viewport and an in-memory five-minute cache.
They suppress repeated TMDB titles and already-owned items. Popularity
indicates a metadata recommendation. Existing provider pickers still decide
whether video is available.

Discovery can append another page without rebuilding visible cards. An
in-memory return snapshot stores filters, rendered pages, scroll and the
exact detail trigger. It acts only for the same account. The next known
episode action is now grouped with the other primary controls. No data,
playback or Android package migration is required.

## Artwork diagnostics and staging gate

A remote-friendly diagnostic action checks a known public TMDB poster.
It independently reports the direct path before checking the staging-only
relay. Browser timeouts and decode failures are distinct from relay HTTP
statuses. The native information panel also reports Android System WebView
version and native TLS, DNS, HTTP or response-format categories. The
diagnostic output omits URLs, headers and credentials.

On the workstation the public poster resolved in DNS and returned HTTP
200, JPEG, 18,679 bytes, verified TLS and zero redirects. The staging
Supabase function list contained only `tmdb` v3 and the relay preflight
returned 404. One live GitHub Pages probe returned HTTP 503; Beta 80 is
the last verified public build. These checks do not determine why direct
images failed on the physical Xiaomi.

When a staging deploy is approved, deploy only the exact-path
`supabase/functions/tmdb-artwork` handler to `wrzzovcutvugibduwwjm`,
keeping gateway JWT verification and the handler's own session validation.
Verify the deployed project ref, allowed OPTIONS, 401 with no JWT, a
decoded JPEG from a synthetic staging account and rejection of an invalid
path. Confirm the active staged `tmdb` supports `catalog/list` with that
account before publishing the web shell. Verify the existing account-pairing
policies and CAS against synthetic users. Production project and keys are
outside this procedure.

## Focused physical acceptance

1. Install over the existing TV staging APK from the approved local transfer
   mechanism. Use the normal remote to enter an automatic shelf, open a
   detail, back out to the same poster and continue through the next row.
   Append one Discovery page and repeat the Back check.
2. Run the poster diagnostic on the same Xiaomi. After the staging relay is
   deployed, compare direct image rendering and the signed-in relay result.
   Record the recognised categories and whether the poster appears.
3. For a known source, simulate one configured provider being unavailable.
   Choose the remaining source, confirm actual video, seek and exit to the
   original detail action. The prior physical MP4, HLS and routine auth
   checks remain recorded in [the acceptance queue](MANUAL-ACCEPTANCE.md).

Keep the preceding APK for signer comparison. For Android rollback, rebuild
the known-good source at a higher version code with the existing signer.
The web rollback is a known-good staged shell with an incremented build
marker. Preserve the staged PWA identity and storage, and do not uninstall
to work around Android version checks.
