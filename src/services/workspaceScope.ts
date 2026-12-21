/**
 * Browser storage is scoped once per authenticated page lifetime. Never switch
 * namespaces in-place: pending async saves must retain their original owner.
 */
let accountId: string | null = null;
const IS_TEST = import.meta.env.MODE === "test";
export const LEGACY_DECISION_KEY = "studyvault-legacy-workspace-decision-v1";
export const SUBJECTS_INITIALIZED_KEY = "studyvault-subjects-initialized-v1";
export const REVISION_KEY = "studyvault-cloud-revisions-v1";
export const RETRY_QUEUE_KEY = "studyvault-cloud-sync-retry-v1";

export function bindWorkspaceAccount(userId: string): void {
    if (!userId.trim()) throw new Error("A StudyVault account is required.");
    if (accountId !== null && accountId !== userId) {
        throw new Error("The StudyVault account changed. Reload before opening another workspace.");
    }
    accountId = userId;
}

export function getWorkspaceAccountId(): string | null {
    return accountId;
}

export function assertWorkspaceAccount(userId: string): void {
    if (!accountId || accountId !== userId) {
        throw new Error("The signed-in account does not match the open StudyVault workspace. Reload before syncing.");
    }
}

function requireLocalScope(): string | null {
    if (!accountId && !IS_TEST) throw new Error("Sign in before opening local StudyVault data.");
    return accountId;
}

export function workspaceDatabaseName(baseName: string): string {
    const owner = requireLocalScope();
    return owner ? `${baseName}::account::${encodeURIComponent(owner)}` : baseName;
}

function prefix(): string {
    const owner = requireLocalScope();
    return owner ? `studyvault:account:${encodeURIComponent(owner)}:` : "";
}

function scopedKey(key: string): string {
    if (!key.startsWith("studyvault-")) throw new Error("Invalid StudyVault storage key.");
    return prefix() + key;
}

export function isPortableWorkspaceKey(key: string): boolean {
    return key.startsWith("studyvault-") && key !== LEGACY_DECISION_KEY && key !== RETRY_QUEUE_KEY && key !== REVISION_KEY;
}

/** Only logical keys from the current account may be read, enumerated, or replaced. */
export const workspaceStorage = {
    getItem(key: string): string | null { return localStorage.getItem(scopedKey(key)); },
    setItem(key: string, value: string): void { localStorage.setItem(scopedKey(key), value); },
    removeItem(key: string): void { localStorage.removeItem(scopedKey(key)); },
    keys(): string[] {
        const ownerPrefix = prefix();
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const rawKey = localStorage.key(i);
            if (!rawKey || !rawKey.startsWith(ownerPrefix)) continue;
            const logicalKey = rawKey.slice(ownerPrefix.length);
            if (logicalKey.startsWith("studyvault-")) keys.push(logicalKey);
        }
        return keys;
    },
};

/** Remove stale cross-account cloud attachment handles from copied/imported data. */
export function sanitizeResourceForWorkspace(value: unknown): unknown {
    if (!accountId || !value || typeof value !== "object" || !("cloudFilePath" in value)) return value;
    const record = value as Record<string, unknown>;
    if (typeof record.cloudFilePath === "string" && record.cloudFilePath.startsWith(`${accountId}/`)) return value;
    const copy = { ...record };
    delete copy.cloudFilePath;
    return copy;
}

export function resetWorkspaceScopeForTests(): void {
    if (IS_TEST) accountId = null;
}
