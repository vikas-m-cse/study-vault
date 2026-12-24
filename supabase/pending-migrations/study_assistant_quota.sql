-- Reviewable proposal only. Apply to disposable/staging Postgres first and
-- generate a timestamped migration using the project workflow before release.
begin;
create schema if not exists studyvault_private;
revoke all on schema studyvault_private from public, anon, authenticated;
grant usage on schema studyvault_private to service_role;

create table studyvault_private.study_assistant_quota (
    quota_day date not null,
    scope text not null check (scope = 'global' or scope ~ '^user:[a-f0-9-]{36}$'),
    requests integer not null default 0 check (requests between 0 and 200),
    primary key(quota_day, scope)
);
alter table studyvault_private.study_assistant_quota enable row level security;
revoke all on studyvault_private.study_assistant_quota from public, anon, authenticated;
grant select, insert, update on studyvault_private.study_assistant_quota to service_role;

-- Service-role-only, invoker security. The Edge Function verifies the user
-- against Supabase Auth before calling; clients cannot set limits or days.
-- Global row lock serializes short reservations, preventing races across edge instances.
create function public.reserve_study_assistant_request(p_user_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
    d date := (now() at time zone 'UTC')::date;
    u text;
    project_count integer;
    user_count integer;
begin
    if p_user_id is null then return false; end if;
    u := 'user:' || p_user_id::text;
    insert into studyvault_private.study_assistant_quota(quota_day,scope) values (d,'global')
        on conflict do nothing;
    select requests into project_count from studyvault_private.study_assistant_quota
        where quota_day=d and scope='global' for update;
    if project_count >= 200 then return false; end if;
    insert into studyvault_private.study_assistant_quota(quota_day,scope) values (d,u)
        on conflict do nothing;
    select requests into user_count from studyvault_private.study_assistant_quota
        where quota_day=d and scope=u for update;
    if user_count >= 20 then return false; end if;
    update studyvault_private.study_assistant_quota set requests=requests+1
        where quota_day=d and scope in ('global',u);
    return true;
end
$$;
revoke all on function public.reserve_study_assistant_request(uuid) from public, anon, authenticated;
grant execute on function public.reserve_study_assistant_request(uuid) to service_role;
commit;
