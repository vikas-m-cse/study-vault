-- Runs only inside the disposable CI Postgres service.
do $$
begin
    if has_function_privilege('authenticated','public.reserve_study_assistant_request(uuid)','EXECUTE') then raise exception 'authenticated role can bypass quota gateway'; end if;
    if has_function_privilege('anon','public.reserve_study_assistant_request(uuid)','EXECUTE') then raise exception 'anon role can bypass quota gateway'; end if;
    if has_schema_privilege('authenticated','studyvault_private','USAGE') then raise exception 'client can access private quota schema'; end if;
end $$;
set role service_role;
do $$
declare i int; n int; uid uuid;
begin
    if public.reserve_study_assistant_request(null) then raise exception 'null account admitted'; end if;
    for n in 1..10 loop
        uid := ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid;
        for i in 1..20 loop
            if not public.reserve_study_assistant_request(uid) then raise exception 'valid request rejected at %, %', n, i; end if;
        end loop;
        if public.reserve_study_assistant_request(uid) then raise exception 'per-user cap exceeded'; end if;
    end loop;
    if public.reserve_study_assistant_request('20000000-0000-0000-0000-000000000001'::uuid) then raise exception 'project cap exceeded'; end if;
    if (select requests from studyvault_private.study_assistant_quota where scope='global' and quota_day=(now() at time zone 'UTC')::date)<>200 then raise exception 'quota total incorrect'; end if;
end $$;
reset role;
