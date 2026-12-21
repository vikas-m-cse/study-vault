-- Staged revision protocol: domain and account isolation, CAS and payload bounds.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$
declare result jsonb; owner_id uuid:=auth.uid();
begin
    result:=public.apply_workspace_mutation(owner_id,'study_state','planner',0,'{"schema":1,"domain":"planner","value":{"goals":[]}}',false,'30000000-0000-0000-0000-000000000001');
    if result->>'status' <> 'applied' then raise exception 'checkpoint create failed'; end if;
    result:=public.apply_workspace_mutation(owner_id,'study_state','planner',0,'{"schema":1,"domain":"planner","value":{"goals":[1]}}',false,'30000000-0000-0000-0000-000000000002');
    if result->>'status' <> 'conflict' then raise exception 'stale checkpoint overwrite'; end if;
    begin
        perform public.apply_workspace_mutation(owner_id,'study_state','unknown',0,'{"schema":1,"domain":"unknown","value":{}}',false,'30000000-0000-0000-0000-000000000003');
        raise exception 'unknown domain accepted';
    exception when check_violation then null; end;
    begin
        perform public.apply_workspace_mutation(owner_id,'study_state','exam',0,'{"schema":1,"domain":"planner","value":{}}',false,'30000000-0000-0000-0000-000000000004');
        raise exception 'mismatched domain accepted';
    exception when check_violation then null; end;
    begin
        perform public.apply_workspace_mutation(owner_id,'study_state','planner',1,'{}',true,'30000000-0000-0000-0000-000000000005');
        raise exception 'checkpoint deletion accepted';
    exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$
begin
    if exists(select 1 from public.workspace_records where collection='study_state') then raise exception 'cross-account checkpoint visible'; end if;
    begin
        perform public.apply_workspace_mutation('00000000-0000-0000-0000-000000000001','study_state','planner',1,'{"schema":1,"domain":"planner","value":{}}',false,'40000000-0000-0000-0000-000000000001');
        raise exception 'cross-account checkpoint overwrite';
    exception when insufficient_privilege then null; end;
end $$;
reset role;
