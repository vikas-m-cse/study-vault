import type { PdfSourceRef } from "../types/document";
import { useMemo, useState, type FormEvent } from "react";
import { ArrowRight, BookOpen, FileText, Plus, Search, Upload } from "lucide-react";
import type { Subject } from "../Subjects";
import type { Note } from "../types/note";
import type { Resource } from "../types/resource";
import { assertQuestion, assertTopic, sourceText, removeQuestion, removeTopic, topicEvidence, upsertQuestion, upsertTopic, type ExamQuestion, type ExamState, type SourceKind, type Topic, type TopicStatus } from "../services/examCore";
import { parseQuestionImport } from "../services/examStorage";

export type ExamUpdate=(transform:(state:ExamState)=>ExamState)=>boolean;
const statusNames:Record<TopicStatus,string>={"not-started":"Not started",studying:"Studying",covered:"Covered"};

type TopicFormProps={initial:Topic|null;subjects:Subject[];notes:Note[];resources:Resource[];subjectFilter:number|null;onSave:(topic:Topic)=>boolean;onClose:()=>void};
function TopicForm({initial,subjects,notes,resources,subjectFilter,onSave,onClose}:TopicFormProps){
    const [subjectId,setSubjectId]=useState(String(initial?.subjectId??subjectFilter??subjects[0]?.id??""));
    const [chapter,setChapter]=useState(initial?.chapter??"");
    const [title,setTitle]=useState(initial?.title??"");
    const [status,setStatus]=useState<TopicStatus>(initial?.status??"not-started");
    const [noteId,setNoteId]=useState(initial?.noteId??"");
    const [resourceId,setResourceId]=useState(initial?.resourceId??"");
    const [error,setError]=useState("");
    function submit(e:FormEvent){
        e.preventDefault();try{
            if(!subjects.some(s=>String(s.id)===subjectId))throw new Error("Choose an available subject.");
            const topic:Topic={id:initial?.id??crypto.randomUUID(),subjectId:Number(subjectId),chapter:chapter.trim(),title:title.trim(),status,noteId:noteId||null,resourceId:resourceId||null};
            assertTopic(topic);if(onSave(topic))onClose();
        }catch(reason){setError(reason instanceof Error?reason.message:"Invalid topic.");}
    }
    return <form className="ex-form" onSubmit={submit}>
        <h3>{initial?"Edit topic":"Add syllabus topic"}</h3>
        <label>Subject<select required value={subjectId} onChange={e=>{setSubjectId(e.target.value);setNoteId("");setResourceId("");}}><option value="">Choose subject</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <div className="ex-form-grid"><label>Chapter<input required maxLength={160} value={chapter} onChange={e=>setChapter(e.target.value)} placeholder="e.g. Dynamics"/></label><label>Topic<input required maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Free-body diagrams"/></label></div>
        <label>Syllabus status<select value={status} onChange={e=>setStatus(e.target.value as TopicStatus)}>{Object.entries(statusNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <div className="ex-form-grid"><label>Linked note (optional)<select value={noteId} onChange={e=>setNoteId(e.target.value)}><option value="">No note linked</option>{notes.filter(n=>n.status==="active"&&(n.subjectId===undefined||String(n.subjectId)===subjectId)).map(n=><option key={n.id} value={n.id}>{n.title}</option>)}{noteId&&!notes.some(n=>n.id===noteId)&&<option value={noteId}>Missing linked note</option>}</select></label>
            <label>Linked resource (optional)<select value={resourceId} onChange={e=>setResourceId(e.target.value)}><option value="">No resource linked</option>{resources.filter(r=>String(r.subjectId)===subjectId).map(r=><option key={r.id} value={r.id}>{r.title}</option>)}{resourceId&&!resources.some(r=>r.id===resourceId)&&<option value={resourceId}>Missing linked resource</option>}</select></label></div>
        {error&&<p role="alert" className="ex-alert">{error}</p>}
        <div className="ex-actions"><button type="submit" className="ex-primary">Save topic</button><button type="button" className="ex-button" onClick={onClose}>Cancel</button></div>
    </form>;
}
export function SyllabusPanel({state,subjects,notes,resources,subjectFilter,update,onPractice,onOpenNote,onOpenResource}:{
    state:ExamState;subjects:Subject[];notes:Note[];resources:Resource[];subjectFilter:number|null;update:ExamUpdate;
    onPractice:(topic:Topic)=>void;onOpenNote:(id:string)=>void;onOpenResource:(id:string)=>void;
}){
    const [editing,setEditing]=useState<Topic|null|undefined>(undefined);
    const topics=topicEvidence(state).filter(e=>subjectFilter===null||e.topic.subjectId===subjectFilter);
    const covered=topics.filter(e=>e.topic.status==="covered").length;
    const grouped=new Map<string,typeof topics>();
    for(const item of topics){
        const name=subjects.find(s=>s.id===item.topic.subjectId)?.name??"Unavailable subject";
        const key=`${name} · ${item.topic.chapter}`;grouped.set(key,[...(grouped.get(key)??[]),item]);
    }
    return <section className="ex-panel">
        <div className="ex-panel-head"><div><h2>Syllabus & chapters</h2><p>{covered} of {topics.length} topics marked covered. Coverage is your checklist, not measured mastery.</p></div><button className="ex-primary" type="button" disabled={!subjects.length} onClick={()=>setEditing(null)}><Plus size={15}/> Add topic</button></div>
        {editing!==undefined&&<TopicForm key={editing?.id??"new"} initial={editing} subjects={subjects} notes={notes} resources={resources} subjectFilter={subjectFilter} onSave={topic=>update(current=>upsertTopic(current,topic))} onClose={()=>setEditing(undefined)}/>}
        {!topics.length&&<p className="ex-empty">Add a chapter topic, link your study material, and start building its question bank.</p>}
        {[...grouped.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([name,entries])=><div key={name} className="ex-chapter"><h3>{name}</h3>
            <div className="ex-grid">{entries.map(e=><article className="ex-topic" key={e.topic.id}>
                <div className="ex-item-head"><h4>{e.topic.title}</h4><select aria-label={`Status for ${e.topic.title}`} value={e.topic.status} onChange={event=>update(current=>upsertTopic(current,{...e.topic,status:event.target.value as TopicStatus}))}>{Object.entries(statusNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div>
                <div className="ex-topic-metrics"><div><strong>{e.attempted}/{e.total}</strong><span>questions attempted</span></div><div><strong>{e.objectiveAnswered?Math.round(e.objectiveCorrect/e.objectiveAnswered*100)+"%":"—"}</strong><span>MCQ accuracy ({e.objectiveAnswered})</span></div><div><strong>{e.retryCount}</strong><span>to revisit</span></div></div>
                {e.writtenAssessed>0&&<p className="ex-muted">{e.writtenCorrect}/{e.writtenAssessed} written responses self-rated correct.</p>}
                {e.ungraded>0&&<p className="ex-muted">{e.ungraded} written response{e.ungraded===1?"":"s"} awaiting self-assessment in Results.</p>}
                {e.untested>0&&<p className="ex-muted">{e.untested} question{e.untested===1?"":"s"} with no submitted evidence.</p>}
                <div className="ex-actions">
                    {e.topic.noteId&&<button type="button" className="ex-link" disabled={!notes.some(n=>n.id===e.topic.noteId&&n.status==="active")} onClick={()=>onOpenNote(e.topic.noteId!)}><FileText size={14}/> Note</button>}
                    {e.topic.resourceId&&<button type="button" className="ex-link" disabled={!resources.some(r=>r.id===e.topic.resourceId)} onClick={()=>onOpenResource(e.topic.resourceId!)}><BookOpen size={14}/> Resource</button>}
                    <button className="ex-button" type="button" disabled={!e.total} onClick={()=>onPractice(e.topic)}>Practice topic <ArrowRight size={13}/></button>
                    <button className="ex-text" type="button" onClick={()=>setEditing(e.topic)}>Edit</button>
                    <button className="ex-text" type="button" onClick={()=>{if(window.confirm("Remove this topic? Historical attempts remain."))update(current=>removeTopic(current,e.topic.id));}}>Remove</button>
                </div>
            </article>)}</div></div>)}
    </section>;
}

function QuestionForm({initial,topics,onSave,onClose}:{initial:ExamQuestion|null;topics:Topic[];onSave:(question:ExamQuestion)=>boolean;onClose:()=>void}){
    const [topicId,setTopicId]=useState(initial?.topicId??topics[0]?.id??"");
    const [kind,setKind]=useState<"mcq"|"written">(initial?.kind??"mcq");
    const [prompt,setPrompt]=useState(initial?.prompt??"");
    const [choices,setChoices]=useState(initial?.kind==="mcq"?initial.choices.join("\n"):"");
    const [correctIndex,setCorrectIndex]=useState(String(initial?.kind==="mcq"?initial.correctIndex:0));
    const [marks,setMarks]=useState(String(initial?.kind==="mcq"?initial.marks:1));
    const [penalty,setPenalty]=useState(String(initial?.kind==="mcq"?initial.penalty:0));
    const [expected,setExpected]=useState(initial?.kind==="written"?initial.expectedAnswer:"");
    const [explanation,setExplanation]=useState(initial?.explanation??"");
    const [sourceKind,setSourceKind]=useState<SourceKind>(initial?.sourceKind??"original");
    const [sourceLabel,setSourceLabel]=useState(initial?.sourceLabel??"");
    const [year,setYear]=useState(initial?.year?String(initial.year):"");
    const [error,setError]=useState("");
    const options=choices.split("\n").map(s=>s.trim()).filter(Boolean);
    function submit(e:FormEvent){
        e.preventDefault();try{
            const topic=topics.find(t=>t.id===topicId);
            if(!topic)throw new Error("Choose an available topic.");
            const base={id:initial?.id??crypto.randomUUID(),revision:initial?.revision??1,topicId,subjectId:topic.subjectId,prompt:prompt.trim(),explanation:explanation.trim(),sourceKind,sourceLabel:sourceLabel.trim(),year:year?Number(year):null,...(initial?.documentSource?{documentSource:initial.documentSource}:{})};
            const q:ExamQuestion=kind==="mcq"?{...base,kind,choices:options,correctIndex:Number(correctIndex),marks:Number(marks),penalty:Number(penalty)}:{...base,kind,expectedAnswer:expected.trim()};
            assertQuestion(q);if(onSave(q))onClose();
        }catch(reason){setError(reason instanceof Error?reason.message:"Invalid question.");}
    }
    return <form className="ex-form" onSubmit={submit}>
        <h3>{initial?"Edit question (new revision)":"Add question"}</h3>
        <div className="ex-form-grid"><label>Topic<select value={topicId} required onChange={e=>setTopicId(e.target.value)}>{topics.map(t=><option key={t.id} value={t.id}>{t.chapter} · {t.title}</option>)}</select></label><label>Question type<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="mcq">Single-correct MCQ</option><option value="written">Written / problem solving</option></select></label></div>
        <label>Question prompt<textarea required rows={4} maxLength={2000} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Enter your own question or a question you have permission to use."/></label>
        {kind==="mcq"?<><label>Answer choices (one per line)<textarea required rows={5} value={choices} onChange={e=>setChoices(e.target.value)} placeholder={"First option\nSecond option\nThird option\nFourth option"}/></label>
            <label>Correct choice<select required value={correctIndex} onChange={e=>setCorrectIndex(e.target.value)}>{options.map((option,index)=><option key={index} value={index}>{String.fromCharCode(65+index)}. {option.slice(0,100)}</option>)}</select></label>
            <div className="ex-form-grid"><label>Marks for correct<input type="number" min=".01" max="1000" step=".01" required value={marks} onChange={e=>setMarks(e.target.value)}/></label><label>Deduction for incorrect (positive number)<input type="number" min="0" max={Number(marks)||1000} step=".01" required value={penalty} onChange={e=>setPenalty(e.target.value)}/></label></div>
        </>:<label>Reference answer / marking rubric<textarea rows={5} required maxLength={4000} value={expected} onChange={e=>setExpected(e.target.value)}/></label>}
        <label>Corrective explanation (optional)<textarea rows={3} maxLength={4000} value={explanation} onChange={e=>setExplanation(e.target.value)}/></label>
        <div className="ex-form-grid"><label>Source type<select value={sourceKind} onChange={e=>setSourceKind(e.target.value as SourceKind)}><option value="original">Original</option><option value="pyq">Previous-year question</option><option value="reference">Reference material</option></select></label><label>Exam year (optional)<input type="number" min={1900} max={2100} value={year} onChange={e=>setYear(e.target.value)}/></label></div>
        <label>Source / paper reference<input maxLength={240} value={sourceLabel} onChange={e=>setSourceLabel(e.target.value)} placeholder="Paper, question number, textbook or page"/></label>
        {initial&&<p className="ex-muted">Past attempts retain the exact previous question and answer key.</p>}
        {error&&<p role="alert" className="ex-alert">{error}</p>}
        <div className="ex-actions"><button className="ex-primary" type="submit">Save question</button><button className="ex-button" type="button" onClick={onClose}>Cancel</button></div>
    </form>;
}

function ImportForm({topics,update,onClose}:{topics:Topic[];update:ExamUpdate;onClose:()=>void}){
    const [topicId,setTopicId]=useState(topics[0]?.id??"");
    const [raw,setRaw]=useState("");
    const [preview,setPreview]=useState<ExamQuestion[]|null>(null);
    const [error,setError]=useState("");
    const validate=()=>{try{const topic=topics.find(t=>t.id===topicId);if(!topic)throw new Error("Choose a topic.");setPreview(parseQuestionImport(raw,topic));setError("");}catch(reason){setPreview(null);setError(reason instanceof Error?reason.message:"Invalid import.");}};
    return <div className="ex-form">
        <h3>Bulk import questions (JSON)</h3>
        <label>Import into topic<select value={topicId} onChange={e=>{setTopicId(e.target.value);setPreview(null);}}>{topics.map(t=><option key={t.id} value={t.id}>{t.chapter} · {t.title}</option>)}</select></label>
        <label>Question JSON<textarea rows={8} maxLength={300000} value={raw} onChange={e=>{setRaw(e.target.value);setPreview(null);}} placeholder="Paste an array of questions"/></label>
        <details><summary>JSON format and sample</summary><pre>{JSON.stringify([{kind:"mcq",prompt:"Which quantity is measured in seconds?",choices:["Time","Mass"],correctIndex:0,marks:1,penalty:0,sourceKind:"original",explanation:"Seconds measure time."},{kind:"written",prompt:"Explain why a measurement needs units.",expectedAnswer:"Units specify the quantity's measurement scale.",sourceKind:"original"}],null,2)}</pre><p className="ex-muted">Optional fields: explanation, sourceKind, sourceLabel and year. Correct choice uses a zero-based index. Import up to 100 records in one batch.</p></details>
        {error&&<p role="alert" className="ex-alert">{error}</p>}
        {preview&&<p role="status" className="ex-success">{preview.length} questions validated. Review the source data and confirm the complete batch.</p>}
        <div className="ex-actions"><button type="button" className="ex-button" onClick={validate}>Validate import</button><button type="button" className="ex-primary" disabled={!preview} onClick={()=>{if(preview&&update(current=>preview.reduce((next,q)=>upsertQuestion(next,q),current)))onClose();}}>Import {preview?.length??""} questions</button><button type="button" className="ex-button" onClick={onClose}>Cancel</button></div>
    </div>;
}

export function QuestionBankPanel({state,subjects,subjectFilter,update,onSyllabus,onOpenSource}:{state:ExamState;subjects:Subject[];subjectFilter:number|null;update:ExamUpdate;onSyllabus:()=>void;onOpenSource?:(source:PdfSourceRef)=>void}){
    const [editing,setEditing]=useState<ExamQuestion|null|undefined>(undefined);
    const [importing,setImporting]=useState(false);
    const [query,setQuery]=useState("");
    const [topicFilter,setTopicFilter]=useState("all");
    const [sourceFilter,setSourceFilter]=useState<"all"|SourceKind>("all");
    const topics=state.topics.filter(t=>(subjectFilter===null||t.subjectId===subjectFilter)&&subjects.some(s=>s.id===t.subjectId));
    const questions=useMemo(()=>state.questions.filter(q=>(subjectFilter===null||q.subjectId===subjectFilter)&&(topicFilter==="all"||q.topicId===topicFilter)&&(sourceFilter==="all"||q.sourceKind===sourceFilter)&&[q.prompt,q.sourceLabel].some(text=>text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))),[state.questions,subjectFilter,topicFilter,sourceFilter,query]);
    return <section className="ex-panel">
        <div className="ex-panel-head"><div><h2>Question bank</h2><p>Save your own questions, worked problems and previous-year paper references. Answers are supplied by you.</p></div><div className="ex-actions"><button type="button" className="ex-button" disabled={!topics.length} onClick={()=>{setEditing(undefined);setImporting(true);}}><Upload size={15}/> Import JSON</button><button type="button" className="ex-primary" disabled={!topics.length} onClick={()=>{setImporting(false);setEditing(null);}}><Plus size={15}/> Add question</button></div></div>
        {!topics.length&&<p className="ex-empty">Create a syllabus topic for this subject first. <button type="button" className="ex-link" onClick={onSyllabus}>Open syllabus <ArrowRight size={13}/></button></p>}
        {editing!==undefined&&<QuestionForm key={editing?.id??"new"} initial={editing} topics={topics} onSave={question=>update(current=>upsertQuestion(current,question))} onClose={()=>setEditing(undefined)}/>}
        {importing&&<ImportForm topics={topics} update={update} onClose={()=>setImporting(false)}/>}
        <div className="ex-filters"><label><Search size={15}/><input aria-label="Search questions" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search questions or source"/></label>
            <select aria-label="Filter by topic" value={topicFilter} onChange={e=>setTopicFilter(e.target.value)}><option value="all">All topics</option>{topics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
            <select aria-label="Filter by source" value={sourceFilter} onChange={e=>setSourceFilter(e.target.value as typeof sourceFilter)}><option value="all">All sources</option><option value="pyq">Previous-year</option><option value="original">Original</option><option value="reference">Reference</option></select>
        </div>
        <p className="ex-muted">{questions.length} matching question{questions.length===1?"":"s"}</p>
        {!questions.length&&<p className="ex-empty">No questions match your selection.</p>}
        <div className="ex-list">{questions.map(q=><article key={q.id} className="ex-item">
            <div className="ex-item-head"><div><small>{state.topics.find(t=>t.id===q.topicId)?.title??"Removed topic"} · {q.kind==="mcq"?"MCQ":"Written"} · Revision {q.revision}</small><h3>{q.prompt}</h3></div></div>
            <p className="ex-muted">{sourceText(q)}{q.kind==="mcq"?` · +${q.marks} / −${q.penalty} marks`:" · Self-assessed"}</p>
            <div className="ex-actions">{q.documentSource&&onOpenSource&&<button type="button" className="ex-link" onClick={()=>onOpenSource(q.documentSource!)}><FileText size={14}/> Open PDF source</button>}<button type="button" className="ex-button" disabled={!topics.some(t=>t.id===q.topicId)} onClick={()=>{setImporting(false);setEditing(q);}}>Edit</button><button type="button" className="ex-text" onClick={()=>{if(window.confirm("Remove this question from the bank? Existing sessions and results keep their saved copy."))update(current=>removeQuestion(current,q.id));}}>Remove</button></div>
        </article>)}</div>
    </section>;
}
