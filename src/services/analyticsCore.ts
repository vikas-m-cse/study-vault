import { addDays, localDateKey, type PlannerState } from "./adaptivePlanner";
import { latestEvidence, questionKey, responseFor, topicEvidence, type ExamState, type LatestEvidence } from "./examCore";
import type { LearningEvent } from "./learningCore";
import type { ReviewConcept, ReviewSchedule } from "./reviewSession";
import type { FocusRecord } from "./analyticsEvidence";

const DAY=86_400_000;
export type Period=7|30|90;
export type Scope="all"|"unassigned"|number;
export const matchesScope=(subjectId:number|undefined,scope:Scope)=>scope==="all"||(scope==="unassigned"?subjectId===undefined:subjectId===scope);
export const reviewOutcomePoints=(outcome:LearningEvent["outcome"])=>outcome==="correct"?1:outcome==="partial"?.5:0;
const ratio=(n:number,d:number)=>d?Math.round(100*n/d):null;
const validAt=(value:number,now:number)=>Number.isSafeInteger(value)&&value>0&&value<=now;
export const inWindow=(date:string,start:string,end:string)=>date>=start&&date<=end;
export function isSpacedReview(event:LearningEvent):boolean{
    return event.source==="review"||(event.source===undefined&&Number.isFinite(event.nextReviewAt)&&Number.isFinite(event.reviewLevel));
}
function orderedReviews(events:LearningEvent[],now:number):LearningEvent[]{
    const seen=new Set<string>();
    return events.filter(e=>isSpacedReview(e)&&validAt(e.at,now)&&["correct","partial","incorrect"].includes(e.outcome)).sort((a,b)=>a.at-b.at||a.conceptId.localeCompare(b.conceptId)).filter(e=>{
        const key=JSON.stringify([e.conceptId,e.at,e.questionType,e.outcome]);if(seen.has(key))return false;seen.add(key);return true;
    });
}
export type ConceptSignal={days:number;score:number|null;recentMisses:number;delayedMiss:boolean;lastOutcome?:LearningEvent["outcome"];lastAt?:number};
/** Recent distinct-day ratings; a burst of repeated same-day reviews does not dominate planning. */
export function conceptSignals(events:LearningEvent[],now:number):Map<string,ConceptSignal>{
    const groups=new Map<string,LearningEvent[]>(),start=addDays(localDateKey(now),-29);
    for(const e of orderedReviews(events,now)){const list=groups.get(e.conceptId)??[];list.push(e);groups.set(e.conceptId,list);}
    const result=new Map<string,ConceptSignal>();
    for(const [id,all] of groups){
        const days=new Map<string,LearningEvent>();
        for(const e of all)if(localDateKey(e.at)>=start)days.set(localDateKey(e.at),e);
        const recent=[...days.values()].slice(-5),last=recent.at(-1);
        const prior=all.at(-2);
        result.set(id,{days:recent.length,score:ratio(recent.reduce((n,e)=>n+reviewOutcomePoints(e.outcome),0),recent.length),recentMisses:recent.filter(e=>e.outcome!=="correct").length,
            delayedMiss:Boolean(last&&prior&&last.at-prior.at>=DAY&&last.outcome!=="correct"),lastOutcome:last?.outcome,lastAt:last?.at});
    }
    return result;
}
type Pair={confidence:number;score:number};
export type Calibration={count:number;confidence:number|null;performance:number|null;bias:number|null;meanAbsoluteGap:number|null;highConfidenceMisses:number;bands:{label:string;count:number;confidence:number|null;performance:number|null}[]};
export const MIN_CALIBRATION=5;
function calibration(pairs:Pair[]):Calibration{
    const clean=pairs.filter(p=>Number.isFinite(p.confidence)&&p.confidence>=0&&p.confidence<=100&&[0,.5,1].includes(p.score));
    const count=clean.length,confidence=ratio(clean.reduce((n,p)=>n+p.confidence/100,0),count),performance=ratio(clean.reduce((n,p)=>n+p.score,0),count);
    return {count,confidence:count>=MIN_CALIBRATION?confidence:null,performance:count>=MIN_CALIBRATION?performance:null,bias:count>=MIN_CALIBRATION?Math.round(clean.reduce((n,p)=>n+p.confidence-100*p.score,0)/count):null,
        meanAbsoluteGap:count>=MIN_CALIBRATION?Math.round(clean.reduce((n,p)=>n+Math.abs(p.confidence-100*p.score),0)/count):null,
        highConfidenceMisses:clean.filter(p=>p.confidence>=75&&p.score<1).length,
        bands:[{label:"0–49%",min:0,max:49},{label:"50–74%",min:50,max:74},{label:"75–100%",min:75,max:100}].map(b=>{
            const list=clean.filter(p=>p.confidence>=b.min&&p.confidence<=b.max);
            return {label:b.label,count:list.length,confidence:list.length>=3?ratio(list.reduce((n,p)=>n+p.confidence/100,0),list.length):null,performance:list.length>=3?ratio(list.reduce((n,p)=>n+p.score,0),list.length):null};
        })};
}
export type Outcomes={count:number;correct:number;partial:number;incorrect:number;score:number|null};
function outcomes(events:LearningEvent[]):Outcomes{
    const correct=events.filter(e=>e.outcome==="correct").length,partial=events.filter(e=>e.outcome==="partial").length,incorrect=events.length-correct-partial;
    return {count:events.length,correct,partial,incorrect,score:ratio(correct+.5*partial,events.length)};
}
export type DelayedRecall=Outcomes&{conceptCount:number};
function delayed(events:LearningEvent[],start:string,today:string,days:number):DelayedRecall{
    const previous=new Map<string,number>(),selected:LearningEvent[]=[];
    for(const e of events){const prior=previous.get(e.conceptId);if(prior!==undefined&&e.at-prior>=days*DAY&&inWindow(localDateKey(e.at),start,today))selected.push(e);previous.set(e.conceptId,e.at);}
    return {...outcomes(selected),conceptCount:new Set(selected.map(e=>e.conceptId)).size};
}
export type ReviewStatus="overdue"|"due-now"|"later-today"|"upcoming"|"unscheduled"|"new";
type ReviewEntry={concept:ReviewConcept;status:ReviewStatus;signal:ConceptSignal|undefined;dueAt:number|null};
type ReviewSummary={total:number;reviewed:number;overdue:number;dueNow:number;laterToday:number;upcoming:number;unscheduled:number;newCount:number;entries:ReviewEntry[];reviewIds:string[];newIds:string[]};
function reviewSummary(concepts:ReviewConcept[],schedules:Record<string,ReviewSchedule>,events:LearningEvent[]|null,now:number):ReviewSummary{
    const today=localDateKey(now),signals=conceptSignals(events??[],now),recorded=new Set(orderedReviews(events??[],now).map(e=>e.conceptId));
    const entries:ReviewEntry[]=concepts.map(concept=>{
        const s=schedules[concept.id],known=Boolean(s&&validAt(s.lastReviewedAt,now)),signal=signals.get(concept.id);
        const dueAt=known&&Number.isFinite(s.nextReviewAt)?s.nextReviewAt:null;
        const status:ReviewStatus=dueAt===null?(recorded.has(concept.id)?"unscheduled":"new"):localDateKey(dueAt)<today?"overdue":dueAt<=now?"due-now":localDateKey(dueAt)===today?"later-today":"upcoming";
        return {concept,status,signal,dueAt};
    });
    const count=(s:ReviewStatus)=>entries.filter(e=>e.status===s).length;
    const queue=entries.filter(e=>["overdue","due-now","unscheduled"].includes(e.status)).sort((a,b)=>{
        const urgency=(e:ReviewEntry)=>e.status==="overdue"?0:e.status==="due-now"?1:2;
        return urgency(a)-urgency(b)||(a.dueAt===null?"9999":localDateKey(a.dueAt)).localeCompare(b.dueAt===null?"9999":localDateKey(b.dueAt))||
            Number(Boolean(b.signal?.delayedMiss))-Number(Boolean(a.signal?.delayedMiss))||(b.signal?.recentMisses??0)-(a.signal?.recentMisses??0)||(a.signal?.score??100)-(b.signal?.score??100)||(a.dueAt??Infinity)-(b.dueAt??Infinity)||a.concept.id.localeCompare(b.concept.id);
    });
    const newIds=entries.filter(e=>e.status==="new").map(e=>e.concept.id).slice(0,5);
    return {total:entries.length,reviewed:entries.length-count("new"),overdue:count("overdue"),dueNow:count("due-now"),laterToday:count("later-today"),upcoming:count("upcoming"),unscheduled:count("unscheduled"),newCount:count("new"),entries,reviewIds:queue.slice(0,5).map(e=>e.concept.id),newIds};
}
export type TopicInsight={subjectId:number;id:string;name:string;chapter:string;total:number;covered:boolean;retry:number;untested:number;ungraded:number;highConfidenceMisses:number;objectiveAnswered:number;objectiveCorrect:number;writtenAssessed:number};
type ExamSummary={total:number;attempted:number;untested:number;unanswered:number;ungraded:number;retry:number;objectiveAnswered:number;objectiveCorrect:number;accuracy:number|null;writtenAssessed:number;writtenCorrect:number;calibration:Calibration;topics:TopicInsight[];historicalResponses:number};
export type DailyEvidence={date:string;reviews:number;mcqResponses:number;manualMinutes:number;focusSeconds:number};
export type Pacing={manualMinutes:number;targetMinutes:number;loggedAgainst:number;targetDays:number;coverage:number|null;focusSeconds:number|null;focusSessions:number|null};
export type AnalyticsInput={concepts:ReviewConcept[]|null;schedules:Record<string,ReviewSchedule>|null;events:LearningEvent[]|null;exam:ExamState|null;planner:PlannerState|null;focus:FocusRecord[]|null;now:number;period:Period;scope:Scope};
export type AnalyticsResult={start:string;today:string;review:ReviewSummary|null;reviewOutcomes:Outcomes|null;delayed:DelayedRecall|null;weekDelayed:DelayedRecall|null;reviewCalibration:Calibration|null;exam:ExamSummary|null;daily:DailyEvidence[];pacing:Pacing|null;focusSeconds:number|null;focusSessions:number|null;historicalReviews:number|null;reviewActivityAvailable:boolean;retainedFirstDate:string|null;activityDays:number;activityAvailable:boolean};
export function analyze(input:AnalyticsInput):AnalyticsResult{
    const {concepts,schedules,events,exam,planner,focus,now,period,scope}=input;
    const today=localDateKey(now),start=addDays(today,-period+1),daily=Array.from({length:period},(_,i)=>({date:addDays(start,i),reviews:0,mcqResponses:0,manualMinutes:0,focusSeconds:0}));
    const dayMap=new Map(daily.map(d=>[d.date,d]));
    const activeIds=new Set(concepts?.map(c=>c.id)??[]),scoped=concepts?.filter(c=>matchesScope(c.subjectId,scope))??[],ids=new Set(scoped.map(c=>c.id));
    const allReviews=events&&concepts?orderedReviews(events,now):null;
    const currentReviews=allReviews?.filter(e=>ids.has(e.conceptId))??null,windowReviews=currentReviews?.filter(e=>inWindow(localDateKey(e.at),start,today))??null;
    if(windowReviews)for(const e of windowReviews)dayMap.get(localDateKey(e.at))!.reviews++;
    const review=concepts&&schedules&&allReviews!==null?reviewSummary(scoped,schedules,allReviews,now):null;
    const reviewCalibration=windowReviews?calibration(windowReviews.flatMap(e=>e.source==="review"&&typeof e.confidenceBefore==="number"?[{confidence:e.confidenceBefore,score:reviewOutcomePoints(e.outcome)}]:[])):null;
    let examResult:ExamSummary|null=null;
    if(exam){
        const state={...exam,attempts:exam.attempts.filter(a=>validAt(a.submittedAt,now)).sort((a,b)=>a.submittedAt-b.submittedAt||a.id.localeCompare(b.id))};
        const current=new Set(state.questions.map(questionKey)),latest=latestEvidence(state),qs=state.questions.filter(q=>matchesScope(q.subjectId,scope));
        const selectedKeys=new Set(qs.map(questionKey));
        const latestScoped:LatestEvidence[]=qs.flatMap(q=>{const e=latest.get(questionKey(q));return e?[e]:[];});
        const window=latestScoped.filter(e=>inWindow(localDateKey(e.at),start,today));
        const objective=window.filter(e=>e.item.kind==="mcq"&&e.response.answer!==null),written=window.filter(e=>e.item.kind==="written"&&["correct","partial","incorrect"].includes(e.outcome));
        let historicalResponses=0;
        for(const a of state.attempts){const day=dayMap.get(localDateKey(a.submittedAt));if(!day)continue;
            for(const item of a.items){const key=questionKey(item),response=responseFor(a,item);
                if(!current.has(key)&&response.answer!==null&&scope==="all")historicalResponses++;
                if(selectedKeys.has(key)&&item.kind==="mcq"&&response.answer!==null)day.mcqResponses++;
            }
        }
        const pairs=objective.flatMap(e=>typeof e.response.confidenceBefore==="number"?[{confidence:e.response.confidenceBefore,score:e.outcome==="correct"?1:0}]:[]);
        const confidenceMisses=new Map<string,number>();
        for(const e of objective)if((e.response.confidenceBefore??-1)>=75&&e.outcome==="incorrect")confidenceMisses.set(e.item.topicId,(confidenceMisses.get(e.item.topicId)??0)+1);
        const topics=topicEvidence(state).filter(t=>matchesScope(t.topic.subjectId,scope)).map(t=>({subjectId:t.topic.subjectId,id:t.topic.id,name:t.topic.title,chapter:t.topic.chapter,total:t.total,covered:t.topic.status==="covered",retry:t.retryCount,untested:t.untested,ungraded:t.ungraded,highConfidenceMisses:confidenceMisses.get(t.topic.id)??0,objectiveAnswered:t.objectiveAnswered,objectiveCorrect:t.objectiveCorrect,writtenAssessed:t.writtenAssessed})).sort((a,b)=>b.highConfidenceMisses-a.highConfidenceMisses||b.retry-a.retry||(b.untested+b.ungraded)-(a.untested+a.ungraded)||a.name.localeCompare(b.name));
        examResult={total:qs.length,attempted:latestScoped.filter(e=>e.response.answer!==null).length,untested:qs.length-latestScoped.length,unanswered:latestScoped.filter(e=>e.outcome==="unanswered").length,ungraded:latestScoped.filter(e=>e.outcome==="ungraded").length,retry:latestScoped.filter(e=>["incorrect","partial","unanswered"].includes(e.outcome)).length,
            objectiveAnswered:objective.length,objectiveCorrect:objective.filter(e=>e.outcome==="correct").length,accuracy:ratio(objective.filter(e=>e.outcome==="correct").length,objective.length),writtenAssessed:written.length,writtenCorrect:written.filter(e=>e.outcome==="correct").length,calibration:calibration(pairs),topics,historicalResponses};
    }
    const focusRecords=scope==="all"&&focus?focus.filter(f=>inWindow(f.date,start,today)&&validAt(f.endedAt,now)):null;
    if(focusRecords)for(const f of focusRecords)dayMap.get(f.date)!.focusSeconds+=f.actualSeconds;
    const focusSeconds=focusRecords?focusRecords.reduce((n,f)=>n+f.actualSeconds,0):null,focusSessions=focusRecords?.length??null;
    let pacing:Pacing|null=null;
    if(planner){
        const logs=planner.logs.filter(l=>matchesScope(l.subjectId,scope)&&inWindow(l.date,start,today)),goalIds=new Set(planner.goals.filter(g=>matchesScope(g.subjectId,scope)).map(g=>g.id));
        const byKey=new Map<string,number>();
        for(const log of logs){dayMap.get(log.date)!.manualMinutes+=log.minutes;const key=JSON.stringify([log.date,log.goalId]);byKey.set(key,(byKey.get(key)??0)+log.minutes);}
        const targets=planner.targets.filter(t=>t.date>=start&&t.date<today).flatMap(t=>t.goals.filter(g=>scope==="all"||goalIds.has(g.goalId)).map(g=>({...g,date:t.date})));
        const targetMinutes=targets.reduce((n,t)=>n+t.minutes,0),loggedAgainst=targets.reduce((n,t)=>n+Math.min(t.minutes,byKey.get(JSON.stringify([t.date,t.goalId]))??0),0);
        pacing={manualMinutes:logs.reduce((n,l)=>n+l.minutes,0),targetMinutes,loggedAgainst,targetDays:new Set(targets.map(t=>t.date)).size,coverage:ratio(loggedAgainst,targetMinutes),focusSeconds,focusSessions};
    }
    const activityAvailable=Boolean(windowReviews!==null||exam||planner||focusRecords!==null);
    return {start,today,review,reviewOutcomes:windowReviews?outcomes(windowReviews):null,delayed:currentReviews?delayed(currentReviews,start,today,1):null,weekDelayed:currentReviews?delayed(currentReviews,start,today,7):null,reviewCalibration,exam:examResult,daily,pacing,focusSeconds,focusSessions,
        historicalReviews:allReviews&&scope==="all"?allReviews.filter(e=>!activeIds.has(e.conceptId)&&inWindow(localDateKey(e.at),start,today)).length:null,reviewActivityAvailable:windowReviews!==null,
        retainedFirstDate:currentReviews?.length?localDateKey(currentReviews[0].at):null,activityDays:daily.filter(d=>d.reviews||d.mcqResponses||d.manualMinutes||d.focusSeconds).length,activityAvailable};
}
