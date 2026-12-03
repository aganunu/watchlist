-- Roll back only the native extension. Existing browser pairing stays available.
drop function if exists public.watchlist_remote_media(text,jsonb);
alter table watchlist_device.remote_sessions
  drop column if exists native_state,
  drop column if exists native_delivery,
  drop column if exists native_receipt;
