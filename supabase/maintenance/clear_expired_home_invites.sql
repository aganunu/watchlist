-- Run as the DB owner in a separately approved maintenance job.
-- Each invocation is bounded and can safely overlap another invocation.
with expired as (
  select id
  from public.watchlist_home_invites
  where expires_at <= statement_timestamp()
  order by expires_at, id
  limit 500
  for update skip locked
), removed as (
  delete from public.watchlist_home_invites as invites
  using expired
  where invites.id = expired.id
    and invites.expires_at <= statement_timestamp()
  returning 1
)
select count(*) as removed from removed;
