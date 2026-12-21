import { isPdfSourceRef } from "./documentCore";
import type { PdfSourceRef } from "../types/document";
/** Local, deterministic exam and practice workflows. Scores are derived from immutable question snapshots. */
export type TopicStatus="not-started"|"studying"|"covered";
export type SourceKind="original"|"pyq"|"reference";
export type ExamMode="practice"|"mock";
export type Rating="correct"|"partial"|"incorrect";
export type Outcome=Rating|"unanswered"|"ungraded";
export type Topic={id:string;subjectId:number;chapter:string;title:string;status:TopicStatus;noteId:string|null;resourceId:string|null};
type QuestionBase={id:string;revision:number;topicId:string;subjectId:number;prompt:string;explanation:string;sourceKind:SourceKind;sourceLabel:string;year:number|null;documentSource?:PdfSourceRef};
export type ExamQuestion=QuestionBase&({kind:"mcq";choices:string[];correctIndex:number;marks:number;penalty:number}|{kind:"written";expectedAnswer:string});
export type ExamItem=ExamQuestion&{topicTitle:string;chapter:string};
export type Response={answer:number|string|null;checked:boolean;rating?:Rating;confidenceBefore?:number};
export type ExamSession={id:string;mode:ExamMode;title:string;startedAt:number;deadlineAt:number|null;items:ExamItem[];responses:Record<string,Response>;flags:string[];index:number};
export type ExamAttempt=ExamSession&{submittedAt:number;submitReason:"manual"|"timeout"};
export type ExamState={schema:1;revision:number;topics:Topic[];questions:ExamQuestion[];active:ExamSession|null;attempts:ExamAttempt[]};
export type TopicEvidence={topic:Topic;total:number;attempted:number;objectiveAnswered:number;objectiveCorrect:number;writtenAssessed:number;writtenCorrect:number;retryCount:number;unanswered:number;untested:number;ungraded:number};
export type ExamSubjectSignal={subjectId:number;answered:number;correct:number;retryCount:number;topicId:string|null;topicTitle:string|null;topicReason:"retry"|"unassessed"|null};

export const MAX_SESSION_QUESTIONS=100;
export const MAX_ANSWER_LENGTH=4000;
export const emptyExamState=():ExamState=>({schema:1,revision:0,topics:[],questions:[],active:null,attempts:[]});
export const questionKey=(q:Pick<ExamQuestion,"id"|"revision">):string=>JSON.stringify([q.id,q.revision]);
export const emptyResponse=():Response=>({answer:null,checked:false});
export const responseFor=(session:ExamSession,item:ExamItem):Response=>session.responses[questionKey(item)]??emptyResponse();
const obj=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const string=(v:unknown,min=0,max=4000):v is string=>typeof v==="string"&&v.trim().length>=min&&v.length<=max;
const integer=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const validRating=(v:unknown):v is Rating=>v==="correct"||v==="partial"||v==="incorrect";
const validMoney=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max&&Math.abs(Math.round(v*100)-v*100)<1e-7;
const unique=(values:string[])=>new Set(values).size===values.length;
const validId=(v:unknown):v is string=>string(v,1,160);

export function assertTopic(v:unknown):asserts v is Topic{
    if(!obj(v)||!validId(v.id)||!integer(v.subjectId,Number.MIN_SAFE_INTEGER)||!string(v.chapter,1,160)||!string(v.title,1,160)||
        !(v.status==="not-started"||v.status==="studying"||v.status==="covered")||!(v.noteId===null||validId(v.noteId))||!(v.resourceId===null||validId(v.resourceId)))throw new Error("Enter a valid chapter and topic.");
}
export function assertQuestion(v:unknown):asserts v is ExamQuestion{
    if(!obj(v)||!validId(v.id)||!integer(v.revision,1)||!validId(v.topicId)||!integer(v.subjectId,Number.MIN_SAFE_INTEGER)||!string(v.prompt,1,2000)||
        !string(v.explanation,0,4000)||!(v.sourceKind==="original"||v.sourceKind==="pyq"||v.sourceKind==="reference")||!string(v.sourceLabel,0,240)||
        !(v.year===null||integer(v.year,1900,2100)))throw new Error("A question has invalid identity, source, or text.");
    if(v.documentSource!==undefined&&!isPdfSourceRef(v.documentSource))throw new Error("Invalid PDF question source.");
    if(v.sourceKind==="pyq"&&v.year===null&&!v.sourceLabel.trim())throw new Error("A previous-year question needs a year or source reference.");
    if(v.kind==="mcq"){
        if(!Array.isArray(v.choices)||v.choices.length<2||v.choices.length>6||!v.choices.every(choice=>string(choice,1,500))||
            !unique(v.choices.map(choice=>choice.trim().toLocaleLowerCase()))||!integer(v.correctIndex,0,v.choices.length-1)||!validMoney(v.marks,0.01,1000)||!validMoney(v.penalty,0,v.marks))throw new Error("MCQs need 2–6 distinct choices, a correct choice and valid marks/deduction.");
    }else if(v.kind==="written"){
        if(!string(v.expectedAnswer,1,4000))throw new Error("Written questions need a reference answer or grading rubric.");
    }else throw new Error("Unsupported question type.");
}
function assertItem(v:unknown):asserts v is ExamItem{
    assertQuestion(v);
    if(!("topicTitle" in v)||!string(v.topicTitle,1,160)||!("chapter" in v)||!string(v.chapter,1,160))throw new Error("Invalid question snapshot.");
}
function assertResponse(v:unknown,item:ExamItem,mode:ExamMode,submitted:boolean):asserts v is Response{
    if(!obj(v)||typeof v.checked!=="boolean"||!(v.answer===null||(item.kind==="mcq"?integer(v.answer,0,item.choices.length-1):string(v.answer,1,MAX_ANSWER_LENGTH))))throw new Error("Invalid recorded response.");
    if(v.confidenceBefore!==undefined&&(item.kind!=="mcq"||v.answer===null||!integer(v.confidenceBefore,0,100)))throw new Error("Invalid pre-feedback confidence.");
    if(mode==="mock"&&v.checked)throw new Error("Mock responses cannot reveal feedback before submission.");
    if(v.rating!==undefined&&(!validRating(v.rating)||item.kind!=="written"||v.answer===null||(!submitted&&!v.checked)))throw new Error("Invalid written self-assessment.");
}
function assertSession(v:unknown,submitted:boolean):asserts v is ExamSession{
    if(!obj(v)||!validId(v.id)||!(v.mode==="practice"||v.mode==="mock")||!string(v.title,1,200)||!integer(v.startedAt,1)||
        !(v.deadlineAt===null||integer(v.deadlineAt,v.startedAt+60_000,v.startedAt+180*60_000))||
        (v.mode==="mock"&&v.deadlineAt===null)||!Array.isArray(v.items)||v.items.length<1||v.items.length>MAX_SESSION_QUESTIONS||
        !obj(v.responses)||!Array.isArray(v.flags)||!v.flags.every(flag=>typeof flag==="string")||!integer(v.index,0,v.items.length-1))throw new Error("Invalid saved exam session.");
    const items:ExamItem[]=v.items.map(item=>{assertItem(item);return item;});
    const keys=items.map(questionKey);
    if(!unique(keys)||!unique(v.flags)||v.flags.some(flag=>!keys.includes(flag)))throw new Error("Invalid snapshot identities or flags.");
    for(const [key,response] of Object.entries(v.responses)){
        const item=items.find(i=>questionKey(i)===key);
        if(!item)throw new Error("Response does not match a question snapshot.");
        assertResponse(response,item,v.mode,submitted);
    }
}
export function assertExamState(v:unknown):asserts v is ExamState{
    if(!obj(v)||v.schema!==1||!integer(v.revision)||!Array.isArray(v.topics)||!Array.isArray(v.questions)||!Array.isArray(v.attempts))throw new Error("Saved exam-prep data has an invalid format.");
    const topics:Topic[]=v.topics.map(topic=>{assertTopic(topic);return topic;});
    const questions:ExamQuestion[]=v.questions.map(question=>{assertQuestion(question);return question;});
    if(!unique(topics.map(t=>t.id))||!unique(questions.map(q=>q.id))||questions.some(q=>!topics.some(t=>t.id===q.topicId&&t.subjectId===q.subjectId)))throw new Error("Question bank contains duplicate or missing topic links.");
    if(v.active!==null)assertSession(v.active,false);
    const attempts:ExamAttempt[]=v.attempts.map(attempt=>{
        assertSession(attempt,true);
        if(!("submitReason" in attempt)||!(attempt.submitReason==="manual"||attempt.submitReason==="timeout")||!("submittedAt" in attempt)||!integer(attempt.submittedAt,attempt.startedAt)||
            (attempt.deadlineAt!==null&&attempt.submittedAt>attempt.deadlineAt)||
            (attempt.submitReason==="timeout"&&attempt.submittedAt!==attempt.deadlineAt))throw new Error("Invalid submitted exam.");
        return attempt as ExamAttempt;
    });
    if(!unique(attempts.map(a=>a.id))||attempts.some(a=>a.id===(v.active as ExamSession|null)?.id))throw new Error("Duplicate submitted exam.");
}

export function upsertTopic(state:ExamState,topic:Topic):ExamState{
    assertTopic(topic);
    const old=state.topics.find(t=>t.id===topic.id);
    if(old&&old.subjectId!==topic.subjectId&&state.questions.some(q=>q.topicId===topic.id))throw new Error("Move its questions before changing the topic's subject.");
    return {...state,topics:[...state.topics.filter(t=>t.id!==topic.id),topic]};
}
export function removeTopic(state:ExamState,id:string):ExamState{
    if(state.questions.some(q=>q.topicId===id))throw new Error("Move or remove its question-bank entries first. Submitted snapshots remain safe.");
    return {...state,topics:state.topics.filter(t=>t.id!==id)};
}
export function upsertQuestion(state:ExamState,question:ExamQuestion):ExamState{
    const previous=state.questions.find(q=>q.id===question.id);
    const next={...question,revision:previous?previous.revision+1:1};
    assertQuestion(next);
    if(!state.topics.some(t=>t.id===next.topicId&&t.subjectId===next.subjectId))throw new Error("Choose an existing topic in this subject.");
    return {...state,questions:[...state.questions.filter(q=>q.id!==next.id),next]};
}
export function removeQuestion(state:ExamState,id:string):ExamState{
    return {...state,questions:state.questions.filter(q=>q.id!==id)};
}
export function snapshotQuestion(question:ExamQuestion,topic:Topic):ExamItem{
    if(question.topicId!==topic.id||question.subjectId!==topic.subjectId)throw new Error("Question/topic mismatch.");
    return {...question,...(question.kind==="mcq"?{choices:[...question.choices]}:{}),topicTitle:topic.title,chapter:topic.chapter} as ExamItem;
}
export function outcome(item:ExamItem,response:Response):Outcome{
    if(response.answer===null)return "unanswered";
    if(item.kind==="mcq")return response.answer===item.correctIndex?"correct":"incorrect";
    return response.rating??"ungraded";
}
export function objectivePoints(item:ExamItem,response:Response):number|null{
    if(item.kind!=="mcq")return null;
    if(response.answer===null)return 0;
    return response.answer===item.correctIndex?item.marks:-item.penalty;
}
export function scoreAttempt(attempt:ExamAttempt){
    const objective={correct:0,incorrect:0,unanswered:0,score:0,max:0};
    const written={correct:0,partial:0,incorrect:0,unanswered:0,ungraded:0};
    let cents=0,maxCents=0;
    for(const item of attempt.items){
        const response=responseFor(attempt,item);
        const result=outcome(item,response);
        if(item.kind==="mcq"){
            if(result==="correct"||result==="incorrect"||result==="unanswered")objective[result]++;
            cents+=Math.round((objectivePoints(item,response)??0)*100);maxCents+=Math.round(item.marks*100);
        }else written[result]++;
    }
    objective.score=cents/100;objective.max=maxCents/100;
    return {objective,written};
}
export type LatestEvidence={item:ExamItem;response:Response;outcome:Outcome;attemptId:string;at:number};
export function latestEvidence(state:ExamState):Map<string,LatestEvidence>{
    const latest=new Map<string,LatestEvidence>();
    for(const attempt of state.attempts)for(const item of attempt.items){
        const response=responseFor(attempt,item);
        latest.set(questionKey(item),{item,response,outcome:outcome(item,response),attemptId:attempt.id,at:attempt.submittedAt});
    }
    return latest;
}
const needsRetry=(result:Outcome)=>result==="incorrect"||result==="partial"||result==="unanswered";
export function mistakeQueue(state:ExamState):Array<LatestEvidence&{historical:boolean}>{
    const current=new Set(state.questions.map(questionKey));
    return [...latestEvidence(state).values()].filter(e=>needsRetry(e.outcome)).map(e=>({...e,historical:!current.has(questionKey(e.item))})).sort((a,b)=>b.at-a.at||questionKey(a.item).localeCompare(questionKey(b.item)));
}
export function topicEvidence(state:ExamState):TopicEvidence[]{
    const latest=latestEvidence(state);
    return state.topics.map(topic=>{
        const questions=state.questions.filter(q=>q.topicId===topic.id);
        const result:TopicEvidence={topic,total:questions.length,attempted:0,objectiveAnswered:0,objectiveCorrect:0,writtenAssessed:0,writtenCorrect:0,retryCount:0,unanswered:0,untested:0,ungraded:0};
        for(const q of questions){
            const evidence=latest.get(questionKey(q));
            if(!evidence){result.untested++;continue;}
            if(evidence.outcome==="unanswered")result.unanswered++;
            else result.attempted++;
            if(needsRetry(evidence.outcome))result.retryCount++;
            if(evidence.outcome==="ungraded")result.ungraded++;
            if(q.kind==="mcq"&&evidence.outcome!=="unanswered"){
                result.objectiveAnswered++;if(evidence.outcome==="correct")result.objectiveCorrect++;
            }else if(q.kind==="written"&&validRating(evidence.outcome)){
                result.writtenAssessed++;if(evidence.outcome==="correct")result.writtenCorrect++;
            }
        }
        return result;
    });
}
export function subjectSignals(state:ExamState):ExamSubjectSignal[]{
    const topics=topicEvidence(state);
    return [...new Set(topics.map(t=>t.topic.subjectId))].map(subjectId=>{
        const list=topics.filter(t=>t.topic.subjectId===subjectId);
        const ranked=list.filter(t=>t.retryCount>0||t.untested>0||t.ungraded>0).sort((a,b)=>b.retryCount-a.retryCount||(b.untested+b.ungraded)-(a.untested+a.ungraded)||a.topic.title.localeCompare(b.topic.title));
        const recommended=ranked[0];
        return {subjectId,answered:list.reduce((n,t)=>n+t.objectiveAnswered,0),correct:list.reduce((n,t)=>n+t.objectiveCorrect,0),
            retryCount:list.reduce((n,t)=>n+t.retryCount,0),topicId:recommended?.topic.id??null,topicTitle:recommended?.topic.title??null,
            topicReason:recommended?recommended.retryCount>0?"retry":"unassessed":null};
    });
}

export type SessionConfig={mode:ExamMode;subjectId:number|null;topicId:string|null;source:"all"|SourceKind;kind:"all"|"mcq"|"written";count:number;durationMinutes:number|null};
export function eligibleQuestions(state:ExamState,config:Pick<SessionConfig,"subjectId"|"topicId"|"source"|"kind">):ExamQuestion[]{
    return state.questions.filter(q=>(config.subjectId===null||q.subjectId===config.subjectId)&&(config.topicId===null||q.topicId===config.topicId)&&
        (config.source==="all"||q.sourceKind===config.source)&&(config.kind==="all"||q.kind===config.kind));
}
export function createSession(state:ExamState,items:ExamItem[],mode:ExamMode,durationMinutes:number|null,title:string,now:number,id:string):ExamState{
    if(state.active)throw new Error("Resume or submit the current session before starting a new one.");
    if(!items.length||items.length>MAX_SESSION_QUESTIONS||!unique(items.map(questionKey)))throw new Error("Choose 1–100 distinct questions.");
    if((mode==="mock"&&durationMinutes===null)||(durationMinutes!==null&&!integer(durationMinutes,1,180)))throw new Error("Choose a valid time limit.");
    const active:ExamSession={id,mode,title,startedAt:now,deadlineAt:durationMinutes===null?null:now+durationMinutes*60_000,
        items:items.map(item=>JSON.parse(JSON.stringify(item)) as ExamItem),responses:{},flags:[],index:0};
    assertSession(active,false);
    return {...state,active};
}
export function startSession(state:ExamState,config:SessionConfig,now:number,id:string,random:()=>number=Math.random):ExamState{
    const questions=eligibleQuestions(state,config);
    if(!integer(config.count,1,MAX_SESSION_QUESTIONS)||config.count>questions.length)throw new Error("Choose a question count within the available bank.");
    if(config.mode==="mock"){
        for(let i=questions.length-1;i>0;i--){const j=Math.max(0,Math.min(i,Math.floor(random()*(i+1))));[questions[i],questions[j]]=[questions[j],questions[i]];}
    }else{
        const latest=latestEvidence(state);
        const priority=(q:ExamQuestion)=>{const evidence=latest.get(questionKey(q));return !evidence?1:needsRetry(evidence.outcome)?0:evidence.outcome==="ungraded"?2:3;};
        questions.sort((a,b)=>priority(a)-priority(b)||a.id.localeCompare(b.id));
    }
    const items=questions.slice(0,config.count).map(q=>snapshotQuestion(q,state.topics.find(t=>t.id===q.topicId)!));
    return createSession(state,items,config.mode,config.durationMinutes,config.mode==="mock"?"Mock exam":"Practice session",now,id);
}
function requireActive(state:ExamState,id:string,now:number):ExamSession{
    if(!state.active||state.active.id!==id)throw new Error("This session is no longer active.");
    if(state.active.deadlineAt!==null&&now>=state.active.deadlineAt)throw new Error("Time is up. Submit the saved responses.");
    return state.active;
}
function itemByKey(session:ExamSession,key:string):ExamItem{
    const item=session.items.find(q=>questionKey(q)===key);if(!item)throw new Error("Question not in this session.");return item;
}
function patchResponse(state:ExamState,session:ExamSession,key:string,response:Response):ExamState{
    assertResponse(response,itemByKey(session,key),session.mode,false);
    return {...state,active:{...session,responses:{...session.responses,[key]:response}}};
}
export function answerQuestion(state:ExamState,id:string,key:string,answer:number|string|null,now:number):ExamState{
    const session=requireActive(state,id,now);const item=itemByKey(session,key);const existing=responseFor(session,item);
    if(existing.checked)throw new Error("This response is locked after feedback. Retry it in a new session.");
    const value=typeof answer==="string"&&!answer.trim()?null:answer;
    return patchResponse(state,session,key,{answer:value,checked:false,...(value===existing.answer&&existing.confidenceBefore!==undefined?{confidenceBefore:existing.confidenceBefore}:{})});
}
/** Capture an optional MCQ judgment before revealing or submitting; changing the answer clears it. */
export function setResponseConfidence(state:ExamState,id:string,key:string,confidence:number|null,now:number):ExamState{
    const session=requireActive(state,id,now),item=itemByKey(session,key),response=responseFor(session,item);
    if(item.kind!=="mcq"||response.answer===null||response.checked||(confidence!==null&&!integer(confidence,0,100)))throw new Error("Choose an MCQ answer before recording confidence, and do so before feedback.");
    const next={...response};
    if(confidence===null)delete next.confidenceBefore;else next.confidenceBefore=confidence;
    return patchResponse(state,session,key,next);
}
export function revealPracticeFeedback(state:ExamState,id:string,key:string,now:number):ExamState{
    const session=requireActive(state,id,now);
    if(session.mode!=="practice")throw new Error("Mock answers are withheld until submission.");
    const response=responseFor(session,itemByKey(session,key));
    return patchResponse(state,session,key,{...response,checked:true});
}
export function ratePracticeWritten(state:ExamState,id:string,key:string,rating:Rating,now:number):ExamState{
    const session=requireActive(state,id,now);
    const item=itemByKey(session,key),response=responseFor(session,item);
    if(session.mode!=="practice"||item.kind!=="written"||!response.checked||response.answer===null)throw new Error("Review the reference after a written attempt before self-assessing.");
    return patchResponse(state,session,key,{...response,rating});
}
export function moveQuestion(state:ExamState,id:string,index:number,now:number):ExamState{
    const session=requireActive(state,id,now);if(!integer(index,0,session.items.length-1))throw new Error("Invalid question number.");
    return {...state,active:{...session,index}};
}
export function toggleFlag(state:ExamState,id:string,key:string,now:number):ExamState{
    const session=requireActive(state,id,now);itemByKey(session,key);
    return {...state,active:{...session,flags:session.flags.includes(key)?session.flags.filter(k=>k!==key):[...session.flags,key]}};
}
export function submitSession(state:ExamState,id:string,now:number):ExamState{
    const session=state.active;if(!session||session.id!==id)throw new Error("This session has already been submitted.");
    const timedOut=session.deadlineAt!==null&&now>=session.deadlineAt;
    const submittedAt=timedOut?session.deadlineAt!:Math.max(now,session.startedAt);
    const attempt:ExamAttempt={...session,submittedAt,submitReason:timedOut?"timeout":"manual"};
    return {...state,active:null,attempts:[...state.attempts,attempt]};
}
export function expireSession(state:ExamState,now:number):ExamState{
    return state.active?.deadlineAt!==null&&state.active?.deadlineAt!==undefined&&now>=state.active.deadlineAt?submitSession(state,state.active.id,now):state;
}
export function rateSubmittedWritten(state:ExamState,id:string,key:string,rating:Rating):ExamState{
    const attempt=state.attempts.find(a=>a.id===id);
    if(!attempt)throw new Error("Attempt is unavailable.");
    const item=itemByKey(attempt,key),response=responseFor(attempt,item);
    if(item.kind!=="written"||response.answer===null||!validRating(rating))throw new Error("Only answered written questions may be self-assessed.");
    return {...state,attempts:state.attempts.map(a=>a.id===id?{...a,responses:{...a.responses,[key]:{...response,rating}}}:a)};
}

const sourceNames:Record<SourceKind,string>={original:"Original",pyq:"Previous-year",reference:"Reference"};
export function sourceText(q:Pick<ExamQuestion,"sourceKind"|"sourceLabel"|"year">):string{
    return [sourceNames[q.sourceKind],q.year,q.sourceLabel].filter(Boolean).join(" · ");
}
