import { useState } from "react";
import { ArrowUpRight, Link2, Unlink } from "lucide-react";
import type { Note } from "../types/note";
import { nextNoteLinks } from "../services/knowledgeGraph";
import "../knowledge.css";
export default function NoteConnections({note,notes,onUpdate,onOpen,onOpenKnowledge}:{note:Note;notes:Note[];onUpdate:(ids:string[])=>void;onOpen:(id:string)=>void;onOpenKnowledge?:()=>void}){
    const [target,setTarget]=useState("");
    const available=notes.filter(n=>n.status==="active"&&n.id!==note.id&&!note.linkedNoteIds.includes(n.id)).sort((a,b)=>a.title.localeCompare(b.title));
    const outgoing=[...new Set(note.linkedNoteIds)].filter(id=>id!==note.id);
    const incoming=notes.filter(n=>n.status==="active"&&n.id!==note.id&&n.linkedNoteIds.includes(note.id));
    const canEdit=note.status==="active";
    const selected=available.some(n=>n.id===target)?target:"";
    return <section className="kn-connections" aria-label="Note connections">
        <div className="kn-row"><h3><Link2 size={16}/> Connections</h3>{onOpenKnowledge&&<button type="button" className="kn-link" onClick={onOpenKnowledge}>Open knowledge map <ArrowUpRight size={13}/></button>}</div>
        <p className="kn-muted">Links are directional. Backlinks update automatically when another note links here.</p>
        {canEdit&&<div className="kn-row"><label className="kn-label">Link to another note<select value={selected} onChange={e=>setTarget(e.target.value)}><option value="">Choose a note</option>{available.map(n=><option key={n.id} value={n.id}>{n.title}</option>)}</select></label><button className="kn-button" type="button" disabled={!selected} onClick={()=>{onUpdate(nextNoteLinks(note,selected,notes,"link"));setTarget("");}}>Add link</button></div>}
        <div className="kn-link-lists"><div><h4>Outgoing links ({outgoing.length})</h4>{!outgoing.length&&<p className="kn-muted">No links yet</p>}{outgoing.map(id=>{const linked=notes.find(n=>n.id===id&&n.status==="active");return <div key={id} className="kn-row kn-connection-item">{linked?<button type="button" className="kn-link" onClick={()=>onOpen(id)}>{linked.title} <ArrowUpRight size={12}/></button>:<span className="kn-muted">Unavailable note</span>}{canEdit&&<button type="button" className="kn-icon" aria-label={"Remove link to "+(linked?.title??id)} onClick={()=>onUpdate(nextNoteLinks(note,id,notes,"unlink"))}><Unlink size={14}/></button>}</div>;})}</div>
        <div><h4>Backlinks ({incoming.length})</h4>{!incoming.length&&<p className="kn-muted">No incoming links yet</p>}{incoming.map(n=><button key={n.id} type="button" className="kn-link kn-connection-item" onClick={()=>onOpen(n.id)}>{n.title} <ArrowUpRight size={12}/></button>)}</div></div>
    </section>;
}
