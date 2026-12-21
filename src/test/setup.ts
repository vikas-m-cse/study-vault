import { Blob as NodeBlob } from "node:buffer";
import "fake-indexeddb/auto";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { DB_NAME, resetStudyVaultDBForTests } from "../services/database";
import { resetWorkspaceScopeForTests } from "../services/workspaceScope";

// jsdom Blob is not retained by fake-indexeddb structured cloning.
// Use Node Blob to verify attachment data survives an IndexedDB round trip.
Object.defineProperty(globalThis, "Blob", { value: NodeBlob, configurable: true, writable: true });

function deleteDatabase(name: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error(`Test database deletion blocked: ${name}`));
    });
}

afterEach(async () => {
    cleanup();
    const names = new Set([DB_NAME, ...resetStudyVaultDBForTests()]);
    resetWorkspaceScopeForTests();
    if (typeof localStorage !== "undefined") localStorage.clear();
    await Promise.all([...names].map(deleteDatabase));
});
