-- Run after the original schema and the proposed revision migration.
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$
declare
    owner_id uuid := auth.uid();
    op1 uuid := '10000000-0000-0000-0000-000000000001';
    op2 uuid := '10000000-0000-0000-0000-000000000002';
    op3 uuid := '10000000-0000-0000-0000-000000000003';
    result jsonb;
begin
    result := public.apply_workspace_mutation(owner_id,'notes','n',0,'{"title":"first"}',false,op1);
    if result->>'status' is distinct from 'applied' or result->'record'->>'revision' is distinct from '1' then raise exception 'create failed: %',result; end if;
    result := public.apply_workspace_mutation(owner_id,'notes','n',0,'{"title":"first"}',false,op1);
    if result->>'status' is distinct from 'applied' or result->'record'->>'revision' is distinct from '1' then raise exception 'replay failed'; end if;
    result := public.apply_workspace_mutation(owner_id,'notes','n',0,'{"title":"other"}',false,op2);
    if result->>'status' is distinct from 'conflict' then raise exception 'stale create overwrote a record'; end if;
    result := public.apply_workspace_mutation(owner_id,'notes','n',1,'{"title":"edited"}',false,op2);
    if result->>'status' is distinct from 'applied' or result->'record'->>'revision' is distinct from '2' then raise exception 'update failed'; end if;
    result := public.apply_workspace_mutation(owner_id,'notes','n',2,'{}',true,op3);
    if result->>'status' is distinct from 'applied' or result->'record'->>'revision' is distinct from '3' or result->'record'->>'deleted_at' is null then raise exception 'tombstone failed'; end if;
    result := public.apply_workspace_mutation(owner_id,'notes','n',2,'{"title":"stale resurrection"}',false,op1);
    if result->>'status' is distinct from 'conflict' or result->'record'->>'deleted_at' is null then raise exception 'stale resurrection allowed'; end if;
    begin
        update public.workspace_records set data='{}' where record_id='n';
        raise exception 'legacy write accepted';
    exception when insufficient_privilege then null;
    end;
    begin
        update public.workspace_records set revision=4,last_operation_id='99999999-9999-4999-8999-999999999999',data='{"title":"bypass"}',deleted_at=null where record_id='n';
        raise exception 'direct revision bypass accepted';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into public.workspace_records(user_id,collection,record_id,data,revision,last_operation_id) values(owner_id,'notes','bypass','{}',1,op3);
        raise exception 'direct insert accepted';
    exception when insufficient_privilege then null;
    end;
    begin
        delete from public.workspace_records where record_id='n';
        raise exception 'physical deletion accepted';
    exception when insufficient_privilege then null;
    end;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$
declare result jsonb;
begin
    if exists(select 1 from public.workspace_records where record_id='n') then raise exception 'cross-account row visible'; end if;
    begin
        perform public.apply_workspace_mutation('00000000-0000-0000-0000-000000000001','notes','n',3,'{}',false,'20000000-0000-0000-0000-000000000001');
        raise exception 'cross-account write accepted';
    exception when insufficient_privilege then null;
    end;
    result := public.apply_workspace_mutation(auth.uid(),'notes','n',0,'{"title":"independent"}',false,'20000000-0000-0000-0000-000000000001');
    if result->>'status' is distinct from 'applied' then raise exception 'isolated account create failed'; end if;
end;
$$;
reset role;
set role anon;
do $$
begin
    begin
        perform public.apply_workspace_mutation('00000000-0000-0000-0000-000000000002','notes','n',1,'{}',false,'20000000-0000-0000-0000-000000000002');
        raise exception 'anon execution accepted';
    exception when insufficient_privilege then null;
    end;
end;
$$;
reset role;
