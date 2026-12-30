import { beforeEach, describe, expect, it } from "vitest";
import {
  openStudyVaultDB,
  STORE_FILES,
  STORE_FOLDERS,
  STORE_NOTES,
  STORE_RESOURCES,
  STORE_SUBJECTS,
} from "./database";
import { webcrypto } from "node:crypto";
import { buildStudyVaultArchive, buildStudyVaultBackup, estimateStudyVaultBackup, restoreStudyVaultBackup } from "./backup";

function fileWithText(text: string): File {
  const file = new File([text], "studyvault-backup.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => text });
  return file;
}

function makeBackup(overrides: Record<string, unknown> = {}) {
  return {
    format: "studyvault-backup",
    version: 1,
    exportedAt: "2026-10-28T00:00:00.000Z",
    stores: {
      subjects: [{ id: 1, name: "Data Structures", description:"", color:"blue" }],
      resources: [{ id: "file-1", title: "Stacks", description:"", type:"Document", subjectId:1, createdAt:"2026-10-28T00:00:00.000Z" }],
      files: [{
        id: "file-1",
        name: "sample.txt",
        mimeType:"text/plain",
        blob: {
          __studyVaultBlob: true,
          type: "text/plain",
          dataUrl: "data:text/plain;base64,aGVsbG8=",
        },
      }],
      notes: [{ id: "note-1", title: "Revision notes", content: {type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"LIFO"}]}]}, plainText:"LIFO" }],
      folders: [{ id: "folder-1", name: "IAT" }],
    },
    localState: { "studyvault-theme": "light" },
    ...overrides,
  };
}

async function putRecord(storeName: string, record: unknown): Promise<void> {
  const db = await openStudyVaultDB();
  const tx = db.transaction([storeName], "readwrite");
  tx.objectStore(storeName).put(record);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
  });
}

async function readRecords(storeName: string): Promise<Record<string, unknown>[]> {
  const db = await openStudyVaultDB();
  const tx = db.transaction([storeName], "readonly");
  const request = tx.objectStore(storeName).getAll();
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as Record<string, unknown>[]);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB read failed"));
  });
}

describe("StudyVault backup restore", () => {
  beforeEach(async () => {
    localStorage.clear();
    await putRecord(STORE_NOTES, { id: "existing-note", title: "Keep me if invalid" });
  });

  it("rejects malformed backups before changing stored study data", async () => {
    await expect(restoreStudyVaultBackup(fileWithText(JSON.stringify({
      format: "not-studyvault",
      version: 1,
      stores: {},
      localState: {},
    })))).rejects.toThrow("Unsupported or invalid StudyVault backup format.");

    expect(await readRecords(STORE_NOTES)).toEqual([
      { id: "existing-note", title: "Keep me if invalid" },
    ]);
  });

  it("restores all stores, decodes attachments, and preserves unrelated browser settings", async () => {
    localStorage.setItem("unrelated-app-setting", "preserve-this");
    localStorage.setItem("studyvault-old-setting", "old");

    await restoreStudyVaultBackup(fileWithText(JSON.stringify(makeBackup())));

    expect(await readRecords(STORE_SUBJECTS)).toEqual([{ id: 1, name: "Data Structures", description:"", color:"blue" }]);
    expect(await readRecords(STORE_RESOURCES)).toEqual([{ id: "file-1", title: "Stacks", description:"", type:"Document", subjectId:1, createdAt:"2026-10-28T00:00:00.000Z", hasFile:true }]);
    expect(await readRecords(STORE_NOTES)).toEqual([{ id: "note-1", title: "Revision notes", content: {type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"LIFO"}]}]}, plainText:"LIFO" }]);
    expect(await readRecords(STORE_FOLDERS)).toEqual([{ id: "folder-1", name: "IAT" }]);
    const files = await readRecords(STORE_FILES);
    expect(files).toHaveLength(1);
    expect(files[0].blob).toBeInstanceOf(Blob);
    expect((files[0].blob as Blob).type).toBe("text/plain");
    expect(await (files[0].blob as Blob).text()).toBe("hello");
    expect(localStorage.getItem("unrelated-app-setting")).toBe("preserve-this");
    expect(localStorage.getItem("studyvault-old-setting")).toBeNull();
    expect(localStorage.getItem("studyvault-theme")).toBe("light");
  });

  it("exports exact-size compatible v1 data and preserves multi-chunk attachments", async () => {
    await restoreStudyVaultBackup(fileWithText(JSON.stringify(makeBackup())));
    const bytes = new Uint8Array(3*256*1024+5);
    for(let i=0;i<bytes.length;i++) bytes[i]=i%251;
    await putRecord(STORE_FILES,{id:"file-1",name:"資料.pdf",mimeType:"application/pdf",blob:new Blob([bytes],{type:"application/pdf"})});
    const estimate=await estimateStudyVaultBackup();
    const exported=await buildStudyVaultBackup();
    expect(estimate.bytes).toBe(exported.size);
    expect(estimate.attachments).toBe(1);
    expect(estimate.attachmentBytes).toBe(bytes.length);
    const text=await exported.text();
    await restoreStudyVaultBackup(fileWithText(text));
    const restored=await readRecords(STORE_FILES);
    expect(restored[0].name).toBe("資料.pdf");
    expect(Buffer.from(await (restored[0].blob as Blob).arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
  });

  it("round trips a binary archive and rejects a damaged attachment before changing records", async () => {
    const prior=Object.getOwnPropertyDescriptor(globalThis.crypto,"subtle");
    Object.defineProperty(globalThis.crypto,"subtle",{value:webcrypto.subtle,configurable:true});
    try {
      await restoreStudyVaultBackup(fileWithText(JSON.stringify(makeBackup())));
      const original=await buildStudyVaultArchive();
      const file=Object.assign(original,{name:"sample.svbackup"}) as File;
      await putRecord(STORE_NOTES,{id:"other",title:"Other"});
      await restoreStudyVaultBackup(file);
      expect(await readRecords(STORE_NOTES)).toHaveLength(1);
      expect(await (await readRecords(STORE_FILES))[0].blob).toBeInstanceOf(Blob);
      expect(await ((await readRecords(STORE_FILES))[0].blob as Blob).text()).toBe("hello");
      const corrupted=Object.assign(new Blob([original.slice(0,-1),new Uint8Array([0])]),{name:"corrupted.svbackup"}) as File;
      await putRecord(STORE_NOTES,{id:"keep",title:"Keep"});
      await expect(restoreStudyVaultBackup(corrupted)).rejects.toThrow("integrity check failed");
      expect(await readRecords(STORE_NOTES)).toHaveLength(2);
    } finally {
      if(prior)Object.defineProperty(globalThis.crypto,"subtle",prior);else Reflect.deleteProperty(globalThis.crypto,"subtle");
    }
  });
  it("rejects malformed attachment encodings without replacing existing records", async () => {
    const backup = makeBackup();
    const stores = backup.stores as { files: { id: string; name: string; blob: unknown }[] };
    stores.files[0].blob = {
      __studyVaultBlob: true,
      type: "text/plain",
      dataUrl: "not-a-data-url",
    };

    await expect(restoreStudyVaultBackup(fileWithText(JSON.stringify(backup)))).rejects.toThrow(
      "This backup contains a malformed attachment.",
    );
    expect(await readRecords(STORE_NOTES)).toEqual([
      { id: "existing-note", title: "Keep me if invalid" },
    ]);
  });

  it("rejects non-string local settings before replacing records", async () => {
    await expect(restoreStudyVaultBackup(fileWithText(JSON.stringify(
      makeBackup({ localState: { "studyvault-theme": 42 } }),
    )))).rejects.toThrow("Backup contains invalid local study settings.");

    expect(await readRecords(STORE_NOTES)).toEqual([
      { id: "existing-note", title: "Keep me if invalid" },
    ]);
  });
});
