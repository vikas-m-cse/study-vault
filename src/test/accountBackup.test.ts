import { beforeEach, describe, expect, it } from "vitest";
import { openStudyVaultDB, STORE_NOTES } from "../services/database";
import { restoreStudyVaultBackup } from "../services/backup";
import { bindWorkspaceAccount, resetWorkspaceScopeForTests, workspaceStorage, RETRY_QUEUE_KEY, LEGACY_DECISION_KEY } from "../services/workspaceScope";

function makeBackup(): File {
    const text = JSON.stringify({
        format: "studyvault-backup", version: 1, exportedAt: "2026-12-21",
        stores: { subjects: [], resources: [], files: [], notes: [{ id: "backup-note", title: "B note" }], folders: [] },
        localState: { "studyvault-review-v2": "B review", [RETRY_QUEUE_KEY]: "untrusted old operations", [LEGACY_DECISION_KEY]: "imported" },
    });
    const file = new File([text], "backup.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => text });
    return file;
}

async function insert(title: string) {
    const db = await openStudyVaultDB();
    const tx = db.transaction(STORE_NOTES, "readwrite");
    const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
    tx.objectStore(STORE_NOTES).put({ id: "original-note", title });
    await done;
}

async function titles(): Promise<string[]> {
    const db = await openStudyVaultDB();
    const request = db.transaction(STORE_NOTES).objectStore(STORE_NOTES).getAll();
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result.map(item => item.title));
        request.onerror = () => reject(request.error);
    });
}

beforeEach(() => bindWorkspaceAccount("account-a"));

describe("scoped backups", () => {
    it("restores only the open account and ignores backup operational state", async () => {
        await insert("A's private note");
        workspaceStorage.setItem("studyvault-review-v2", "A review");
        localStorage.setItem("studyvault-review-v2", "legacy");

        resetWorkspaceScopeForTests();
        bindWorkspaceAccount("account-b");
        await restoreStudyVaultBackup(makeBackup());
        expect(await titles()).toEqual(["B note"]);
        expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("B review");
        expect(workspaceStorage.getItem(RETRY_QUEUE_KEY)).toBeNull();
        expect(workspaceStorage.getItem(LEGACY_DECISION_KEY)).toBeNull();
        expect(localStorage.getItem("studyvault-review-v2")).toBe("legacy");

        resetWorkspaceScopeForTests();
        bindWorkspaceAccount("account-a");
        expect(await titles()).toEqual(["A's private note"]);
        expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("A review");
    });

    it("does not replace local records while cloud writes remain pending", async () => {
        await insert("Keep this");
        workspaceStorage.setItem(RETRY_QUEUE_KEY, JSON.stringify([{ recordId: "original-note" }]));
        await expect(restoreStudyVaultBackup(makeBackup())).rejects.toThrow("pending cloud changes");
        expect(await titles()).toEqual(["Keep this"]);
    });
});
