-- Disposable PostgreSQL only: minimal substitutes for Supabase auth/storage schemas.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema storage;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
$$;
grant usage on schema auth, public to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create table storage.buckets(id text primary key, name text, public boolean);
create table storage.objects(bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$
    select string_to_array(name, '/')
$$;
