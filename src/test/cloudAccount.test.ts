import { beforeEach, describe, expect, it, vi } from "vitest";
import { bindWorkspaceAccount } from "../services/workspaceScope";
import { pullWorkspaceCollection, pushWorkspaceRecord, pushWorkspaceDeletion } from "../services/cloudSync";
import { downloadResourceAttachment, uploadResourceAttachment } from "../services/attachmentSync";

const mocks = vi.hoisted(() => ({
    getUser: vi.fn(async () => ({ data: { user: { id: "student-B" } }, error: null })),
    from: vi.fn(), storageFrom: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({ supabase: { auth: { getUser: mocks.getUser }, from: mocks.from, storage: { from: mocks.storageFrom } } }));
beforeEach(() => {
    bindWorkspaceAccount("student-A");
    mocks.getUser.mockResolvedValue({ data: { user: { id: "student-B" } }, error: null });
    mocks.from.mockClear();
    mocks.storageFrom.mockClear();
});

describe("cloud authorization is bound to the local workspace", () => {
    it("blocks all record operations before issuing requests when the account differs", async () => {
        await expect(pullWorkspaceCollection("notes")).rejects.toThrow("account changed");
        await expect(pushWorkspaceRecord("notes", "note", {})).rejects.toThrow("account changed");
        await expect(pushWorkspaceDeletion("notes", "note")).rejects.toThrow("account changed");
        expect(mocks.from).not.toHaveBeenCalled();
    });

    it("blocks attachment uploads and downloads after an account change", async () => {
        await expect(uploadResourceAttachment("resource", new File(["note"], "note.txt"))).rejects.toThrow("account changed");
        await expect(downloadResourceAttachment("student-A/resource/note.txt")).rejects.toThrow("account changed");
        expect(mocks.storageFrom).not.toHaveBeenCalled();
    });
});
