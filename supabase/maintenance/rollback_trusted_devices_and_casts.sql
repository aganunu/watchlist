-- Remove persistent trust and pending casts while keeping transient remote pairing.
drop function if exists public.watchlist_trusted_devices(text,jsonb);
alter table watchlist_device.remote_sessions drop column if exists trusted_receiver_id;
drop table if exists watchlist_device.cast_requests;
drop table if exists watchlist_device.trusted_receivers;
