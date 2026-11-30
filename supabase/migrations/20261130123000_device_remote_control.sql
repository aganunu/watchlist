create schema if not exists watchlist_device;
revoke all on schema watchlist_device from public, anon, authenticated;

create table watchlist_device.remote_sessions (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  receiver_hash bytea not null,
  sender_hash bytea,
  joined_at timestamptz,
  approved_at timestamptz,
  expires_at timestamptz not null,
  last_seq integer not null default 0,
  last_sent_at timestamptz,
  command jsonb,
  playback jsonb
);
revoke all on table watchlist_device.remote_sessions from public, anon, authenticated;
create index remote_sessions_owner_expiry on watchlist_device.remote_sessions(owner_id, expires_at);
create index remote_sessions_expiry on watchlist_device.remote_sessions(expires_at);

create function public.watchlist_remote_control(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  account uuid := auth.uid();
  moment timestamptz := clock_timestamp();
  session_id uuid;
  secret uuid;
  proof bytea;
  row_data watchlist_device.remote_sessions%rowtype;
  receiver boolean;
  sender boolean;
  action_name text;
  seq integer;
  seconds integer;
  duration integer;
  result jsonb;
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if account is null then raise insufficient_privilege; end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or pg_column_size(p_payload) > 1024 then
    return jsonb_build_object('status','invalid');
  end if;

  if p_action = 'list' then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'joinedAt', joined_at, 'approvedAt', approved_at,
      'deviceType', 'tv', 'expiresAt', expires_at) order by expires_at desc), '[]'::jsonb)
    into result from watchlist_device.remote_sessions where owner_id = account and expires_at > moment;
    return jsonb_build_object('status','ok','sessions',result);
  end if;

  if p_action = 'create' then
    -- Serialize per-account creation so concurrent requests cannot exceed the limit.
    perform pg_advisory_xact_lock(hashtextextended('watchlist:remote:' || account::text, 0));
    delete from watchlist_device.remote_sessions where owner_id = account and expires_at <= moment;
    if (select count(*) from watchlist_device.remote_sessions where owner_id = account) >= 3 then
      return jsonb_build_object('status','limit');
    end if;
    session_id := gen_random_uuid();
    secret := gen_random_uuid();
    insert into watchlist_device.remote_sessions(id, owner_id, receiver_hash, expires_at)
    values (session_id, account, sha256(convert_to(secret::text, 'UTF8')), moment + interval '5 minutes')
    returning expires_at into moment;
    return jsonb_build_object('status','waiting','id',session_id,'key',secret,'expiresAt',moment);
  end if;

  if coalesce(p_payload->>'id','') !~ uuid_pattern then return jsonb_build_object('status','invalid'); end if;
  session_id := (p_payload->>'id')::uuid;
  select * into row_data from watchlist_device.remote_sessions
    where id = session_id and owner_id = account for update;
  moment := clock_timestamp();
  if not found or row_data.expires_at <= moment then return jsonb_build_object('status','unavailable'); end if;
  if p_action = 'revoke_own' then
    delete from watchlist_device.remote_sessions where id = session_id;
    return jsonb_build_object('status','revoked');
  end if;
  if p_action = 'join' then
    if row_data.sender_hash is not null then return jsonb_build_object('status','unavailable'); end if;
    secret := gen_random_uuid();
    update watchlist_device.remote_sessions set sender_hash = sha256(convert_to(secret::text, 'UTF8')),
      joined_at = moment where id = session_id;
    return jsonb_build_object('status','pending','id',session_id,'key',secret,'expiresAt',row_data.expires_at);
  end if;

  if coalesce(p_payload->>'key','') !~ uuid_pattern then return jsonb_build_object('status','invalid'); end if;
  proof := sha256(convert_to(p_payload->>'key', 'UTF8'));
  receiver := row_data.receiver_hash = proof;
  sender := coalesce(row_data.sender_hash = proof, false);
  if not receiver and not sender then return jsonb_build_object('status','unavailable'); end if;
  if p_action = 'revoke' then
    delete from watchlist_device.remote_sessions where id = session_id;
    return jsonb_build_object('status','revoked');
  end if;
  if p_action = 'approve' and receiver and row_data.sender_hash is not null and row_data.approved_at is null then
    update watchlist_device.remote_sessions set approved_at = moment, expires_at = moment + interval '15 minutes'
      where id = session_id returning * into row_data;
    return jsonb_build_object('status','approved','expiresAt',row_data.expires_at);
  end if;
  if row_data.approved_at is null then
    return jsonb_build_object('status',case when row_data.sender_hash is null then 'waiting' else 'pending' end);
  end if;

  if p_action = 'send' and sender then
    if coalesce(p_payload->>'seq','') !~ '^[1-9][0-9]{0,8}$' then return jsonb_build_object('status','invalid'); end if;
    seq := (p_payload->>'seq')::integer;
    if seq <= row_data.last_seq then return jsonb_build_object('status','replayed'); end if;
    if row_data.last_sent_at > moment - interval '750 milliseconds' then return jsonb_build_object('status','busy'); end if;
    if row_data.command is not null and row_data.last_sent_at > moment - interval '10 seconds' then
      return jsonb_build_object('status','busy');
    end if;
    action_name := p_payload->>'command';
    if action_name in ('play','pause','stop','rewind','forward','previous','next') then
      result := jsonb_build_object('name',action_name);
    elsif action_name = 'seek' and coalesce(p_payload->>'seconds','') ~ '^[0-9]{1,6}$' then
      seconds := (p_payload->>'seconds')::integer;
      result := jsonb_build_object('name','seek','seconds',seconds);
    elsif action_name = 'open' and p_payload->>'mediaType' in ('movie','tv')
      and coalesce(p_payload->>'tmdbId','') ~ '^[1-9][0-9]{0,8}$' then
      result := jsonb_build_object('name','open','mediaType',p_payload->>'mediaType','tmdbId',(p_payload->>'tmdbId')::integer);
    else
      return jsonb_build_object('status','invalid');
    end if;
    update watchlist_device.remote_sessions set last_seq = seq, last_sent_at = moment,
      command = result where id = session_id;
    return jsonb_build_object('status','sent');
  end if;
  if p_action = 'poll' and receiver then
    result := case when p_payload->'ready' = 'true'::jsonb and row_data.last_sent_at > moment - interval '10 seconds' then row_data.command end;
    -- Removing the command under the row lock means a lost response cannot replay it.
    seconds := case when coalesce(p_payload->>'position','') ~ '^[0-9]{1,6}$' then (p_payload->>'position')::integer end;
    duration := case when coalesce(p_payload->>'duration','') ~ '^[0-9]{1,6}$' then (p_payload->>'duration')::integer end;
    update watchlist_device.remote_sessions set command = case when result is not null or row_data.last_sent_at <= moment - interval '10 seconds' then null else row_data.command end,
      playback = jsonb_build_object('playing',p_payload->'playing' = 'true'::jsonb,'position',seconds,'duration',duration,
        'seenAt',moment)
      where id = session_id;
    return jsonb_build_object('status','approved','command',result,'expiresAt',row_data.expires_at);
  end if;
  if p_action = 'status' and sender then
    return jsonb_build_object('status','approved','playback',row_data.playback,'expiresAt',row_data.expires_at);
  end if;
  return jsonb_build_object('status','invalid');
end;
$$;
revoke all on function public.watchlist_remote_control(text,jsonb) from public, anon;
grant execute on function public.watchlist_remote_control(text,jsonb) to authenticated;
