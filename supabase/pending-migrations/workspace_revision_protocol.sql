-- Reviewable proposal; validate against staging before generating a timestamped migration.
begin;
alter table public.workspace_records
    add column revision integer not null default 1 check (revision >= 1),
    add column last_operation_id uuid;

-- The new collection contains explicitly reviewed, single-domain study checkpoints.
alter table public.workspace_records drop constraint workspace_records_collection_check;
alter table public.workspace_records add constraint workspace_records_collection_check
    check (collection in ('subjects','resources','notes','folders','timetable','timetable_completions','study_state'));
alter table public.workspace_records add constraint workspace_study_state_check
    check (collection <> 'study_state' or (
        record_id in ('exam','planner','focus_history','pdf_annotations')
        and deleted_at is null and jsonb_typeof(data) = 'object'
        and coalesce(data->>'schema','') = '1'
        and coalesce(data->>'domain','') = record_id and data ? 'value'
        and octet_length(data::text) <= 1000000
    ));
create function public.guard_workspace_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
    if new.last_operation_id is null then
        raise exception 'A versioned workspace mutation is required' using errcode = '22023';
    end if;
    if tg_op = 'INSERT' then
        if new.revision <> 1 then raise exception 'Invalid initial revision'; end if;
    else
        if new.user_id <> old.user_id or new.collection <> old.collection
           or new.record_id <> old.record_id or new.revision <> old.revision + 1
           or new.last_operation_id is not distinct from old.last_operation_id then
            raise exception 'Invalid workspace revision transition' using errcode = '22023';
        end if;
    end if;
    new.updated_at := clock_timestamp();
    if new.deleted_at is not null then
        new.deleted_at := new.updated_at;
        new.data := '{}'::jsonb;
    end if;
    return new;
end;
$$;
create trigger workspace_revision_guard before insert or update on public.workspace_records
for each row execute function public.guard_workspace_revision();
revoke all on function public.guard_workspace_revision() from public, anon;
-- All writes must go through the atomic compare-and-set function. RLS remains the read boundary.
revoke insert, update, delete, truncate, references, trigger on public.workspace_records from public, anon, authenticated;
grant select on public.workspace_records to authenticated;
-- Keep private attachments bounded. Project/plan-level storage quotas may be lower.
update storage.buckets set file_size_limit = 104857600 where id = 'studyvault-files';
drop policy if exists "Users can delete their own workspace records" on public.workspace_records;

-- SECURITY DEFINER is deliberately limited to this function; the JWT subject is checked before every row access.
create function public.apply_workspace_mutation(
    p_account_id uuid, p_collection text, p_record_id text,
    p_expected_revision integer, p_data jsonb, p_deleted boolean, p_operation_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $rpc$
declare
    owner_id uuid := auth.uid();
    current_row public.workspace_records%rowtype;
    payload jsonb;
begin
    if owner_id is null or owner_id is distinct from p_account_id then
        raise exception 'Workspace account mismatch' using errcode = '42501';
    end if;
    if p_expected_revision is null or p_expected_revision < 0 or p_operation_id is null
       or p_deleted is null or p_data is null or p_collection is null
       or p_collection not in ('subjects','resources','notes','folders','timetable','timetable_completions','study_state')
       or (p_collection = 'study_state' and p_deleted)
       or p_record_id is null or btrim(p_record_id) = '' or length(p_record_id)>512
       or octet_length(p_data::text)>8388608 then
        raise exception 'Invalid workspace mutation' using errcode = '22023';
    end if;
    payload := case when p_deleted then '{}'::jsonb else p_data end;

    if p_expected_revision = 0 then
        insert into public.workspace_records(user_id,collection,record_id,data,deleted_at,revision,last_operation_id)
        values(owner_id,p_collection,p_record_id,payload,case when p_deleted then clock_timestamp() end,1,p_operation_id)
        on conflict (user_id,collection,record_id) do nothing
        returning * into current_row;
    else
        update public.workspace_records
        set data=payload, deleted_at=case when p_deleted then clock_timestamp() end,
            revision=revision+1,last_operation_id=p_operation_id
        where user_id=owner_id and collection=p_collection and record_id=p_record_id
            and revision=p_expected_revision
            and last_operation_id is distinct from p_operation_id
        returning * into current_row;
    end if;
    if found then
        return jsonb_build_object('status','applied','record',to_jsonb(current_row));
    end if;
    select * into current_row from public.workspace_records
    where user_id=owner_id and collection=p_collection and record_id=p_record_id;
    if not found then
        return jsonb_build_object('status','conflict','record',null);
    end if;
    if current_row.last_operation_id = p_operation_id
        and current_row.revision = p_expected_revision+1 and current_row.data = payload
        and (current_row.deleted_at is not null) = p_deleted then
        return jsonb_build_object('status','applied','record',to_jsonb(current_row));
    end if;
    return jsonb_build_object('status','conflict','record',to_jsonb(current_row));
end;
$rpc$;
revoke all on function public.apply_workspace_mutation(uuid,text,text,integer,jsonb,boolean,uuid) from public, anon, authenticated;
grant execute on function public.apply_workspace_mutation(uuid,text,text,integer,jsonb,boolean,uuid) to authenticated;
commit;
