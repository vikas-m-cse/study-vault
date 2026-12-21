import { validateCloudCollection } from "./cloudRecordValidation";
import { rememberCloudRevision } from "./cloudRevision";
import { getWorkspaceAccountId,workspaceStorage } from "./workspaceScope";
import type { Subject } from "../Subjects";
import type { Resource } from "../types/resource";
import type { Note, Folder } from "../types/note";
import {
    openStudyVaultDB,
    STORE_FILES,
    STORE_FOLDERS,
    STORE_NOTES,
    STORE_RESOURCES,
    STORE_SUBJECTS,
} from "./database";
import { pullWorkspaceCollection, type WorkspaceCollection, type WorkspaceRecord } from "./cloudSync";
import { downloadResourceAttachment } from "./attachmentSync";

type CoreCollection=Exclude<WorkspaceCollection,"study_state">;
const TIMETABLE_PLAN_KEY = "studyvault-daily-timetable-v1";
const TIMETABLE_COMPLETION_KEY = "studyvault-timetable-completions-v1";

type CloudRow = { record_id: string; data: unknown; deleted_at: string | null };
type StoredResource = Omit<Resource, "file"> & { hasFile: boolean };
type StoredFile = { id: string; blob: Blob; name: string; mimeType: string };

export type RestoreSummary = {
    restored: Record<CoreCollection, number>;
    attachmentsDownloaded: number;
};

function activeRows<T>(rows: CloudRow[]): T[] {
    return rows.filter((row) => !row.deleted_at).map((row) => row.data as T);
}


/**
 * Merge active cloud subjects into local IndexedDB without replacing local data.
 * Only the subjects collection is read or modified.
 */
export async function mergeCloudSubjectsToLocal(): Promise<{
    added: number;
    alreadyPresent: number;
}> {
    const rows = await pullWorkspaceCollection("subjects");
    validateCloudCollection(rows,"subjects",getWorkspaceAccountId()??"");
    const active = rows.filter((row) => !row.deleted_at);
    if (active.length === 0) {
        throw new Error("No active cloud subjects were found for this account.");
    }

    // Validate every cloud row before opening a write transaction.
    const cloudSubjects = new Map<number, Subject>();
    for (const row of active) {
        const value = row.data as Partial<Subject> | null;
        if (
            !value ||
            !Number.isSafeInteger(value.id) ||
            typeof value.name !== "string" ||
            typeof value.description !== "string" ||
            typeof value.color !== "string" ||
            row.record_id !== String(value.id)
        ) {
            throw new Error("A cloud subject has invalid data. No local subjects were changed.");
        }
        cloudSubjects.set(value.id as number, value as Subject);
    }

    const db = await openStudyVaultDB();
    const tx = db.transaction([STORE_SUBJECTS], "readwrite");
    const store = tx.objectStore(STORE_SUBJECTS);
    let added = 0;
    let alreadyPresent = 0;
    const inserted = new Set<string>();

    const complete = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Subject merge failed."));
        tx.onabort = () => reject(tx.error ?? new Error("Subject merge was cancelled."));
    });

    const request = store.getAll();
    request.onsuccess = () => {
        const existingIds = new Set(
            (request.result as Subject[]).map((subject) => subject.id)
        );

        for (const subject of cloudSubjects.values()) {
            if (existingIds.has(subject.id)) {
                alreadyPresent += 1;
                continue;
            }

            // add() is insert-only; it cannot overwrite an existing subject.
            store.add(subject);
            existingIds.add(subject.id);
            inserted.add(String(subject.id));
            added += 1;
        }
    };
    request.onerror = () => {
        try {
            tx.abort();
        } catch {
            // The transaction may already have aborted.
        }
    };

    await complete;
    for (const row of active) if (inserted.has(row.record_id)) rememberCloudRevision(row);
    return { added, alreadyPresent };
}

/**
 * Restore only into a completely empty local workspace. All cloud reads and
 * attachment downloads finish before the single IndexedDB write transaction.
 * Existing local data is never cleared or merged.
 */
export async function restoreCloudWorkspaceToLocal(): Promise<RestoreSummary> {
    const collections: CoreCollection[] = [
        "subjects", "resources", "notes", "folders", "timetable", "timetable_completions",
    ];
    const snapshots = await Promise.all(collections.map((collection) => pullWorkspaceCollection(collection)));
    const owner=getWorkspaceAccountId();if(!owner)throw new Error("Sign in before recovering cloud data.");
    snapshots.forEach((rows,index)=>validateCloudCollection(rows,collections[index],owner));
    const byCollection = new Map(collections.map((collection, index) => [collection, snapshots[index]]));
    const cloudHasData = snapshots.some((rows) => rows.some((row) => !row.deleted_at));
    if (!cloudHasData) throw new Error("There is no cloud workspace data to restore for this account.");

    const db = await openStudyVaultDB();
    const check = db.transaction(
        [STORE_SUBJECTS, STORE_RESOURCES, STORE_FILES, STORE_NOTES, STORE_FOLDERS],
        "readonly"
    );
    const counts = await Promise.all(
        [STORE_SUBJECTS, STORE_RESOURCES, STORE_FILES, STORE_NOTES, STORE_FOLDERS]
            .map((name) => new Promise<number>((resolve, reject) => {
                const request = check.objectStore(name).count();
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            }))
    );
    await new Promise<void>((resolve, reject) => {
        check.oncomplete = () => resolve();
        check.onerror = () => reject(check.error);
        check.onabort = () => reject(check.error ?? new Error("Could not inspect local workspace."));
    });
    if (counts.some((count) => count > 0)) {
        throw new Error("This device already has local StudyVault data. Restore stopped to protect it. Use a fresh browser profile/device or back up and clear local data deliberately before restoring.");
    }

    // Timetable data lives in localStorage, outside the IndexedDB stores above.
    // Refuse to overwrite either key, even if the IndexedDB workspace is empty.
    try {
        if (workspaceStorage.getItem(TIMETABLE_PLAN_KEY) !== null ||
            workspaceStorage.getItem(TIMETABLE_COMPLETION_KEY) !== null) {
            throw new Error("This device already has local timetable data. Restore stopped to protect it. Back it up or clear it deliberately before restoring.");
        }
    } catch (error) {
        if (error instanceof Error && error.message.includes("Restore stopped")) throw error;
        throw new Error("StudyVault could not safely inspect local timetable data. Restore was stopped.", { cause: error });
    }

    const subjects = activeRows<Subject>(byCollection.get("subjects")!);
    const folders = activeRows<Folder>(byCollection.get("folders")!);
    const notes = activeRows<Note>(byCollection.get("notes")!);
    const cloudResources = activeRows<Omit<Resource, "file">>(byCollection.get("resources")!);
    const resources: StoredResource[] = [];
    const files: StoredFile[] = [];
    let attachmentsDownloaded = 0;

    for (const resource of cloudResources) {
        const path = resource.cloudFilePath;
        if (path) {
            const file = await downloadResourceAttachment(path,resource.id);
            files.push({ id: resource.id, blob: file, name: file.name, mimeType: file.type });
            resources.push({ ...resource, hasFile: true });
            attachmentsDownloaded += 1;
        } else {
            resources.push({ ...resource, hasFile: false });
        }
    }

    const tx = db.transaction(
        [STORE_SUBJECTS, STORE_RESOURCES, STORE_FILES, STORE_NOTES, STORE_FOLDERS],
        "readwrite"
    );
    const complete = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Cloud restore failed."));
        tx.onabort = () => reject(tx.error ?? new Error("Cloud restore was cancelled."));
    });
    try {
        // Recheck within the write transaction after potentially long downloads.
        const currentCounts = await Promise.all([STORE_SUBJECTS, STORE_RESOURCES, STORE_FILES, STORE_NOTES, STORE_FOLDERS]
            .map(name => new Promise<number>((resolve, reject) => {
                const request = tx.objectStore(name).count();
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            })));
        if (currentCounts.some(count => count > 0) ||
            workspaceStorage.getItem(TIMETABLE_PLAN_KEY) !== null ||
            workspaceStorage.getItem(TIMETABLE_COMPLETION_KEY) !== null) {
            throw new Error("New local workspace data appeared during the download. Restore stopped without overwriting it.");
        }
        for (const value of subjects) tx.objectStore(STORE_SUBJECTS).add(value);
        for (const value of resources) tx.objectStore(STORE_RESOURCES).add(value);
        for (const value of files) tx.objectStore(STORE_FILES).add(value);
        for (const value of notes) tx.objectStore(STORE_NOTES).add(value);
        for (const value of folders) tx.objectStore(STORE_FOLDERS).add(value);
        await complete;
    } catch (error) {
        try { tx.abort(); } catch { /* Transaction already finished. */ }
        await complete.catch(() => undefined);
        throw error;
    }

    const plan = byCollection.get("timetable")!.find((row) => row.record_id === "plan" && !row.deleted_at);
    const completions = byCollection.get("timetable_completions")!.find((row) => row.record_id === "by-date" && !row.deleted_at);
    const restorePlan = Boolean(plan && workspaceStorage.getItem(TIMETABLE_PLAN_KEY) === null);
    const restoreCompletions = Boolean(completions && workspaceStorage.getItem(TIMETABLE_COMPLETION_KEY) === null);
    if (restorePlan && plan) workspaceStorage.setItem(TIMETABLE_PLAN_KEY, JSON.stringify(plan.data));
    if (restoreCompletions && completions) workspaceStorage.setItem(TIMETABLE_COMPLETION_KEY, JSON.stringify(completions.data));

    for (const collection of ["subjects", "resources", "notes", "folders"] as const) {
        for (const row of byCollection.get(collection) ?? []) if (!row.deleted_at) rememberCloudRevision(row);
    }
    if (restorePlan && plan) rememberCloudRevision(plan);
    if (restoreCompletions && completions) rememberCloudRevision(completions);
    return {
        restored: {
            subjects: subjects.length,
            resources: resources.length,
            notes: notes.length,
            folders: folders.length,
            timetable: restorePlan ? 1 : 0,
            timetable_completions: restoreCompletions ? 1 : 0,
        },
        attachmentsDownloaded,
    };
}


export type WorkspaceMergeSummary = {
    added: Record<CoreCollection, number>;
    attachmentsDownloaded: number;
};

/** Add missing cloud workspace records without overwriting or deleting local data. */
export async function mergeCloudWorkspaceToLocal(): Promise<WorkspaceMergeSummary> {
    const collections: CoreCollection[] = ["subjects", "resources", "notes", "folders", "timetable", "timetable_completions"];
    const snapshots = await Promise.all(collections.map((collection) => pullWorkspaceCollection(collection)));
    const owner=getWorkspaceAccountId();if(!owner)throw new Error("Sign in before recovering cloud data.");
    snapshots.forEach((rows,index)=>validateCloudCollection(rows,collections[index],owner));
    const byCollection = new Map(collections.map((collection, index) => [collection, snapshots[index]]));
    const active = (collection: CoreCollection) => (byCollection.get(collection) ?? []).filter((row) => !row.deleted_at);

    const subjects = active("subjects").map((row) => row.data as Subject);
    const folders = active("folders").map((row) => row.data as Folder);
    const notes = active("notes").map((row) => row.data as Note);
    const resources = active("resources").map((row) => row.data as Omit<Resource, "file">);

    const validateIds = (collection: CoreCollection, values: Array<{ id?: unknown }>) => {
        for (const value of values) {
            const id = String(value?.id ?? "");
            if (!id || !active(collection).some((row) => row.record_id === id)) {
                throw new Error(`Cloud ${collection} contains an invalid record ID. Nothing was changed.`);
            }
        }
    };
    validateIds("subjects", subjects);
    validateIds("folders", folders);
    validateIds("notes", notes);
    validateIds("resources", resources);

    // Download attachments before writes so a failed download cannot partially merge IndexedDB.
    const preparedFiles: StoredFile[] = [];
    const storedResources: StoredResource[] = [];
    for (const resource of resources) {
        if (resource.cloudFilePath) {
            const file = await downloadResourceAttachment(resource.cloudFilePath,resource.id);
            preparedFiles.push({ id: resource.id, blob: file, name: file.name, mimeType: file.type || "application/octet-stream" });
            storedResources.push({ ...resource, hasFile: true });
        } else {
            storedResources.push({ ...resource, hasFile: false });
        }
    }

    const db = await openStudyVaultDB();
    const tx = db.transaction([STORE_SUBJECTS, STORE_RESOURCES, STORE_FILES, STORE_NOTES, STORE_FOLDERS], "readwrite");
    const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Cloud workspace merge failed."));
        tx.onabort = () => reject(tx.error ?? new Error("Cloud workspace merge was cancelled."));
    });
    const stores = {
        subjects: tx.objectStore(STORE_SUBJECTS), resources: tx.objectStore(STORE_RESOURCES),
        files: tx.objectStore(STORE_FILES), notes: tx.objectStore(STORE_NOTES), folders: tx.objectStore(STORE_FOLDERS),
    };
    const requests = [stores.subjects.getAll(), stores.resources.getAll(), stores.files.getAll(), stores.notes.getAll(), stores.folders.getAll()];
    const existing = await Promise.all(requests.map((request) => new Promise<unknown[]>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result as unknown[]);
        request.onerror = () => reject(request.error ?? new Error("Could not inspect local workspace."));
    })));
    const ids = {
        subjects: new Set((existing[0] as Subject[]).map((item) => item.id)),
        resources: new Set((existing[1] as Resource[]).map((item) => item.id)),
        files: new Set((existing[2] as StoredFile[]).map((item) => item.id)),
        notes: new Set((existing[3] as Note[]).map((item) => item.id)),
        folders: new Set((existing[4] as Folder[]).map((item) => item.id)),
    };
    const inserted: WorkspaceRecord[] = [];
    const mark = (collection: CoreCollection, id: string) => {
        const row = active(collection).find(candidate => candidate.record_id === id);
        if (row) inserted.push(row);
    };
    const added: Record<CoreCollection, number> = { subjects: 0, resources: 0, notes: 0, folders: 0, timetable: 0, timetable_completions: 0 };

    for (const item of subjects) if (!ids.subjects.has(item.id)) { stores.subjects.add(item); ids.subjects.add(item.id); added.subjects += 1; mark("subjects", String(item.id)); }
    for (const item of folders) if (!ids.folders.has(item.id)) { stores.folders.add(item); ids.folders.add(item.id); added.folders += 1; mark("folders", item.id); }
    for (const item of storedResources) if (!ids.resources.has(item.id)) {
        stores.resources.add(item); ids.resources.add(item.id); added.resources += 1; mark("resources", item.id);
        const file = preparedFiles.find((candidate) => candidate.id === item.id);
        if (file && !ids.files.has(file.id)) { stores.files.add(file); ids.files.add(file.id); }
    }
    for (const item of notes) if (!ids.notes.has(item.id)) { stores.notes.add(item); ids.notes.add(item.id); added.notes += 1; mark("notes", item.id); }
    await done;

    const plan = active("timetable").find((row) => row.record_id === "plan");
    const completions = active("timetable_completions").find((row) => row.record_id === "by-date");
    if (plan && workspaceStorage.getItem(TIMETABLE_PLAN_KEY) === null) { workspaceStorage.setItem(TIMETABLE_PLAN_KEY, JSON.stringify(plan.data)); added.timetable = 1; inserted.push(plan); }
    if (completions && workspaceStorage.getItem(TIMETABLE_COMPLETION_KEY) === null) { workspaceStorage.setItem(TIMETABLE_COMPLETION_KEY, JSON.stringify(completions.data)); added.timetable_completions = 1; inserted.push(completions); }
    for (const row of inserted) rememberCloudRevision(row);
    return { added, attachmentsDownloaded: preparedFiles.length };
}
