-- Optional housekeeping for offline receivers. Run as the database owner after the trusted-device migration.
begin;
delete from watchlist_device.cast_requests where expires_at <= statement_timestamp()-interval '5 minutes';
delete from watchlist_device.remote_sessions where trusted_receiver_id is not null and expires_at <= statement_timestamp();
commit;
