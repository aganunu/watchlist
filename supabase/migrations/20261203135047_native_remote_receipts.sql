-- Native playback extends the existing consent/capability protocol.
-- Older clients can continue using watchlist_remote_control unchanged.
alter table watchlist_device.remote_sessions
  add column native_state jsonb,
  add column native_delivery integer,
  add column native_receipt jsonb;

create function public.watchlist_remote_media(p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  account uuid := auth.uid();
  session_id uuid;
  proof bytea;
  session_row watchlist_device.remote_sessions%rowtype;
  result jsonb;
  moment timestamptz;
  ttl integer;
  title text;
  seq integer;
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if account is null then raise insufficient_privilege; end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or pg_column_size(p_payload) > 1024
    or coalesce(p_payload->>'id','') !~ uuid_pattern or coalesce(p_payload->>'key','') !~ uuid_pattern then
    return jsonb_build_object('status','invalid');
  end if;
  session_id := (p_payload->>'id')::uuid;
  proof := sha256(convert_to(p_payload->>'key','UTF8'));
  select * into session_row from watchlist_device.remote_sessions
    where id = session_id and owner_id = account for update;
  moment := clock_timestamp();
  if not found or session_row.expires_at <= moment then
    return jsonb_build_object('status','unavailable');
  end if;

  if p_action = 'status' and session_row.sender_hash = proof then
    result := public.watchlist_remote_control('status',p_payload);
    if result->>'status' <> 'approved' then return result; end if;
    return result || jsonb_build_object('native', session_row.native_state, 'receipt',session_row.native_receipt);
  end if;
  if session_row.receiver_hash <> proof or session_row.approved_at is null then
    return jsonb_build_object('status','unavailable');
  end if;

  if p_action = 'ack' then
    if coalesce(p_payload->>'seq','') !~ '^[1-9][0-9]{0,8}$'
      or coalesce(p_payload->>'result','') not in ('applied','rejected') then
      return jsonb_build_object('status','invalid');
    end if;
    seq := (p_payload->>'seq')::integer;
    if session_row.native_delivery is distinct from seq or session_row.native_receipt is not null
      or session_row.last_sent_at <= moment - interval '15 seconds' then
      return jsonb_build_object('status','unavailable');
    end if;
    update watchlist_device.remote_sessions set native_receipt =
      jsonb_build_object('seq',seq,'result',p_payload->>'result')
      where id = session_id;
    return jsonb_build_object('status','recorded');
  end if;

  if p_action = 'poll' then
    result := public.watchlist_remote_control('poll',p_payload);
    if result->>'status' <> 'approved' then return result; end if;
    title := left(regexp_replace(coalesce(p_payload->>'title',''),'[[:cntrl:]]','','g'),96);
    if title ~ '([[:alpha:]][[:alnum:]+.-]*://|[?&][[:alnum:]_-]+=)' then title := null; end if;
    update watchlist_device.remote_sessions set native_state =
      jsonb_build_object('title',nullif(title,''),'buffering',coalesce(p_payload->'buffering' = 'true'::jsonb,false),
        'season',case when coalesce(p_payload->>'season','') ~ '^[1-9][0-9]{0,3}$' then (p_payload->>'season')::integer end,
        'episode',case when coalesce(p_payload->>'episode','') ~ '^[1-9][0-9]{0,3}$' then (p_payload->>'episode')::integer end,
        'seenAt',moment)
      where id = session_id;
    if jsonb_typeof(result->'command') = 'object' then
      ttl := greatest(0, least(10000,floor(extract(epoch from (session_row.last_sent_at+interval '10 seconds'-moment))*1000)::integer));
      update watchlist_device.remote_sessions set native_delivery=session_row.last_seq,native_receipt=null
        where id = session_id;
      return result || jsonb_build_object('seq',session_row.last_seq,'ttlMs',ttl);
    end if;
    return result;
  end if;
  return jsonb_build_object('status','invalid');
end;
$$;
revoke all on function public.watchlist_remote_media(text,jsonb) from public, anon;
grant execute on function public.watchlist_remote_media(text,jsonb) to authenticated;
