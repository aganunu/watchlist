-- Roll back only the Beta 21 write guard. User snapshots and policies are retained.
drop trigger if exists guard_beta21_watchlist_snapshot on public.watchlist_state;
drop function if exists public.guard_beta21_watchlist_snapshot();
