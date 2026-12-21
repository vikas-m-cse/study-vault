import { pullWorkspaceCollection,pullWorkspaceRecord,pushWorkspaceRecord,type WorkspaceRecord } from "./cloudSync";
import { newMutation } from "./cloudRevision";
import { assertWorkspaceLease } from "./workspaceLease";
import { getWorkspaceAccountId,workspaceStorage } from "./workspaceScope";
import { openStudyVaultDB, STORE_SYNC_RECOVERY } from "./database";
import { CHECKPOINT_DOMAINS,CHECKPOINT_KEYS,assertCheckpoint,makeCheckpoint,sameCheckpoint,type CheckpointDomain,type StudyCheckpoint } from "./studyCheckpointCore";

export type CheckpointReview={accountId:string;domain:CheckpointDomain;localRaw:string|null;local:StudyCheckpoint|null;remote:WorkspaceRecord<StudyCheckpoint>|null;issue?:string};
const requireLease=()=>{const account=getWorkspaceAccountId();if(!account)throw new Error("Sign in before reviewing study checkpoints.");assertWorkspaceLease(account);return account;};
function validateRemote(row:WorkspaceRecord,domain:CheckpointDomain):WorkspaceRecord<StudyCheckpoint>{
    if(row.collection!=="study_state"||row.record_id!==domain||row.deleted_at!==null||!Number.isSafeInteger(row.revision)||row.revision<1)throw new Error("Invalid remote study checkpoint.");
    const data=row.data;assertCheckpoint(data,domain);return {...row,data};
}
function assertInactiveFocus(domain:CheckpointDomain){
    if(domain!=="focus_history")return;
    const raw=workspaceStorage.getItem("studyvault-focus-cockpit-v1");if(raw===null)return;
    const value:unknown=JSON.parse(raw);
    if(!value||typeof value!=="object"||!("state" in value)||value.state==="running"||value.state==="paused")throw new Error("Finish or reset the active focus session before transferring focus history.");
}
export async function reviewStudyCheckpoints():Promise<CheckpointReview[]>{
    const accountId=requireLease();
    const rows=await pullWorkspaceCollection("study_state");
    assertWorkspaceLease(accountId);
    if(rows.some(row=>!CHECKPOINT_DOMAINS.includes(row.record_id as CheckpointDomain))||new Set(rows.map(row=>row.record_id)).size!==rows.length)throw new Error("Unrecognized study checkpoint domains. No data was changed.");
    return CHECKPOINT_DOMAINS.map(domain=>{
        const localRaw=workspaceStorage.getItem(CHECKPOINT_KEYS[domain]);
        let local:StudyCheckpoint|null=null,remote:CheckpointReview["remote"]=null;
        try{assertInactiveFocus(domain);local=localRaw===null?null:makeCheckpoint(domain,localRaw);const row=rows.find(row=>row.record_id===domain);remote=row?validateRemote(row,domain):null;return {accountId,domain,localRaw,local,remote};}
        catch(e){return {accountId,domain,localRaw,local,remote,issue:e instanceof Error?e.message:"Checkpoint could not be verified."};}
    });
}
function verifyLocal(review:CheckpointReview){
    assertWorkspaceLease(review.accountId);
    if(review.issue||workspaceStorage.getItem(CHECKPOINT_KEYS[review.domain])!==review.localRaw)throw new Error("Local study data changed or is invalid. Refresh the review.");
    assertInactiveFocus(review.domain);
    if(review.localRaw!==null){const actual=makeCheckpoint(review.domain,review.localRaw);if(!sameCheckpoint(actual,review.local))throw new Error("Local checkpoint differs from preview.");}
}
async function verifyRemote(review:CheckpointReview){
    const row=await pullWorkspaceRecord("study_state",review.domain);
    const remote=row?validateRemote(row,review.domain):null;
    if(!sameCheckpoint(remote,review.remote))throw new Error("Another device changed this checkpoint. Refresh and compare the latest version.");
    return remote;
}
/** Explicit publish against the exact reviewed remote revision; server CAS detects concurrent edits. */
export async function publishStudyCheckpoint(review:CheckpointReview):Promise<void>{
    verifyLocal(review);if(!review.local)throw new Error("No saved local study data to publish.");
    const remote=await verifyRemote(review);verifyLocal(review);
    await pushWorkspaceRecord("study_state",review.domain,review.local,newMutation(remote?.revision??0));
}
async function archive(review:CheckpointReview):Promise<void>{
    if(review.localRaw===null)return;
    const db=await openStudyVaultDB();
    const tx=db.transaction(STORE_SYNC_RECOVERY,"readwrite");
    const done=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??new Error("Recovery copy failed."));tx.onerror=()=>reject(tx.error??new Error("Recovery copy failed."));});
    tx.objectStore(STORE_SYNC_RECOVERY).add({id:crypto.randomUUID(),collection:"study_state",recordId:review.domain,savedAt:new Date().toISOString(),data:review.local,file:null});
    await done;
}
/** Verify remote and local again after recovery archive, then replace exactly one scoped storage key. */
export async function receiveStudyCheckpoint(review:CheckpointReview):Promise<void>{
    verifyLocal(review);const remote=await verifyRemote(review);
    if(!remote)throw new Error("No remote study checkpoint to receive.");
    verifyLocal(review);await archive(review);
    await verifyRemote(review);verifyLocal(review);
    workspaceStorage.setItem(CHECKPOINT_KEYS[review.domain],JSON.stringify(remote.data.value));
}
