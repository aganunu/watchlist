alter table public.watchlist_home_invites
  add column awaiting_sender boolean not null default false,
  add constraint home_invite_placeholder_check check (
    not awaiting_sender or (iv = repeat('A', 16) and ciphertext = repeat('A', 22))
  );

grant insert (awaiting_sender), update (awaiting_sender, iv, ciphertext)
  on table public.watchlist_home_invites to authenticated;

create policy home_invites_approve_live_request
  on public.watchlist_home_invites for update to authenticated
  using (
    owner_id = (select auth.uid()) and awaiting_sender and expires_at > statement_timestamp()
  )
  with check (
    owner_id = (select auth.uid()) and not awaiting_sender and expires_at > statement_timestamp()
  );

create index watchlist_home_invites_retention_idx
  on public.watchlist_home_invites (expires_at, id);
