# Source / Home Engine v1

This is stacked on PR #24 (base commit `05e70fac7b796b786f6663960bb4d6bbb0ed2d1d`). It relies on the Player v2 target keys, progress lifecycle, source replacement and retry. Review the child diff against `codex/player-v2-core`; after PR #24 lands, retarget the child to `main` before considering a merge.

The chooser emits a source reference. The resolver converts it to an HTTP(S) media descriptor or a native file descriptor. The player owns attachment, the local Object URL and teardown. A Home Engine reference carries an in-memory source ID. Resolution rechecks the exact movie or episode key, expiry and HTTPS compatibility, including on Retry. Standard URL and file choices remain available. Media access still depends on browser permissions, CORS and server support for the chosen format. The catalogue importer performs no network requests.

## Home Engine catalogue

Open a movie or episode, then select **Домашний каталог → Импортировать JSON**. Copy the key displayed next to the file control into the catalogue. A catalogue can contain several sources per position. Import replaces the current catalogue only after validation succeeds. Closing or refreshing the browser document discards the catalogue. The source chooser can also clear it explicitly.

```json
{
  "version": 1,
  "sources": [
    {
      "targetKey": "episode|tmdb:tv:8|1|3",
      "url": "https://media.example.test/episode-3.m3u8",
      "format": "hls",
      "expiresAt": "2030-01-01T00:00:00Z"
    }
  ]
}
```

`format` defaults to `auto`; alternatives are `hls`, `mp4`, and `webm`. `expiresAt` is optional. Duplicate rows for the same target and URL use the earliest declared expiration regardless of order. One explicit format can override `auto`; incompatible explicit formats invalidate the import. An active player keeps playing if the deadline passes; the next resolution, including Retry, checks expiry again. Import accepts up to 500 sources and a 256 KiB file. URLs with embedded username/password are rejected. Signed URLs can be supplied by the user and kept in memory. The application does not include the catalogue, source URLs or file metadata in routes, user state, cloud payloads or backups.

## Home

Home allocates cards in this order: Continue Watching, Favorites, then Top Rated. The most recent resumable episode represents each series in the Continue Watching shelf. Its other progress entries remain available through the series and episode flow. TMDB identity deduplicates aliases when known; the library ID is the fallback. The Tonight slot remains a separate user-selected shortcut. The library and its favorites view retain their full contents, and the storage schema is unchanged.

## Explicit connection to a home server

The pairing stage is stacked on PR #25. In the source chooser, paste the HTTPS URL of a trusted server's version-1 catalogue, then select **Подключить**. The same catalogue schema applies. Serve UTF-8 JSON with an `application/json` content type and allow the Watchlist origin via CORS. For a network-local server, its TLS certificate and the browser's Local Network Access rules must allow access. The client makes no network discovery requests.

The client makes an explicit GET without cookies, authentication headers or a referrer. Redirects are rejected. The read has an eight-second timeout and a 256 KiB byte limit. The previous catalogue stays in use if a response fails. Closing the chooser or starting another import aborts the pending connection. The endpoint is retained only in the current document for **Обновить подключённый каталог**. **Очистить каталог** or a successful local JSON import forgets the endpoint. Updating sources does not interrupt a currently attached player.

The endpoint can use a short-lived access code in its query string. The app sends that query only to the entered endpoint and excludes it from routes, backups, cloud sync and browser storage. Use a trusted server and ordinary narrow CORS rules. Account discovery, QR generation and remote provider integration remain separate steps.

## Device pairing through the account

This stage is stacked on PR #26 at `0c1c879462221970d3c9714f63d25c2fc499ac15`, which depends on PR #25 and Player v2 in PR #24. Review against `codex/home-engine-pairing`. The branch adds a standalone migration for invitations. It does not require changes to library or sync state. Apply the migration only after separate rollout approval.

1. On the sending device, sign in, open the source chooser and connect a trusted HTTPS catalogue. Choose **Сопряжение устройств через аккаунт → Разрешить передачу каталога на 5 минут**.
2. On the receiving device, sign in to the same account before opening the QR link. For a TV or browser without a scanner, open **Профиль → Подключение домашнего каталога** and enter the code. This screen can check whether the account has a pending invitation.
3. Select **Принять и подключить**. The local browser consumes the invitation, decrypts the address and fetches the catalogue directly. If the connection fails after consumption, create another code or enter the HTTPS address manually. Manual HTTPS, JSON import and direct video/file sources are still available.
4. **Отозвать ожидающие коды** removes this account's unconsumed invitations. **Отключить полученный каталог** clears the current document's received catalogue and prevents future source resolution from it. Playback already attached to a source may continue. Logout, account change or reload discards the received catalogue locally.

A 256-bit random code acts as the AES-GCM key. Supabase stores the SHA-256 lookup digest, IV, ciphertext, owner and server-defined five-minute expiry. The database never receives the original code, URL or catalogue contents. RLS scopes visibility, insertion, revocation and consumption to the signed-in owner. PostgREST consumes an invitation with one filtered DELETE returning the ciphertext. Expired rows are inaccessible to clients. Plan an administrative retention sweep before sustained rollout if expired rows accumulate.

The QR is generated locally by a vendored library. The link uses a fragment, which is removed immediately by the app and is not sent to the web server. Treat the QR and text code as private until used or expired. The receiver must have network access to the same HTTPS catalogue and media server. TLS trust, CORS and Local Network Access permissions still apply. There is no permanent device registry, automatic LAN discovery, background reconnection or remote revocation of a catalogue already fetched.

`npm test` includes a PostgreSQL policy test using in-memory PGlite with synthetic users, and Chromium tests with all external endpoints intercepted. Use a disposable Supabase project to verify PostgREST integration before production rollout. Physical QR scanning, iPhone standalone behavior and TV input remain manual acceptance.

## TV displays the QR

This integration stage is stacked on PR #27 at `de30600def71cb804c758938cf1050397697fd20`. The code reuses the existing HTTPS catalogue, Player and manual/QR pairing flows. PR #23 is independent.

1. Sign in to the same account on both devices. On the TV, open **Профиль → Подключение домашнего каталога → Показать QR на этом устройстве**.
2. Scan the QR with the phone. Use the existing catalogue address if available in that tab, or enter the trusted HTTPS address, then select **Разрешить передачу каталога**.
3. Select **Подключить полученный каталог** on the TV. The catalogue is fetched by the TV directly, so its browser still needs TLS trust, CORS and network access. Both devices keep the manual alternative.

The TV creates a five-minute server-side placeholder keyed by the digest of its random code. The phone can fill it only once, only as the same authenticated owner, and only before expiry. The database receives AES-GCM ciphertext. The TV checks for readiness only while visible and online, then consumes the invitation once after local confirmation. The QR and credentials remain ephemeral. Logout or account change invalidates pending requests in the tab. Closing a screen discards its local request, and the explicit **Отменить запрос** action additionally attempts server-side revocation. An offer already approved before a cancellation or account switch can remain on the server until expiry.

Apply the receiver migration in a disposable environment first. The CI integration job launches the Supabase PostgREST image and PostgreSQL on a private runner network with synthetic users and an ephemeral signing key. It exercises genuine HTTP under RLS and concurrent requests. It does not reproduce hosted Auth or Supabase's gateway configuration. The Chromium worker test uses locally served fixtures and verifies an actual SW update, offline shell reload and session restore without retaining payload fragments.

The operator can run `supabase/maintenance/clear_expired_home_invites.sql` as the DB owner. Each invocation removes up to 500 expired invitations, skips rows locked by another transaction and leaves live rows intact. For sustained rollout, schedule this statement separately in Supabase Cron or an existing DB maintenance job. The migration adds an expiry index and creates no schedule or public maintenance endpoint. No production migration or maintenance job was run for this PR.
