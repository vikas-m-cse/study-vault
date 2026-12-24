import { beforeEach, describe, expect, it, vi } from "vitest";
import { knownCloudRevision } from "../services/cloudRevision";
import { bindWorkspaceAccount } from "../services/workspaceScope";
import { checkCloudReadiness, pullWorkspaceCollection, pushWorkspaceRecord, pushWorkspaceDeletion } from "../services/cloudSync";
import { downloadResourceAttachment, uploadResourceAttachment } from "../services/attachmentSync";

const mocks = vi.hoisted(() => ({
    getUser: vi.fn(async () => ({ data: { user: { id: "student-B" } }, error: null })),
    from: vi.fn(), storageFrom: vi.fn(), rpc: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({ supabase: { auth: { getUser: mocks.getUser }, from: mocks.from, rpc: mocks.rpc, storage: { from: mocks.storageFrom } } }));
beforeEach(() => {
    bindWorkspaceAccount("student-A");
    mocks.getUser.mockResolvedValue({ data: { user: { id: "student-B" } }, error: null });
    mocks.from.mockClear();
    mocks.storageFrom.mockClear();
    mocks.rpc.mockReset();
});

describe("cloud authorization is bound to the local workspace", () => {
    it("does not probe the cloud when the signed-in account changed", async () => {
        expect(await checkCloudReadiness()).toBe("unavailable");
        expect(mocks.from).not.toHaveBeenCalled();
        expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it.each([
        [null, "ready"],
        [{ code: "42703" }, "schema-update"],
        [{ code: "PGRST204" }, "schema-update"],
        [{ code: "42501" }, "unavailable"],
    ] as const)("checks only revision columns, never mutating records (%j)", async (error, expected) => {
        mocks.getUser.mockResolvedValue({ data: { user: { id: "student-A" } }, error: null });
        const query = Object.assign(Promise.resolve({ data: [], error }), {
            select: vi.fn(), eq: vi.fn(), limit: vi.fn(),
        });
        for (const method of [query.select, query.eq, query.limit]) method.mockReturnValue(query);
        mocks.from.mockReturnValueOnce(query);
        expect(await checkCloudReadiness()).toBe(expected);
        expect(query.select).toHaveBeenCalledWith("revision, last_operation_id");
        expect(query.eq).toHaveBeenCalledWith("user_id", "student-A");
        expect(query.limit).toHaveBeenCalledWith(1);
        expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it("blocks all record operations before issuing requests when the account differs", async () => {
        await expect(pullWorkspaceCollection("notes")).rejects.toThrow("account changed");
        await expect(pushWorkspaceRecord("notes", "note", {})).rejects.toThrow("account changed");
        await expect(pushWorkspaceDeletion("notes", "note")).rejects.toThrow("account changed");
        expect(mocks.from).not.toHaveBeenCalled();
        expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it("sends an account-bound CAS and fails closed if the RPC is unavailable", async () => {
        mocks.getUser.mockResolvedValue({ data: { user: { id: "student-A" } }, error: null });
        mocks.rpc.mockResolvedValue({ data: null, error: { message: "RPC missing" } });
        const precondition = { expectedRevision: 4, operationId: "op" };
        await expect(pushWorkspaceRecord("notes", "note", { title: "Local" }, precondition)).rejects.toThrow("remain local");
        expect(mocks.rpc).toHaveBeenCalledWith("apply_workspace_mutation", {
            p_account_id: "student-A", p_collection: "notes", p_record_id: "note",
            p_expected_revision: 4, p_data: { title: "Local" }, p_deleted: false, p_operation_id: "op",
        });
        expect(mocks.from).not.toHaveBeenCalled();
    });

    it("records only the confirmed revision, not a conflicting cloud revision", async () => {
        mocks.getUser.mockResolvedValue({ data: { user: { id: "student-A" } }, error: null });
        const row = { collection: "notes", record_id: "note", revision: 1, last_operation_id: "op",
            data: { title: "Local" }, updated_at: "2026-01-01T00:00:00Z", deleted_at: null };
        mocks.rpc.mockResolvedValueOnce({ data: { status: "applied", record: row }, error: null });
        await pushWorkspaceRecord("notes", "note", row.data, { expectedRevision: 0, operationId: "op" });
        expect(knownCloudRevision("notes", "note")).toBe(1);
        mocks.rpc.mockResolvedValueOnce({ data: { status: "conflict", record: { ...row, revision: 2 } }, error: null });
        await expect(pushWorkspaceRecord("notes", "note", {}, { expectedRevision: 1, operationId: "other" })).rejects.toThrow("cloud record changed");
        expect(knownCloudRevision("notes", "note")).toBe(1);
    });

    it("continues ordered cloud reads after short pages and keeps the owner filter", async () => {
        mocks.getUser.mockResolvedValue({ data: { user: { id: "student-A" } }, error: null });
        const queries = ["a", "b", null].map(id => {
            const query = Object.assign(Promise.resolve({ data: id ? [{ record_id: id }] : [], error: null }), {
                select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(), gt: vi.fn(),
            });
            for (const method of [query.select, query.eq, query.order, query.limit, query.gt]) method.mockReturnValue(query);
            return query;
        });
        queries.forEach(query => mocks.from.mockReturnValueOnce(query));
        expect((await pullWorkspaceCollection("notes")).map(record => record.record_id)).toEqual(["a", "b"]);
        for (const query of queries) {
            expect(query.eq).toHaveBeenCalledWith("user_id", "student-A");
            expect(query.eq).toHaveBeenCalledWith("collection", "notes");
            expect(query.order).toHaveBeenCalledWith("record_id", { ascending: true });
        }
        expect(queries[0].gt).not.toHaveBeenCalled();
        expect(queries[1].gt).toHaveBeenCalledWith("record_id", "a");
        expect(queries[2].gt).toHaveBeenCalledWith("record_id", "b");
    });

    it("blocks attachment uploads and downloads after an account change", async () => {
        await expect(uploadResourceAttachment("resource", new File(["note"], "note.txt"))).rejects.toThrow("account changed");
        await expect(downloadResourceAttachment("student-A/resource/note.txt")).rejects.toThrow("account changed");
        expect(mocks.storageFrom).not.toHaveBeenCalled();
    });
});
