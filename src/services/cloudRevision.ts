import type { WorkspaceCollection, WorkspaceRecord } from "./cloudSync";
import { REVISION_KEY, workspaceStorage } from "./workspaceScope";

export type MutationPrecondition = { expectedRevision: number; operationId: string };

export class CloudConflictError extends Error {
    readonly remote: WorkspaceRecord | null;
    constructor(remote: WorkspaceRecord | null) {
        super("The cloud record changed on another device. Your local version has been preserved.");
        this.name = "CloudConflictError";
        this.remote = remote;
    }
}

function read(): Record<string, number> {
    try { return JSON.parse(workspaceStorage.getItem(REVISION_KEY) ?? "{}") ?? {}; }
    catch { return {}; }
}
const key = (collection: WorkspaceCollection, id: string) => JSON.stringify([collection, id]);

export function knownCloudRevision(collection: WorkspaceCollection, id: string): number {
    const value = read()[key(collection, id)];
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

// Only record a revision after its content was actually restored or uploaded.
export function rememberCloudRevision(record: WorkspaceRecord): void {
    if (!Number.isSafeInteger(record.revision) || record.revision < 1) return;
    workspaceStorage.setItem(REVISION_KEY, JSON.stringify({ ...read(), [key(record.collection, record.record_id)]: record.revision }));
}

export function newMutation(expectedRevision = 0): MutationPrecondition {
    return { expectedRevision, operationId: crypto.randomUUID() };
}
