import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../types/note";
import { bindWorkspaceAccount, RETRY_QUEUE_KEY, workspaceStorage } from "../services/workspaceScope";
import { flushPendingCloudSync, syncNote, syncNoteDeletion } from "../services/cloudAutoSync";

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

    it("refuses to flush a queue when authentication switched accounts", async () => {
        mocks.upsert.mockRejectedValueOnce(new Error("Offline"));
        await expect(syncNote(note)).rejects.toThrow("Offline");
        mocks.getUser.mockResolvedValueOnce({ data: { user: { id: "student-B" } }, error: null });
        await expect(flushPendingCloudSync()).rejects.toThrow("does not match");
        expect(queue()[0].userId).toBe("student-A");
        expect(mocks.upsert).toHaveBeenCalledTimes(1);
    });
});
