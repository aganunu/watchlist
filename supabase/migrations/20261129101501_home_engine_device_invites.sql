create table public.watchlist_home_invites (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{43}$'),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  iv text not null check (iv ~ '^[A-Za-z0-9_-]{16}$'),
  ciphertext text not null check (
    length(ciphertext) between 22 and 5500 and ciphertext ~ '^[A-Za-z0-9_-]+$'
  ),
  expires_at timestamptz not null default (statement_timestamp() + interval '5 minutes')
);

create index watchlist_home_invites_owner_expiry_idx
  on public.watchlist_home_invites (owner_id, expires_at desc);

alter table public.watchlist_home_invites enable row level security;
revoke all on table public.watchlist_home_invites from public, anon, authenticated;
grant select, delete on table public.watchlist_home_invites to authenticated;
grant insert (id, iv, ciphertext) on table public.watchlist_home_invites to authenticated;

create policy home_invites_select_live_owner
  on public.watchlist_home_invites for select to authenticated
  using (owner_id = (select auth.uid()) and expires_at > statement_timestamp());

create policy home_invites_insert_owner
  on public.watchlist_home_invites for insert to authenticated
  with check (owner_id = (select auth.uid()));

-- The client consumes a code with one DELETE … RETURNING before it fetches the catalogue.
-- Revocation uses the same operation without an ID filter, still scoped to the caller.
create policy home_invites_delete_live_owner
  on public.watchlist_home_invites for delete to authenticated
  using (owner_id = (select auth.uid()) and expires_at > statement_timestamp());
