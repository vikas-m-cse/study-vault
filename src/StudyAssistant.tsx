import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, BookOpen, FileText, Search, ShieldCheck, Sparkles, RotateCcw } from "lucide-react";
import type { Note } from "./types/note";
import type { Resource } from "./types/resource";
import type { Subject } from "./Subjects";
import type { PdfSourceRef } from "./types/document";
import { getAllNotes, createNote } from "./services/noteStorage";
import { verifyPdfIndexes } from "./services/documentStorage";
import { syncNote } from "./services/cloudAutoSync";
import { availableSources, retrieveEvidence, buildAssistantRequest, noteSourceStillMatches, MAX_SELECTED, type Evidence, type LocalSource, type RetrievalResult } from "./services/assistantRetrieval";
import { assistantRemoteEnabled, requestAssistant } from "./services/assistantClient";
import { reviewedAssistantNote } from "./services/assistantStudy";
import { MAX_QUESTION, type AssistantAnswer, type AssistantMode, type Citation } from "../supabase/functions/_shared/studyAssistantProtocol.ts";
import "./assistant.css";

type Props={resources:Resource[];subjects:Subject[];onOpenNote:(id:string)=>void;onOpenDocument:(source:PdfSourceRef)=>void;onOpenDocuments:()=>void};
type Catalog={resources:Resource[];revision:number;sources:LocalSource[];issues:string[]};
type Answer={value:AssistantAnswer;evidence:Evidence[];question:string;mode:AssistantMode};
type SearchResult=RetrievalResult&{question:string;mode:AssistantMode};
const modes:{id:AssistantMode;label:string;description:string}[]=[
    {id:"explain",label:"Explain",description:"Break down a concept using your materials."},
    {id:"revision",label:"Revise",description:"Summarize relevant exam material."},
    {id:"practice",label:"Practice",description:"Draft written self-assessment questions."},
];
function errorMessage(e:unknown,fallback:string){return e instanceof Error?e.message:fallback;}
async function loadSources(resources:Resource[]):Promise<{sources:LocalSource[];issues:string[]}>{
    const [notes,pdfs]=await Promise.allSettled([getAllNotes(),verifyPdfIndexes(resources)]);
    const issues:string[]=[];
    if(notes.status==="rejected")issues.push("Saved notes could not be read.");
    if(pdfs.status==="rejected")issues.push("PDF indexes could not be verified.");
    return {sources:availableSources(notes.status==="fulfilled"?notes.value:[],resources,pdfs.status==="fulfilled"?pdfs.value:[]),issues};
}
function sourceLocation(e:Evidence){
    return e.source.kind==="pdf"?"Page "+e.source.reference.page+" · revision "+e.source.reference.fileHash.slice(0,12):"Note · "+new Date(e.source.updatedAt).toLocaleDateString();
}
function EvidenceCard({e,enabled,toggle,open,disabled}:{e:Evidence;enabled:boolean;toggle:()=>void;open:()=>void;disabled:boolean}){
    return <article className="sa-evidence"><div className="sa-evidence-top"><label className="sa-check"><input type="checkbox" checked={enabled} onChange={toggle} disabled={disabled}/><span><strong>{e.id} · {e.title}</strong><small>{sourceLocation(e)}</small></span></label><button type="button" className="sa-link" onClick={open} disabled={disabled}>Open <ArrowUpRight size={14}/></button></div><blockquote>{e.text}</blockquote><p className="sa-muted">Matched terms: {e.terms.join(", ")}</p></article>;
}
export default function StudyAssistant({resources,subjects,onOpenNote,onOpenDocument,onOpenDocuments}:Props){
    const [version,setVersion]=useState(0);
    const [catalog,setCatalog]=useState<Catalog|null>(null);
    const [subject,setSubject]=useState("");
    const [sourceFilter,setSourceFilter]=useState("");
    const [selected,setSelected]=useState<string[]>([]);
    const [question,setQuestion]=useState("");
    const [mode,setMode]=useState<AssistantMode>("explain");
    const [result,setResult]=useState<SearchResult|null>(null);
    const [approved,setApproved]=useState<string[]>([]);
    const [consent,setConsent]=useState(false);
    const [busy,setBusy]=useState<"search"|"remote"|"save"|null>(null);
    const [issue,setIssue]=useState("");
    const [answer,setAnswer]=useState<Answer|null>(null);
    const [draftTitle,setDraftTitle]=useState("");
    const [reviewed,setReviewed]=useState(false);
    const [saved,setSaved]=useState<string|null>(null);
    const abort=useRef<AbortController|null>(null);
    const live=useRef(true);
    useEffect(()=>{live.current=true;return ()=>{live.current=false;abort.current?.abort();};},[]);
    useEffect(()=>{
        let active=true;
        void loadSources(resources).then(data=>{if(active)setCatalog({resources,revision:version,...data});}).catch(e=>{if(active)setCatalog({resources,revision:version,sources:[],issues:[errorMessage(e,"Sources could not be loaded.")]});});
        return ()=>{active=false;};
    },[resources,version]);
    const ready=catalog?.revision===version&&catalog.resources===resources;
    const sources=useMemo(()=>ready?catalog.sources:[],[ready,catalog]);
    const visible=useMemo(()=>sources.filter(s=>(!subject||s.subjectId===Number(subject))&&s.title.toLowerCase().includes(sourceFilter.trim().toLowerCase())),[sources,subject,sourceFilter]);
    const selectedAvailable=selected.filter(key=>sources.some(s=>s.key===key));
    const approvedEvidence=result?.evidence.filter(e=>approved.includes(e.id))??[];
    function resetOutput(){setResult(null);setAnswer(null);setApproved([]);setConsent(false);setReviewed(false);setSaved(null);setIssue("");}
    function toggleSource(key:string){
        if(busy)return;resetOutput();setSelected(current=>{const valid=current.filter(k=>sources.some(s=>s.key===k));return valid.includes(key)?valid.filter(s=>s!==key):valid.length>=MAX_SELECTED?valid:[...valid,key];});
    }
    function toggleEvidence(id:string){setApproved(current=>current.includes(id)?current.filter(v=>v!==id):[...current,id]);setConsent(false);setAnswer(null);setReviewed(false);setSaved(null);setIssue("");}
    async function find(e:FormEvent){
        e.preventDefault();if(busy||!selectedAvailable.length)return;
        resetOutput();setBusy("search");
        try{
            // Re-read and verify exact current PDF bytes before displaying excerpts.
            const next=await loadSources(resources);
            if(!live.current)return;
            setCatalog({resources,revision:version,...next});
            const found=retrieveEvidence(next.sources,selectedAvailable,question);
            if(next.issues.length)setIssue(next.issues.join(" "));
            setResult({...found,question:question.trim(),mode});setApproved(found.evidence.map(e=>e.id));
        }catch(e){if(live.current)setIssue(errorMessage(e,"Could not retrieve local passages."));}
        finally{if(live.current)setBusy(null);}
    }
    async function openSource(e:Evidence){
        if(e.source.kind==="pdf"){onOpenDocument(e.source.reference);return;}
        try{
            const id=e.source.noteId;
            const note=(await getAllNotes()).find(n=>n.id===id);
            if(!noteSourceStillMatches(e,note))throw new Error("This note has changed or is unavailable. The saved excerpt is shown, but it may no longer match the current note. Search again.");
            onOpenNote(id);
        }catch(e){setIssue(errorMessage(e,"Source note unavailable."));}
    }
    function citationLinks(citations:Citation[],evidence:Evidence[]){
        return <div className="sa-citations">{citations.map((cite,n)=>{const e=evidence.find(item=>item.id===cite.id)!;return <div key={n}><button className="sa-link" type="button" onClick={()=>void openSource(e)} disabled={Boolean(busy)}>{cite.id} · {e.title} <ArrowUpRight size={13}/></button><blockquote>{cite.quote}</blockquote></div>;})}</div>;
    }
    async function generate(){
        if(!result||!consent||!assistantRemoteEnabled||busy||!approvedEvidence.length)return;
        const snapshot=[...approvedEvidence],request=buildAssistantRequest(result.mode,result.question,snapshot);
        const controller=new AbortController();abort.current=controller;setBusy("remote");setIssue("");setAnswer(null);setReviewed(false);setSaved(null);
        // Consent is single-use even on failure.
        setConsent(false);
        try{
            const value=await requestAssistant(request,controller.signal);
            if(live.current&&!controller.signal.aborted){setAnswer({value,evidence:snapshot,question:result.question,mode:result.mode});setDraftTitle(("Study: "+result.question).slice(0,160));}
        }catch(e){if(live.current&&!controller.signal.aborted)setIssue(errorMessage(e,"AI answer unavailable. Your evidence is still here."));}
        finally{if(abort.current===controller){abort.current=null;if(live.current)setBusy(null);}}
    }
    function cancel(){abort.current?.abort();setIssue("Stopped waiting for the AI response. A request already sent may still count toward usage.");}
    async function save(e:FormEvent){
        e.preventDefault();if(!answer||answer.value.status!=="answered"||!reviewed||busy||saved)return;
        setBusy("save");setIssue("");
        try{
            const notes:Note[]=await getAllNotes(),id=crypto.randomUUID(),now=new Date().toISOString();
            const note=reviewedAssistantNote({title:draftTitle,question:answer.question,answer:answer.value,evidence:answer.evidence,notes,id,now});
            await createNote(note);
            if(live.current)setSaved(id);
            void syncNote(note).catch(()=>{/* Existing local-first sync/retry policy remains authoritative. */});
        }catch(e){if(live.current)setIssue(errorMessage(e,"Draft could not be saved."));}
        finally{if(live.current)setBusy(null);}
    }
    return <section className="sa-page">
        <header className="sa-header"><div><h1>Study assistant</h1><p>Ask a question about your own course material, inspect the evidence, and turn a reviewed answer into a study draft.</p></div><span className="sa-status"><ShieldCheck size={16}/> {assistantRemoteEnabled?"AI available · opt-in":"Local evidence mode"}</span></header>
        <div className="sa-layout">
            <aside className="sa-panel sa-source-panel"><div className="sa-row"><h2>Choose sources</h2><button className="sa-icon" aria-label="Refresh sources" type="button" disabled={Boolean(busy)} onClick={()=>{resetOutput();setSelected([]);setVersion(v=>v+1);}}><RotateCcw size={15}/></button></div><p className="sa-muted">Select relevant notes and indexed PDFs. AI-assisted drafts are excluded to avoid self-referencing answers. Nothing is sent by selecting sources.</p>
                <label className="sa-field">Subject<select value={subject} onChange={e=>setSubject(e.target.value)} disabled={Boolean(busy)}><option value="">All subjects</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                <label className="sa-field">Find source<input value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)} placeholder="Search titles" disabled={Boolean(busy)}/></label>
                <div className="sa-row"><span className="sa-muted">{selectedAvailable.length}/{MAX_SELECTED} selected</span><button className="sa-link" type="button" disabled={!selected.length||Boolean(busy)} onClick={()=>{setSelected([]);resetOutput();}}>Clear selection</button></div>
                {!ready?<p role="status" className="sa-muted">Loading local source list…</p>:<>{catalog.issues.map((text,i)=><p role="alert" key={i} className="sa-warning">{text}</p>)}<div className="sa-source-list">{visible.map(s=><label className="sa-source-choice" key={s.key}><input type="checkbox" checked={selected.includes(s.key)} disabled={Boolean(busy)||(!selected.includes(s.key)&&selectedAvailable.length>=MAX_SELECTED)} onChange={()=>toggleSource(s.key)}/>{s.kind==="pdf"?<FileText size={17}/>:<BookOpen size={17}/>}<span><strong>{s.title}</strong><small>{s.kind==="note"?"Note":s.index.complete?"Indexed PDF":"Partially indexed PDF"} · {subjects.find(x=>x.id===s.subjectId)?.name??"No subject"}</small></span></label>)}</div>{!visible.length&&<p className="sa-muted">No matching local notes or verified indexed PDFs.</p>}</>}
                <button className="sa-link" type="button" onClick={onOpenDocuments} disabled={Boolean(busy)}>Index another PDF <ArrowUpRight size={14}/></button>
            </aside>
            <div className="sa-workspace">
                <section className="sa-panel sa-compose"><h2>What are you learning?</h2><div className="sa-modes" role="group" aria-label="Study mode">{modes.map(m=><button type="button" key={m.id} className={m.id===mode?"active":""} aria-pressed={m.id===mode} disabled={Boolean(busy)} onClick={()=>{setMode(m.id);resetOutput();}}><strong>{m.label}</strong><span>{m.description}</span></button>)}</div>
                    <form className="sa-form" onSubmit={find}><label className="sa-field">Question or topic<textarea rows={3} value={question} maxLength={MAX_QUESTION} required minLength={2} disabled={Boolean(busy)} placeholder="e.g. Explain Newton's second law and its assumptions" onChange={e=>{setQuestion(e.target.value);resetOutput();}}/></label><div className="sa-row"><span className="sa-muted">{question.length}/{MAX_QUESTION} characters</span><button type="submit" className="sa-primary" disabled={!ready||!selectedAvailable.length||question.trim().length<2||Boolean(busy)}><Search size={16}/> {busy==="search"?"Finding evidence…":"Find local evidence"}</button></div></form>
                </section>
                {issue&&<p role="alert" className="sa-warning">{issue}</p>}
                {result&&<section className="sa-panel"><div className="sa-row"><h2>Evidence {result.evidence.length?("· "+result.evidence.length+" passages"):""}</h2><span className="sa-muted">Retrieved locally</span></div>
                    {!result.evidence.length?<div className="sa-empty"><Search size={25}/><h3>No matching passages</h3><p>Try a more specific topic keyword or select a relevant note or indexed PDF. No answer is fabricated.</p></div>:<><p className="sa-muted">Review the exact excerpts. Uncheck anything irrelevant or sensitive. A generated answer is optional.</p>{result.truncated&&<p className="sa-warning">The search covered a bounded subset of your selected materials. Some pages or text were not searched.</p>}{result.evidence.map(e=><EvidenceCard key={e.id} e={e} enabled={approved.includes(e.id)} toggle={()=>toggleEvidence(e.id)} open={()=>void openSource(e)} disabled={Boolean(busy)}/>)}
                    <div className="sa-consent"><div className="sa-row"><h3><Sparkles size={17}/> Generate a sourced {result.mode==="practice"?"practice draft":result.mode==="revision"?"revision draft":"explanation"}</h3><span className="sa-muted">{approvedEvidence.length} approved · {approvedEvidence.reduce((n,e)=>n+e.text.length,0).toLocaleString()} characters</span></div>
                        {assistantRemoteEnabled?<><p className="sa-muted">Your question and checked excerpts are sent to the configured OpenAI API via StudyVault's server. No whole PDF, separate title metadata, workspace ID or unrelated note is sent. The provider may retain abuse-monitoring data; a request may incur API cost for the operator. <a href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noopener noreferrer">Data controls</a>.</p><label className="sa-check"><input type="checkbox" checked={consent} disabled={Boolean(busy)||!approvedEvidence.length} onChange={e=>setConsent(e.target.checked)}/><span>I approve sending this question and the checked text for this request.</span></label><div className="sa-actions"><button className="sa-primary" disabled={!consent||!approvedEvidence.length||Boolean(busy)} type="button" onClick={()=>void generate()}><Sparkles size={15}/> {busy==="remote"?"Generating…":"Send approved excerpts"}</button>{busy==="remote"&&<button className="sa-button" type="button" onClick={cancel}>Cancel request</button>}</div></>:<p className="sa-muted">External AI is disabled for this deployment. You can use all local source evidence now; no API key or provider call is needed.</p>}
                    </div></>}
                </section>}
                {answer&&<section className="sa-panel sa-answer" aria-live="polite"><div className="sa-row"><h2>{answer.value.status==="insufficient"?"More evidence needed":"AI study draft"}</h2><span className="sa-muted">Quote provenance checked</span></div>
                    {answer.value.status==="insufficient"?<p>{answer.value.message}</p>:<><p className="sa-warning">Every displayed citation is an exact quote from your approved excerpts. That does not establish that the AI's explanation or answer is true. Review it against your original material.</p>{answer.value.blocks.map((b,i)=><article className="sa-answer-block" key={i}><h3>{b.title}</h3>{answer.mode==="practice"?<details><summary>Reveal reference answer and citations</summary><p>{b.body}</p>{citationLinks(b.citations,answer.evidence)}</details>:<><p>{b.body}</p>{citationLinks(b.citations,answer.evidence)}</>}</article>)}
                    <form className="sa-form sa-save" onSubmit={save}><h3>Save as an editable study note</h3><label className="sa-field">Draft title<input value={draftTitle} maxLength={160} required disabled={Boolean(busy)||Boolean(saved)} onChange={e=>setDraftTitle(e.target.value)}/></label><label className="sa-check"><input type="checkbox" checked={reviewed} disabled={Boolean(busy)||Boolean(saved)} onChange={e=>setReviewed(e.target.checked)}/><span>I reviewed this draft and its citations against the source material.</span></label>{saved?<button className="sa-button" type="button" onClick={()=>onOpenNote(saved)}>Open saved note <ArrowUpRight size={15}/></button>:<button className="sa-primary" type="submit" disabled={!reviewed||!draftTitle.trim()||Boolean(busy)}>{busy==="save"?"Saving…":"Save reviewed draft"}</button>}</form></>}
                </section>}
            </div>
        </div>
    </section>;
}
