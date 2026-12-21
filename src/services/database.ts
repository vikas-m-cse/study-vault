import { workspaceDatabaseName } from "./workspaceScope";

const IS_TEST = import.meta.env.MODE === "test";
export const DB_NAME = IS_TEST ? "studyvault_test_db" : "studyvault_db";
export const DB_VERSION = 2;

export const STORE_SUBJECTS = "subjects";
export const STORE_RESOURCES = "resources";
export const STORE_FILES = "files";
export const STORE_NOTES = "notes";
export const STORE_FOLDERS = "folders";
export const WORKSPACE_STORES = [STORE_SUBJECTS, STORE_RESOURCES, STORE_FILES, STORE_NOTES, STORE_FOLDERS] as const;

type DatabaseEntry = { promise: Promise<IDBDatabase>; connection?: IDBDatabase };
const databases = new Map<string, DatabaseEntry>();

function openDatabase(name: string): Promise<IDBDatabase> {
    const existing = databases.get(name);
    if (existing) return existing.promise;

    let entry: DatabaseEntry;
    const promise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name, DB_VERSION);
        let abandoned = false;

        request.onupgradeneeded = () => {
            const db = request.result;
            for (const store of WORKSPACE_STORES) {
                if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: "id" });
            }
        };

        request.onsuccess = () => {
            const db = request.result;
            if (abandoned) { db.close(); return; }
            entry.connection = db;
            db.onversionchange = () => {
                db.close();
                if (databases.get(name) === entry) databases.delete(name);
            };
            resolve(db);
        };

        request.onerror = () => {
            if (databases.get(name) === entry) databases.delete(name);
            reject(new Error(`IndexedDB open failed: ${request.error?.message ?? "unknown error"}`));
        };

        request.onblocked = () => {
            abandoned = true;
            if (databases.get(name) === entry) databases.delete(name);
            reject(new Error("IndexedDB upgrade blocked by another StudyVault tab. Close other StudyVault tabs and reload."));
        };
    });
    entry = { promise };
    databases.set(name, entry);
    void promise.catch(() => {
        if (databases.get(name) === entry) databases.delete(name);
    });
    return promise;
}

/** All normal operations use the authenticated account's own database. */
export function openStudyVaultDB(): Promise<IDBDatabase> {
    return openDatabase(workspaceDatabaseName(DB_NAME));
}

/** Legacy data is accessible only through an explicit recovery service. */
export function openLegacyStudyVaultDB(): Promise<IDBDatabase> {
    return openDatabase(DB_NAME);
}

/** Test-only: close every database opened by the test and return its names for cleanup. */
export function resetStudyVaultDBForTests(): string[] {
    if (!IS_TEST) return [];
    const names = [...databases.keys()];
    for (const entry of databases.values()) entry.connection?.close();
    databases.clear();
    return names;
}
