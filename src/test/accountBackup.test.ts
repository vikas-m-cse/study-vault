import { beforeEach, describe, expect, it,vi } from "vitest";
import { openStudyVaultDB, STORE_NOTES,STORE_BACKUP_JOURNAL,STORE_PDF_INDEX } from "../services/database";
import { restoreStudyVaultBackup,recoverInterruptedBackupRestore } from "../services/backup";
import { bindWorkspaceAccount, resetWorkspaceScopeForTests, workspaceStorage, RETRY_QUEUE_KEY, LEGACY_DECISION_KEY,REVISION_KEY } from "../services/workspaceScope";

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

describe("restore transaction and journal",()=>{
    const make=(notes:unknown[],state:Record<string,string>={"studyvault-review-v2":"new"})=>{
        const raw=JSON.stringify({format:"studyvault-backup",version:1,exportedAt:"2026-01-01",stores:{subjects:[],resources:[],files:[],notes,folders:[]},localState:state});
        const file=new File([raw],"backup.json");Object.defineProperty(file,"text",{value:async()=>raw});return file;
    };
    async function journal(phase:"prepared"|"committed"){
        const db=await openStudyVaultDB(),tx=db.transaction(STORE_BACKUP_JOURNAL,"readwrite");
        const done=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
        tx.objectStore(STORE_BACKUP_JOURNAL).put({id:"pending",phase,before:{"studyvault-review-v2":"old"},after:{"studyvault-review-v2":"new"},revision:"old-revision"});await done;
    }
    it("rejects missing and duplicate record IDs before replacing anything",async()=>{await insert("Keep this");workspaceStorage.setItem("studyvault-review-v2","old");
        await expect(restoreStudyVaultBackup(make([{title:"bad"}]))).rejects.toThrow("invalid record ID");
        await expect(restoreStudyVaultBackup(make([{id:"same",title:"One"},{id:"same",title:"Two"}]))).rejects.toThrow("duplicate");
        expect(await titles()).toEqual(["Keep this"]);expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("old");
    });
    it("aborts all IndexedDB changes when applying browser settings fails",async()=>{await insert("Keep this");workspaceStorage.setItem("studyvault-review-v2","old");workspaceStorage.setItem(REVISION_KEY,"old-revision");
        const original=workspaceStorage.setItem.bind(workspaceStorage);
        vi.spyOn(workspaceStorage,"setItem").mockImplementation((key,value)=>{if(value==="new")throw new DOMException("QuotaExceeded","QuotaExceededError");original(key,value);});
        await expect(restoreStudyVaultBackup(make([{id:"new",title:"New note"}]))).rejects.toThrow("original local workspace");
        expect(await titles()).toEqual(["Keep this"]);expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("old");expect(workspaceStorage.getItem(REVISION_KEY)).toBe("old-revision");
    });
    it("recovers old settings after an interrupted, uncommitted replacement",async()=>{workspaceStorage.setItem("studyvault-review-v2","partial");await journal("prepared");await recoverInterruptedBackupRestore();expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("old");expect(workspaceStorage.getItem(REVISION_KEY)).toBe("old-revision");});
    it("recovers new settings and clears the cloud baseline after a committed replacement",async()=>{workspaceStorage.setItem("studyvault-review-v2","old");workspaceStorage.setItem(REVISION_KEY,"old-revision");await journal("committed");await recoverInterruptedBackupRestore();expect(workspaceStorage.getItem("studyvault-review-v2")).toBe("new");expect(workspaceStorage.getItem(REVISION_KEY)).toBeNull();});
    it("clears derived indexes so restored resources cannot show stale source text",async()=>{const db=await openStudyVaultDB(),tx=db.transaction(STORE_PDF_INDEX,"readwrite");const done=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});tx.objectStore(STORE_PDF_INDEX).put({id:"previous",text:"previous file"});await done;await restoreStudyVaultBackup(make([{id:"new",title:"Restored"}]));const req=db.transaction(STORE_PDF_INDEX).objectStore(STORE_PDF_INDEX).count();expect(await new Promise<number>(resolve=>req.onsuccess=()=>resolve(req.result))).toBe(0);});
});
