# TMDB catalog v1

Global Search offers popular and weekly trending movies and series through the existing authenticated TMDB Edge transport. Results are paged, exclude known library entries and explicitly hidden titles, and open the existing detail route. TMDB metadata does not confirm playable video or release availability. The in-memory page cache holds at most 24 pages for five minutes and is excluded from snapshots. Switching filters or closing the modal aborts the pending request. Stale requests cannot render in a different account.

The Edge allowlist adds a single operation, `catalog/list`, with fixed media and list enums and integer page 1–10. It derives request paths from constants and validated fields. No URL, API token or provider can be supplied by the client. Normal gateway verification and the authenticated-user lookup remain required. The discovery budget is 20 calls per minute per user and 300 per isolate, with HTTP 429. This is a local guard whose counters reset on isolate restart. A future global quota needs an explicit shared design.

Release prerequisite: deploy and verify the Edge change in the designated staging project only after review. Until then an older Edge version returns a clear unavailable state and existing Search, Detail and playback work as before. The new catalogue is a first slice. Upcoming releases, similar titles, editorial or thematic collections and a release calendar remain separate work.

## Release lists increment

The separate Releases branch extends the existing catalogue modal with recent releases and announced premieres for both media types. The Edge derives date windows server-side in UTC (recent 90 days through today, upcoming tomorrow through 180 days). Genre, year and minimum TMDB rating are allowlisted release-only parameters. Premiere dates describe catalog metadata; the Player still needs an available source. Episode schedules, similar titles and personalised external recommendations remain separate.

References [TMDB Discover Movie](https://developer.themoviedb.org/reference/discover-movie) and [TMDB Discover TV](https://developer.themoviedb.org/reference/discover-tv).
