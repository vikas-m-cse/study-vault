import { beforeEach, describe, expect, it, vi } from "vitest";
import { bindWorkspaceAccount, RETRY_QUEUE_KEY, workspaceStorage } from "../services/workspaceScope";
import { acceptCloudVersion, listRecoveryCopies, reviewCloudChanges } from "../services/incomingCloudSync";
import { knownCloudRevision } from "../services/cloudRevision";
import { openStudyVaultDB, STORE_FILES, STORE_RESOURCES } from "../services/database";
import { createNote, getAllNotes } from "../services/noteStorage";
import { loadSubjects, saveSubjects } from "../services/storage";
import type { Note } from "../types/note";
import type { WorkspaceCollection, WorkspaceRecord } from "../services/cloudSync";

const mocks = vi.hoisted(() => ({
    pull: vi.fn(), one: vi.fn(), download: vi.fn(), assertLease: vi.fn(),
}));
vi.mock("../services/cloudSync", () => ({
    pullWorkspaceCollection: mocks.pull, pullWorkspaceRecord: mocks.one,
    pushWorkspaceRecord: vi.fn(), pushWorkspaceDeletion: vi.fn(),
}));
vi.mock("../services/attachmentSync", () => ({ downloadResourceAttachment: mocks.download, uploadResourceAttachment: vi.fn() }));
vi.mock("../services/workspaceLease", () => ({ assertWorkspaceLease: mocks.assertLease }));
vi.mock("../lib/supabase", () => ({ supabase: null }));

const note: Note = {
    id: "n1", title: "Local note", content: { type: "doc", content: [] }, plainText: "Local",
    tags: [], pinned: false, favourite: false, status: "active", createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z", linkedNoteIds: [],
};
function row(collection: WorkspaceCollection, record_id: string, data: unknown, revision = 2, deleted = false): WorkspaceRecord {
    return { collection, record_id, data, revision, updated_at: "2026-12-21T00:00:00Z",
        deleted_at: deleted ? "2026-12-21T00:00:00Z" : null, last_operation_id: "server-op" };
}
function cloud(remote: WorkspaceRecord) {
    mocks.pull.mockImplementation(async (collection: WorkspaceCollection) => collection === remote.collection ? [remote] : []);
    mocks.one.mockResolvedValue(remote);
}
function queue(remote: WorkspaceRecord, conflict = true) {
    workspaceStorage.setItem(RETRY_QUEUE_KEY, JSON.stringify([{
        userId: "student", collection: remote.collection, recordId: remote.record_id, queuedAt: remote.updated_at,
        deleted: false, expectedRevision: 1, operationId: "local-op", ...(conflict ? { conflict: { remote } } : {}),
    }]));
}
beforeEach(() => {
    bindWorkspaceAccount("student");
    mocks.pull.mockReset().mockResolvedValue([]);
    mocks.one.mockReset().mockResolvedValue(null);
    mocks.download.mockReset();
    mocks.assertLease.mockReset();
});

describe("reviewed incoming synchronization", () => {
    it("receives a new record without an unnecessary recovery copy", async () => {
        const remote = row("notes", note.id, { ...note, title: "Cloud note" });
        cloud(remote);
        const [change] = await reviewCloudChanges();
        expect(change.kind).toBe("new");
        await acceptCloudVersion(change);
        expect(await getAllNotes()).toEqual([remote.data]);
        expect(knownCloudRevision("notes", note.id)).toBe(2);
        expect(await listRecoveryCopies()).toEqual([]);
        expect(await reviewCloudChanges()).toEqual([]);
    });
    it("archives a conflicting local note before clearing its queued intent", async () => {
        await createNote(note);
        const remote = row("notes", note.id, { ...note, title: "Cloud note" });
        cloud(remote);
        queue(remote);
        const [change] = await reviewCloudChanges();
        expect(change.kind).toBe("conflict");
        await acceptCloudVersion(change);
        expect(await getAllNotes()).toEqual([remote.data]);
        expect((await listRecoveryCopies())[0].data).toEqual(note);
        expect(JSON.parse(workspaceStorage.getItem(RETRY_QUEUE_KEY)!)).toEqual([]);
    });
    it("refuses a stale reviewed cloud revision", async () => {
        await createNote(note);
        const remote = row("notes", note.id, { ...note, title: "Cloud note" });
        cloud(remote);
        const [change] = await reviewCloudChanges();
        mocks.one.mockResolvedValue({ ...remote, revision: 3 });
        await expect(acceptCloudVersion(change)).rejects.toThrow("cloud version changed");
        expect(await getAllNotes()).toEqual([note]);
        expect(await listRecoveryCopies()).toEqual([]);
    });
    it("protects an untransmitted local edit even if acceptance is invoked directly", async () => {
        await createNote(note);
        const remote = row("notes", note.id, { ...note, title: "Cloud note" });
        cloud(remote);
        queue(remote, false);
        const [change] = await reviewCloudChanges();
        expect(change.blocked).toBe(true);
        await expect(acceptCloudVersion(change)).rejects.toThrow("local change");
        expect(await getAllNotes()).toEqual([note]);
    });
    it("rejects a local record changed after the review", async () => {
        const remote = row("notes", note.id, { ...note, title: "Cloud note" });
        cloud(remote);
        const [change] = await reviewCloudChanges();
        await createNote(note);
        await expect(acceptCloudVersion(change)).rejects.toThrow("local version changed");
        expect(await getAllNotes()).toEqual([note]);
    });
    it("blocks a cloud subject deletion while a local note still references it", async () => {
        const subject = { id: 1, name: "Physics", description: "", color: "blue" };
        await saveSubjects([subject]);
        await createNote({ ...note, subjectId: 1 });
        cloud(row("subjects", "1", {}, 3, true));
        const [change] = await reviewCloudChanges();
        await expect(acceptCloudVersion(change)).rejects.toThrow("still contains local records");
        expect(await loadSubjects()).toEqual([subject]);
        expect(await listRecoveryCopies()).toEqual([]);
    });
    it("retains actual attachment bytes when accepting a resource tombstone", async () => {
        const db = await openStudyVaultDB();
        const tx = db.transaction([STORE_RESOURCES, STORE_FILES], "readwrite");
        tx.objectStore(STORE_RESOURCES).put({ id: "r1", title: "Lecture", hasFile: true });
        tx.objectStore(STORE_FILES).put({ id: "r1", blob: new Blob(["original bytes"], { type: "text/plain" }), name: "lecture.txt", mimeType: "text/plain" });
        await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
        cloud(row("resources", "r1", {}, 4, true));
        const [change] = await reviewCloudChanges();
        await acceptCloudVersion(change);
        const copies = await listRecoveryCopies();
        expect(copies[0].file?.name).toBe("lecture.txt");
        expect(await copies[0].file?.blob.text()).toBe("original bytes");
        expect(knownCloudRevision("resources", "r1")).toBe(4);
    });
    it("preserves a timetable copy before receiving an explicit empty plan", async () => {
        workspaceStorage.setItem("studyvault-daily-timetable-v1", JSON.stringify([{ id: "block" }]));
        cloud(row("timetable", "plan", [], 3));
        const [change] = await reviewCloudChanges();
        await acceptCloudVersion(change);
        expect(workspaceStorage.getItem("studyvault-daily-timetable-v1")).toBe("[]");
        expect((await listRecoveryCopies())[0].data).toEqual([{ id: "block" }]);
    });
    it("fails closed on malformed queue data and missing workspace exclusivity", async () => {
        const remote = row("notes", note.id, note);
        cloud(remote);
        workspaceStorage.setItem(RETRY_QUEUE_KEY, "invalid");
        await expect(reviewCloudChanges()).rejects.toThrow();
        mocks.assertLease.mockImplementation(() => { throw new Error("Exclusive tab required"); });
        await expect(reviewCloudChanges()).rejects.toThrow("Exclusive tab required");
    });
});
