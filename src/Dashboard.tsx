import { useEffect,useState } from "react";
import { ArrowRight,BookOpen,BrainCircuit,CalendarDays,ChevronRight,FileText,FolderOpen,Plus,Timer,TrendingUp,ClipboardList } from "lucide-react";
import type { Resource } from "./types/resource";
import type { Subject } from "./Subjects";
import type { AnalyticsResult } from "./services/analyticsCore";
import { isPdfResource } from "./services/documentCore";
import { NoteViewer } from "./components/NoteViewer";

type Props={resources:Resource[];subjects:Subject[];onAddResource:()=>void;onOpenReview:(ids?:string[])=>void;onOpenPdf?:(id:string)=>void;onOpenPlanner?:()=>void;onOpenFocus?:()=>void;onOpenExam?:(subjectId?:number,topicId?:string)=>void;onOpenProgress?:()=>void;onOpenResources?:()=>void;onOpenSubject?:(id:number)=>void;onOpenNotes?:()=>void};
export default function Dashboard({resources,subjects,onAddResource,onOpenReview,onOpenPdf,onOpenPlanner,onOpenFocus,onOpenExam,onOpenProgress,onOpenResources,onOpenSubject,onOpenNotes}:Props){
    const [result,setResult]=useState<AnalyticsResult|null>(null);
    const [loading,setLoading]=useState(true);
    const [viewingNote,setViewingNote]=useState<Resource|null>(null);
    const [resourceIssue,setResourceIssue]=useState("");
    useEffect(()=>{let cancelled=false;
        Promise.all([import("./services/analyticsStorage"),import("./services/analyticsCore")]).then(async ([storage,core])=>{const snapshot=await storage.loadAnalyticsSnapshot();if(!cancelled)setResult(core.analyze({...snapshot,now:Date.now(),period:7,scope:"all"}));}).catch(()=>{if(!cancelled)setResult(null);}).finally(()=>{if(!cancelled)setLoading(false);});
        return ()=>{cancelled=true;};
    },[]);
    const review=result?.review, due=review?review.overdue+review.dueNow+review.unscheduled:null, first=review?.newCount??null;
    const recent=[...resources].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,5);
    const exam=result?.exam;
    const open=(resource:Resource)=>{
        setResourceIssue("");
        if(isPdfResource(resource)&&onOpenPdf){onOpenPdf(resource.id);return;}
        if(resource.type==="Note"){setViewingNote(resource);return;}
        if(resource.file){const url=URL.createObjectURL(resource.file);window.open(url,"_blank","noopener,noreferrer");window.setTimeout(()=>URL.revokeObjectURL(url),60_000);return;}
        if(resource.url){try{const url=new URL(resource.url);if(["http:","https:"].includes(url.protocol)){window.open(url.href,"_blank","noopener,noreferrer");return;}}catch{/* unavailable */}}
        if(onOpenResources){onOpenResources();return;}
        setResourceIssue("This resource is unavailable on this device. Open My Resources to recover or edit it.");
    };
    const metric=(n:number|null)=>loading?"…":n===null?"—":String(n);
    return <>
        <div className="ws-home">
            <section className="ws-hero">
                <div><div className="ws-date">{new Date().toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric"})}</div><h1>Build knowledge that stays.</h1><p>Start with what needs your attention, then make room for the next thing you want to learn.</p>
                    <div className="ws-hero-actions"><button type="button" className="ws-primary" onClick={()=>onOpenReview(review?.reviewIds.length?review.reviewIds:undefined)}><BrainCircuit size={19}/> {review?.reviewIds.length?"Review next "+review.reviewIds.length:"Start review"} <ArrowRight size={17}/></button>{onOpenPlanner&&<button type="button" className="ws-secondary" onClick={onOpenPlanner}><CalendarDays size={18}/> Study plan</button>}</div>
                </div>
                <div className="ws-today" aria-label="Review queue"><div className="ws-today-header"><span>Review queue</span><BrainCircuit size={19}/></div><div className="ws-today-number">{metric(due)}</div><p>{loading?"Checking your notes":due===null?"Review data unavailable":due===0?"No scheduled reviews need attention":"Concepts need your attention"}</p>
                    {review&&<div className="ws-queue-detail"><span>{review.overdue} overdue</span><span>{review.dueNow} due now</span><span>{review.unscheduled} unscheduled</span></div>}
                    {first!==null&&first>0&&<div className="ws-new-recall"><span>{first} new concepts available</span><button type="button" className="ws-link-button" onClick={()=>onOpenReview(review?.newIds)}>Start {review?.newIds.length} new concepts <ChevronRight size={16}/></button></div>}
                </div>
            </section>
            <section aria-labelledby="ws-actions-heading"><div className="ws-section-heading"><h2 id="ws-actions-heading">Make progress</h2>{onOpenProgress&&<button type="button" className="ws-link-button" onClick={onOpenProgress}>View analytics <ChevronRight size={16}/></button>}</div>
                <div className="ws-action-grid">
                    {onOpenNotes&&<button type="button" className="ws-action-card" onClick={onOpenNotes}><span className="ws-action-icon"><FileText size={22}/></span><strong>Notes</strong><small>Capture and organize ideas</small><ChevronRight size={18}/></button>}
                    {onOpenExam&&<button type="button" className="ws-action-card" onClick={()=>onOpenExam()}><span className="ws-action-icon"><ClipboardList size={22}/></span><strong>Exam practice</strong><small>{loading?"Checking practice history":exam?exam.retry+" questions to retry":"Open your question bank"}</small><ChevronRight size={18}/></button>}
                    {onOpenFocus&&<button type="button" className="ws-action-card" onClick={onOpenFocus}><span className="ws-action-icon"><Timer size={22}/></span><strong>Focus session</strong><small>Work without distractions</small><ChevronRight size={18}/></button>}
                    {onOpenProgress&&<button type="button" className="ws-action-card" onClick={onOpenProgress}><span className="ws-action-icon"><TrendingUp size={22}/></span><strong>Learning activity</strong><small>{loading?"Checking activity":result?.activityAvailable?result.activityDays+" active days in the last 7":"Explore your learning history"}</small><ChevronRight size={18}/></button>}
                </div>
            </section>
            <div className="ws-home-grid">
                <section className="ws-panel"><div className="ws-section-heading"><div><h2>Recent resources</h2><p>{resources.length} in your library</p></div>{onOpenResources&&<button type="button" className="ws-link-button" onClick={onOpenResources}>View all <ChevronRight size={16}/></button>}</div>
                    {resourceIssue&&<div role="alert" className="ws-notice is-error">{resourceIssue}</div>}
                    {recent.length?<ul className="ws-list">{recent.map(resource=><li key={resource.id}><button type="button" className="ws-list-row" onClick={()=>open(resource)}><span className="ws-list-icon"><FolderOpen size={19}/></span><span><strong>{resource.title}</strong><small>{resource.type} · {subjects.find(s=>s.id===resource.subjectId)?.name??"Unassigned"}</small></span><ChevronRight size={17}/></button></li>)}</ul>:<div className="ws-empty"><FolderOpen size={27}/><p>Add a lecture, PDF, link or note to get started.</p><button type="button" className="ws-secondary" onClick={onAddResource}><Plus size={17}/> Add resource</button></div>}
                </section>
                <section className="ws-panel"><div className="ws-section-heading"><div><h2>Your subjects</h2><p>{subjects.length} learning spaces</p></div></div>
                    {subjects.length?<ul className="ws-list">{subjects.map(subject=><li key={subject.id}><button type="button" className="ws-list-row" disabled={!onOpenSubject} onClick={()=>onOpenSubject?.(subject.id)}><span className="ws-list-icon"><BookOpen size={19}/></span><span><strong>{subject.name}</strong><small>{resources.filter(r=>r.subjectId===subject.id).length} resources</small></span>{onOpenSubject&&<ChevronRight size={17}/>}</button></li>)}</ul>:<div className="ws-empty"><BookOpen size={27}/><p>Create subjects to organize your study material.</p></div>}
                </section>
            </div>
        </div>
        {viewingNote&&<NoteViewer title={viewingNote.title} content={viewingNote.content??""} onClose={()=>setViewingNote(null)}/>}
    </>;
}
