# Viewing events

`watchlist_v3.viewingEvents` stores dated movie and episode events separately from the watched flag and Player checkpoints. Legacy records with a known date appear once under deterministic IDs. Undated watched flags contribute no synthetic dates. New records use unique event IDs and the base library identity plus season/episode. Repeated completion signals for the same target within one minute are suppressed. Separate viewings at different dates remain distinct.

The calendar and monthly statistics use live events. Date correction and deletion affect the event only. A deletion keeps its ID as a tombstone. The CAS resolver joins changes to different IDs and refuses competing edits of one event, while a tombstone blocks resurrection of the same ID. Full version-1 backup supports the new field; old backups remain valid. No schema change is needed.

At roughly 200–400 bytes per event depending on titles and keys, 1,000 live events add approximately 0.2–0.4 MB to a full snapshot before compression. Measure usage before adding retention. Automatically pruning tombstones could revive deleted events on stale devices. The one-minute guard suppresses duplicate signals on a single device; independently created events on two offline devices remain separate records.
