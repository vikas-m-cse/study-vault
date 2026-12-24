import { useState } from "react";
import { CHECKPOINT_LABELS,describeCheckpoint,sameCheckpoint } from "../services/studyCheckpointCore";
import { publishStudyCheckpoint,receiveStudyCheckpoint,reviewStudyCheckpoints,type CheckpointReview } from "../services/studyCheckpoints";
function exportCheckpoint(value:unknown,name:string){
    const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="studyvault-"+name+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function StudyCheckpoints({onBusy,disabled,onRecovery}:{onBusy:(busy:boolean)=>void;disabled:boolean;onRecovery:()=>Promise<void>}){
    const [rows,setRows]=useState<CheckpointReview[]|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[failed,setFailed]=useState(false);
    async function run(action:()=>Promise<void>){setBusy(true);onBusy(true);setFailed(false);setMessage("");try{await action();}catch(e){setFailed(true);setMessage(e instanceof Error?e.message:"Checkpoint could not be synchronized.");setRows(null);}finally{setBusy(false);onBusy(false);}}
    function refresh(){return run(async()=>{setRows(await reviewStudyCheckpoints());});}
    function change(row:CheckpointReview,direction:"publish"|"receive"){
        const warning=direction==="publish"?"Publish this exact local version to your account? It replaces the reviewed cloud checkpoint. Export the older cloud version first if needed.":"Receive this exact cloud version on this device? Existing local data is first retained in Recovery copies.";
        if(!window.confirm(warning))return;
        void run(async()=>{if(direction==="publish")await publishStudyCheckpoint(row);else{await receiveStudyCheckpoint(row);await onRecovery();}setRows(await reviewStudyCheckpoints());setMessage(direction==="publish"?"Study checkpoint published. Review it on another device.":"Study checkpoint received. Return to the workspace to load it.");});
    }
    return <section className="sv-sync-checkpoints"><div className="sv-sync-toolbar"><h2>Study-state checkpoints</h2><button type="button" className="sv-sync-secondary" disabled={busy||disabled} onClick={()=>void refresh()}>{rows?"Refresh checkpoints":"Check study-state versions"}</button></div><p>Move exam, planner, completed focus history and annotations between devices after comparing versions. Checkpoints are explicit, whole-domain replacements, not automatic merges. Review linked subjects, notes and PDFs first. Recall schedules and mastery history remain local; use a full backup for those.</p>
        {busy&&<p role="status">Checking or transferring study-state versions…</p>}{message&&<p role={failed?"alert":"status"} className={failed?"sv-sync-error":"sv-sync-message"}>{message}</p>}
        {rows&&<div className="sv-sync-list">{rows.map(row=>{
            const equal=!!row.local&&!!row.remote&&sameCheckpoint(row.local,row.remote.data);
            return <article className="sv-sync-item" key={row.domain}><div className="sv-sync-item-header"><div><h3>{CHECKPOINT_LABELS[row.domain]}</h3><small>{equal?"Identical contents":row.remote?"Compare cloud revision "+row.remote.revision:"No cloud checkpoint yet"}</small></div></div>
            {row.issue?<p role="alert" className="sv-sync-error">{row.issue}</p>:<><div className="sv-sync-compare"><section><h4>On this device</h4><p>{describeCheckpoint(row.local)}</p></section><section><h4>Cloud {row.remote&&"· "+new Date(row.remote.updated_at).toLocaleString()}</h4><p>{describeCheckpoint(row.remote?.data??null)}</p></section></div>
            <details><summary>Compare full checkpoint data</summary><div className="sv-sync-compare"><section><pre>{JSON.stringify(row.local?.value??null,null,2)}</pre></section><section><pre>{JSON.stringify(row.remote?.data.value??null,null,2)}</pre></section></div></details>
            <div className="sv-sync-actions">{row.local&&<button className="sv-sync-secondary" type="button" onClick={()=>exportCheckpoint(row.local,row.domain+"-local")}>Export local</button>}{row.remote&&<button className="sv-sync-secondary" type="button" onClick={()=>exportCheckpoint(row.remote?.data,row.domain+"-cloud")}>Export cloud</button>}{!equal&&row.local&&<button className="sv-sync-primary" type="button" disabled={busy||disabled} onClick={()=>change(row,"publish")}>Publish local checkpoint</button>}{!equal&&row.remote&&<button className="sv-sync-primary" type="button" disabled={busy||disabled} onClick={()=>change(row,"receive")}>Receive cloud checkpoint</button>}</div></>}
            </article>;
        })}</div>}
    </section>;
}
