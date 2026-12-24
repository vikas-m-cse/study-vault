import type { PdfSourceRef } from "../types/document";
import { useState, type FormEvent } from "react";
import { Clock3, Flag, ArrowRight, ArrowLeft } from "lucide-react";
import { answerQuestion, eligibleQuestions, MAX_ANSWER_LENGTH, MAX_SESSION_QUESTIONS, mistakeQueue, moveQuestion, outcome, questionKey, ratePracticeWritten, rateSubmittedWritten, responseFor, revealPracticeFeedback, scoreAttempt, sourceText, setResponseConfidence, toggleFlag, type ExamItem, type ExamSession, type ExamState, type Rating, type Response, type SessionConfig, type SourceKind } from "../services/examCore";
import type { ExamUpdate } from "./ExamBank";

const names={correct:"Correct",partial:"Partially correct",incorrect:"Incorrect",unanswered:"Unanswered",ungraded:"Not self-assessed"};
function elapsed(seconds:number){const m=Math.floor(seconds/60);return m+":"+String(seconds%60).padStart(2,"0");}
function Feedback({item,response,onRate}:{item:ExamItem;response:Response;onRate?:(rating:Rating)=>void}){
    const result=outcome(item,response);
    return <div className="ex-feedback"><strong className={"ex-outcome ex-"+result}>{names[result]}</strong>
        <p><b>{item.kind==="mcq"?"Correct answer":"Reference answer"}:</b> {item.kind==="mcq"?item.choices[item.correctIndex]:item.expectedAnswer}</p>
        {item.explanation&&<p><b>Explanation:</b> {item.explanation}</p>}
        {item.kind==="written"&&response.answer!==null&&onRate&&<div><p>Compare your answer to the reference, then assess your own response.</p><div className="ex-actions">{(["correct","partial","incorrect"] as Rating[]).map(r=><button key={r} type="button" className={response.rating===r?"ex-primary":"ex-button"} aria-pressed={response.rating===r} onClick={()=>onRate(r)}>{names[r]}</button>)}</div></div>}
    </div>;
}

export function PracticeSetup({state,subjectFilter,focusTopicId,onStart}:{state:ExamState;subjectFilter:number|null;focusTopicId:string|null;onStart:(config:SessionConfig)=>void}){
    const [mode,setMode]=useState<SessionConfig["mode"]>("practice");
    const [topicId,setTopicId]=useState(focusTopicId??"");
    const [source,setSource]=useState<"all"|SourceKind>("all");
    const [kind,setKind]=useState<SessionConfig["kind"]>("all");
    const [count,setCount]=useState(10);
    const [timed,setTimed]=useState(false);
    const [duration,setDuration]=useState(30);
    const topics=state.topics.filter(t=>subjectFilter===null||t.subjectId===subjectFilter);
    const scope={subjectId:subjectFilter,topicId:topics.some(t=>t.id===topicId)?topicId:null,source,kind};
    const available=eligibleQuestions(state,scope).length;
    const actualCount=Math.min(count,available,MAX_SESSION_QUESTIONS);
    const submit=(e:FormEvent)=>{e.preventDefault();if(actualCount>0)onStart({...scope,mode,count:actualCount,durationMinutes:mode==="mock"||timed?duration:null});};
    return <form className="ex-panel ex-form" onSubmit={submit}>
        <h2>Build your session</h2>
        <div className="ex-mode-grid"><button type="button" className={"ex-mode "+(mode==="practice"?"is-active":"")} aria-pressed={mode==="practice"} onClick={()=>setMode("practice")}><strong>Retrieval practice</strong><span>Check answers after trying; revisit mistakes first.</span></button><button type="button" className={"ex-mode "+(mode==="mock"?"is-active":"")} aria-pressed={mode==="mock"} onClick={()=>setMode("mock")}><strong>Mock examination</strong><span>Timed, shuffled, with feedback only after submission.</span></button></div>
        <label>Topic<select value={scope.topicId??""} onChange={e=>setTopicId(e.target.value)}><option value="">All topics in scope</option>{topics.map(t=><option key={t.id} value={t.id}>{t.chapter} / {t.title}</option>)}</select></label>
        <div className="ex-form-grid"><label>Question source<select value={source} onChange={e=>setSource(e.target.value as typeof source)}><option value="all">All sources</option><option value="original">Original</option><option value="pyq">Previous-year</option><option value="reference">Reference</option></select></label><label>Question type<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="all">All types</option><option value="mcq">Multiple choice</option><option value="written">Written</option></select></label></div>
        <div className="ex-form-grid"><label>Question count ({available} available)<input type="number" min={1} max={Math.max(1,Math.min(available,MAX_SESSION_QUESTIONS))} required value={available?actualCount:1} onChange={e=>setCount(Number(e.target.value))} /></label>{(mode==="mock"||timed)&&<label>Time limit (minutes)<input type="number" min={1} max={180} required value={duration} onChange={e=>setDuration(Number(e.target.value))}/></label>}</div>
        {mode==="practice"&&<label className="ex-check"><input type="checkbox" checked={timed} onChange={e=>setTimed(e.target.checked)}/> Set a time limit</label>}
        {mode==="mock"&&<p className="ex-muted">The clock continues if you leave this page. Only saved responses count when time expires.</p>}
        {!available&&<p className="ex-muted">No matching questions. Add questions to the question bank or change the filters.</p>}
        <div className="ex-actions"><button className="ex-primary" type="submit" disabled={!available||actualCount<1}>Start {mode==="mock"?"mock exam":"practice"} <ArrowRight size={16}/></button></div>
    </form>;
}

export function ActiveExamSession({session,now,update,onSubmit}:{session:ExamSession;now:number;update:ExamUpdate;onSubmit:()=>void}){
    const item=session.items[session.index],key=questionKey(item),response=responseFor(session,item);
    const expired=session.deadlineAt!==null&&now>=session.deadlineAt;
    const answered=session.items.filter(i=>responseFor(session,i).answer!==null).length;
    const locked=expired||response.checked;
    const act=(answer:number|string|null)=>update(s=>answerQuestion(s,session.id,key,answer,Date.now()));
    function move(index:number){update(s=>moveQuestion(s,session.id,index,Date.now()));}
    return <section className="ex-panel ex-session">
        <div className="ex-section-head"><div><h2>{session.title}</h2><p className="ex-muted">{answered} / {session.items.length} answered · {session.flags.length} flagged · responses saved on this device</p></div>{session.deadlineAt!==null&&<div className={"ex-timer "+(expired?"ex-incorrect":"")}><Clock3 size={18}/><span aria-label="Time remaining">{elapsed(Math.max(0,Math.ceil((session.deadlineAt-now)/1000)))}</span></div>}</div>
        <div className="ex-progress"><span style={{width:100*answered/session.items.length+"%"}}/></div>
        {expired&&<p className="ex-alert" role="alert">Time is up. Submit saved answers if automatic submission has not completed.</p>}
        <div className="ex-question-nav">{session.items.map((q,i)=>{const k=questionKey(q);return <button key={k} type="button" disabled={expired} aria-label={"Question "+(i+1)+(responseFor(session,q).answer!==null?", answered":", unanswered")+(session.flags.includes(k)?", flagged":"")} aria-current={i===session.index?"step":undefined} className={(session.index===i?"is-current ":"")+(responseFor(session,q).answer!==null?"is-answered ":"")+(session.flags.includes(k)?"is-flagged":"")} onClick={()=>move(i)}>{i+1}</button>;})}</div>
        <div className="ex-question-meta"><span>Question {session.index+1} of {session.items.length} · {item.chapter} / {item.topicTitle}</span><button className="ex-button" type="button" disabled={expired} aria-pressed={session.flags.includes(key)} onClick={()=>update(s=>toggleFlag(s,session.id,key,Date.now()))}><Flag size={15}/> {session.flags.includes(key)?"Unflag":"Flag"}</button></div>
        <p className="ex-muted">{sourceText(item)}{item.kind==="mcq"?" · +"+item.marks+" / −"+item.penalty+" marks":" · Written response"}</p>
        <h3 className="ex-prompt">{item.prompt}</h3>
        {item.kind==="mcq"?<fieldset className="ex-options" disabled={locked}><legend className="ex-sr-only">Choose an answer</legend>{item.choices.map((choice,i)=><label key={i} className={response.answer===i?"is-selected":""}><input type="radio" name="exam-answer" checked={response.answer===i} onChange={()=>act(i)}/><span>{choice}</span></label>)}</fieldset>:<label className="ex-written">Your answer<textarea value={typeof response.answer==="string"?response.answer:""} maxLength={MAX_ANSWER_LENGTH} rows={7} disabled={locked} onChange={e=>act(e.target.value)} placeholder="Recall the answer before looking at the reference."/></label>}
        {item.kind==="mcq"&&!locked&&response.answer!==null&&<label className="analytics-confidence"><span>Confidence before feedback (optional)</span><select aria-label="Pre-feedback MCQ confidence" value={response.confidenceBefore??""} onChange={e=>update(s=>setResponseConfidence(s,session.id,key,e.target.value===""?null:Number(e.target.value),Date.now()))}><option value="">Skip confidence</option>{[0,25,50,75,100].map(n=><option value={n} key={n}>{n}%</option>)}</select><small>How confident are you that your selected answer is correct?</small></label>}
        <div className="ex-actions">{!locked&&response.answer!==null&&<button className="ex-button" type="button" onClick={()=>act(null)}>Clear answer</button>}{session.mode==="practice"&&!locked&&<button className="ex-primary" type="button" onClick={()=>update(s=>revealPracticeFeedback(s,session.id,key,Date.now()))}>{response.answer===null?"I don't know — reveal answer":"Check answer"}</button>}</div>
        {session.mode==="practice"&&response.checked&&<Feedback item={item} response={response} onRate={expired?undefined:r=>update(s=>ratePracticeWritten(s,session.id,key,r,Date.now()))}/>}
        <div className="ex-session-footer"><div className="ex-actions"><button type="button" className="ex-button" disabled={expired||session.index===0} onClick={()=>move(session.index-1)}><ArrowLeft size={15}/> Previous</button><button type="button" className="ex-button" disabled={expired||session.index===session.items.length-1} onClick={()=>move(session.index+1)}>Next <ArrowRight size={15}/></button></div><button className="ex-primary" type="button" onClick={onSubmit}>Submit {session.mode==="mock"?"exam":"practice"}</button></div>
    </section>;
}

export function ExamResults({state,selectedId,onSelect,update,onRetry,onOpenSource}:{state:ExamState;selectedId:string|null;onSelect:(id:string)=>void;update:ExamUpdate;onRetry:(items:ExamItem[])=>void;onOpenSource?:(source:PdfSourceRef)=>void}){
    const attempt=state.attempts.find(a=>a.id===selectedId)??state.attempts.at(-1);
    if(!attempt)return <section className="ex-panel"><h2>No results yet</h2><p className="ex-muted">Complete a practice session or mock exam to see your results.</p></section>;
    const metrics=scoreAttempt(attempt);
    const retry=attempt.items.filter(i=>["incorrect","partial","unanswered"].includes(outcome(i,responseFor(attempt,i))));
    return <section className="ex-panel"><div className="ex-section-head"><div><h2>Attempt results</h2><p className="ex-muted">{attempt.title} · {new Date(attempt.submittedAt).toLocaleString()} · {elapsed(Math.floor((attempt.submittedAt-attempt.startedAt)/1000))} · {attempt.submitReason==="timeout"?"Time expired":"Submitted"}</p></div></div>
        <label className="ex-written">Attempt history<select value={attempt.id} onChange={e=>onSelect(e.target.value)}>{[...state.attempts].reverse().map(a=><option key={a.id} value={a.id}>{a.title} · {new Date(a.submittedAt).toLocaleString()}</option>)}</select></label>
        <div className="ex-score-grid"><div><span>Objective score</span><strong>{metrics.objective.max?metrics.objective.score+" / "+metrics.objective.max:"No MCQs"}</strong><p>{metrics.objective.correct} correct · {metrics.objective.incorrect} incorrect · {metrics.objective.unanswered} blank</p></div><div><span>Written · self-assessed</span><strong>{metrics.written.correct} correct</strong><p>{metrics.written.partial} partial · {metrics.written.incorrect} incorrect · {metrics.written.unanswered} blank · {metrics.written.ungraded} ungraded</p></div></div>
        <div className="ex-actions"><button type="button" className="ex-primary" disabled={retry.length===0||Boolean(state.active)} onClick={()=>onRetry(retry)}>Retry {retry.length} missed questions</button></div>
        <h3>Question breakdown</h3>{attempt.items.map((item,index)=>{const key=questionKey(item),response=responseFor(attempt,item);return <details key={key} className="ex-result"><summary><span>{index+1}. {item.prompt}</span><b className={"ex-outcome ex-"+outcome(item,response)}>{names[outcome(item,response)]}</b></summary><div className="ex-result-body"><p className="ex-muted">{item.chapter} / {item.topicTitle} · {sourceText(item)} · version {item.revision}</p>{item.documentSource&&onOpenSource&&<button type="button" className="ex-link" onClick={()=>onOpenSource(item.documentSource!)}>Open PDF source · Page {item.documentSource.page}</button>}<p><b>Your answer:</b> {response.answer===null?"Not answered":item.kind==="mcq"?item.choices[Number(response.answer)]:String(response.answer)}</p><Feedback item={item} response={response} onRate={r=>update(s=>rateSubmittedWritten(s,attempt.id,key,r))}/></div></details>;})}
    </section>;
}

export function MistakePanel({state,subjectFilter,onRetry}:{state:ExamState;subjectFilter:number|null;onRetry:(items:ExamItem[])=>void}){
    const mistakes=mistakeQueue(state).filter(e=>subjectFilter===null||e.item.subjectId===subjectFilter);
    return <section className="ex-panel"><div className="ex-section-head"><div><h2>Mistake notebook</h2><p className="ex-muted">Latest missed, partial, or blank responses for each question version. Correct retries clear them.</p></div><button className="ex-primary" type="button" disabled={!mistakes.length||Boolean(state.active)} onClick={()=>onRetry(mistakes.slice(0,MAX_SESSION_QUESTIONS).map(e=>e.item))}>Retry {Math.min(MAX_SESSION_QUESTIONS,mistakes.length)}</button></div>
        {!mistakes.length&&<p className="ex-muted">No questions need retry in this scope.</p>}
        {mistakes.map(e=><article className="ex-list-card" key={questionKey(e.item)}><div><span className="ex-muted">{e.item.chapter} / {e.item.topicTitle} · {sourceText(e.item)}{e.historical?" · Historical version":""}</span><h3>{e.item.prompt}</h3><span className={"ex-outcome ex-"+e.outcome}>{names[e.outcome]}</span></div><button type="button" className="ex-button" disabled={Boolean(state.active)} onClick={()=>onRetry([e.item])}>Retry <ArrowRight size={15}/></button></article>)}
    </section>;
}
