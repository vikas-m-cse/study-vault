import type { Resource } from "../types/resource";
import type { Subject } from "../Subjects";
import type { Note, Folder } from "../types/note";
import { supabase } from "../lib/supabase";
import { pushWorkspaceRecord, pushWorkspaceDeletion, type WorkspaceCollection, type WorkspaceRecord } from "./cloudSync";
import { CloudConflictError, knownCloudRevision, newMutation, type MutationPrecondition } from "./cloudRevision";
import { uploadResourceAttachment } from "./attachmentSync";
import { CLOUD_ATTACHMENT_LIMIT_BYTES, CloudAttachmentLimitError, assertCloudAttachmentSize } from "./cloudAttachmentLimits";
import { loadResources, loadSubjects } from "./storage";
import { getAllFolders, getAllNotes } from "./noteStorage";
import { assertWorkspaceAccount, getWorkspaceAccountId, RETRY_QUEUE_KEY, workspaceStorage } from "./workspaceScope";

const TIMETABLE_PLAN_KEY = "studyvault-daily-timetable-v1";
const TIMETABLE_COMPLETION_KEY = "studyvault-timetable-completions-v1";

export type PendingSync = {
    userId: string;
    collection: WorkspaceCollection;
    recordId: string;
    deleted: boolean;
    queuedAt: string;
    operationId: string;
    expectedRevision: number;
    conflict?: { remote: WorkspaceRecord | null };
    attachmentBytes?: number;
};

let flushInProgress = false;

export const SYNC_QUEUE_EVENT="studyvault:sync-queue-updated";
const invalidQueue=()=>new Error("The sync queue could not be verified. Your original queue is preserved; export your workspace before attempting recovery.");
function readQueue(): PendingSync[] {
    const raw=workspaceStorage.getItem(RETRY_QUEUE_KEY);
    if(raw===null)return [];
    let parsed:unknown;
    try{parsed=JSON.parse(raw);}catch{throw invalidQueue();}
    if(!Array.isArray(parsed)||!parsed.every(item=>Boolean(item)&&typeof item==="object"&&
        item.userId===getWorkspaceAccountId()&&typeof item.userId==="string"&&
        ["subjects","resources","notes","folders","timetable","timetable_completions"].includes(item.collection)&&
        typeof item.recordId==="string"&&item.recordId.trim().length>0&&typeof item.deleted==="boolean"&&
        typeof item.queuedAt==="string"&&typeof item.operationId==="string"&&item.operationId.length>0&&
        (item.expectedRevision===undefined||(Number.isSafeInteger(item.expectedRevision)&&item.expectedRevision>=0))&&
        (item.attachmentBytes===undefined||(item.collection==="resources"&&!item.deleted&&Number.isSafeInteger(item.attachmentBytes)&&item.attachmentBytes>=0))&&
        (item.conflict===undefined||(item.conflict&&typeof item.conflict==="object"&&"remote" in item.conflict&&
            (item.conflict.remote===null||(item.conflict.remote&&item.conflict.remote.collection===item.collection&&item.conflict.remote.record_id===item.recordId&&Number.isSafeInteger(item.conflict.remote.revision)&&item.conflict.remote.revision>0))))))throw invalidQueue();
    if(new Set(parsed.map(item=>JSON.stringify([item.collection,item.recordId]))).size!==parsed.length)throw invalidQueue();
    return parsed.map(item=>({...item,expectedRevision:item.expectedRevision??0}));
}

function writeQueue(queue: PendingSync[]): void {
    // Do not silently discard queued changes when a large workspace is offline.
    workspaceStorage.setItem(RETRY_QUEUE_KEY, JSON.stringify(queue));
    window.dispatchEvent(new Event(SYNC_QUEUE_EVENT));
}

let mutationChain: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = mutationChain.then(task);
    mutationChain = next.catch(() => undefined);
    return next;
}

function sameRecord(a: PendingSync, b: PendingSync): boolean {
    return a.userId === b.userId && a.collection === b.collection && a.recordId === b.recordId;
}

function enqueue(collection: WorkspaceCollection, recordId: string, deleted = false, attachmentBytes?:number): PendingSync {
    const userId = getWorkspaceAccountId();
    if (!userId) throw new Error("Sign in before queuing cloud changes.");
    const previous = readQueue().find(existing => existing.userId === userId && existing.collection === collection && existing.recordId === recordId);
    const item: PendingSync = {
        userId, collection, recordId, deleted, queuedAt: new Date().toISOString(),
        ...newMutation(previous?.expectedRevision ?? knownCloudRevision(collection, recordId)),
        ...(previous?.conflict ? { conflict: previous.conflict } : {}),
        ...(attachmentBytes!==undefined?{attachmentBytes}:{}),
    };
    writeQueue([...readQueue().filter(existing => !sameRecord(item, existing)), item]);
    return item;
}

function isCurrent(item: PendingSync): boolean {
    return readQueue().some(queued => sameRecord(item, queued) && queued.operationId === item.operationId);
}

function removeIfCurrent(item: PendingSync): void {
    writeQueue(readQueue().filter(queued => !(sameRecord(item, queued) && queued.operationId === item.operationId)).map(queued => {
        // A newer edit queued while this request was in flight was based on the same local version.
        // Only advance its precondition when our own successful write established the exact next revision.
        const acknowledged=knownCloudRevision(item.collection,item.recordId);
        return sameRecord(item,queued)&&!queued.conflict&&queued.expectedRevision===item.expectedRevision&&acknowledged===item.expectedRevision+1
            ? {...queued,expectedRevision:acknowledged}:queued;
    }));
}

async function uploadResource(resource: Resource, precondition: MutationPrecondition): Promise<void> {
    const { file, ...metadata } = resource;
    if(file)assertCloudAttachmentSize(file.size);
    const cloudFilePath = file
        ? await uploadResourceAttachment(resource.id, file)
        : resource.cloudFilePath;
    await pushWorkspaceRecord("resources", resource.id, {
        ...metadata,
        ...(cloudFilePath ? { cloudFilePath } : {}),
    }, precondition);
}

export function isAttachmentUploadBlocked(item:PendingSync):boolean {
    return !item.deleted&&item.collection==="resources"&&(item.attachmentBytes??0)>CLOUD_ATTACHMENT_LIMIT_BYTES;
}
function markAttachmentLimit(item:PendingSync,reason:unknown):void{
    if(reason instanceof CloudAttachmentLimitError&&isCurrent(item)){
        writeQueue(readQueue().map(queued=>sameRecord(item,queued)?{...queued,attachmentBytes:reason.fileBytes}:queued));
    }
}
function markConflict(item: PendingSync, reason: unknown): void {
    if (!(reason instanceof CloudConflictError)) return;
    writeQueue(readQueue().map(queued => sameRecord(item, queued) ? { ...queued, conflict: { remote: reason.remote } } : queued));
}

/** Destructive incoming operations must fail closed if the durable queue is corrupt. */
export function getPendingCloudChanges(): PendingSync[] { return readQueue(); }

/** Only after the reviewed cloud copy is durably stored locally. */
export function finishCloudAdoption(item: PendingSync): void {
    const current = getPendingCloudChanges().find(queued => sameRecord(item, queued));
    if (!current || current.operationId !== item.operationId || !current.conflict) {
        throw new Error("The queued intent changed; it was preserved.");
    }
    removeIfCurrent(item);
}

export function getCloudConflicts(): PendingSync[] {
    return readQueue().filter(item => item.userId === getWorkspaceAccountId() && item.conflict);
}

/** Explicitly retry against the exact cloud revision the user reviewed. */
export async function keepLocalConflict(item: PendingSync): Promise<void> {
    if (!item.conflict || !isCurrent(item) || item.userId !== getWorkspaceAccountId()) throw new Error("This conflict changed. Refresh and review it again.");
    writeQueue(readQueue().map(queued => {
        if (!sameRecord(item, queued) || queued.operationId !== item.operationId) return queued;
        return { ...queued, ...newMutation(item.conflict?.remote?.revision ?? 0), conflict: undefined };
    }));
    await flushPendingCloudSync();
}

async function runOrQueue(
    collection: WorkspaceCollection,
    recordId: string,
    action: (item: PendingSync) => Promise<void>,
    deleted = false, attachmentBytes?:number
): Promise<void> {
    // Persist intent before attempting any network request. A newer local
    // mutation supersedes the same record's older queued operation.
    const item = enqueue(collection, recordId, deleted, attachmentBytes);
    await serialize(async () => {
        const current=readQueue().find(queued=>sameRecord(item,queued)&&queued.operationId===item.operationId);
        if (!current || current.conflict || !navigator.onLine || isAttachmentUploadBlocked(current)) return;
        try {
            await action(current);
            removeIfCurrent(current);
        } catch (reason) {
            markConflict(current, reason);
            markAttachmentLimit(current,reason);
            throw reason;
        }
    });
}

/**
 * Local IndexedDB/localStorage is the source of truth. Every cloud
 * mutation is queued before transmission in the open account's local storage and retried on reconnect,
 * app start, tab focus, and a short periodic interval.
 */
export async function syncSubjectChanges(current: Subject[], previous: Subject[]): Promise<void> {
    if (!supabase) return;
    const currentIds = new Set(current.map((item) => String(item.id)));
    const previousById = new Map(previous.map(item => [String(item.id), item]));
    const changed = current.filter(item => JSON.stringify(item) !== JSON.stringify(previousById.get(String(item.id))));
    await Promise.all([
        ...changed.map((item) => runOrQueue("subjects", String(item.id),
            (queued) => pushWorkspaceRecord("subjects", String(item.id), item, queued))),
        ...previous.filter((item) => !currentIds.has(String(item.id))).map((item) =>
            runOrQueue("subjects", String(item.id),
                (queued) => pushWorkspaceDeletion("subjects", String(item.id), queued), true)),
    ]);
}

export async function syncResource(resource: Resource): Promise<void> {
    if (!supabase) return;
    await runOrQueue("resources", resource.id, (queued) => uploadResource(resource, queued),false,resource.file?.size);
}

export async function syncResourceDeletion(id: string): Promise<void> {
    if (!supabase) return;
    await runOrQueue("resources", id, (queued) => pushWorkspaceDeletion("resources", id, queued), true);
}

export async function syncNote(note: Note): Promise<void> {
    if (!supabase) return;
    await runOrQueue("notes", note.id, (queued) => pushWorkspaceRecord("notes", note.id, note, queued));
}

export async function syncNoteDeletion(id: string): Promise<void> {
    if (!supabase) return;
    await runOrQueue("notes", id, (queued) => pushWorkspaceDeletion("notes", id, queued), true);
}

export async function syncFolder(folder: Folder): Promise<void> {
    if (!supabase) return;
    await runOrQueue("folders", folder.id, (queued) => pushWorkspaceRecord("folders", folder.id, folder, queued));
}

export async function syncFolderDeletion(id: string): Promise<void> {
    if (!supabase) return;
    await runOrQueue("folders", id, (queued) => pushWorkspaceDeletion("folders", id, queued), true);
}

export async function syncTimetable(plan: unknown, completions: unknown): Promise<void> {
    if (!supabase) return;
    await Promise.all([
        runOrQueue("timetable", "plan", (queued) => pushWorkspaceRecord("timetable", "plan", plan, queued)),
        runOrQueue("timetable_completions", "by-date",
            (queued) => pushWorkspaceRecord("timetable_completions", "by-date", completions, queued)),
    ]);
}

async function retryOne(item: PendingSync): Promise<void> {
    if (item.deleted) {
        await pushWorkspaceDeletion(item.collection, item.recordId, item);
        return;
    }

    switch (item.collection) {
        case "subjects": {
            const values = await loadSubjects();
            const value = values.find((entry) => String(entry.id) === item.recordId);
            if (value) await pushWorkspaceRecord("subjects", item.recordId, value, item);
            else throw new Error("Queued record is unavailable locally; deletion must be explicit.");
            return;
        }
        case "resources": {
            const values = await loadResources();
            const value = values.find((entry) => entry.id === item.recordId);
            if (value) await uploadResource(value, item);
            else throw new Error("Queued record is unavailable locally; deletion must be explicit.");
            return;
        }
        case "notes": {
            const values = await getAllNotes();
            const value = values.find((entry) => entry.id === item.recordId);
            if (value) await pushWorkspaceRecord("notes", item.recordId, value, item);
            else throw new Error("Queued record is unavailable locally; deletion must be explicit.");
            return;
        }
        case "folders": {
            const values = await getAllFolders();
            const value = values.find((entry) => entry.id === item.recordId);
            if (value) await pushWorkspaceRecord("folders", item.recordId, value, item);
            else throw new Error("Queued record is unavailable locally; deletion must be explicit.");
            return;
        }
        case "timetable": {
            const raw = workspaceStorage.getItem(TIMETABLE_PLAN_KEY);
            if (raw === null) throw new Error("Queued timetable data is unavailable locally.");
            await pushWorkspaceRecord("timetable", "plan", JSON.parse(raw), item);
            return;
        }
        case "timetable_completions": {
            const raw = workspaceStorage.getItem(TIMETABLE_COMPLETION_KEY);
            if (raw === null) throw new Error("Queued timetable data is unavailable locally.");
            await pushWorkspaceRecord("timetable_completions", "by-date", JSON.parse(raw), item);
            return;
        }
    }
}

/** Retry queued changes for the open account; never execute superseded operations. */
export async function flushPendingCloudSync(): Promise<{ synced: number; pending: number }> {
    if (!supabase || flushInProgress || !navigator.onLine) {
        return { synced: 0, pending: readQueue().length };
    }
    flushInProgress = true;
    try {
        return await serialize(async () => {
            if (!supabase) return { synced: 0, pending: readQueue().length };
            const { data, error } = await supabase.auth.getUser();
            if (error || !data.user) return { synced: 0, pending: readQueue().length };
            assertWorkspaceAccount(data.user.id);
            const userId = data.user.id;
            const mine = readQueue().filter(item => item.userId === userId);
            let synced = 0;

            for (const item of mine) {
                if (!isCurrent(item) || item.conflict || isAttachmentUploadBlocked(item)) continue;
                try {
                    await retryOne(item);
                    removeIfCurrent(item);
                    synced += 1;
                } catch (reason) {
                    markConflict(item, reason);
                    markAttachmentLimit(item,reason);
                    console.warn("[StudyVault] Cloud retry remains pending:", item.collection, item.recordId, reason);
                }
            }
            return { synced, pending: readQueue().filter(item => item.userId === userId).length };
        });
    } finally {
        flushInProgress = false;
    }
}
