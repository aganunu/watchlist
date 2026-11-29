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

`format` defaults to `auto`; alternatives are `hls`, `mp4`, and `webm`. `expiresAt` is optional. Duplicate rows for the same target and URL use the earliest declared expiration regardless of order. One explicit format can override `auto`; incompatible explicit formats invalidate the import. An active player keeps playing if the deadline passes; the next resolution, including Retry, checks expiry again. Import accepts up to 500 sources and a 256 KiB file. URLs with embedded username/password are rejected. Signed URLs can be supplied by the user and kept in memory. The application does not include the catalogue, source URLs or file metadata in routes, user state, cloud payloads or backups. Discovery, pairing and remote providers are deferred.

## Home

Home allocates cards in this order: Continue Watching, Favorites, then Top Rated. The most recent resumable episode represents each series in the Continue Watching shelf. Its other progress entries remain available through the series and episode flow. TMDB identity deduplicates aliases when known; the library ID is the fallback. The Tonight slot remains a separate user-selected shortcut. The library and its favorites view retain their full contents, and the storage schema is unchanged.
