import type { Resource } from "../types/resource";
import type { Subject } from "../Subjects";
import type { Note, Folder } from "../types/note";
import { supabase } from "../lib/supabase";
import { pushWorkspaceRecord, pushWorkspaceDeletion, type WorkspaceCollection } from "./cloudSync";
import { uploadResourceAttachment } from "./attachmentSync";
import { loadResources, loadSubjects } from "./storage";
import { getAllFolders, getAllNotes } from "./noteStorage";
import { assertWorkspaceAccount, getWorkspaceAccountId, RETRY_QUEUE_KEY, workspaceStorage } from "./workspaceScope";

const TIMETABLE_PLAN_KEY = "studyvault-daily-timetable-v1";
const TIMETABLE_COMPLETION_KEY = "studyvault-timetable-completions-v1";

type PendingSync = {
    userId: string;
    collection: WorkspaceCollection;
    recordId: string;
    deleted: boolean;
    queuedAt: string;
    operationId: string;
};

let flushInProgress = false;

function readQueue(): PendingSync[] {
    try {
        const raw = workspaceStorage.getItem(RETRY_QUEUE_KEY);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item): item is PendingSync =>
            Boolean(item) && typeof item === "object" &&
            typeof item.userId === "string" &&
            typeof item.collection === "string" &&
            typeof item.recordId === "string" &&
            typeof item.deleted === "boolean" &&
            typeof item.queuedAt === "string" && typeof item.operationId === "string"
        );
    } catch {
        return [];
    }
}

function writeQueue(queue: PendingSync[]): void {
    // Do not silently discard queued changes when a large workspace is offline.
    workspaceStorage.setItem(RETRY_QUEUE_KEY, JSON.stringify(queue));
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

function enqueue(collection: WorkspaceCollection, recordId: string, deleted = false): PendingSync {
    const userId = getWorkspaceAccountId();
    if (!userId) throw new Error("Sign in before queuing cloud changes.");
    const item: PendingSync = {
        userId, collection, recordId, deleted, queuedAt: new Date().toISOString(),
        operationId: crypto.randomUUID(),
    };
    writeQueue([...readQueue().filter(existing => !sameRecord(item, existing)), item]);
    return item;
}

function isCurrent(item: PendingSync): boolean {
    return readQueue().some(queued => sameRecord(item, queued) && queued.operationId === item.operationId);
}

function removeIfCurrent(item: PendingSync): void {
    writeQueue(readQueue().filter(queued => !(sameRecord(item, queued) && queued.operationId === item.operationId)));
}

async function uploadResource(resource: Resource): Promise<void> {
    const { file, ...metadata } = resource;
    const cloudFilePath = file
        ? await uploadResourceAttachment(resource.id, file)
        : resource.cloudFilePath;
    await pushWorkspaceRecord("resources", resource.id, {
        ...metadata,
        ...(cloudFilePath ? { cloudFilePath } : {}),
    });
}

async function runOrQueue(
    collection: WorkspaceCollection,
    recordId: string,
    action: () => Promise<void>,
    deleted = false
): Promise<void> {
    // Persist intent before attempting any network request. A newer local
    // mutation supersedes the same record's older queued operation.
    const item = enqueue(collection, recordId, deleted);
    await serialize(async () => {
        if (!isCurrent(item)) return;
        await action();
        removeIfCurrent(item);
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
            () => pushWorkspaceRecord("subjects", String(item.id), item))),
        ...previous.filter((item) => !currentIds.has(String(item.id))).map((item) =>
            runOrQueue("subjects", String(item.id),
                () => pushWorkspaceDeletion("subjects", String(item.id)), true)),
    ]);
}

export async function syncResource(resource: Resource): Promise<void> {
    if (!supabase) return;
    await runOrQueue("resources", resource.id, () => uploadResource(resource));
}

export async function syncResourceDeletion(id: string): Promise<void> {
    if (!supabase) return;
    await runOrQueue("resources", id, () => pushWorkspaceDeletion("resources", id), true);
}

export async function syncNote(note: Note): Promise<void> {
    if (!supabase) return;
    await runOrQueue("notes", note.id, () => pushWorkspaceRecord("notes", note.id, note));
}

export async function syncNoteDeletion(id: string): Promise<void> {
    if (!supabase) return;
    await runOrQueue("notes", id, () => pushWorkspaceDeletion("notes", id), true);
}

export async function syncFolder(folder: Folder): Promise<void> {
    if (!supabase) return;
    await runOrQueue("folders", folder.id, () => pushWorkspaceRecord("folders", folder.id, folder));
}

export async function syncFolderDeletion(id: string): Promise<void> {
    if (!supabase) return;
    await runOrQueue("folders", id, () => pushWorkspaceDeletion("folders", id), true);
}

export async function syncTimetable(plan: unknown, completions: unknown): Promise<void> {
    if (!supabase) return;
    await Promise.all([
        runOrQueue("timetable", "plan", () => pushWorkspaceRecord("timetable", "plan", plan)),
        runOrQueue("timetable_completions", "by-date",
            () => pushWorkspaceRecord("timetable_completions", "by-date", completions)),
    ]);
}

async function retryOne(item: PendingSync): Promise<void> {
    if (item.deleted) {
        await pushWorkspaceDeletion(item.collection, item.recordId);
        return;
    }

    switch (item.collection) {
        case "subjects": {
            const values = await loadSubjects();
            const value = values.find((entry) => String(entry.id) === item.recordId);
            if (value) await pushWorkspaceRecord("subjects", item.recordId, value);
            else await pushWorkspaceDeletion("subjects", item.recordId);
            return;
        }
        case "resources": {
            const values = await loadResources();
            const value = values.find((entry) => entry.id === item.recordId);
            if (value) await uploadResource(value);
            else await pushWorkspaceDeletion("resources", item.recordId);
            return;
        }
        case "notes": {
            const values = await getAllNotes();
            const value = values.find((entry) => entry.id === item.recordId);
            if (value) await pushWorkspaceRecord("notes", item.recordId, value);
            else await pushWorkspaceDeletion("notes", item.recordId);
            return;
        }
        case "folders": {
            const values = await getAllFolders();
            const value = values.find((entry) => entry.id === item.recordId);
            if (value) await pushWorkspaceRecord("folders", item.recordId, value);
            else await pushWorkspaceDeletion("folders", item.recordId);
            return;
        }
        case "timetable": {
            const raw = workspaceStorage.getItem(TIMETABLE_PLAN_KEY);
            if (raw !== null) await pushWorkspaceRecord("timetable", "plan", JSON.parse(raw));
            return;
        }
        case "timetable_completions": {
            const raw = workspaceStorage.getItem(TIMETABLE_COMPLETION_KEY);
            if (raw !== null) await pushWorkspaceRecord("timetable_completions", "by-date", JSON.parse(raw));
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
                if (!isCurrent(item)) continue;
                try {
                    await retryOne(item);
                    removeIfCurrent(item);
                    synced += 1;
                } catch (reason) {
                    console.warn("[StudyVault] Cloud retry remains pending:", item.collection, item.recordId, reason);
                }
            }
            return { synced, pending: readQueue().filter(item => item.userId === userId).length };
        });
    } finally {
        flushInProgress = false;
    }
}
