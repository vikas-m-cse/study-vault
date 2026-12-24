import { describe, expect, it } from "vitest";
import { analyze, conceptSignals, type AnalyticsInput } from "../services/analyticsCore";
import { addDays, emptyPlannerState, localDateKey } from "../services/adaptivePlanner";
import { answerQuestion, assertExamState, createSession, emptyExamState, questionKey, revealPracticeFeedback, setResponseConfidence, snapshotQuestion, submitSession, type ExamAttempt, type ExamQuestion, type Topic } from "../services/examCore";
import type { LearningEvent } from "../services/learningCore";
import type { ReviewConcept, ReviewSchedule } from "../services/reviewSession";

const now=new Date("2026-12-21T12:00:00").getTime(), DAY=86_400_000;
const concept=(id:string,subjectId?:number):ReviewConcept=>({id,noteId:"n",noteTitle:"Notes",title:id,prompt:"Recall",answer:"Source",index:1,totalInNote:1,subjectId,tags:[]});
const event=(conceptId:string,at:number,outcome:LearningEvent["outcome"],confidenceBefore?:number):LearningEvent=>({conceptId,at,outcome,source:"review",questionType:"recall",confidence:80,...(confidenceBefore!==undefined?{confidenceBefore}:{})});
const schedule=(nextReviewAt:number):ReviewSchedule=>({level:1,nextReviewAt,lastReviewedAt:now-DAY*3,attempts:1,streak:1});
function report(input:Partial<AnalyticsInput>={}){
    return analyze({concepts:[concept("a",1)],schedules:{},events:[],exam:null,planner:null,focus:null,now,period:7,scope:"all",...input});
}
const topic:Topic={id:"t",subjectId:1,chapter:"Mechanics",title:"Force",status:"studying",noteId:null,resourceId:null};
const question:ExamQuestion={id:"q",revision:2,topicId:"t",subjectId:1,kind:"mcq",prompt:"Unit of force?",choices:["Newton","Joule"],correctIndex:0,marks:4,penalty:1,explanation:"Newtons.",sourceKind:"original",sourceLabel:"",year:null};
const written:ExamQuestion={id:"w",revision:1,topicId:"t",subjectId:1,kind:"written",prompt:"Define force.",expectedAnswer:"An interaction.",explanation:"",sourceKind:"original",sourceLabel:"",year:null};
function attempt(q:ExamQuestion,at:number,answer:number|string|null,confidenceBefore?:number,rating?:"correct"|"partial"|"incorrect"):ExamAttempt{
    return {id:q.id+q.revision+at,mode:"practice",title:"Attempt",startedAt:at-1000,deadlineAt:null,items:[snapshotQuestion(q,topic)],responses:{[questionKey(q)]:{answer,checked:true,...(confidenceBefore===undefined?{}:{confidenceBefore}),...(rating?{rating}:{})}},flags:[],index:0,submittedAt:at,submitReason:"manual"};
}

describe("learning analytics",()=>{
    it("measures delayed self-rated recall with prior history outside the window and excludes obsolete or unspaced evidence",()=>{
        const old=event("a",now-10*DAY,"correct");
        const events=[old,event("a",now-2*DAY,"partial"),event("a",now-DAY,"incorrect"),event("a",now,"correct"),event("obsolete",now-DAY,"correct"),{...event("a",now-DAY/2,"correct"),source:"study-tool" as const},event("a",now+1,"incorrect")];
        const r=report({events});
        expect(r.reviewOutcomes).toEqual({count:3,correct:1,partial:1,incorrect:1,score:50});
        expect(r.delayed).toEqual({count:3,correct:1,partial:1,incorrect:1,score:50,conceptCount:1});
        expect(r.weekDelayed).toMatchObject({count:1,partial:1,score:50});
        expect(r.historicalReviews).toBe(1);
        expect(r.daily.reduce((n,d)=>n+d.reviews,0)).toBe(3);
        expect(r.reviewCalibration?.count).toBe(0);
    });
    it("prioritizes exact current IDs and separates overdue, due now, later today and new coverage",()=>{
        const r=report({concepts:[concept("overdue",1),concept("due",1),concept("later",1),concept("new",1),concept("new-other",2),concept("unscheduled",1)],schedules:{overdue:schedule(now-DAY),due:schedule(now-1000),later:schedule(now+3600000)},events:[event("unscheduled",now-DAY,"partial")],scope:1});
        expect(r.review).toMatchObject({total:5,reviewed:4,overdue:1,dueNow:1,laterToday:1,newCount:1,unscheduled:1,reviewIds:["overdue","due","unscheduled"],newIds:["new"]});
        expect(report({concepts:[],events:null}).review).toBeNull();
    });
    it("uses distinct days rather than rewarding repeated same-day answers",()=>{
        const events=[event("a",now-3*DAY,"correct"),...Array.from({length:20},(_,i)=>event("a",now-1000-i,"correct")),event("a",now,"incorrect")];
        expect(conceptSignals(events,now).get("a")).toMatchObject({days:2,score:50,recentMisses:1,lastOutcome:"incorrect",delayedMiss:false});
    });
    it("compares genuine pre-feedback confidence only and withholds tiny-sample aggregate gaps",()=>{
        const events=[event("a",now-5*DAY,"correct",100),event("a",now-4*DAY,"incorrect",100),event("a",now-3*DAY,"partial",100),event("a",now-2*DAY,"correct",100),event("a",now-DAY,"incorrect",100),event("a",now,"correct"),{...event("a",now-1000,"correct",100),source:"study-tool" as const}];
        const cal=report({events}).reviewCalibration;
        expect(cal).toMatchObject({count:5,confidence:100,performance:50,bias:50,meanAbsoluteGap:50,highConfidenceMisses:3});
        expect(cal?.bands[2]).toMatchObject({count:5,performance:50});
        expect(report({events:events.slice(0,2)}).reviewCalibration).toMatchObject({count:2,bias:null,performance:null});
    });
    it("uses latest current question revisions for accuracy and keeps written self-assessment separate",()=>{
        const untouched={...question,id:"untested"};
        const exam={...emptyExamState(),topics:[topic],questions:[question,written,untouched],attempts:[attempt({...question,revision:1},now-4*DAY,0),attempt(question,now-3*DAY,0,100),attempt(question,now-DAY,1,100),attempt(written,now-1000,"An interaction",undefined,"partial")]};
        const r=report({exam});
        expect(r.exam).toMatchObject({total:3,attempted:2,untested:1,objectiveAnswered:1,objectiveCorrect:0,accuracy:0,writtenAssessed:1,writtenCorrect:0,historicalResponses:1});
        expect(r.exam?.calibration).toMatchObject({count:1,highConfidenceMisses:1,bias:null});
        expect(r.exam?.topics[0]).toMatchObject({id:"t",highConfidenceMisses:1,retry:2,untested:1});
        expect(r.daily.reduce((n,d)=>n+d.mcqResponses,0)).toBe(2);
        expect(report({exam,scope:2}).exam).toMatchObject({total:0,accuracy:null});
    });
    it("calculates completed-day target adherence without pooling unrelated time streams",()=>{
        const today=localDateKey(now),yesterday=addDays(today,-1),p=emptyPlannerState();
        p.goals=[{id:"g",title:"Goal",subjectId:1,examDate:addDays(today,10),targetMinutes:120,difficulty:3,readiness:50}];
        p.targets=[{date:yesterday,goals:[{goalId:"g",minutes:30}]},{date:today,goals:[{goalId:"g",minutes:100}]}];
        p.logs=[{id:"l",goalId:"g",title:"Goal",subjectId:1,date:yesterday,minutes:80}];
        const focus=[{id:"f",date:yesterday,actualSeconds:1200,completed:true,endedAt:now-DAY}];
        const r=report({planner:p,focus});
        expect(r.pacing).toMatchObject({manualMinutes:80,targetMinutes:30,loggedAgainst:30,targetDays:1,coverage:100,focusSeconds:1200,focusSessions:1});
        expect(report({planner:p,focus,scope:1}).pacing).toMatchObject({manualMinutes:80,focusSeconds:null});
    });
});
describe("pre-feedback MCQ confidence",()=>{
    it("requires an answer, clears on changed answer, locks at feedback and survives submission",()=>{
        const base={...emptyExamState(),topics:[topic],questions:[question]};
        const key=questionKey(question),id="session";
        let state=createSession(base,[snapshotQuestion(question,topic)],"practice",null,"Practice",now-10000,id);
        expect(()=>setResponseConfidence(state,id,key,75,now-9000)).toThrow();
        state=answerQuestion(state,id,key,0,now-8000);
        expect(()=>setResponseConfidence(state,id,key,101,now-7900)).toThrow();
        state=setResponseConfidence(state,id,key,75,now-7000);
        state=answerQuestion(state,id,key,1,now-6000);
        expect(state.active?.responses[key].confidenceBefore).toBeUndefined();
        state=setResponseConfidence(state,id,key,100,now-5000);
        state=revealPracticeFeedback(state,id,key,now-4000);
        expect(()=>setResponseConfidence(state,id,key,50,now-3000)).toThrow();
        state=submitSession(state,id,now);
        assertExamState(state);
        expect(state.attempts[0].responses[key]).toMatchObject({answer:1,confidenceBefore:100});
    });
});
