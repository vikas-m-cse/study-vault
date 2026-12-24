import { useState, type FormEvent } from "react";
import { BookOpen, FileQuestion, ArrowUpRight } from "lucide-react";
import { createNote } from "../services/noteStorage";
import { syncNote } from "../services/cloudAutoSync";
import { loadExamState, saveExamState } from "../services/examStorage";
import { passageNote, addPassageQuestion } from "../services/documentStudy";
import type { PdfSourceRef } from "../types/document";
import type { Resource } from "../types/resource";
import type { Subject } from "../Subjects";

type Props={source:PdfSourceRef;resource:Resource;subjects:Subject[];onOpenNote:(id:string)=>void;onOpenExam:()=>void};
export default function PassageStudyActions({source,resource,subjects,onOpenNote,onOpenExam}:Props){
    const [mode,setMode]=useState<"note"|"question"|null>(null);
    const [title,setTitle]=useState((source.title+" · p. "+source.page).slice(0,160));
    const [topic,setTopic]=useState("");
    const [prompt,setPrompt]=useState("");
    const [message,setMessage]=useState("");
    const [error,setError]=useState("");
    const [busy,setBusy]=useState(false);
    const [noteId,setNoteId]=useState<string|null>(null);
    const [createdQuestion,setCreatedQuestion]=useState(false);
    const [exam]=useState(()=>{try{return {state:loadExamState(),error:""};}catch(e){return {state:null,error:e instanceof Error?e.message:"Question bank unavailable."};}});
    const topics=exam.state?.topics.filter(t=>t.subjectId===resource.subjectId)??[];
    async function save(e:FormEvent){
        e.preventDefault();setError("");setMessage("");
        if(busy)return;
        setBusy(true);
        try{
            if(mode==="note"){
                const id=crypto.randomUUID(),note=passageNote(source,title,subjects.some(s=>s.id===resource.subjectId)?resource.subjectId:undefined,id,new Date().toISOString());
                await createNote(note);
                setNoteId(id);setMessage("Source-linked note saved locally.");
                void syncNote(note).catch(error=>console.error("[StudyVault] Passage note saved locally; sync pending:",error));
            }else if(mode==="question"){
                const state=loadExamState();saveExamState(addPassageQuestion(state,source,topic,resource.subjectId,prompt,crypto.randomUUID()));
                setCreatedQuestion(true);setMessage("Written recall question added to your bank.");
            }
        }catch(e){setError(e instanceof Error?e.message:"Could not save study material.");}finally{setBusy(false);}
    }
    return <div className="doc-convert">
        <h3>Turn passage into study material</h3>
        <p className="doc-muted">Page {source.page} · the original quotation and exact PDF revision stay attached.</p>
        <div className="doc-actions"><button type="button" className={mode==="note"?"doc-primary":"doc-button"} onClick={()=>{setMode("note");setError("");}}><BookOpen size={15}/> Create note</button><button type="button" className={mode==="question"?"doc-primary":"doc-button"} onClick={()=>{setMode("question");setError("");}}><FileQuestion size={15}/> Create recall question</button></div>
        {mode&&<form className="doc-form" onSubmit={save}>
            {mode==="note"?<label>Note title<input value={title} required maxLength={160} onChange={e=>setTitle(e.target.value)}/></label>:<>
                {exam.error&&<p role="alert" className="doc-alert">{exam.error}</p>}
                <label>Syllabus topic<select value={topic} required onChange={e=>setTopic(e.target.value)}><option value="">Choose topic</option>{topics.map(t=><option key={t.id} value={t.id}>{t.chapter} / {t.title}</option>)}</select></label>
                {!topics.length&&<p className="doc-muted">Create a syllabus topic for this subject in Exam Prep first. <button type="button" className="doc-link" onClick={onOpenExam}>Open Exam Prep</button></p>}
                <label>Your recall prompt<textarea rows={3} value={prompt} required maxLength={2000} onChange={e=>setPrompt(e.target.value)} placeholder="e.g. Explain the relationship described in this passage."/></label>
                <p className="doc-muted">Reference answer: the selected passage. This is a written question for self-assessment, not automated grading.</p>
            </>}
            <button type="submit" className="doc-primary" disabled={busy||(mode==="question"&&(!topic||!topics.length))}>{busy?"Saving…":mode==="note"?"Save linked note":"Save written question"}</button>
        </form>}
        {error&&<p role="alert" className="doc-alert">{error}</p>}{message&&<p role="status" className="doc-success">{message}</p>}
        {noteId&&<button type="button" className="doc-link" onClick={()=>onOpenNote(noteId)}>Open created note <ArrowUpRight size={14}/></button>}
        {createdQuestion&&<button type="button" className="doc-link" onClick={onOpenExam}>Open Exam Prep <ArrowUpRight size={14}/></button>}
    </div>;
}
