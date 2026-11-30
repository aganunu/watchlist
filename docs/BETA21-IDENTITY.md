# Beta 21 library identity and CAS compatibility

An exact TMDB ID and matching media type are sufficient to consolidate duplicate user-added cards during a backup merge. The currently installed title and year remain canonical. Alternate typed library IDs resolve through a bounded alias map. Cycles, cross-media edges and aliases that would shadow a different live TMDB identity are rejected. If one raw library ID identifies two different TMDB titles, backup merge stops and CAS opens a conflict. It is not safe to infer a match by title similarity.

Favorites, watched flags, Organizer records, playback references and dated history can follow those aliases. Equal metadata is deduplicated; conflicting values remain stored under distinct IDs while the canonical value is displayed. A confirmed TMDB correction rekeys only progress explicitly tied to the same library item. Unowned global TMDB progress cannot safely be reassigned.

The staging-only deployment candidate in `supabase/maintenance/guard_beta21_snapshot.sql` rejects omission of known Beta 21 objects, loss of alias keys and resurrection of tombstoned records, even from older clients which have the latest revision. It uses the existing CAS/RLS; it does not replace either. PGlite exercises the trigger and revision atomicity. Older server instances cannot enforce this contract. An installer must review the hosted compatibility matrix and rollback. The rollback removes the trigger and function only; each protected JSON field stays in the snapshot.

Live records in unrelated fields retain their existing full-restore behavior. General support for arbitrary new snapshot fields and automated matching before a reliable identity is known remain separate from this guard.
