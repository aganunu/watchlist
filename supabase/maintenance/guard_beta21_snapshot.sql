-- Stage in an isolated project after testing old writers and recording a rollback.
-- A writer with even the current revision must preserve Beta 21 objects and tombstones.
create function public.guard_beta21_watchlist_snapshot()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  field text;
  bucket text;
  record_id text;
  record_value jsonb;
  member_id text;
  member_value jsonb;
  old_bucket jsonb;
begin
  foreach field in array array['organizerV1', 'viewingEvents', 'libraryAliases'] loop
    if jsonb_typeof(old.state -> field) = 'object'
       and jsonb_typeof(new.state -> field) is distinct from 'object' then
      raise exception 'watchlist_client_update_required' using errcode = '23514';
    end if;
  end loop;

  if jsonb_typeof(old.state -> 'libraryAliases') = 'object' then
    if exists (
      select 1 from jsonb_object_keys(old.state -> 'libraryAliases') as prior(id)
      where not ((new.state -> 'libraryAliases') ? prior.id)
    ) then
      raise exception 'watchlist_alias_loss' using errcode = '23514';
    end if;
  end if;

  foreach bucket in array array['queue', 'hidden', 'collections', 'viewingEvents'] loop
    if bucket = 'viewingEvents' then
      old_bucket := old.state -> bucket;
    else
      old_bucket := old.state -> 'organizerV1' -> bucket;
    end if;
    if jsonb_typeof(old_bucket) is distinct from 'object' then continue; end if;

    for record_id, record_value in select key, value from jsonb_each(old_bucket) loop
      if record_value -> 'deleted' = 'true'::jsonb then
        if (case when bucket = 'viewingEvents' then new.state #> array[bucket, record_id, 'deleted']
                 else new.state #> array['organizerV1', bucket, record_id, 'deleted'] end)
           is distinct from 'true'::jsonb then
          raise exception 'watchlist_tombstone_loss' using errcode = '23514';
        end if;
      elsif bucket = 'collections' and jsonb_typeof(record_value -> 'members') = 'object'
          and new.state #> array['organizerV1', bucket, record_id, 'deleted'] is distinct from 'true'::jsonb then
        for member_id, member_value in select key, value from jsonb_each(record_value -> 'members') loop
          if member_value -> 'deleted' = 'true'::jsonb
             and new.state #> array['organizerV1', bucket, record_id, 'members', member_id, 'deleted'] is distinct from 'true'::jsonb then
            raise exception 'watchlist_tombstone_loss' using errcode = '23514';
          end if;
        end loop;
      end if;
    end loop;
  end loop;
  return new;
end;
$$;

create trigger guard_beta21_watchlist_snapshot
before update of state on public.watchlist_state
for each row execute function public.guard_beta21_watchlist_snapshot();

revoke all on function public.guard_beta21_watchlist_snapshot() from public, anon, authenticated;
