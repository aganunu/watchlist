create role anon nologin;
create role authenticated nologin;
create role pairing_api noinherit login password 'local-pairing-api-fixture';
grant anon, authenticated to pairing_api;
create schema auth;
create table auth.users (id uuid primary key);
insert into auth.users values
  ('00000000-0000-4000-a000-000000000001'),
  ('00000000-0000-4000-a000-000000000002');
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid
$$;
grant usage on schema auth to authenticated;
