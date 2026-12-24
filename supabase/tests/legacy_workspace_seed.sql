-- Disposable test database only: seed both accounts through the OLD client permissions.
insert into auth.users values ('00000000-0000-0000-0000-000000000101'), ('00000000-0000-0000-0000-000000000102');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000101',false);
insert into public.workspace_records(user_id,collection,record_id,data,updated_at,deleted_at) values
(auth.uid(),'subjects','1','{"id":1,"name":"Fixture mathematics"}','2026-01-01T00:00:00Z',null),
(auth.uid(),'folders','legacy-folder','{"id":"legacy-folder","name":"Chapter one"}','2026-01-02T00:00:00Z',null),
(auth.uid(),'notes','legacy-note','{"id":"legacy-note","title":"Legacy note","subjectId":1,"folderId":"legacy-folder"}','2026-01-03T00:00:00Z',null),
(auth.uid(),'resources','legacy-resource','{"id":"legacy-resource","title":"Legacy PDF","cloudFilePath":"00000000-0000-0000-0000-000000000101/legacy-resource/sample.pdf"}','2026-01-04T00:00:00Z',null),
(auth.uid(),'timetable','plan','[]','2026-01-05T00:00:00Z',null),
(auth.uid(),'timetable_completions','by-date','{}','2026-01-06T00:00:00Z',null),
(auth.uid(),'notes','legacy-deleted','{}','2026-01-07T00:00:00Z','2026-01-07T00:00:00Z');
insert into storage.objects values('studyvault-files','00000000-0000-0000-0000-000000000101/legacy-resource/sample.pdf');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000102',false);
insert into public.workspace_records(user_id,collection,record_id,data,updated_at)
values(auth.uid(),'notes','legacy-note','{"id":"legacy-note","title":"Another account"}','2026-01-08T00:00:00Z');
reset role;
-- Snapshot exact pre-upgrade data, independent of any new columns.
create schema upgrade_fixture;
create table upgrade_fixture.before_records as select * from public.workspace_records;
create table upgrade_fixture.before_objects as select * from storage.objects;
