import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { assertWorkspaceAccount } from "./workspaceScope";
import { CloudConflictError, newMutation, rememberCloudRevision, type MutationPrecondition } from "./cloudRevision";

/**
 * Account-scoped cloud persistence.
 *
 * Ownership is always derived from the active Supabase session; callers cannot
 * supply a user ID. Database RLS remains the authoritative security boundary.
 */
export type WorkspaceCollection =
    | "subjects"
    | "resources"
    | "notes"
    | "folders"
    | "timetable"
    | "timetable_completions"
    | "study_state";

export type WorkspaceRecord<T = unknown> = {
    collection: WorkspaceCollection;
    record_id: string;
    data: T;
    updated_at: string;
    deleted_at: string | null;
    revision: number;
    last_operation_id: string | null;
};

export class CloudSyncError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = "CloudSyncError";
    }
}

async function requireAuthenticatedUser(): Promise<User> {
    if (!supabase) {
        throw new CloudSyncError("Supabase is not configured.");
    }

    const { data, error } = await supabase.auth.getUser();
    if (error) {
        throw new CloudSyncError("Could not verify the current StudyVault account.", { cause: error });
    }
    if (!data.user) {
        throw new CloudSyncError("Sign in before synchronizing StudyVault data.");
    }
    try { assertWorkspaceAccount(data.user.id); }
    catch (error) { throw new CloudSyncError("Cloud sync stopped because the signed-in account changed.", { cause: error }); }
    return data.user;
}

export type CloudReadiness = "checking" | "ready" | "schema-update" | "unavailable";

/** Read-only, account-scoped schema probe. This never writes to the cloud, fetches
 * study content, or claims that a successful read proves mutation RPC health. */
export async function checkCloudReadiness(): Promise<Exclude<CloudReadiness, "checking">> {
    try {
        const user = await requireAuthenticatedUser();
        if (!supabase) return "unavailable";
        const { error } = await supabase.from("workspace_records")
            .select("revision, last_operation_id").eq("user_id", user.id).limit(1);
        await requireAuthenticatedUser();
        if (!error) return "ready";
        if (error.code === "42703" || error.code === "PGRST204") return "schema-update";
        return "unavailable";
    } catch {
        return "unavailable";
    }
}

/** Read one collection for the current account, including deletion markers. */
export async function pullWorkspaceCollection<T = unknown>(
    collection: WorkspaceCollection
): Promise<WorkspaceRecord<T>[]> {
    const user = await requireAuthenticatedUser();
    if (!supabase) throw new CloudSyncError("Supabase is not configured.");

    // Keyset pagination avoids truncation at the API row cap and unstable offset ordering.
    const rows: WorkspaceRecord<T>[] = [];
    let cursor: string | undefined;
    while (true) {
        let query = supabase.from("workspace_records")
            .select("collection, record_id, data, updated_at, deleted_at, revision, last_operation_id")
            .eq("user_id", user.id).eq("collection", collection)
            .order("record_id", { ascending: true }).limit(200);
        if (cursor !== undefined) query = query.gt("record_id", cursor);
        const { data, error } = await query;
        if (error) throw new CloudSyncError(`Could not download ${collection} from the cloud.`, { cause: error });
        const page = (data ?? []) as WorkspaceRecord<T>[];
        if (page.length === 0) break;
        const next = page[page.length - 1].record_id;
        if (next === cursor) throw new CloudSyncError("Cloud pagination did not advance.");
        rows.push(...page);
        cursor = next;
    }
    await requireAuthenticatedUser();
    return rows;
}

/** Fetch the exact current row before applying a reviewed change. */
export async function pullWorkspaceRecord(collection: WorkspaceCollection, id: string): Promise<WorkspaceRecord | null> {
    const user = await requireAuthenticatedUser();
    if (!supabase) throw new CloudSyncError("Supabase is not configured.");
    const { data, error } = await supabase.from("workspace_records")
        .select("collection, record_id, data, updated_at, deleted_at, revision, last_operation_id")
        .eq("user_id", user.id).eq("collection", collection).eq("record_id", id).maybeSingle();
    if (error) throw new CloudSyncError("Could not verify the latest cloud version.", { cause: error });
    await requireAuthenticatedUser();
    return data as WorkspaceRecord | null;
}

/** Atomic compare-and-set; never fall back to an unversioned upsert. */
async function mutate(
    collection: WorkspaceCollection, recordId: string, value: unknown,
    deleted: boolean, precondition: MutationPrecondition
): Promise<void> {
    if (!recordId.trim()) throw new CloudSyncError("A workspace record ID is required.");
    const user = await requireAuthenticatedUser();
    if (!supabase) throw new CloudSyncError("Supabase is not configured.");
    const { data, error } = await supabase.rpc("apply_workspace_mutation", {
        p_account_id: user.id, p_collection: collection, p_record_id: recordId,
        p_expected_revision: precondition.expectedRevision, p_data: value,
        p_deleted: deleted, p_operation_id: precondition.operationId,
    });
    if (error) throw new CloudSyncError("Versioned cloud mutation unavailable; your changes remain local.", { cause: error });
    const result = data as { status?: unknown; record?: WorkspaceRecord | null } | null;
    const row = result?.record;
    if (row && (row.collection !== collection || row.record_id !== recordId ||
        !Number.isSafeInteger(row.revision) || row.revision < 1)) {
        throw new CloudSyncError("Invalid workspace mutation response.");
    }
    if (result?.status === "conflict" && row !== undefined) throw new CloudConflictError(row);
    if (result?.status !== "applied" || !row || row.last_operation_id !== precondition.operationId ||
        row.revision !== precondition.expectedRevision + 1 || Boolean(row.deleted_at) !== deleted) {
        throw new CloudSyncError("Invalid workspace mutation response.");
    }
    rememberCloudRevision(row);
}

export async function pushWorkspaceRecord<T>(
    collection: WorkspaceCollection, recordId: string, value: T,
    precondition: MutationPrecondition = newMutation()
): Promise<void> {
    await mutate(collection, recordId, value, false, precondition);
}

export async function pushWorkspaceDeletion(
    collection: WorkspaceCollection, recordId: string,
    precondition: MutationPrecondition = newMutation()
): Promise<void> {
    await mutate(collection, recordId, {}, true, precondition);
}
