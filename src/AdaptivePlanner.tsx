import { useEffect, useMemo, useState, type FormEvent, type CSSProperties } from "react";
import { ArrowRight, BookOpen, BrainCircuit, CalendarDays, Check, ChevronRight, Clock3, Flag, Plus, RefreshCw, Settings2, Target, Undo2 } from "lucide-react";
import type { Subject } from "./Subjects";
import { addDays, buildStudyPlan, daysBetween, emptyPlannerState, localDateKey, MAX_DAILY_MINUTES, targetForDay, type PlannedSession, type PlannerSettings, type PlannerState, type StudyGoal } from "./services/adaptivePlanner";
import { loadPlannerEvidence, loadPlannerState, savePlannerState, type PlannerEvidence } from "./services/plannerStorage";
import "./adaptive-planner.css";

type Props = { subjects: Subject[]; onOpenReview: (ids: string[]) => void; onOpenSubject: (id: number) => void; onOpenTimetable: () => void; onOpenFocus: () => void; onOpenExamTopic?: (subjectId:number,topicId:string)=>void; };
const dayLabels = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const weekOrder = [1,2,3,4,5,6,0];
const formatDate = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined,options);
const minuteLabel = (minutes: number) => minutes<60 ? `${minutes}m` : `${Math.floor(minutes/60)}h${minutes%60? ` ${minutes%60}m`:""}`;
const initialState = () => {
    try { return { state: loadPlannerState(), issue: "" }; }
    catch(error) { return { state: emptyPlannerState(), issue: error instanceof Error?error.message:"Could not open the planner." }; }
};

function GoalForm({ initial, subjects, today, onSave, onClose }: { initial: StudyGoal | null; subjects: Subject[]; today: string; onSave: (goal: StudyGoal) => boolean; onClose: () => void; }) {
    const [title,setTitle]=useState(initial?.title??"");
    const [subjectId,setSubjectId]=useState(String(initial?.subjectId??subjects[0]?.id??""));
    const [examDate,setExamDate]=useState(initial?.examDate??addDays(today,14));
    const [minutes,setMinutes]=useState(String(initial?.targetMinutes??180));
    const [difficulty,setDifficulty]=useState<StudyGoal["difficulty"]>(initial?.difficulty??3);
    const [readiness,setReadiness]=useState(initial?.readiness??50);
    const [error,setError]=useState("");
    function submit(event: FormEvent) {
        event.preventDefault();
        if (!title.trim() || subjectId==="" || !subjects.some(s=>s.id===Number(subjectId))) { setError("Choose a subject and enter an exam name."); return; }
        const amount=Number(minutes);
        if (!Number.isInteger(amount)||amount<1||amount>100000||!examDate||(!initial&&examDate<today)) { setError("Enter a valid exam date and estimated study minutes."); return; }
        if (onSave({id:initial?.id??crypto.randomUUID(),title:title.trim(),subjectId:Number(subjectId),examDate,targetMinutes:amount,difficulty,readiness})) onClose();
    }
    return <form className="ap-form" onSubmit={submit}>
        <h3>{initial?"Edit exam goal":"New exam goal"}</h3>
        <label>Exam or deadline<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Control Systems final" maxLength={160} required /></label>
        <label>Subject<select value={subjectId} onChange={e=>setSubjectId(e.target.value)} required><option value="">Choose subject</option>{subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <div className="ap-form-grid"><label>Exam date<input type="date" value={examDate} min={initial?undefined:today} onChange={e=>setExamDate(e.target.value)} required /></label>
        <label>Estimated work (minutes)<input type="number" min="1" max="100000" step="1" value={minutes} onChange={e=>setMinutes(e.target.value)} required /></label></div>
        <label>Difficulty<select value={difficulty} onChange={e=>setDifficulty(Number(e.target.value) as StudyGoal["difficulty"])}>
            <option value={1}>1 — Easy</option><option value={2}>2 — Manageable</option><option value={3}>3 — Moderate</option><option value={4}>4 — Challenging</option><option value={5}>5 — Most difficult</option>
        </select></label>
        <label>Self-rated preparation <strong>{readiness}%</strong><input aria-label="Self-rated preparation" type="range" min={0} max={100} step={5} value={readiness} onChange={e=>setReadiness(Number(e.target.value))} /></label>
        <p className="ap-hint">Estimate only the work you intend to do. Preparation is your own assessment, not a predicted grade.</p>
        {error&&<p role="alert" className="ap-alert">{error}</p>}
        <div className="ap-actions"><button className="ap-primary" type="submit">Save exam goal</button><button className="ap-button" type="button" onClick={onClose}>Cancel</button></div>
    </form>;
}

function Availability({ settings, onSave, onOpenTimetable }: { settings: PlannerSettings; onSave: (settings: PlannerSettings) => boolean; onOpenTimetable: () => void; }) {
    const [draft,setDraft]=useState(settings);
    const [saved,setSaved]=useState(false);
    const patch=(value: Partial<PlannerSettings>)=>{setDraft(old=>({...old,...value}));setSaved(false);};
    return <form className="ap-availability" onSubmit={event=>{event.preventDefault();setSaved(onSave(draft));}}>
        <h2><Settings2 size={17}/> Availability</h2>
        <p className="ap-hint">Daily focused-study allowance, after classes and other commitments. Zero means a day off.</p>
        <div className="ap-week-inputs">{weekOrder.map(index=><label key={index}>{dayLabels[index]}<input aria-label={`${dayLabels[index]} study minutes`} type="number" min={0} max={MAX_DAILY_MINUTES} step={1} required value={Number.isNaN(draft.minutesByWeekday[index])?"":draft.minutesByWeekday[index]} onChange={e=>{
            const next=[...draft.minutesByWeekday]; next[index]=e.target.value===""?NaN:Number(e.target.value);patch({minutesByWeekday:next});
        }}/></label>)}</div>
        <div className="ap-form-grid"><label>Block size<select value={draft.sessionMinutes} onChange={e=>patch({sessionMinutes:Number(e.target.value) as PlannerSettings["sessionMinutes"]})}><option value={15}>15 min</option><option value={25}>25 min</option><option value={50}>50 min</option></select></label>
        <label>Preview<select value={draft.horizon} onChange={e=>patch({horizon:Number(e.target.value) as PlannerSettings["horizon"]})}><option value={7}>7 days</option><option value={14}>14 days</option></select></label></div>
        <label>Maximum new recall concepts per day<input type="number" min={0} max={50} required value={Number.isNaN(draft.maxNewConcepts)?"":draft.maxNewConcepts} onChange={e=>patch({maxNewConcepts:e.target.value===""?NaN:Number(e.target.value)})}/></label>
        <label className="ap-checkbox"><input type="checkbox" checked={draft.useTimetable} onChange={e=>patch({useTimetable:e.target.checked})}/> Cap by saved timetable study blocks</label>
        <div className="ap-actions"><button className="ap-primary" type="submit">Save availability</button><button className="ap-link" type="button" onClick={onOpenTimetable}>Open timetable <ArrowRight size={13}/></button></div>
        {saved&&<p className="ap-success" role="status">Availability saved.</p>}
    </form>;
}

export default function AdaptivePlanner({ subjects,onOpenReview,onOpenSubject,onOpenTimetable,onOpenFocus,onOpenExamTopic }: Props) {
    const [initial]=useState(initialState);
    const [state,setState]=useState(initial.state);
    const [evidence,setEvidence]=useState<PlannerEvidence|null>(null);
    const [loadError,setLoadError]=useState("");
    const [status,setStatus]=useState("");
    const [now,setNow]=useState(Date.now);
    const today=localDateKey(now);
    const [selectedDate,setSelectedDate]=useState(today);
    const [editing,setEditing]=useState<StudyGoal|null|undefined>(undefined);
    const [logTarget,setLogTarget]=useState<{ goalId: string; minutes: string }|null>(null);
    const [availabilityOpen,setAvailabilityOpen]=useState(false);
    const [dayBudget,setDayBudget]=useState<{date:string;value:string}|null>(null);
    const [refreshId,setRefreshId]=useState(0);
    useEffect(()=>{
        const timer=window.setInterval(()=>setNow(Date.now()),30000);
        const refresh=()=>{setNow(Date.now());setRefreshId(i=>i+1);};
        window.addEventListener("focus",refresh);window.addEventListener("studyvault:learning-updated",refresh);
        return ()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("studyvault:learning-updated",refresh);};
    },[]);
    useEffect(()=>{
        let active=true;
        void loadPlannerEvidence().then(next=>{if(active){setEvidence(next);setLoadError("");}}).catch(error=>{if(active){setEvidence(null);setLoadError(error instanceof Error?error.message:"Study evidence could not load.");}});
        return ()=>{active=false;};
    },[today,refreshId]);
    const plan=useMemo(()=>evidence?buildStudyPlan({state,today,now,subjects,...evidence}):null,[state,today,now,subjects,evidence]);
    const day=plan?.days.find(d=>d.date===selectedDate)??plan?.days[0];
    const todayPlan=plan?.days[0];
    const names=new Map(subjects.map(s=>[s.id,s.name]));
    const todayTarget=state.targets.find(t=>t.date===today);
    const todayDeferred=state.deferred.filter(d=>d.date===today);
    function commit(next:PlannerState):boolean {
        if(initial.issue){setStatus(initial.issue);return false;}
        try{savePlannerState(next);setState(next);setStatus("");return true;}
        catch(error){setStatus(error instanceof Error?error.message:"Could not save the planner. Your previous plan is retained.");return false;}
    }
    function saveGoal(goal:StudyGoal):boolean {
        return commit({...state,goals:[...state.goals.filter(g=>g.id!==goal.id),goal]});
    }
    function removeGoal(goal:StudyGoal) {
        if(!window.confirm(`Remove "${goal.title}" from your active planner? Its logged study time will be retained.`))return;
        commit({...state,goals:state.goals.filter(g=>g.id!==goal.id),deferred:state.deferred.filter(d=>d.goalId!==goal.id)});
    }
    function updateDayAllowance(date:string) {
        const current=state.settings.dateOverrides[date]??state.settings.minutesByWeekday[new Date(date+"T12:00:00").getDay()];
        setDayBudget({date,value:String(current)});
    }
    function saveDayAllowance(event:FormEvent) {
        event.preventDefault();
        if(!dayBudget)return;
        const minutes=Number(dayBudget.value);
        if(!dayBudget.value.trim()||!Number.isInteger(minutes)||minutes<0||minutes>MAX_DAILY_MINUTES){setStatus("Enter whole study minutes from 0 to 720.");return;}
        if(commit({...state,settings:{...state.settings,dateOverrides:{...state.settings.dateOverrides,[dayBudget.date]:minutes}}}))setDayBudget(null);
    }
    function resetDayAllowance(date:string) {
        const overrides={...state.settings.dateOverrides};delete overrides[date];
        commit({...state,settings:{...state.settings,dateOverrides:overrides}});
    }
    function startLog(goalId:string,minutes:number) {setSelectedDate(today);setLogTarget({goalId,minutes:String(minutes)});}
    function logStudy(event:FormEvent) {
        event.preventDefault();
        const goal=state.goals.find(g=>g.id===logTarget?.goalId);
        const minutes=Number(logTarget?.minutes);
        if(!goal||!Number.isInteger(minutes)||minutes<1||minutes>MAX_DAILY_MINUTES){setStatus("Enter a valid number of study minutes.");return;}
        if(commit({...state,logs:[...state.logs,{id:crypto.randomUUID(),goalId:goal.id,title:goal.title,subjectId:goal.subjectId,date:localDateKey(),minutes}]}))setLogTarget(null);
    }
    function defer(session:PlannedSession) {
        if(!session.goalId||session.date!==today)return;
        if(!window.confirm("Move all remaining work for this goal off today? The planner will redistribute it before the exam where capacity allows."))return;
        commit({...state,deferred:[...state.deferred.filter(d=>d.date!==today||d.goalId!==session.goalId),{date:today,goalId:session.goalId}]});
    }
    const unallocatedGoals=plan?.goals.filter(g=>g.capacityShortfall>0&&g.remaining>0)??[];
    const recentLogs=state.logs.filter(log=>log.date>=addDays(today,-6)&&log.date<=today).slice().reverse();
    return <div className="ap-page">
        <header className="ap-heading">
            <div><h1>Study <em>Planner.</em></h1><p>Plan around your exam deadlines, recall schedule and time you actually have.</p></div>
            <div className="ap-actions"><button className="ap-button" type="button" onClick={()=>{setNow(Date.now());setRefreshId(i=>i+1);}}><RefreshCw size={15}/> Refresh evidence</button><button className="ap-primary" type="button" disabled={Boolean(initial.issue)||subjects.length===0} onClick={()=>setEditing(null)}><Plus size={17}/> Exam goal</button></div>
        </header>
        {initial.issue&&<p role="alert" className="ap-alert">{initial.issue} Planner changes are disabled. Export your workspace and inspect the saved data.</p>}
        {status&&<p role="alert" className="ap-alert">{status}</p>}
        {evidence?.reviewEvidenceUnavailable&&<p role="alert" className="ap-alert">Recent review outcomes could not load. Schedule dates still guide review priority; missing ratings are not treated as failures.</p>}
        {evidence?.examEvidenceUnavailable&&<p role="alert" className="ap-alert">Exam evidence could not load. The planner still uses your other study evidence.</p>}
        {loadError&&<p role="alert" className="ap-alert">{loadError} The adaptive schedule is unavailable until evidence can be loaded.</p>}
        {plan&&todayPlan&&<section className="ap-summary" aria-label="Today's planning summary">
            <article><Clock3 size={18}/><span>Today's study budget</span><strong>{minuteLabel(todayPlan.capacity)}</strong><small>{minuteLabel(todayPlan.logged+todayPlan.reviewedEstimate)} recorded/estimated used</small></article>
            <article><Target size={18}/><span>Planned remaining today</span><strong>{minuteLabel(todayPlan.planned)}</strong><small>{todayPlan.sessions.length} session{todayPlan.sessions.length===1?"":"s"} · {minuteLabel(todayPlan.unallocated)} unallocated</small></article>
            <article><BrainCircuit size={18}/><span>Scheduled reviews due now</span><strong>{plan.reviewDueToday}</strong><small>{plan.newConcepts} first-recall concepts available</small></article>
            <article><Flag size={18}/><span>Active exam workload</span><strong>{minuteLabel(plan.goals.filter(g=>!g.deadlineReached).reduce((n,g)=>n+g.remaining,0))}</strong><small>{state.goals.filter(g=>g.examDate>today).length} upcoming goals</small></article>
        </section>}
        {plan&&<div className="ap-notices">
            {unallocatedGoals.length>0&&<p className="ap-alert" role="status"><Flag size={16}/><span>{unallocatedGoals.length} goal{unallocatedGoals.length===1?" has":"s have"} estimated workload that may not fit before the deadline. Revisit scope or availability.</span></p>}
            {plan.unplannedReviews>0&&<p className="ap-alert" role="status"><BrainCircuit size={16}/><span>{plan.unplannedReviews} scheduled review concept{plan.unplannedReviews===1?" is":"s are"} not allocated within this preview. They remain in Review.</span></p>}
            {plan.unplannedNew>0&&<p className="ap-hint">{plan.unplannedNew} first-recall concepts are outside this preview; older scheduled reviews and exam preparation take precedence.</p>}
            {plan.missedTargetMinutes>0&&<p className="ap-hint"><Undo2 size={15}/> {minuteLabel(plan.missedTargetMinutes)} from saved targets in the past week was not logged. Unfinished exam work has been redistributed within remaining capacity.</p>}
            {plan.timetableUnavailable&&<p className="ap-hint">No timetable has been saved. Using your configured availability until you save one.</p>}
            {todayPlan&&todayPlan.excessRecorded>0&&<p className="ap-alert" role="status">Today's logged work and estimated recall exceed the selected allowance by {minuteLabel(todayPlan.excessRecorded)}. No further work is allocated today.</p>}
        </div>}
        <div className="ap-layout">
            <section className="ap-main">
                <div className="ap-panel">
                    <div className="ap-panel-head"><div><h2><CalendarDays size={19}/> {state.settings.horizon}-day study plan</h2><p>Work is assigned by day, not booked at clock times.</p></div></div>
                    {!plan&&!loadError&&<p role="status" className="ap-empty">Reading notes, practice history and availability…</p>}
                    {plan&&day&&<><div className="ap-days" role="group" aria-label="Plan dates">
                        {plan.days.map(d=><button key={d.date} type="button" aria-pressed={d.date===day.date} className={d.date===day.date?"active":""} onClick={()=>setSelectedDate(d.date)}>
                            <span>{d.date===today?"Today":formatDate(d.date,{weekday:"short"})}</span><strong>{formatDate(d.date,{month:"short",day:"numeric"})}</strong>
                            <small>{minuteLabel(d.planned)}</small><i style={{"--fill":`${d.capacity?Math.min(100,(d.planned+d.logged+d.reviewedEstimate)/d.capacity*100):0}%`} as CSSProperties}/>
                        </button>)}
                    </div>
                    <div className="ap-day-head"><div><h3>{day.date===today?"Today's sessions":formatDate(day.date,{weekday:"long",month:"long",day:"numeric"})}</h3><p>{minuteLabel(day.planned)} planned · {minuteLabel(day.capacity)} allowance</p></div>
                        {day.date===today&&!initial.issue&&<button type="button" className="ap-button" disabled={!day.sessions.some(s=>s.kind==="study")&&!day.logged} onClick={()=>commit({...state,targets:[...state.targets.filter(t=>t.date!==today),targetForDay(day,state.logs)]})}>{todayTarget?"Update today's target":"Save today's target"}</button>}
                    </div>
                    <div className="ap-actions ap-day-budget"><button type="button" className="ap-link" disabled={Boolean(initial.issue)} onClick={()=>updateDayAllowance(day.date)}>Adjust day allowance</button>{state.settings.dateOverrides[day.date]!==undefined&&<button type="button" className="ap-text" disabled={Boolean(initial.issue)} onClick={()=>resetDayAllowance(day.date)}>Reset to recurring allowance</button>}</div>
                    {dayBudget?.date===day.date&&<form className="ap-logform" onSubmit={saveDayAllowance}><label>Total study allowance for this date (minutes)<input type="number" min={0} max={MAX_DAILY_MINUTES} required value={dayBudget.value} onChange={e=>setDayBudget({...dayBudget,value:e.target.value})}/></label><small>Include work already recorded. The saved timetable cap still applies if enabled.</small><div className="ap-actions"><button type="submit" className="ap-primary">Save day allowance</button><button type="button" className="ap-button" onClick={()=>setDayBudget(null)}>Cancel</button></div></form>}
                    {day.date===today&&todayTarget&&<p className="ap-hint"><Check size={14}/> Target saved for {minuteLabel(todayTarget.goals.reduce((n,g)=>n+g.minutes,0))} of exam work.</p>}
                    {day.date!==today&&<p className="ap-hint">Future preview; it may change after your next review or recorded study session.</p>}
                    {logTarget&&day.date===today&&<form className="ap-logform" onSubmit={logStudy}>
                        <label>Minutes studied for {state.goals.find(g=>g.id===logTarget.goalId)?.title}<input type="number" min={1} max={MAX_DAILY_MINUTES} required value={logTarget.minutes} onChange={e=>setLogTarget({...logTarget,minutes:e.target.value})}/></label>
                        <div className="ap-actions"><button className="ap-primary" type="submit">Record study</button><button className="ap-button" type="button" onClick={()=>setLogTarget(null)}>Cancel</button></div><small>Self-reported study time, not a measured mastery result.</small>
                    </form>}
                    <div className="ap-sessions">{day.sessions.length===0&&<p className="ap-empty">{day.capacity===0?"Rest day or no available study time.":day.logged+day.reviewedEstimate>=day.capacity?"Today's allowance is used.":"No work has been allocated for this day. Add an exam goal or prepare active notes."}</p>}
                    {day.sessions.map(session=><article className="ap-session" key={session.id}>
                        <div className={`ap-session-icon ${session.kind}`}>{session.kind==="study"?<BookOpen size={19}/>:<BrainCircuit size={19}/>}</div>
                        <div className="ap-session-copy"><span>{session.kind==="study"?"Exam preparation":session.kind==="review"?"Scheduled recall":"First recall"}</span><h4>{session.title}</h4><p>{session.reason}{session.kind!=="study"?` · ${session.conceptIds.length} concept${session.conceptIds.length===1?"":"s"}`:""}</p></div>
                        <div className="ap-session-time"><strong>{minuteLabel(session.minutes)}</strong><small>estimate</small></div>
                        {day.date===today&&<div className="ap-session-actions">{session.kind==="study"?<>
                            {session.subjectId!==undefined&&session.recommendedTopicId&&onOpenExamTopic&&<button className="ap-link" type="button" onClick={()=>onOpenExamTopic(session.subjectId!,session.recommendedTopicId!)}>Practice topic <ArrowRight size={13}/></button>}
                            <button className="ap-link" type="button" onClick={()=>session.subjectId!==undefined&&onOpenSubject(session.subjectId)}>Open subject <ArrowRight size={13}/></button>
                            <button className="ap-button" type="button" disabled={Boolean(initial.issue)} onClick={()=>startLog(session.goalId!,session.minutes)}>Log study</button>
                            <button className="ap-text" type="button" disabled={Boolean(initial.issue)} onClick={()=>defer(session)}>Defer goal today</button>
                        </>:<button className="ap-primary" type="button" onClick={()=>onOpenReview(session.conceptIds)}>Start recall <ChevronRight size={14}/></button>}</div>}
                    </article>)}</div>
                    {day.date===today&&todayDeferred.length>0&&<p className="ap-hint">{todayDeferred.length} goal{todayDeferred.length===1?"":"s"} deferred today. <button type="button" className="ap-link" disabled={Boolean(initial.issue)} onClick={()=>commit({...state,deferred:state.deferred.filter(d=>d.date!==today)})}>Undo today's deferrals</button></p>}
                    <div className="ap-panel-footer"><button className="ap-link" type="button" onClick={onOpenFocus}><Clock3 size={15}/> Open Focus Cockpit <ArrowRight size={13}/></button><p>Recall uses a 5-minute planning estimate per concept, not measured time. Practice updates the next plan.</p></div>
                    </>}
                </div>
                <section className="ap-panel">
                    <div className="ap-panel-head"><div><h2>Study log</h2><p>Self-reported exam work in the last 7 days.</p></div></div>
                    {recentLogs.length===0?<p className="ap-empty">Log finished study work to adjust your remaining exam estimates.</p>:<div className="ap-loglist">{recentLogs.map(log=><div key={log.id}><div><strong>{log.title}</strong><small>{formatDate(log.date,{month:"short",day:"numeric"})} · {names.get(log.subjectId)??"Removed subject"}</small></div><b>{minuteLabel(log.minutes)}</b><button type="button" className="ap-text" disabled={Boolean(initial.issue)} onClick={()=>{if(window.confirm("Remove this study log and restore its workload?"))commit({...state,logs:state.logs.filter(l=>l.id!==log.id)});}}>Undo</button></div>)}</div>}
                </section>
            </section>
            <aside className="ap-sidebar">
                <section className="ap-panel">
                    <div className="ap-panel-head"><div><h2><Flag size={17}/> Exam goals</h2><p>Estimate preparation, not predicted grades.</p></div><button type="button" className="ap-icon" aria-label="Add exam goal" disabled={Boolean(initial.issue)||subjects.length===0} onClick={()=>setEditing(null)}><Plus size={20}/></button></div>
                    {subjects.length===0&&<p className="ap-empty">Add a subject before creating an exam goal.</p>}
                    {editing!==undefined&&<GoalForm key={editing?.id??"new"} initial={editing} subjects={subjects} today={today} onSave={saveGoal} onClose={()=>setEditing(undefined)}/>}
                    {state.goals.length===0&&editing===undefined&&<div className="ap-empty">No exams added yet. Start with an exam date and an estimated amount of work.</div>}
                    {state.goals.slice().sort((a,b)=>a.examDate.localeCompare(b.examDate)).map(goal=>{
                        const forecast=plan?.goals.find(g=>g.goal.id===goal.id);
                        const logged=forecast?.logged??state.logs.filter(l=>l.goalId===goal.id&&l.date<=today).reduce((n,l)=>n+l.minutes,0);
                        const remaining=Math.max(0,goal.targetMinutes-logged);
                        const progress=Math.min(100,Math.round(logged/goal.targetMinutes*100));
                        const days=daysBetween(today,goal.examDate);
                        return <article className="ap-goal" key={goal.id}>
                            <div className="ap-goal-head"><span>{names.get(goal.subjectId)??"Subject unavailable"}</span><span>{days>0?`${days} day${days===1?"":"s"} left`:days===0?"Exam today":"Past deadline"}</span></div>
                            <h3>{goal.title}</h3><p>{formatDate(goal.examDate,{month:"short",day:"numeric",year:"numeric"})} · Difficulty {goal.difficulty}/5</p>
                            <progress max={100} value={progress} aria-label={`${goal.title} estimated workload completed`}/><div className="ap-goal-progress"><span>{minuteLabel(logged)} logged</span><span>{minuteLabel(remaining)} remaining</span></div>
                            {forecast&&remaining>0&&<p className="ap-hint">{minuteLabel(forecast.planned)} allocated in preview · {minuteLabel(forecast.outsidePreview)} still outside it</p>}
                            {forecast?.practiceScore!==null&&forecast?.practiceScore!==undefined&&<p className="ap-hint">Recent observed self-ratings: {forecast.practiceScore}%</p>}
                            {!names.has(goal.subjectId)&&<p className="ap-alert">Select an available subject to include this goal.</p>}
                            {forecast&&forecast.capacityShortfall>0&&remaining>0&&<p className="ap-alert">{forecast.deadlineReached?"Deadline reached; remaining work is not scheduled.":`Capacity warning: estimated shortfall ${minuteLabel(forecast.capacityShortfall)} (shared workload).`}</p>}
                            <div className="ap-actions"><button type="button" className="ap-link" disabled={Boolean(initial.issue)} onClick={()=>startLog(goal.id,Math.min(state.settings.sessionMinutes,remaining||state.settings.sessionMinutes))}>Log study</button><button type="button" className="ap-text" disabled={Boolean(initial.issue)} onClick={()=>setEditing(goal)}>Edit</button><button type="button" className="ap-text" disabled={Boolean(initial.issue)} onClick={()=>removeGoal(goal)}>Remove</button></div>
                        </article>;
                    })}
                </section>
                <section className="ap-panel">
                    <button className="ap-availability-toggle" type="button" aria-expanded={availabilityOpen} onClick={()=>setAvailabilityOpen(v=>!v)}><Settings2 size={18}/><span>Availability & preferences<small>{state.settings.sessionMinutes}-minute blocks · {state.settings.horizon}-day preview</small></span><ChevronRight size={17}/></button>
                    {availabilityOpen&&<fieldset className="ap-settings-field" disabled={Boolean(initial.issue)}><Availability settings={state.settings} onSave={settings=>commit({...state,settings:{...settings,dateOverrides:state.settings.dateOverrides}})} onOpenTimetable={onOpenTimetable}/></fieldset>}
                </section>
                <p className="ap-caption">Planning records and review signals are stored in this account's local workspace. They are included in portable backups. Forecasts are estimates and change with actual study activity.</p>
            </aside>
        </div>
    </div>;
}
