-- Durable receiver credentials remain independent of short-lived remote capabilities.
create table watchlist_device.trusted_receivers (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 64),
  kind text not null check (kind in ('tv','desktop')),
  receiver_hash bytea not null,
  last_seen_at timestamptz,
  available_at timestamptz,
  last_cast_at timestamptz
);
alter table watchlist_device.trusted_receivers enable row level security;
revoke all on watchlist_device.trusted_receivers from public, anon, authenticated;
create index trusted_receivers_owner on watchlist_device.trusted_receivers(owner_id);

create table watchlist_device.cast_requests (
  id uuid primary key,
  receiver_id uuid not null references watchlist_device.trusted_receivers(id) on delete cascade,
  media_type text not null check (media_type in ('movie','tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  expires_at timestamptz not null,
  status text not null check (status in ('pending','accepted','declined','cancelled'))
);
alter table watchlist_device.cast_requests enable row level security;
revoke all on watchlist_device.cast_requests from public, anon, authenticated;
create index cast_requests_receiver_expiry on watchlist_device.cast_requests(receiver_id,expires_at);
alter table watchlist_device.remote_sessions add column trusted_receiver_id uuid
  references watchlist_device.trusted_receivers(id) on delete cascade;
create index remote_sessions_trusted_receiver on watchlist_device.remote_sessions(trusted_receiver_id)
  where trusted_receiver_id is not null;

create function public.watchlist_trusted_devices(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  account uuid := auth.uid();
  moment timestamptz := clock_timestamp();
  receiver watchlist_device.trusted_receivers%rowtype;
  request watchlist_device.cast_requests%rowtype;
  receiver_id uuid;
  request_id uuid;
  secret uuid;
  proof bytea;
  label text;
  result jsonb;
  pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if account is null then raise insufficient_privilege; end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or pg_column_size(p_payload)>1024 then
    return jsonb_build_object('status','invalid');
  end if;

  if p_action='register' then
    label := btrim(coalesce(p_payload->>'name',''));
    if length(label) not between 1 and 64 or label ~ '([[:cntrl:]]|://)'
      or coalesce(p_payload->>'kind','') not in ('tv','desktop') then return jsonb_build_object('status','invalid'); end if;
    perform pg_advisory_xact_lock(hashtextextended('watchlist:trusted:'||account::text,0));
    if (select count(*) from watchlist_device.trusted_receivers where owner_id=account)>=8 then
      return jsonb_build_object('status','limit');
    end if;
    receiver_id:=gen_random_uuid();secret:=gen_random_uuid();
    insert into watchlist_device.trusted_receivers(id,owner_id,name,kind,receiver_hash)
    values (receiver_id,account,label,p_payload->>'kind',sha256(convert_to(secret::text,'UTF8')));
    return jsonb_build_object('status','registered','id',receiver_id,'key',secret);
  end if;

  if p_action='list' then
    select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'kind',d.kind,'seenAt',d.last_seen_at,
      'available',coalesce(d.available_at>moment-interval '12 seconds',false),
      'sessions',(select count(*) from watchlist_device.remote_sessions s
        where s.trusted_receiver_id=d.id and s.approved_at is not null and s.expires_at>moment))
      order by d.last_seen_at desc nulls last,d.id),'[]'::jsonb)
    into result from watchlist_device.trusted_receivers d where d.owner_id=account;
    return jsonb_build_object('status','ok','devices',result);
  end if;

  if coalesce(p_payload->>'id','') !~ pattern then return jsonb_build_object('status','invalid'); end if;
  receiver_id:=(p_payload->>'id')::uuid;
  select * into receiver from watchlist_device.trusted_receivers d
    where d.id=receiver_id and d.owner_id=account for update;
  if not found then return jsonb_build_object('status','unavailable'); end if;
  moment:=clock_timestamp();

  if p_action='revoke' then
    delete from watchlist_device.trusted_receivers d where d.id=receiver_id;
    return jsonb_build_object('status','revoked');
  end if;

  if p_action='send' then
    if receiver.available_at is null or receiver.available_at<=moment-interval '12 seconds' then
      return jsonb_build_object('status','offline');
    end if;
    if coalesce(p_payload->>'mediaType','') not in ('movie','tv')
      or coalesce(p_payload->>'tmdbId','') !~ '^[1-9][0-9]{0,8}$' then return jsonb_build_object('status','invalid'); end if;
    if receiver.last_cast_at>moment-interval '2 seconds' or exists(select 1 from watchlist_device.cast_requests c
      where c.receiver_id=receiver.id and status='pending' and expires_at>moment) then
      return jsonb_build_object('status','busy');
    end if;
    delete from watchlist_device.cast_requests c
      where c.receiver_id=receiver.id and expires_at<=moment-interval '5 minutes';
    request_id:=gen_random_uuid();
    insert into watchlist_device.cast_requests(id,receiver_id,media_type,tmdb_id,expires_at,status)
      values(request_id,receiver.id,p_payload->>'mediaType',(p_payload->>'tmdbId')::integer,moment+interval '60 seconds','pending');
    update watchlist_device.trusted_receivers d set last_cast_at=moment where d.id=receiver.id;
    return jsonb_build_object('status','pending','request',request_id);
  end if;

  if p_action in ('status','cancel','decide') then
    if coalesce(p_payload->>'request','') !~ pattern then return jsonb_build_object('status','invalid'); end if;
    request_id:=(p_payload->>'request')::uuid;
    select * into request from watchlist_device.cast_requests c
      where c.id=request_id and c.receiver_id=receiver.id;
    if not found then return jsonb_build_object('status','unavailable'); end if;
    if request.status='pending' and request.expires_at<=moment then return jsonb_build_object('status','expired'); end if;
    if p_action='status' then return jsonb_build_object('status',request.status); end if;
    if p_action='cancel' then
      if request.status='pending' then
        update watchlist_device.cast_requests c set status='cancelled' where c.id=request_id;
        return jsonb_build_object('status','cancelled');
      end if;
      return jsonb_build_object('status',request.status);
    end if;
  end if;

  if coalesce(p_payload->>'key','') !~ pattern then return jsonb_build_object('status','unavailable'); end if;
  proof:=sha256(convert_to(p_payload->>'key','UTF8'));
  if receiver.receiver_hash<>proof then return jsonb_build_object('status','unavailable'); end if;
  if p_action='poll' then
    update watchlist_device.trusted_receivers d set last_seen_at=moment,
      available_at=case when p_payload->'ready'='true'::jsonb then moment end
      where d.id=receiver.id;
    delete from watchlist_device.cast_requests c
      where c.receiver_id=receiver.id and expires_at<=moment-interval '5 minutes';
    delete from watchlist_device.remote_sessions s
      where s.trusted_receiver_id=receiver.id and expires_at<=moment;
    if p_payload->'ready'='true'::jsonb then
      select jsonb_build_object('request',c.id,'mediaType',c.media_type,'tmdbId',c.tmdb_id)
        into result from watchlist_device.cast_requests c where c.receiver_id=receiver.id and c.status='pending'
        and c.expires_at>moment order by c.expires_at limit 1;
    end if;
    return jsonb_build_object('status','ready','cast',result);
  end if;
  if p_action='decide' and request.status='pending' then
    label:=case when p_payload->'accept'='true'::jsonb then 'accepted' else 'declined' end;
    update watchlist_device.cast_requests c set status=label where c.id=request.id;
    return jsonb_build_object('status',label);
  end if;
  if p_action='bind_remote' then
    if coalesce(p_payload->>'remote','') !~ pattern or coalesce(p_payload->>'remoteKey','') !~ pattern then
      return jsonb_build_object('status','invalid');
    end if;
    update watchlist_device.remote_sessions s set trusted_receiver_id=receiver.id
      where s.id=(p_payload->>'remote')::uuid and s.owner_id=account and s.expires_at>moment
        and s.approved_at is null and s.trusted_receiver_id is null
        and s.receiver_hash=sha256(convert_to(p_payload->>'remoteKey','UTF8'));
    return jsonb_build_object('status',case when found then 'bound' else 'unavailable' end);
  end if;
  return jsonb_build_object('status','unavailable');
end;
$$;
revoke all on function public.watchlist_trusted_devices(text,jsonb) from public, anon;
grant execute on function public.watchlist_trusted_devices(text,jsonb) to authenticated;
