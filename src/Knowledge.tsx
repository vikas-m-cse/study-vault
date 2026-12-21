import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, BookOpen, Network, Search, ShieldCheck, RefreshCw } from "lucide-react";
import type { Note } from "./types/note";
import type { Subject } from "./Subjects";
import { getAllNotes } from "./services/noteStorage";
import { buildReviewConcepts } from "./services/reviewSession";
import { confirmRecovery, recoveryItems, type RecoveryItem } from "./services/conceptRecovery";
import { buildKnowledgeDocuments, buildKnowledgeGraph, searchKnowledge, suggestNoteLinks, type KnowledgeGraph } from "./services/knowledgeGraph";
import "./knowledge.css";

type Props={subjects:Subject[];focusNoteId:string|null;onOpenNote:(id:string)=>void;onOpenReview:(id:string)=>void};
type Tab="Map"|"Search"|"History recovery";
function Neighborhood({graph,note,onSelect,onOpenNote,onOpenReview}:{graph:KnowledgeGraph;note:Note;onSelect:(id:string)=>void;onOpenNote:(id:string)=>void;onOpenReview:(id:string)=>void}){
    const incoming=graph.incoming.get(note.id)??[],outgoing=graph.outgoing.get(note.id)??[],unavailable=graph.unavailable.get(note.id)??[];
    const suggestions=suggestNoteLinks(graph,note.id);
    function neighbors(ids:string[],direction:"incoming"|"outgoing"){
        return <div className={"kn-branch "+direction}><h3>{direction==="incoming"?"Backlinks":"Linked notes"} <span>{ids.length}</span></h3>{ids.length?ids.map(id=><button type="button" key={id} className="kn-node" aria-label={graph.byId.get(id)?.title+" "+(direction==="incoming"?"Links to selected note":"Linked from selected note")} onClick={()=>onSelect(id)}>{graph.byId.get(id)?.title}<span>{direction==="incoming"?"Links to selected note":"Linked from selected note"} <ArrowRight size={13}/></span></button>):<p className="kn-empty-small">No {direction==="incoming"?"incoming":"outgoing"} links</p>}</div>;
    }
    return <div className="kn-map-content">
        <div className="kn-map" aria-label="Directed relationship map">
            {neighbors(incoming,"incoming")}
            <div className="kn-focus"><span className="kn-muted">Selected note</span><BookOpen size={25}/><h2>{note.title}</h2><div className="kn-branches-stat">{incoming.length} incoming · {outgoing.length} outgoing</div><div className="kn-actions"><button type="button" className="kn-primary" onClick={()=>onOpenNote(note.id)}>Open note <ArrowUpRight size={15}/></button><button type="button" className="kn-button" onClick={()=>onOpenReview(note.id)}>Review</button></div></div>
            {neighbors(outgoing,"outgoing")}
        </div>
        {unavailable.length>0&&<p className="kn-alert">{unavailable.length} saved link{unavailable.length===1?" points":"s point"} to unavailable or archived notes. Open the source note to inspect or unlink them.</p>}
        <div className="kn-inspector"><div><h3>Source preview</h3><p>{note.plainText.trim().slice(0,500)||"This note has no text."}{note.plainText.length>500?"…":""}</p>{note.tags.length>0&&<div className="kn-tags">{note.tags.map((tag,i)=><span key={i}>#{tag}</span>)}</div>}</div><div><h3>Related by tags</h3><p className="kn-muted">Suggestions only, not saved links.</p>{suggestions.length?suggestions.map(s=><button key={s.note.id} type="button" className="kn-related" onClick={()=>onSelect(s.note.id)}><b>{s.note.title}</b><span>{s.sharedTags.join(", ")} <ArrowRight size={13}/></span></button>):<p className="kn-muted">Add shared tags to discover related notes.</p>}</div></div>
    </div>;
}
function Recovery({notes,onOpenNote,onRecovered}:{notes:Note[];onOpenNote:(id:string)=>void;onRecovered:()=>void}){
    const concepts=useMemo(()=>notes.filter(n=>n.status==="active").flatMap(n=>buildReviewConcepts(n)),[notes]);
    const [version,setVersion]=useState(0);
    const [message,setMessage]=useState("");
    const {items,error}=useMemo(()=>{void version;try{return {items:recoveryItems(concepts),error:""};}catch(e){return {items:[] as RecoveryItem[],error:e instanceof Error?e.message:"History could not be read."};}},[concepts,version]);
    function recover(item:RecoveryItem){
        if(!item.candidate)return;
        if(!window.confirm("Attach this earlier review history to the matching current answer? Confirm only if all earlier attempts belong to this content. Original records will be retained."))return;
        try{confirmRecovery(concepts,item.legacyId,item.candidate.id);setVersion(v=>v+1);onRecovered();setMessage("History recovered for "+item.candidate.title+".");}catch(e){setMessage(e instanceof Error?e.message:"Recovery could not be saved.");}
    }
    return <section className="kn-panel kn-recovery"><div className="kn-section-head"><div><h2>Review history recovery</h2><p>Before this update, review IDs used section positions. That can make a moved or edited section inherit a different score. New IDs identify exact content revisions.</p></div><button type="button" className="kn-button" onClick={()=>setVersion(v=>v+1)}><RefreshCw size={15}/> Refresh</button></div>
        <div className="kn-notice"><ShieldCheck size={21}/><div><strong>Your earlier history is preserved.</strong><p>Only a unique matching saved answer is eligible. Confirm that the earlier attempts actually relate to this content. Unmatched history remains historical, not current mastery.</p></div></div>
        {error&&<p role="alert" className="kn-alert">{error}</p>}{message&&<p role="status" className="kn-notice">{message}</p>}
        {!items.length&&!error&&<p className="kn-empty-small">No unresolved positional history.</p>}
        {items.map(item=><article className="kn-recovery-card" key={item.legacyId}><div><h3>{item.snapshot?.title??item.legacyId}</h3><p className="kn-muted">{item.snapshot?.noteTitle??"Unavailable source"} · {item.attempts} recorded attempt{item.attempts===1?"":"s"}</p><p>{item.reason}</p></div>{item.snapshot&&<details><summary>Inspect saved answer</summary><p>{item.snapshot.answer}</p></details>}{item.candidate&&<div className="kn-recovery-match"><strong>Matching current concept: {item.candidate.title}</strong><p>{item.candidate.answer}</p><div className="kn-actions"><button className="kn-primary" type="button" onClick={()=>recover(item)}>Confirm recovery</button><button className="kn-button" type="button" onClick={()=>onOpenNote(item.candidate!.noteId)}>Open source</button></div></div>}</article>)}
    </section>;
}

export default function Knowledge({subjects,focusNoteId,onOpenNote,onOpenReview}:Props){
    const [notes,setNotes]=useState<Note[]>([]);
    const [loading,setLoading]=useState(true);
    const [error,setError]=useState("");
    const [refresh,setRefresh]=useState(0);
    const [historyVersion,setHistoryVersion]=useState(0);
    const [tab,setTab]=useState<Tab>("Map");
    const [selectedId,setSelectedId]=useState<string|null>(focusNoteId);
    const [subject,setSubject]=useState("");
    const [query,setQuery]=useState("");
    const [mapQuery,setMapQuery]=useState("");
    useEffect(()=>{
        let live=true;
        void getAllNotes().then(value=>{if(live){setNotes(value);setError("");}}).catch(()=>{if(live)setError("Knowledge could not load. Your saved notes have not been changed.");}).finally(()=>{if(live)setLoading(false);});
        return ()=>{live=false;};
    },[refresh]);
    const graph=useMemo(()=>buildKnowledgeGraph(notes),[notes]);
    const documents=useMemo(()=>buildKnowledgeDocuments(graph.notes),[graph.notes]);
    const scopedNotes=graph.notes.filter(n=>!subject||String(n.subjectId)===subject);
    const filtered=scopedNotes.filter(n=>!mapQuery.trim()||[n.title,...n.tags].join(" ").toLowerCase().includes(mapQuery.trim().toLowerCase()));
    const focused=graph.byId.get(selectedId??"")??scopedNotes[0]??null;
    const hits=useMemo(()=>searchKnowledge(documents.filter(d=>!subject||String(d.note.subjectId)===subject),query),[documents,subject,query]);
    const recoveryCount=useMemo(()=>{void refresh;void historyVersion;try{return recoveryItems(documents.flatMap(d=>d.concept?[d.concept]:[])).length;}catch{return null;}},[documents,refresh,historyVersion]);
    function focus(id:string){setSelectedId(id);setTab("Map");}
    return <section className="kn-page">
        <header className="kn-heading"><div><div className="kn-kicker"><Network size={18}/> Knowledge workspace</div><h1>Connect your knowledge.</h1><p>Explore your notes, see genuine relationships, and retrieve exact passages from your own sources.</p></div><button className="kn-button" type="button" onClick={()=>{setLoading(true);setRefresh(v=>v+1);}}><RefreshCw size={15}/> Refresh notes</button></header>
        {error&&<p className="kn-alert" role="alert">{error}</p>}{loading&&<p role="status" className="kn-muted">Loading saved notes…</p>}
        <div className="kn-stats"><div><span>Active notes</span><strong>{graph.notes.length}</strong></div><div><span>Saved connections</span><strong>{graph.edges.length}</strong></div><div><span>Unconnected notes</span><strong>{graph.isolated}</strong></div><div><span>Current review concepts</span><strong>{documents.filter(d=>d.concept).length}</strong></div></div>
        <div className="kn-toolbar"><nav aria-label="Knowledge sections" className="kn-tabs">{(["Map","Search","History recovery"] as Tab[]).map(t=><button type="button" key={t} aria-pressed={tab===t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}{t==="History recovery"&&recoveryCount!==null&&recoveryCount>0?" ("+recoveryCount+")":""}</button>)}</nav>{tab!=="History recovery"&&<label className="kn-label">Subject<select value={subject} onChange={e=>{setSubject(e.target.value);setSelectedId(null);}}><option value="">All subjects</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}</div>
        {tab==="Map"&&<div className="kn-layout"><aside className="kn-panel kn-library"><h2>Notes</h2><label className="kn-search"><Search size={16}/><input aria-label="Find note in map" placeholder="Find a note…" value={mapQuery} onChange={e=>setMapQuery(e.target.value)}/></label><div className="kn-library-list">{filtered.length?filtered.map(n=><button type="button" key={n.id} aria-pressed={focused?.id===n.id} className={focused?.id===n.id?"active":""} onClick={()=>focus(n.id)}><span>{n.title}</span><small>{(graph.incoming.get(n.id)?.length??0)+(graph.outgoing.get(n.id)?.length??0)} links</small></button>):<p className="kn-muted">No matching notes.</p>}</div></aside><section className="kn-panel kn-map-panel">{focused?<Neighborhood graph={graph} note={focused} onSelect={focus} onOpenNote={onOpenNote} onOpenReview={onOpenReview}/>:<div className="kn-empty"><Network size={30}/><h2>No notes in scope</h2><p>Create a note, then add links from Note details → Connections.</p></div>}</section></div>}
        {tab==="Search"&&<section className="kn-panel"><div className="kn-section-head"><div><h2>Search your knowledge</h2><p>Search note titles, tags, headings and actual note passages. Results are keyword-ranked on this device, not generated answers.</p></div></div><label className="kn-search"><Search size={18}/><input aria-label="Search note passages" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search a concept or several keywords…"/></label>{query.trim()&&<p className="kn-muted">{hits.length} matching passage{hits.length===1?"":"s"}</p>}{query.trim()&&!hits.length&&<p className="kn-empty-small">No matching passages. Try a different word or subject.</p>}{hits.map(hit=><article key={hit.document.concept?.id??hit.document.note.id} className="kn-hit"><div><span className="kn-muted">{hit.document.note.title}{hit.document.heading?" / "+hit.document.heading:""}</span><h3>{hit.document.concept?.title??hit.document.note.title}</h3><p>{hit.excerpt||"No body text; title or tag matched."}</p><span className="kn-muted">Matched: {hit.terms.join(", ")}</span></div><div className="kn-actions"><button className="kn-primary" type="button" onClick={()=>onOpenNote(hit.document.note.id)}>Open source <ArrowUpRight size={14}/></button><button className="kn-button" type="button" onClick={()=>focus(hit.document.note.id)}>Show in map</button></div></article>)}</section>}
        {tab==="History recovery"&&!loading&&<Recovery notes={notes} onOpenNote={onOpenNote} onRecovered={()=>setHistoryVersion(v=>v+1)}/>}
    </section>;
}
