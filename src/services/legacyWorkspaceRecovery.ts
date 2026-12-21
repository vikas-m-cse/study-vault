import { openLegacyStudyVaultDB, openStudyVaultDB, STORE_RESOURCES, WORKSPACE_STORES } from "./database";
import { getWorkspaceAccountId, isPortableWorkspaceKey, LEGACY_DECISION_KEY, sanitizeResourceForWorkspace, workspaceStorage } from "./workspaceScope";

const CLAIM_KEY = "studyvault:legacy-workspace-owner-v1";
const LOCK_NAME = "studyvault:legacy-workspace-copy-v1";

export type LegacyWorkspaceSummary = { records: number; settings: number; resuming?: boolean };

function requireAccount(): string {
    const id = getWorkspaceAccountId();
    if (!id) throw new Error("Sign in before recovering a previous StudyVault workspace.");
    return id;
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("Could not read StudyVault data."));
    });
}

function completed(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Could not copy StudyVault data."));
        tx.onabort = () => reject(tx.error ?? new Error("StudyVault recovery was interrupted."));
    });
}

function legacySettings(): Record<string, string> {
    const result: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !isPortableWorkspaceKey(key)) continue;
        const value = localStorage.getItem(key);
        if (value !== null) result[key] = value;
    }
    return result;
}

async function recordCount(db: IDBDatabase): Promise<number> {
    const tx = db.transaction([...WORKSPACE_STORES], "readonly");
    const done = completed(tx);
    const counts = await Promise.all(WORKSPACE_STORES.map(name => requestValue(tx.objectStore(name).count())));
    await done;
    return counts.reduce((sum, count) => sum + count, 0);
}

async function targetIsEmpty(): Promise<boolean> {
    return !workspaceStorage.keys().some(isPortableWorkspaceKey) && (await recordCount(await openStudyVaultDB())) === 0;
}

async function inspect(): Promise<LegacyWorkspaceSummary | null> {
    const account = requireAccount();
    const owner = localStorage.getItem(CLAIM_KEY);
    if (owner && owner !== account) return null;
    const decision = workspaceStorage.getItem(LEGACY_DECISION_KEY);
    if (decision && decision !== "copying") return null;
    const resuming = decision === "copying" && owner === account;
    if (!resuming && !(await targetIsEmpty())) return null;
    const records = await recordCount(await openLegacyStudyVaultDB());
    const settings = Object.keys(legacySettings()).length;
    return records || settings || resuming ? { records, settings, resuming } : null;
}

/** No note titles, content, or previews are disclosed before explicit recovery. */
export async function inspectLegacyWorkspace(): Promise<LegacyWorkspaceSummary | null> {
    return navigator.locks ? navigator.locks.request(LOCK_NAME, inspect) : inspect();
}

export async function skipLegacyWorkspace(): Promise<void> {
    const skip = () => {
        if (workspaceStorage.getItem(LEGACY_DECISION_KEY) === "copying") throw new Error("Finish the interrupted recovery before continuing.");
        workspaceStorage.setItem(LEGACY_DECISION_KEY, "separate");
    };
    if (navigator.locks) await navigator.locks.request(LOCK_NAME, skip);
    else skip();
}

/**
 * Copy, never move, the old shared data after the user confirms ownership.
 * A device-global claim prevents a second account from importing the same
 * legacy workspace. Cross-tab lock is mandatory for recovery.
 */
export async function importLegacyWorkspace(): Promise<LegacyWorkspaceSummary> {
    const account = requireAccount();
    if (!navigator.locks) throw new Error("Safe legacy recovery requires a browser with Web Locks support. Your original data is unchanged.");
    return navigator.locks.request(LOCK_NAME, async () => {
        const owner = localStorage.getItem(CLAIM_KEY);
        if (owner && owner !== account) throw new Error("This previous workspace has already been reserved for another account. Nothing was copied.");
        const decision = workspaceStorage.getItem(LEGACY_DECISION_KEY);
        const resuming = decision === "copying" && owner === account;
        if (!resuming && (decision || !(await targetIsEmpty()))) {
            throw new Error("The current workspace is not empty or has already chosen a migration path. Nothing was overwritten.");
        }

        const source = await openLegacyStudyVaultDB();
        const sourceTx = source.transaction([...WORKSPACE_STORES], "readonly");
        const sourceDone = completed(sourceTx);
        const snapshots = await Promise.all(WORKSPACE_STORES.map(name => requestValue<unknown[]>(sourceTx.objectStore(name).getAll())));
        await sourceDone;
        const settings = legacySettings();
        if (!snapshots.some(rows => rows.length) && !Object.keys(settings).length) {
            throw new Error("No previous workspace data was found.");
        }

        // Reserve ownership before copying; retain this claim even if a later
        // write fails so only the same account can retry explicit recovery.
        localStorage.setItem(CLAIM_KEY, account);
        workspaceStorage.setItem(LEGACY_DECISION_KEY, "copying");

        // A browser restart may interrupt settings or database copying.
        // Never overwrite different existing settings when resuming.
        for (const [key, value] of Object.entries(settings)) {
            const stored = workspaceStorage.getItem(key);
            if (stored !== null && stored !== value) throw new Error("A local setting differs from the previous workspace. Recovery stopped without overwriting it.");
            if (stored === null) workspaceStorage.setItem(key, value);
        }

        const destination = await openStudyVaultDB();
        const tx = destination.transaction([...WORKSPACE_STORES], "readwrite");
        const done = completed(tx);
        try {
            const keys = await Promise.all(WORKSPACE_STORES.map(name => requestValue(tx.objectStore(name).getAllKeys())));
            if (keys.some(values => values.length > 0)) {
                // All stores are copied in a single transaction. If restarting after
                // commit, check the complete key set before treating it as copied.
                const exactKeys = snapshots.every((rows, index) => {
                    const expected = new Set(rows.map(row => (row as { id: IDBValidKey }).id));
                    return expected.size === keys[index].length && keys[index].every(key => expected.has(key));
                });
                if (!resuming || !exactKeys) throw new Error("Existing account records differ from the recovery snapshot. Nothing was overwritten.");
            } else {
                WORKSPACE_STORES.forEach((name, index) => {
                    for (const record of snapshots[index]) {
                        tx.objectStore(name).add(name === STORE_RESOURCES ? sanitizeResourceForWorkspace(record) : record);
                    }
                });
            }
            await done;
        } catch (error) {
            try { tx.abort(); } catch { /* Already finished or aborted. */ }
            await done.catch(() => undefined);
            throw error;
        }
        workspaceStorage.setItem(LEGACY_DECISION_KEY, "imported");
        return { records: snapshots.reduce((total, rows) => total + rows.length, 0), settings: Object.keys(settings).length };
    });
}
