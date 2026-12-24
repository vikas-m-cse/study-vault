import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLegacyStudyVaultDB, openStudyVaultDB, STORE_NOTES, STORE_RESOURCES, STORE_FILES } from "../services/database";
import { bindWorkspaceAccount, assertWorkspaceAccount, resetWorkspaceScopeForTests, workspaceStorage, RETRY_QUEUE_KEY, LEGACY_DECISION_KEY } from "../services/workspaceScope";
import { inspectLegacyWorkspace, importLegacyWorkspace, skipLegacyWorkspace } from "../services/legacyWorkspaceRecovery";

async function put(db: IDBDatabase, store: string, record: unknown): Promise<void> {
    const tx = db.transaction(store, "readwrite");
    const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
    tx.objectStore(store).put(record);
    await done;
}

async function records(db: IDBDatabase, store: string): Promise<Array<Record<string, unknown>>> {
    const tx = db.transaction(store, "readonly");
    const request = tx.objectStore(store).getAll();
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

const originalLocks = Object.getOwnPropertyDescriptor(navigator, "locks");
beforeEach(() => {
    localStorage.clear();
    resetWorkspaceScopeForTests();
    Object.defineProperty(navigator, "locks", {
        configurable: true,
        value: { request: async (_name: string, callback: () => unknown) => callback() },
    });
});
afterEach(() => {
    if (originalLocks) Object.defineProperty(navigator, "locks", originalLocks);
    else Reflect.deleteProperty(navigator, "locks");
});

describe("account-scoped local workspace", () => {
    it("separates notes, attachments, and local learning keys between accounts", async () => {
        await put(await openLegacyStudyVaultDB(), STORE_NOTES, { id: "legacy", title: "Original" });
        localStorage.setItem("studyvault-review-v2", "legacy-state");
        bindWorkspaceAccount("student-A");
        const a = await openStudyVaultDB();
        expect(await records(a, STORE_NOTES)).toEqual([]);
        expect(workspaceStorage.getItem("studyvault-review-v2")).toBeNull();
        await put(a, STORE_NOTES, { id: "same", title: "A's notes" });
        await put(a, STORE_FILES, { id: "file", blob: new Blob(["A's attachment"]) });
        workspaceStorage.setItem("studyvault-review-v2", "A-state");
        expect(() => bindWorkspaceAccount("student-B")).toThrow("account changed");
        expect(() => assertWorkspaceAccount("student-B")).toThrow("does not match");

        resetWorkspaceScopeForTests(); // Simulate a new page lifetime.
        bindWorkspaceAccount("student-B");
        const b = await openStudyVaultDB();
        expect(a.name).not.toBe(b.name);
        expect(await records(b, STORE_NOTES)).toEqual([]);
        expect(await records(b, STORE_FILES)).toEqual([]);
        expect(workspaceStorage.keys()).toEqual([]);
        await put(b, STORE_NOTES, { id: "same", title: "B's notes" });
        workspaceStorage.setItem("studyvault-review-v2", "B-state");

        resetWorkspaceScopeForTests();
        bindWorkspaceAccount("student-A");
        expect((await records(await openStudyVaultDB(), STORE_NOTES))[0].title).toBe("A's notes");
        expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("A-state");
        expect((await records(await openLegacyStudyVaultDB(), STORE_NOTES))[0].title).toBe("Original");
        expect(localStorage.getItem("studyvault-review-v2")).toBe("legacy-state");
    });

    it("copies owned legacy data only after an explicit claim and keeps the original", async () => {
        const legacy = await openLegacyStudyVaultDB();
        await put(legacy, STORE_NOTES, { id: "note", title: "Old note" });
        await put(legacy, STORE_RESOURCES, { id: "resource", cloudFilePath: "different-user/resource/old.pdf" });
        localStorage.setItem("studyvault-review-v2", "review-history");
        localStorage.setItem(RETRY_QUEUE_KEY, "old-queue");
        bindWorkspaceAccount("student-A");
        expect(await inspectLegacyWorkspace()).toMatchObject({ records: 2, settings: 1 });
        expect(await records(await openStudyVaultDB(), STORE_NOTES)).toEqual([]);
        await importLegacyWorkspace();
        expect(workspaceStorage.getItem(LEGACY_DECISION_KEY)).toBe("imported");
        expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("review-history");
        expect(workspaceStorage.getItem(RETRY_QUEUE_KEY)).toBeNull();
        expect(await records(await openStudyVaultDB(), STORE_RESOURCES)).toEqual([{ id: "resource" }]);
        expect((await records(legacy, STORE_RESOURCES))[0].cloudFilePath).toBe("different-user/resource/old.pdf");
        expect(await records(legacy, STORE_NOTES)).toHaveLength(1);

        resetWorkspaceScopeForTests();
        bindWorkspaceAccount("student-B");
        expect(await inspectLegacyWorkspace()).toBeNull();
        await expect(importLegacyWorkspace()).rejects.toThrow("another account");
        expect(await records(await openStudyVaultDB(), STORE_NOTES)).toEqual([]);
    });

    it("allows a separate workspace without deleting or claiming the original", async () => {
        await put(await openLegacyStudyVaultDB(), STORE_NOTES, { id: "legacy" });
        bindWorkspaceAccount("student-A");
        await skipLegacyWorkspace();
        expect(await inspectLegacyWorkspace()).toBeNull();
        expect(await records(await openLegacyStudyVaultDB(), STORE_NOTES)).toHaveLength(1);
        resetWorkspaceScopeForTests();
        bindWorkspaceAccount("student-B");
        expect(await inspectLegacyWorkspace()).toMatchObject({ records: 1 });
    });

    it("never overwrites data in a populated account", async () => {
        await put(await openLegacyStudyVaultDB(), STORE_NOTES, { id: "note", title: "Legacy" });
        bindWorkspaceAccount("student-A");
        await put(await openStudyVaultDB(), STORE_NOTES, { id: "note", title: "Account note" });
        expect(await inspectLegacyWorkspace()).toBeNull();
        await expect(importLegacyWorkspace()).rejects.toThrow("not empty");
        expect((await records(await openStudyVaultDB(), STORE_NOTES))[0].title).toBe("Account note");
    });

    it("resumes a copy interrupted after the account database committed", async () => {
        await put(await openLegacyStudyVaultDB(), STORE_NOTES, { id: "note", title: "Legacy" });
        localStorage.setItem("studyvault-review-v2", "history");
        bindWorkspaceAccount("student-A");
        localStorage.setItem("studyvault:legacy-workspace-owner-v1", "student-A");
        workspaceStorage.setItem(LEGACY_DECISION_KEY, "copying");
        await put(await openStudyVaultDB(), STORE_NOTES, { id: "note", title: "Legacy" });
        expect(await inspectLegacyWorkspace()).toMatchObject({ resuming: true });
        await expect(skipLegacyWorkspace()).rejects.toThrow("Finish the interrupted recovery");
        await importLegacyWorkspace();
        expect(await records(await openStudyVaultDB(), STORE_NOTES)).toHaveLength(1);
        expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("history");
        expect(workspaceStorage.getItem(LEGACY_DECISION_KEY)).toBe("imported");
    });
});
