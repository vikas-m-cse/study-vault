import { hasUnfinishedLocalDrafts } from "./localDraftGuard";
import { hasWorkspaceLease } from "./workspaceLease";
import { downloadAttachment } from "./resourceSafety";
import { isValidTipTapDocument } from "./noteSerialization";
import { isPortableWorkspaceKey, RETRY_QUEUE_KEY, REVISION_KEY, sanitizeResourceForWorkspace, workspaceStorage } from "./workspaceScope";
import {
  openStudyVaultDB,
  STORE_FILES,
  STORE_FOLDERS,
  STORE_NOTES,
  STORE_RESOURCES,
  STORE_SUBJECTS,
  STORE_PDF_INDEX,
  STORE_BACKUP_JOURNAL,
} from "./database";

const STORE_NAMES = [STORE_SUBJECTS, STORE_RESOURCES, STORE_FILES, STORE_NOTES, STORE_FOLDERS] as const;
const BACKUP_FORMAT = "studyvault-backup";
const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES=512*1024*1024;
const JOURNAL_ID="pending";
type Journal={id:typeof JOURNAL_ID;phase:"prepared"|"committed";before:Record<string,string>;after:Record<string,string>;revision:string|null};

type EncodedBlob = { __studyVaultBlob: true; type: string; dataUrl: string };
type Backup = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  stores: Record<string, unknown[]>;
  localState: Record<string, string>;
};

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionResult(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Backup transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Backup transaction was aborted."));
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not encode an attachment."));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read an attachment."));
    reader.readAsDataURL(blob);
  });
}

async function encodeRecord(value: unknown): Promise<unknown> {
  if (!value || typeof value !== "object" || !("blob" in value)) return value;
  const record = value as Record<string, unknown>;
  if (!(record.blob instanceof Blob)) return value;
  return {
    ...record,
    blob: {
      __studyVaultBlob: true,
      type: record.blob.type,
      dataUrl: await blobToDataUrl(record.blob),
    } satisfies EncodedBlob,
  };
}

function decodeBlob(value: unknown): unknown {
  if (!value || typeof value !== "object" || !("__studyVaultBlob" in value)) return value;
  const encoded = value as EncodedBlob;
  if (encoded.__studyVaultBlob !== true || typeof encoded.dataUrl !== "string" || typeof encoded.type !== "string") {
    throw new Error("This backup contains an invalid attachment.");
  }
  const comma = encoded.dataUrl.indexOf(",");
  if (comma < 0 || !/^data:[^,]*;base64,/i.test(encoded.dataUrl)) {
    throw new Error("This backup contains a malformed attachment.");
  }
  let binary: string;
  try {
    binary = atob(encoded.dataUrl.slice(comma + 1));
  } catch {
    throw new Error("This backup contains an invalid attachment encoding.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: encoded.type });
}

function validateBackup(value: unknown): asserts value is Backup {
  if (!value || typeof value !== "object") throw new Error("The selected file is not a StudyVault backup.");
  const backup = value as Partial<Backup>;
  if (backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION || !backup.stores || typeof backup.stores !== "object" || Array.isArray(backup.stores)) {
    throw new Error("Unsupported or invalid StudyVault backup format.");
  }
  for (const name of STORE_NAMES) {
    if (!Array.isArray(backup.stores[name])) throw new Error(`Backup is missing the "${name}" data store.`);
  }
  if (!backup.localState || typeof backup.localState !== "object" || Array.isArray(backup.localState)) {
    throw new Error("Backup is missing local study settings.");
  }
  if (Object.keys(backup.localState).length>256||Object.values(backup.localState).some((entry) => typeof entry !== "string")) {
    throw new Error("Backup contains invalid local study settings.");
  }
}

export async function downloadStudyVaultBackup(): Promise<void> {
  const db = await openStudyVaultDB();
  const tx = db.transaction([...STORE_NAMES], "readonly");
  const completed = transactionResult(tx);
  const storeEntries = await Promise.all(STORE_NAMES.map(async (name) => {
    const records = await requestResult<unknown[]>(tx.objectStore(name).getAll());
    return [name, await Promise.all(records.map(encodeRecord))] as const;
  }));
  await completed;

  const localState: Record<string, string> = {};
  for (const key of workspaceStorage.keys().filter(isPortableWorkspaceKey)) {
    const value = workspaceStorage.getItem(key);
    if (value !== null) localState[key] = value;
  }

  const backup: Backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    stores: Object.fromEntries(storeEntries),
    localState,
  };
  const blob=new Blob([JSON.stringify(backup)],{type:"application/json"});
  if(blob.size>MAX_BACKUP_BYTES)throw new Error("This single-file backup exceeds 512 MB. Keep your existing workspace and export a smaller library.");
  downloadAttachment(blob,`studyvault-backup-${new Date().toISOString().slice(0,10)}.json`);
}

function currentSettings():Record<string,string>{
    return Object.fromEntries(workspaceStorage.keys().filter(isPortableWorkspaceKey).flatMap(key=>{const value=workspaceStorage.getItem(key);return value===null?[]:[[key,value]];}));
}
function applySettings(state:Record<string,string>,revision:string|null){
    for(const key of workspaceStorage.keys().filter(isPortableWorkspaceKey))workspaceStorage.removeItem(key);
    for(const [key,value] of Object.entries(state))if(isPortableWorkspaceKey(key))workspaceStorage.setItem(key,value);
    if(revision===null)workspaceStorage.removeItem(REVISION_KEY);else workspaceStorage.setItem(REVISION_KEY,revision);
}
function assertRestoreSafe(){
    if(import.meta.env.MODE!=="test"&&!hasWorkspaceLease())throw new Error("Restore needs exclusive workspace access. Close other tabs or use a browser that supports workspace locking.");
    if(hasUnfinishedLocalDrafts())throw new Error("Finish saving your open edits before restoring a backup.");
    const pending=workspaceStorage.getItem(RETRY_QUEUE_KEY);
    if(pending&&pending!=="[]")throw new Error("There are pending cloud changes. Reconnect and let synchronization finish before replacing your local workspace.");
    const focus=workspaceStorage.getItem("studyvault-focus-cockpit-v1");
    if(focus){let state:unknown;try{state=JSON.parse(focus);}catch{throw new Error("The current focus session could not be verified. Reset it before restoring.");}if(state&&typeof state==="object"&&"state" in state&&["running","paused"].includes(String(state.state)))throw new Error("Finish or reset your active focus session before restoring.");}
}
async function clearJournal(db:IDBDatabase){
    const tx=db.transaction(STORE_BACKUP_JOURNAL,"readwrite"),done=transactionResult(tx);
    tx.objectStore(STORE_BACKUP_JOURNAL).delete(JOURNAL_ID);await done;
}
/** A prepared journal selects old settings; a committed journal selects new settings.
 * Run before mounting any workspace UI after an interruption. */
export async function recoverInterruptedBackupRestore():Promise<void>{
    const db=await openStudyVaultDB(),tx=db.transaction(STORE_BACKUP_JOURNAL,"readonly"),done=transactionResult(tx);
    const journal=await requestResult<Journal|undefined>(tx.objectStore(STORE_BACKUP_JOURNAL).get(JOURNAL_ID));await done;
    if(!journal)return;
    if(import.meta.env.MODE!=="test"&&!hasWorkspaceLease())throw new Error("Close other StudyVault tabs before completing backup recovery.");
    if(journal.phase!=="prepared"&&journal.phase!=="committed")throw new Error("Backup recovery state could not be verified.");
    try{applySettings(journal.phase==="committed"?journal.after:journal.before,journal.phase==="committed"?null:journal.revision);}
    catch{throw new Error("Backup recovery needs additional browser storage. Free space without clearing StudyVault data, then retry.");}
    await clearJournal(db);
}
function validateAndDecode(parsed:Backup):Map<string,unknown[]>{
    const decoded=new Map<string,unknown[]>();
    for(const name of STORE_NAMES){
        const ids=new Set<string|number>();
        decoded.set(name,parsed.stores[name].map(raw=>{
            if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new Error("Backup contains invalid data in "+name+".");
            const value=raw as Record<string,unknown>,id=value.id;
            if(name===STORE_SUBJECTS?typeof id!=="number"||!Number.isSafeInteger(id):typeof id!=="string"||!id.trim()||id.length>512)throw new Error("Backup contains an invalid record ID in "+name+".");
            if(ids.has(id as string|number))throw new Error("Backup contains duplicate record IDs in "+name+".");ids.add(id as string|number);
            if(name===STORE_SUBJECTS&&(!["name","description","color"].every(k=>typeof value[k]==="string")))throw new Error("Backup contains an invalid subject.");
            if(name===STORE_FOLDERS&&(typeof value.name!=="string"||!value.name.trim()))throw new Error("Backup contains an invalid folder.");
            if(name===STORE_RESOURCES&&(!["title","description","type","createdAt"].every(k=>typeof value[k]==="string")||!Number.isSafeInteger(value.subjectId)))throw new Error("Backup contains invalid resource metadata.");
            if(name===STORE_NOTES&&(typeof value.title!=="string"||("content" in value&&!isValidTipTapDocument(value.content)&&typeof value.plainText!=="string")))throw new Error("Backup contains an invalid note without recoverable text.");
            if(name===STORE_FILES){
                if(typeof value.name!=="string"||typeof value.mimeType!=="string")throw new Error("Backup contains invalid attachment metadata.");
                const blob=decodeBlob(value.blob);
                if(!(blob instanceof Blob))throw new Error("Backup contains invalid attachment bytes.");
                return {...value,blob};
            }
            return name===STORE_RESOURCES?sanitizeResourceForWorkspace(value):value;
        }));
    }
    const resourceIds=new Set((decoded.get(STORE_RESOURCES) as Array<{id:string}>).map(value=>value.id));
    if((decoded.get(STORE_FILES) as Array<{id:string}>).some(file=>!resourceIds.has(file.id)))throw new Error("Backup contains an attachment without its resource.");
    const fileIds=new Set((decoded.get(STORE_FILES) as Array<{id:string}>).map(file=>file.id));
    decoded.set(STORE_RESOURCES,(decoded.get(STORE_RESOURCES) as Array<Record<string,unknown>>).map(resource=>({...resource,hasFile:fileIds.has(String(resource.id))})));
    return decoded;
}

export async function restoreStudyVaultBackup(file:File):Promise<void>{
    if(file.size>MAX_BACKUP_BYTES)throw new Error("This backup exceeds the 512 MB single-file import limit.");
    assertRestoreSafe();
    const parsed:unknown=JSON.parse(await file.text());validateBackup(parsed);
    const decoded=validateAndDecode(parsed);
    assertRestoreSafe();
    await recoverInterruptedBackupRestore();
    const db=await openStudyVaultDB();
    const next=Object.fromEntries(Object.entries(parsed.localState).filter(([key])=>isPortableWorkspaceKey(key)&&key!=="studyvault-focus-cockpit-v1"));
    const journal:Journal={id:JOURNAL_ID,phase:"prepared",before:currentSettings(),after:next,revision:workspaceStorage.getItem(REVISION_KEY)};
    // Write recovery intent first, before touching any user material.
    const prepare=db.transaction(STORE_BACKUP_JOURNAL,"readwrite"),prepared=transactionResult(prepare);
    prepare.objectStore(STORE_BACKUP_JOURNAL).add(journal);await prepared;
    try{
        assertRestoreSafe();
        const tx=db.transaction([...STORE_NAMES,STORE_PDF_INDEX,STORE_BACKUP_JOURNAL],"readwrite"),done=transactionResult(tx);
        try{
            for(const name of STORE_NAMES){const store=tx.objectStore(name);store.clear();for(const record of decoded.get(name)??[])store.add(record);}
            // Indexes are derived; never retain a prior file's text after replacing its library.
            tx.objectStore(STORE_PDF_INDEX).clear();
            tx.objectStore(STORE_BACKUP_JOURNAL).put({...journal,phase:"committed"} satisfies Journal);
            // Storage errors abort the entire IndexedDB replacement. The prepared journal
            // survives even if the page closes between this step and transaction completion.
            applySettings(next,null);
            await done;
        }catch(error){try{tx.abort();}catch{/* Already completed. */}await done.catch(()=>undefined);throw error;}
    }catch(error){
        await recoverInterruptedBackupRestore();
        throw new Error("Restore failed; the original local workspace and settings were retained.",{cause:error});
    }
    // If cleanup fails, opening the workspace replays the committed journal.
    await clearJournal(db).catch(()=>undefined);
}
