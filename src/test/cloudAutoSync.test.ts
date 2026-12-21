import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../types/note";
import { bindWorkspaceAccount, RETRY_QUEUE_KEY, workspaceStorage } from "../services/workspaceScope";
import { flushPendingCloudSync, getCloudConflicts, keepLocalConflict, syncNote, syncNoteDeletion } from "../services/cloudAutoSync";

import { CloudConflictError, rememberCloudRevision } from "../services/cloudRevision";

const mocks = vi.hoisted(() => ({
    upsert: vi.fn(async () => undefined), remove: vi.fn(async () => undefined),
    getUser: vi.fn(async () => ({ data: { user: { id: "student-A" } }, error: null })),
}));
vi.mock("../lib/supabase", () => ({ supabase: { auth: { getUser: mocks.getUser } } }));
vi.mock("../services/cloudSync", () => ({ pushWorkspaceRecord: mocks.upsert, pushWorkspaceDeletion: mocks.remove }));
vi.mock("../services/attachmentSync", () => ({ uploadResourceAttachment: vi.fn() }));
const note: Note = {
    id: "same-note", title: "Restored note", content: { type: "doc", content: [] }, plainText: "Updated",
    tags: [], pinned: false, favourite: false, status: "active",
    createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", linkedNoteIds: [],
};
const queue = () => JSON.parse(workspaceStorage.getItem(RETRY_QUEUE_KEY) ?? "[]");

beforeEach(() => {
    bindWorkspaceAccount("student-A");
    mocks.upsert.mockReset().mockResolvedValue(undefined);
    mocks.remove.mockReset().mockResolvedValue(undefined);
    mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: "student-A" } }, error: null });
});

describe("durable account-bound cloud queue", () => {
    it("persists intent before the request and keeps failed writes pending", async () => {
        mocks.upsert.mockRejectedValueOnce(new Error("Network unavailable"));
        const sync = syncNote(note);
        expect(queue()).toHaveLength(1);
        expect(queue()[0]).toMatchObject({ userId: "student-A", recordId: "same-note", deleted: false });
        await expect(sync).rejects.toThrow("Network unavailable");
        expect(queue()).toHaveLength(1);
    });

    it("supersedes a failed deletion when a newer save succeeds", async () => {
        mocks.remove.mockRejectedValueOnce(new Error("Offline"));
        await expect(syncNoteDeletion(note.id)).rejects.toThrow("Offline");
        expect(queue()[0].deleted).toBe(true);
        await syncNote(note);
        expect(queue()).toEqual([]);
        await flushPendingCloudSync();
        expect(mocks.remove).toHaveBeenCalledTimes(1);
    });

    it("captures a verified revision and pauses stale writes for explicit review", async () => {
        const remote = { collection: "notes" as const, record_id: note.id, data: { title: "Remote" },
            revision: 5, last_operation_id: null, updated_at: note.updatedAt, deleted_at: null };
        rememberCloudRevision({ ...remote, revision: 4 });
        mocks.upsert.mockRejectedValueOnce(new CloudConflictError(remote));
        await expect(syncNote(note)).rejects.toThrow("cloud record changed");
        expect(queue()[0]).toMatchObject({ expectedRevision: 4, conflict: { remote } });
        expect(getCloudConflicts()).toHaveLength(1);
        await flushPendingCloudSync();
        await syncNote({ ...note, title: "New local edit" });
        expect(mocks.upsert).toHaveBeenCalledTimes(1);
        expect(getCloudConflicts()[0].expectedRevision).toBe(4);
    });

    it("retries with a stable operation ID and requires a new decision after another conflict", async () => {
        const remote = { collection: "notes" as const, record_id: note.id, data: { title: "Cloud" },
            revision: 2, last_operation_id: null, updated_at: note.updatedAt, deleted_at: null };
        mocks.remove.mockRejectedValueOnce(new Error("Offline"));
        await expect(syncNoteDeletion(note.id)).rejects.toThrow("Offline");
        const operationId = queue()[0].operationId;
        mocks.remove.mockRejectedValueOnce(new CloudConflictError(remote));
        await flushPendingCloudSync();
        expect(queue()[0].operationId).toBe(operationId);
        expect(getCloudConflicts()).toHaveLength(1);
        mocks.remove.mockRejectedValueOnce(new CloudConflictError({ ...remote, revision: 3 }));
        await keepLocalConflict(getCloudConflicts()[0]);
        expect(queue()[0]).toMatchObject({ expectedRevision: 2, conflict: { remote: { revision: 3 } } });
        expect(queue()[0].operationId).not.toBe(operationId);
        await keepLocalConflict(getCloudConflicts()[0]);
        expect(queue()).toEqual([]);
    });

    it("refuses to flush a queue when authentication switched accounts", async () => {
        mocks.upsert.mockRejectedValueOnce(new Error("Offline"));
        await expect(syncNote(note)).rejects.toThrow("Offline");
        mocks.getUser.mockResolvedValueOnce({ data: { user: { id: "student-B" } }, error: null });
        await expect(flushPendingCloudSync()).rejects.toThrow("does not match");
        expect(queue()[0].userId).toBe("student-A");
        expect(mocks.upsert).toHaveBeenCalledTimes(1);
    });
});
