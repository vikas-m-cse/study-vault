import { pullWorkspaceCollection, pullWorkspaceRecord, type WorkspaceCollection, type WorkspaceRecord } from "./cloudSync";
import { getPendingCloudChanges, finishCloudAdoption, type PendingSync } from "./cloudAutoSync";
import { knownCloudRevision, rememberCloudRevision } from "./cloudRevision";
import { openStudyVaultDB, STORE_SUBJECTS, STORE_RESOURCES, STORE_FILES, STORE_NOTES, STORE_FOLDERS, STORE_SYNC_RECOVERY } from "./database";
import { getWorkspaceAccountId, SUBJECTS_INITIALIZED_KEY, workspaceStorage } from "./workspaceScope";
import { assertWorkspaceLease } from "./workspaceLease";
import { downloadResourceAttachment } from "./attachmentSync";

const collections: WorkspaceCollection[] = ["subjects", "folders", "resources", "notes", "timetable", "timetable_completions"];
const stores = [STORE_SUBJECTS, STORE_RESOURCES, STORE_NOTES, STORE_FOLDERS, STORE_FILES] as const;
const settings = { timetable: "studyvault-daily-timetable-v1", timetable_completions: "studyvault-timetable-completions-v1" } as const;
type CollectionSetting = keyof typeof settings;
type FileRow = { id: string; blob: Blob; name: string; mimeType: string };
type LocalVersion = { value: unknown | null; attachment: { name: string; size: number; type: string } | null };
type LocalCopy = LocalVersion & { file: FileRow | null };
export type IncomingChange = {
    accountId: string;
    remote: WorkspaceRecord;
    local: LocalVersion;
    pending?: PendingSync;
    kind: "new" | "updated" | "deleted" | "conflict" | "unverified";
    blocked: boolean;
};
export type RecoveryCopy = { id: string; collection: WorkspaceCollection; recordId: string; savedAt: string; data: unknown; file: FileRow | null };
const idKey = (collection: WorkspaceCollection, id: string) => JSON.stringify([collection, id]);
const isSetting = (collection: WorkspaceCollection): collection is CollectionSetting => collection === "timetable" || collection === "timetable_completions";
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const strings = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === "string");
const request = <T,>(req: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not read local workspace."));
});
const completed = (tx: IDBTransaction): Promise<void> => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Local sync transaction failed."));
    tx.onabort = () => reject(tx.error ?? new Error("Local sync transaction cancelled."));
});
function normalized(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(normalized);
    if (object(value)) return Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, normalized(value[key])]));
    return value;
}
const same = (a: unknown, b: unknown) => JSON.stringify(normalized(a)) === JSON.stringify(normalized(b));
function assertAccount(): string {
    const account = getWorkspaceAccountId();
    if (!account) throw new Error("Sign in to review cloud changes.");
    assertWorkspaceLease(account);
    return account;
}

function validate(row: WorkspaceRecord): void {
    const value = row.data;
    if (!collections.includes(row.collection) || !row.record_id || !Number.isSafeInteger(row.revision) || row.revision < 1) throw new Error("Invalid cloud record identity.");
    if (row.collection === "subjects" && (!Number.isSafeInteger(Number(row.record_id)) || String(Number(row.record_id)) !== row.record_id)) throw new Error("Invalid cloud subject ID.");
    if (row.collection === "timetable" && row.record_id !== "plan" || row.collection === "timetable_completions" && row.record_id !== "by-date") throw new Error("Invalid timetable identity.");
    if (row.deleted_at) return;
    if (row.collection === "timetable") {
        if (!Array.isArray(value) || !value.every(item => object(item) && ["id","title","start","end"].every(key => typeof item[key] === "string") &&
            typeof item.start === "string" && typeof item.end === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.start) && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.end) &&
            ["class","study","break","meal","personal"].includes(String(item.category)) && ["everyday","weekdays","weekend"].includes(String(item.days)))) throw new Error("Invalid cloud timetable.");
        return;
    }
    if (row.collection === "timetable_completions") {
        if (!object(value) || !Object.entries(value).every(([date, ids]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && strings(ids))) throw new Error("Invalid cloud timetable completions.");
        return;
    }
    if (!object(value) || String(value.id) !== row.record_id || (row.collection !== "subjects" && typeof value.id !== "string")) throw new Error("Invalid cloud data identity.");
    const fields = (keys: string[]) => keys.every(key => typeof value[key] === "string");
    if (row.collection === "subjects" && (typeof value.id !== "number" || !fields(["name","description","color"]))) throw new Error("Invalid cloud subject.");
    if (row.collection === "folders" && !fields(["name","createdAt"])) throw new Error("Invalid cloud folder.");
    if (row.collection === "notes" && (!fields(["title","plainText","createdAt","updatedAt"]) || !object(value.content) || value.content.type !== "doc" ||
        !Array.isArray(value.content.content) || !strings(value.tags) || !strings(value.linkedNoteIds) || typeof value.pinned !== "boolean" ||
        typeof value.favourite !== "boolean" || !["active","archived","trash"].includes(String(value.status)))) throw new Error("Invalid cloud note.");
    if (row.collection === "resources" && (!fields(["title","description","createdAt"]) || !Number.isSafeInteger(value.subjectId) ||
        !["PDF","Document","Image","Link","Note"].includes(String(value.type)) ||
        (value.cloudFilePath !== undefined && (typeof value.cloudFilePath !== "string" || !value.cloudFilePath.startsWith(`${assertAccount()}/`))))) throw new Error("Invalid cloud resource.");
}

function localCopy(value: unknown, file: FileRow | undefined): LocalCopy {
    return { value: value ?? null, file: file ?? null, attachment: file ? { name: file.name, size: file.blob.size, type: file.mimeType } : null };
}
function visible(copy: LocalCopy): LocalVersion { return { value: copy.value, attachment: copy.attachment }; }
function readSetting(collection: CollectionSetting): LocalCopy {
    const raw = workspaceStorage.getItem(settings[collection]);
    return localCopy(raw === null ? null : JSON.parse(raw), undefined);
}
async function localSnapshot(): Promise<Map<string, LocalVersion>> {
    const db = await openStudyVaultDB();
    const tx = db.transaction([...stores], "readonly");
    const done = completed(tx);
    const data = await Promise.all(stores.map(name => request(tx.objectStore(name).getAll())));
    await done;
    const files = new Map((data[4] as FileRow[]).map(file => [file.id, file]));
    const result = new Map<string, LocalVersion>();
    for (let i = 0; i < 4; i++) {
        for (const value of data[i] as Array<{ id: string | number }>) {
            result.set(idKey(stores[i] as WorkspaceCollection, String(value.id)), visible(localCopy(value, stores[i] === STORE_RESOURCES ? files.get(String(value.id)) : undefined)));
        }
    }
    result.set(idKey("timetable","plan"), visible(readSetting("timetable")));
    result.set(idKey("timetable_completions","by-date"), visible(readSetting("timetable_completions")));
    return result;
}

export async function reviewCloudChanges(): Promise<IncomingChange[]> {
    const accountId = assertAccount();
    const snapshots = await Promise.all(collections.map(collection => pullWorkspaceCollection(collection)));
    const local = await localSnapshot();
    const pending = getPendingCloudChanges();
    assertWorkspaceLease(accountId);
    const changes: IncomingChange[] = [];
    for (const remote of snapshots.flat()) {
        validate(remote);
        const item = pending.find(entry => entry.collection === remote.collection && entry.recordId === remote.record_id);
        const known = knownCloudRevision(remote.collection, remote.record_id);
        const copy = local.get(idKey(remote.collection, remote.record_id)) ?? { value: null, attachment: null };
        if (!item && known === remote.revision) continue;
        if (!item && remote.deleted_at && copy.value === null && !copy.attachment) continue;
        if (known > remote.revision) throw new Error("Cloud revision moved backwards. No changes were applied.");
        const kind = item?.conflict ? "conflict" : remote.deleted_at ? "deleted" : copy.value === null ? "new" : known === 0 ? "unverified" : "updated";
        changes.push({ accountId, remote, local: copy, pending: item, kind, blocked: Boolean(item && !item.conflict) });
    }
    return changes;
}

function verifyIntent(change: IncomingChange): PendingSync | undefined {
    const { remote } = change;
    const queued = getPendingCloudChanges().find(item => item.collection === remote.collection && item.recordId === remote.record_id);
    if (queued?.operationId !== change.pending?.operationId || (queued && !queued.conflict)) throw new Error("A local change is still waiting to upload. Refresh the review after synchronization.");
    return queued;
}
function archive(change: IncomingChange, copy: LocalCopy): RecoveryCopy {
    return { id: crypto.randomUUID(), collection: change.remote.collection, recordId: change.remote.record_id,
        savedAt: new Date().toISOString(), data: copy.value, file: copy.file };
}
async function verifyRemote(change: IncomingChange): Promise<WorkspaceRecord> {
    const row = await pullWorkspaceRecord(change.remote.collection, change.remote.record_id);
    if (!row || !same(row, change.remote)) throw new Error("The cloud version changed. Refresh and review the latest copy.");
    validate(row);
    return row;
}

/** Apply exactly one explicitly reviewed row while the editor is unmounted. */
export async function acceptCloudVersion(change: IncomingChange): Promise<void> {
    assertWorkspaceLease(change.accountId);
    verifyIntent(change);
    const row = await verifyRemote(change);
    const remoteValue = row.data as Record<string, unknown>;
    const path = row.collection === "resources" && !row.deleted_at && typeof remoteValue.cloudFilePath === "string" ? remoteValue.cloudFilePath : null;
    const file = path ? await downloadResourceAttachment(path,row.record_id) : null;
    if (path) await verifyRemote(change);
    assertWorkspaceLease(change.accountId);
    const db = await openStudyVaultDB();
    if (isSetting(row.collection)) {
        const copy = readSetting(row.collection);
        if (!same(visible(copy), change.local)) throw new Error("The local version changed. Refresh the review.");
        verifyIntent(change);
        if (copy.value !== null) {
            const tx = db.transaction(STORE_SYNC_RECOVERY, "readwrite");
            const done = completed(tx);
            tx.objectStore(STORE_SYNC_RECOVERY).add(archive(change, copy));
            await done;
        }
        if (!same(visible(readSetting(row.collection)), change.local)) throw new Error("The local timetable changed. Refresh the review.");
        verifyIntent(change);
        workspaceStorage.setItem(settings[row.collection], JSON.stringify(row.deleted_at ? row.collection === "timetable" ? [] : {} : row.data));
    } else {
        const tx = db.transaction([...stores, STORE_SYNC_RECOVERY], "readwrite");
        const done = completed(tx);
        // Enqueue all reads synchronously so the same transaction protects the final check and write.
        const store = tx.objectStore(row.collection);
        const key: IDBValidKey = row.collection === "subjects" ? Number(row.record_id) : row.record_id;
        try {
            const [value, oldFile, children, resources, notes] = await Promise.all([
                request(store.get(key)),
                row.collection === "resources" ? request(tx.objectStore(STORE_FILES).get(key)) : Promise.resolve(undefined),
                row.deleted_at && row.collection === "folders" ? request(tx.objectStore(STORE_FOLDERS).getAll()) : Promise.resolve([]),
                row.deleted_at && row.collection === "subjects" ? request(tx.objectStore(STORE_RESOURCES).getAll()) : Promise.resolve([]),
                row.deleted_at && (row.collection === "subjects" || row.collection === "folders") ? request(tx.objectStore(STORE_NOTES).getAll()) : Promise.resolve([]),
            ]);
            const copy = localCopy(value, oldFile as FileRow | undefined);
            if (!same(visible(copy), change.local)) throw new Error("The local version changed. Refresh the review.");
            verifyIntent(change);
            if (row.deleted_at && (children.some(child => child.parentId === key) || resources.some(resource => resource.subjectId === key) ||
                notes.some(note => row.collection === "subjects" ? note.subjectId === key : note.folderId === key))) throw new Error("This subject or folder still contains local records. Move those records before accepting its deletion.");
            if (copy.value !== null || copy.file) tx.objectStore(STORE_SYNC_RECOVERY).add(archive(change, copy));
            if (row.deleted_at) store.delete(key);
            else store.put(row.collection === "resources" ? { ...remoteValue, hasFile: Boolean(file) } : row.data);
            if (row.collection === "resources") {
                if (file) tx.objectStore(STORE_FILES).put({ id: row.record_id, blob: file, name: file.name, mimeType: file.type });
                else tx.objectStore(STORE_FILES).delete(key);
            }
            await done;
        } catch (error) {
            try { tx.abort(); } catch { /* Already finished. */ }
            await done.catch(() => undefined);
            throw error;
        }
        if (row.collection === "subjects") workspaceStorage.setItem(SUBJECTS_INITIALIZED_KEY, "true");
    }
    // The old local copy and attachment have been retained before retiring the conflict.
    rememberCloudRevision(row);
    if (change.pending) finishCloudAdoption(change.pending);
}

export async function listRecoveryCopies(): Promise<RecoveryCopy[]> {
    assertAccount();
    const db = await openStudyVaultDB();
    const tx = db.transaction(STORE_SYNC_RECOVERY, "readonly");
    const done = completed(tx);
    const result = await request(tx.objectStore(STORE_SYNC_RECOVERY).getAll()) as RecoveryCopy[];
    await done;
    return result.sort((a,b) => b.savedAt.localeCompare(a.savedAt));
}
