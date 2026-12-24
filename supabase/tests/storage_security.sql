-- Run only against disposable PostgreSQL with the test storage schema and real project policies.
do $$ begin
    if not exists(select 1 from storage.buckets where id='studyvault-files' and public=false and file_size_limit=104857600) then raise exception 'Attachment bucket not private/bounded'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
insert into storage.objects values('studyvault-files','00000000-0000-0000-0000-000000000001/a/sample.txt');
do $$ begin
    if not exists(select 1 from storage.objects where bucket_id='studyvault-files') then raise exception 'owner cannot read attachment'; end if;
    begin
        insert into storage.objects values('studyvault-files','00000000-0000-0000-0000-000000000002/other/file.txt');
        raise exception 'foreign upload accepted';
    exception when insufficient_privilege then null; end;
    begin
        update storage.objects set name='00000000-0000-0000-0000-000000000002/other/file.txt' where bucket_id='studyvault-files';
        raise exception 'foreign move accepted';
    exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ declare affected integer; begin
    if exists(select 1 from storage.objects where bucket_id='studyvault-files') then raise exception 'foreign object visible'; end if;
    delete from storage.objects where bucket_id='studyvault-files';
    get diagnostics affected=row_count;
    if affected<>0 then raise exception 'foreign object deleted'; end if;
    update storage.objects set name='00000000-0000-0000-0000-000000000002/a/sample.txt' where bucket_id='studyvault-files';
    get diagnostics affected=row_count;
    if affected<>0 then raise exception 'foreign object updated'; end if;
end $$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$ begin
    if exists(select 1 from storage.objects where bucket_id='studyvault-files') then raise exception 'anonymous object visible'; end if;
    begin
        insert into storage.objects values('studyvault-files','anon/sample.txt');
        raise exception 'anonymous upload accepted';
    exception when insufficient_privilege then null; end;
end $$;
reset role;
