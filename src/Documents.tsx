import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, FileText, Search } from "lucide-react";
import type { Resource } from "./types/resource";
import type { Subject } from "./Subjects";
import type { PdfFocus, PdfIndex } from "./types/document";
import { isPdfResource, makeSource, makeTextAnchor, searchPdfIndex, type PageHit } from "./services/documentCore";
import { verifyPdfIndexes } from "./services/documentStorage";
import PdfReader from "./components/PdfReader";
import "./document.css";

type Props={resources:Resource[];subjects:Subject[];focus:PdfFocus|null;onOpenNote:(id:string)=>void;onOpenExam:()=>void;onOpenResources:()=>void};
export default function Documents({resources,subjects,focus,onOpenNote,onOpenExam,onOpenResources}:Props){
    const [selection,setSelection]=useState<PdfFocus|null>(focus);
    const [token,setToken]=useState(0);
    const [subject,setSubject]=useState("");
    const [filter,setFilter]=useState("");
    const [query,setQuery]=useState("");
    const [searched,setSearched]=useState("");
    const [verified,setVerified]=useState<{resources:Resource[];revision:number;indexes:PdfIndex[]}|null>(null);
    const [revision,setRevision]=useState(0);
    const [issue,setIssue]=useState("");
    const pdfs=useMemo(()=>resources.filter(isPdfResource),[resources]);
    const visible=useMemo(()=>pdfs.filter(r=>(!subject||r.subjectId===Number(subject))&&r.title.toLowerCase().includes(filter.trim().toLowerCase())),[pdfs,subject,filter]);
    const checked=verified?.resources===pdfs&&verified.revision===revision;
    const indexes=useMemo(()=>checked?verified.indexes:[],[checked,verified]);
    const selected=pdfs.find(r=>r.id===selection?.resourceId);
    useEffect(()=>{
        let live=true;
        void verifyPdfIndexes(pdfs).then(values=>{if(live){setVerified({resources:pdfs,revision,indexes:values});setIssue("");}}).catch(e=>{if(live){setVerified({resources:pdfs,revision,indexes:[]});setIssue(e instanceof Error?e.message:"Document index could not be read.");}});
        return ()=>{live=false;};
    },[pdfs,revision]);
    const hits=useMemo(()=>{
        if(!searched.trim())return [];
        const result:PageHit[]=[];
        for(const resource of visible){
            const index=indexes.find(i=>i.id===resource.id);
            if(index)result.push(...searchPdfIndex(index,resource.title,searched,100-result.length));
            if(result.length>=100)break;
        }
        return result;
    },[visible,indexes,searched]);
    function open(next:PdfFocus){setSelection(next);setToken(n=>n+1);}
    function openHit(hit:PageHit){
        const index=indexes.find(i=>i.id===hit.resourceId),page=index?.pages.find(p=>p.page===hit.page);
        if(!page)return;
        if(page.method==="ocr"){open({resourceId:hit.resourceId,page:hit.page});return;}
        try{open({resourceId:hit.resourceId,page:hit.page,source:makeSource(hit.resourceId,hit.fileHash,hit.title,hit.page,makeTextAnchor(page.text,hit.start,hit.end))});}
        catch{open({resourceId:hit.resourceId,page:hit.page});}
    }
    if(selection&&!selected)return <section className="doc-page"><section className="doc-panel"><h1>Original document unavailable</h1><p className="doc-alert">This source's PDF resource is no longer available in your workspace.</p>{selection.source&&<><p>{selection.source.title} · Page {selection.source.page}</p><blockquote>{selection.source.anchor.exact}</blockquote></>}<button type="button" className="doc-button" onClick={()=>setSelection(null)}>Back to document library</button></section></section>;
    if(selected)return <section className="doc-page"><PdfReader key={selected.id+":"+token} resource={selected} focus={selection} subjects={subjects} onBack={()=>setSelection(null)} onOpenNote={onOpenNote} onOpenExam={onOpenExam} onIndexChanged={()=>setRevision(n=>n+1)}/></section>;
    return <section className="doc-page">
        <header className="doc-header"><div><h1>Documents</h1><p>Read your PDFs, annotate passages, and find the exact source behind your notes.</p></div><button className="doc-button" onClick={onOpenResources}>Manage resources <ArrowRight size={16}/></button></header>
        <div className="doc-library-toolbar"><label>Subject<select aria-label="Filter documents by subject" value={subject} onChange={e=>setSubject(e.target.value)}><option value="">All subjects</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Find document<input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Document title"/></label></div>
        <section className="doc-panel"><div className="doc-row"><h2>Search within PDFs</h2><span className="doc-muted">{checked?indexes.length+" verified indexed documents":"Verifying cached indexes…"}</span></div><p className="doc-muted">Search an exact phrase across indexed local PDFs, including machine-read scans. Open a document's Search tab to build its index.</p>
            <form className="doc-search-form" onSubmit={e=>{e.preventDefault();setSearched(query);}}><input aria-label="Search across PDFs" value={query} onChange={e=>setQuery(e.target.value)} maxLength={200} placeholder="Search your course material…" required/><button className="doc-primary" type="submit" disabled={!checked}><Search size={16}/> Search</button></form>
            {issue&&<p className="doc-alert" role="alert">{issue}</p>}
            {searched&&<><p className="doc-muted">{hits.length}{hits.length===100?"+":""} matching pages in this scope</p>{hits.map(hit=><button className="doc-hit" type="button" key={hit.resourceId+":"+hit.page} onClick={()=>openHit(hit)}><strong>{hit.title} · Page {hit.page}{hit.method==="ocr"?" · OCR preview":""}</strong><span>{hit.excerpt}</span></button>)}</>}
        </section>
        <div className="doc-row"><h2>PDF library</h2><span className="doc-muted">{visible.length} documents</span></div>
        {!visible.length&&<section className="doc-panel doc-empty"><BookOpen size={28}/><h3>{pdfs.length?"No matching documents":"No PDFs yet"}</h3><p>Upload course PDFs in My Resources to start reading.</p><button className="doc-primary" type="button" onClick={onOpenResources}>Open My Resources</button></section>}
        <div className="doc-library-grid">{visible.map(r=>{const index=indexes.find(i=>i.id===r.id);return <button type="button" className="doc-library-card" key={r.id} onClick={()=>open({resourceId:r.id})}><div className="doc-card-icon"><FileText size={25}/></div><div><h3>{r.title}</h3><p>{subjects.find(s=>s.id===r.subjectId)?.name??"Unassigned subject"}</p><p className="doc-muted">{r.file?"Available locally":r.cloudFilePath?"Saved cloud attachment":"Original file required"}{index?" · "+index.pages.length+" pages indexed"+(index.complete?"":" (partial)"):""}</p></div><ArrowRight size={18}/></button>;})}</div>
    </section>;
}
