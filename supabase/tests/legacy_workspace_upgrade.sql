-- Run immediately after the revision protocol migration in disposable PostgreSQL.
do $$
begin
    if exists (
        (select user_id,collection,record_id,data,updated_at,deleted_at from public.workspace_records
         except select * from upgrade_fixture.before_records)
        union all
        (select * from upgrade_fixture.before_records
         except select user_id,collection,record_id,data,updated_at,deleted_at from public.workspace_records)
    ) then raise exception 'Legacy workspace contents changed during migration'; end if;
    if (select count(*) from public.workspace_records) <> 8 or
       exists(select 1 from public.workspace_records where revision<>1 or last_operation_id is not null)
    then raise exception 'Legacy revision initialization failed'; end if;
    if exists (
        (select * from storage.objects except select * from upgrade_fixture.before_objects)
        union all
        (select * from upgrade_fixture.before_objects except select * from storage.objects)
    ) then raise exception 'Legacy attachment metadata changed during migration'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000101',false);
do $$
declare result jsonb; owner_id uuid:=auth.uid();
begin
    if (select count(*) from public.workspace_records)<>7 then raise exception 'Account A isolation failed'; end if;
    if (select count(*) from storage.objects)<>1 then raise exception 'Legacy attachment not readable'; end if;
    result:=public.apply_workspace_mutation(owner_id,'notes','legacy-note',0,'{"title":"Unknown local copy"}',false,'50000000-0000-0000-0000-000000000001');
    if result->>'status' is distinct from 'conflict' or result->'record'->'data'->>'title' is distinct from 'Legacy note'
    then raise exception 'Unversioned local note overwrote the legacy cloud copy'; end if;
    result:=public.apply_workspace_mutation(owner_id,'notes','legacy-deleted',0,'{"title":"Stale copy"}',false,'50000000-0000-0000-0000-000000000002');
    if result->>'status' is distinct from 'conflict' or result->'record'->>'deleted_at' is null
    then raise exception 'Migration lost legacy deletion marker'; end if;
    result:=public.apply_workspace_mutation(owner_id,'notes','legacy-note',1,'{"id":"legacy-note","title":"Reviewed edit"}',false,'50000000-0000-0000-0000-000000000003');
    if result->>'status' is distinct from 'applied' or result->'record'->>'revision' is distinct from '2'
    then raise exception 'Reviewed edit to migrated note failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000102',false);
do $$
begin
    if (select count(*) from public.workspace_records)<>1 or
       (select data->>'title' from public.workspace_records where record_id='legacy-note') is distinct from 'Another account'
    then raise exception 'Account B record changed or isolation failed'; end if;
    if exists(select 1 from storage.objects) then raise exception 'Account B sees foreign legacy attachment'; end if;
end $$;
reset role;
drop schema upgrade_fixture cascade;
