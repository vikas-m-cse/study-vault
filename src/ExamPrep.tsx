import type { PdfSourceRef } from "./types/document";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ClipboardList } from "lucide-react";
import type { Subject } from "./Subjects";
import type { Note } from "./types/note";
import type { Resource } from "./types/resource";
import { getAllNotes } from "./services/noteStorage";
import { createSession, emptyExamState, expireSession, mistakeQueue, startSession, submitSession, type ExamItem, type SessionConfig, type Topic } from "./services/examCore";
import { loadExamState, saveExamState } from "./services/examStorage";
import { QuestionBankPanel, SyllabusPanel, type ExamUpdate } from "./components/ExamBank";
import { ActiveExamSession, ExamResults, MistakePanel, PracticeSetup } from "./components/ExamSession";
import "./exam-prep.css";

const tabs=["Syllabus","Question bank","Practice","Mistakes","Results"] as const;
type Tab=typeof tabs[number];
type Props={subjects:Subject[];resources:Resource[];focusSubjectId:number|null;focusTopicId:string|null;onOpenNote:(id:string)=>void;onOpenResource:(id:string)=>void;onOpenPlanner:()=>void;onOpenDocumentSource?:(source:PdfSourceRef)=>void};
function initialize(){try{return {state:loadExamState(),issue:""};}catch(e){return {state:emptyExamState(),issue:e instanceof Error?e.message:"Exam preparation could not load."};}}

export default function ExamPrep({subjects,resources,focusSubjectId,focusTopicId,onOpenNote,onOpenResource,onOpenPlanner,onOpenDocumentSource}:Props){
    const [initial]=useState(initialize);
    const [state,setState]=useState(initial.state);
    const stateRef=useRef(state);
    const [tab,setTab]=useState<Tab>(initial.state.active||focusTopicId?"Practice":"Syllabus");
    const [subjectFilter,setSubjectFilter]=useState<number|null>(focusSubjectId);
    const [topicId,setTopicId]=useState<string|null>(focusTopicId);
    const [notes,setNotes]=useState<Note[]>([]);
    const [noteError,setNoteError]=useState("");
    const [error,setError]=useState("");
    const [selectedId,setSelectedId]=useState<string|null>(null);
    const [now,setNow]=useState(Date.now);
    const failedTimeout=useRef<string|null>(null);
    const update:ExamUpdate=useCallback(transform=>{
        try{
            if(initial.issue)throw new Error(initial.issue);
            const current=stateRef.current,next=transform(current);
            if(next!==current){const saved=saveExamState(next);stateRef.current=saved;setState(saved);}
            setError("");return true;
        }catch(e){setError(e instanceof Error?e.message:"Exam changes could not be saved.");return false;}
    },[initial.issue]);
    useEffect(()=>{
        let live=true;void getAllNotes().then(result=>{if(live)setNotes(result.filter(n=>n.status==="active"));}).catch(()=>{if(live)setNoteError("Notes could not load. Existing topic links are preserved.");});
        return ()=>{live=false;};
    },[]);
    const activeDeadline=state.active?.deadlineAt??null;
    const activeId=state.active?.id??null;
    useEffect(()=>{
        if(activeDeadline===null)return;
        const timer=window.setInterval(()=>{
            const timestamp=Date.now();setNow(timestamp);
            const active=stateRef.current.active;
            if(active&&active.deadlineAt!==null&&timestamp>=active.deadlineAt&&failedTimeout.current!==active.id){
                if(update(s=>expireSession(s,timestamp))){setSelectedId(active.id);setTab("Results");}
                else failedTimeout.current=active.id;
            }
        },500);
        return ()=>window.clearInterval(timer);
    },[update,activeDeadline,activeId]);
    function start(config:SessionConfig){
        if(update(s=>startSession(s,config,Date.now(),crypto.randomUUID()))){setNow(Date.now());setTab("Practice");}
    }
    function retry(items:ExamItem[]){
        if(update(s=>createSession(s,items,"practice",null,"Mistake retry",Date.now(),crypto.randomUUID()))){setNow(Date.now());setTab("Practice");}
    }
    function submit(){
        const active=stateRef.current.active;if(!active)return;
        if((active.deadlineAt===null||Date.now()<active.deadlineAt)&&!window.confirm("Submit this session? Responses will be saved to your attempt history."))return;
        if(update(s=>submitSession(s,active.id,Date.now()))){setSelectedId(active.id);setTab("Results");}
    }
    function practiceTopic(topic:Topic){setSubjectFilter(topic.subjectId);setTopicId(topic.id);setTab("Practice");}
    const scope=state.topics.filter(t=>subjectFilter===null||t.subjectId===subjectFilter);
    const questions=state.questions.filter(q=>subjectFilter===null||q.subjectId===subjectFilter);
    const mistakes=mistakeQueue(state).filter(e=>subjectFilter===null||e.item.subjectId===subjectFilter);
    return <section className="ex-page">
        <header className="ex-header"><div><div className="ex-eyebrow"><ClipboardList size={17}/> Learning workspace</div><h1>Exam preparation</h1><p>Track the syllabus, test what you remember, and turn mistakes into your next study session.</p></div><button type="button" className="ex-button" onClick={onOpenPlanner}>Study planner <ArrowRight size={16}/></button></header>
        {initial.issue?<p className="ex-alert" role="alert">{initial.issue} No exam data has been changed. Export a backup before recovery.</p>:<>
        <div className="ex-score-grid ex-overview"><div><span>Syllabus covered</span><strong>{scope.filter(t=>t.status==="covered").length} / {scope.length}</strong></div><div><span>Bank questions</span><strong>{questions.length}</strong></div><div><span>Questions to retry</span><strong>{mistakes.length}</strong></div><div><span>All completed sessions</span><strong>{state.attempts.length}</strong></div></div>
        {error&&<p className="ex-alert" role="alert">{error}</p>}{noteError&&<p className="ex-alert" role="status">{noteError}</p>}
        {state.active&&tab!=="Practice"&&<div className="ex-notice"><span>{state.active.title} in progress. {state.active.deadlineAt!==null?"Your timer is still running.":"Your responses have been saved."}</span><button className="ex-primary" type="button" onClick={()=>setTab("Practice")}>Resume session</button></div>}
        <div className="ex-toolbar"><nav className="ex-tabs" aria-label="Exam preparation sections">{tabs.map(t=><button type="button" key={t} disabled={state.active?.mode==="mock"&&["Question bank","Mistakes","Results"].includes(t)} aria-pressed={t===tab} className={t===tab?"is-active":""} onClick={()=>setTab(t)}>{t}</button>)}</nav><label>Subject scope<select value={subjectFilter??""} onChange={e=>{setSubjectFilter(e.target.value?Number(e.target.value):null);setTopicId(null);}}><option value="">All subjects</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label></div>
        {tab==="Syllabus"&&<SyllabusPanel state={state} subjects={subjects} notes={notes} resources={resources} subjectFilter={subjectFilter} update={update} onPractice={practiceTopic} onOpenNote={onOpenNote} onOpenResource={onOpenResource}/>}
        {tab==="Question bank"&&<QuestionBankPanel state={state} subjects={subjects} subjectFilter={subjectFilter} update={update} onSyllabus={()=>setTab("Syllabus")} onOpenSource={onOpenDocumentSource}/>}
        {tab==="Practice"&&(state.active?<ActiveExamSession session={state.active} now={now} update={update} onSubmit={submit}/>:<PracticeSetup key={String(subjectFilter)+":"+String(topicId)} state={state} subjectFilter={subjectFilter} focusTopicId={topicId} onStart={start}/>)}
        {tab==="Mistakes"&&<MistakePanel state={state} subjectFilter={subjectFilter} onRetry={retry}/>}
        {tab==="Results"&&<ExamResults state={state} selectedId={selectedId} onSelect={setSelectedId} update={update} onRetry={retry} onOpenSource={onOpenDocumentSource}/>}
        </>}
    </section>;
}
