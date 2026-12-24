import { describe, expect, it } from "vitest";
import { answerQuestion, assertExamState, createSession, emptyExamState, expireSession, mistakeQueue, moveQuestion, questionKey, ratePracticeWritten, rateSubmittedWritten, removeQuestion, removeTopic, revealPracticeFeedback, scoreAttempt, snapshotQuestion, startSession, subjectSignals, submitSession, toggleFlag, topicEvidence, upsertQuestion, upsertTopic, type ExamQuestion, type ExamState, type SessionConfig, type Topic } from "../services/examCore";
import { EXAM_KEY, loadExamState, parseQuestionImport, saveExamState } from "../services/examStorage";
import { bindWorkspaceAccount, isPortableWorkspaceKey, resetWorkspaceScopeForTests, workspaceStorage } from "../services/workspaceScope";

const now=1_800_000_000_000;
const topic:Topic={id:"t",subjectId:1,chapter:"Mechanics",title:"Force",status:"studying",noteId:null,resourceId:null};
const common={revision:1,topicId:"t",subjectId:1,explanation:"Use Newton's law",sourceKind:"original" as const,sourceLabel:"",year:null};
const mcq:ExamQuestion={...common,id:"q1",kind:"mcq",prompt:"SI unit of force?",choices:["Newton","Joule"],correctIndex:0,marks:4,penalty:1};
const other:ExamQuestion={...mcq,id:"q2",prompt:"SI unit of energy?",correctIndex:1};
const written:ExamQuestion={...common,id:"q3",kind:"written",prompt:"Explain force.",expectedAnswer:"Mass times acceleration."};
const bank=()=>[mcq,other,written].reduce((s,q)=>upsertQuestion(s,q),upsertTopic(emptyExamState(),topic));
const config=(patch:Partial<SessionConfig>={}):SessionConfig=>({mode:"mock",subjectId:1,topicId:"t",source:"all",kind:"all",count:3,durationMinutes:1,...patch});
const start=(s:ExamState=bank(),patch:Partial<SessionConfig>={},id="a")=>startSession(s,config(patch),now,id,()=>.999);
const key=questionKey(mcq);
describe("exam learning engine",()=>{
    it("scores custom positive and negative marks but keeps written self-ratings separate",()=>{
        let s=start();s=answerQuestion(s,"a",key,1,now+100);
        s=answerQuestion(s,"a",questionKey(written),"Acceleration times mass",now+200);
        expect(()=>revealPracticeFeedback(s,"a",key,now+300)).toThrow("withheld");
        s=submitSession(s,"a",now+400);
        expect(scoreAttempt(s.attempts[0])).toEqual({objective:{correct:0,incorrect:1,unanswered:1,score:-1,max:8},written:{correct:0,partial:0,incorrect:0,unanswered:0,ungraded:1}});
        s=rateSubmittedWritten(s,"a",questionKey(written),"correct");
        expect(scoreAttempt(s.attempts[0]).written.correct).toBe(1);
        expect(scoreAttempt(s.attempts[0]).objective.score).toBe(-1);
        assertExamState(s);
    });
    it("never accepts changes after the absolute deadline; timeout is idempotent",()=>{
        let s=start();s=answerQuestion(s,"a",key,0,now+1);
        s=toggleFlag(s,"a",key,now+2);s=moveQuestion(s,"a",1,now+3);
        expect(()=>answerQuestion(s,"a",key,1,now+60_000)).toThrow("Time is up");
        expect(()=>moveQuestion(s,"a",0,now+61_000)).toThrow("Time is up");
        s=expireSession(s,now+90_000);
        expect(s.active).toBeNull();expect(s.attempts[0]).toMatchObject({submittedAt:now+60_000,submitReason:"timeout",index:1,flags:[key]});
        expect(scoreAttempt(s.attempts[0]).objective.score).toBe(4);
        expect(expireSession(s,now+90_001)).toBe(s);
        expect(()=>submitSession(s,"a",now+90_000)).toThrow("already been submitted");
    });
    it("locks an honest retrieval when feedback is revealed, even if it was blank",()=>{
        let s=start(bank(),{mode:"practice",durationMinutes:null});
        s=revealPracticeFeedback(s,"a",key,now+1);
        expect(()=>answerQuestion(s,"a",key,0,now+2)).toThrow("locked");
        s=answerQuestion(s,"a",questionKey(written),"My answer",now+3);
        expect(()=>ratePracticeWritten(s,"a",questionKey(written),"partial",now+4)).toThrow("before self-assessing");
        s=revealPracticeFeedback(s,"a",questionKey(written),now+5);
        s=ratePracticeWritten(s,"a",questionKey(written),"partial",now+6);
        s=submitSession(s,"a",now+7);
        expect(scoreAttempt(s.attempts[0]).objective.unanswered).toBe(2);
        expect(mistakeQueue(s).map(e=>e.outcome).sort()).toEqual(["partial","unanswered","unanswered"]);
    });
    it("preserves original snapshots after editing and deletion, and stops stale evidence informing current versions",()=>{
        let s=start(bank(),{count:1,kind:"mcq"});
        s=answerQuestion(s,"a",key,1,now+1);
        s=submitSession(s,"a",now+2);
        s=upsertQuestion(s,{...mcq,correctIndex:1,prompt:"Edited question"});
        expect(s.questions.find(q=>q.id===mcq.id)?.revision).toBe(2);
        expect(s.attempts[0].items[0].prompt).toBe(mcq.prompt);
        expect(scoreAttempt(s.attempts[0]).objective.score).toBe(-1);
        expect(topicEvidence(s)[0]).toMatchObject({untested:3,objectiveAnswered:0,retryCount:0});
        expect(mistakeQueue(s)[0].historical).toBe(true);
        s=removeQuestion(s,mcq.id);expect(s.attempts[0].items[0].prompt).toBe(mcq.prompt);
        expect(()=>removeTopic(s,topic.id)).toThrow("question-bank");
        assertExamState(s);
    });
    it("prioritizes incorrect current questions and clears a mistake after a correct retry",()=>{
        let s=start(bank(),{count:1,kind:"mcq"});
        s=answerQuestion(s,"a",key,1,now+1);s=submitSession(s,"a",now+2);
        expect(subjectSignals(s)[0]).toMatchObject({answered:1,correct:0,retryCount:1,topicId:"t",topicReason:"retry"});
        const retry=start(s,{mode:"practice",durationMinutes:null,count:1},"b");
        expect(retry.active?.items[0].id).toBe("q1");
        s=answerQuestion(retry,"b",key,0,now+3);s=submitSession(s,"b",now+4);
        expect(mistakeQueue(s)).toHaveLength(0);
        expect(subjectSignals(s)[0]).toMatchObject({answered:1,correct:1,retryCount:0,topicReason:"unassessed"});
    });
    it("rejects invalid session parameters, duplicate snapshots and cross-topic questions",()=>{
        expect(()=>start(bank(),{count:4})).toThrow("question count");
        expect(()=>start(bank(),{durationMinutes:null})).toThrow("time limit");
        expect(()=>start(start())).toThrow("Resume");
        const item=snapshotQuestion(mcq,topic);
        expect(()=>createSession(bank(),[item,item],"practice",null,"Retry",now,"b")).toThrow("distinct");
        expect(()=>upsertQuestion(bank(),{...mcq,topicId:"missing"})).toThrow("existing topic");
    });
    it("validates full imported batches, preserves student sources and scopes every record to its topic",()=>{
        let n=0;const ids=()=>String(++n);
        const questions=parseQuestionImport(JSON.stringify([{kind:"mcq",prompt:"Example",choices:["A","B"],correctIndex:1,sourceKind:"pyq",year:2025},{kind:"written",prompt:"Explain",expectedAnswer:"Reference"}]),topic,ids);
        expect(questions[0]).toMatchObject({topicId:"t",subjectId:1,year:2025,sourceKind:"pyq",marks:1,penalty:0});
        expect(()=>parseQuestionImport(JSON.stringify([{kind:"written",prompt:"Ok",expectedAnswer:"Reference"},{kind:"mcq",prompt:"Bad",choices:["A","A"],correctIndex:1}]),topic,ids)).toThrow("Question 2");
        expect(()=>parseQuestionImport(JSON.stringify([{kind:"mcq",prompt:"Bad",choices:["A","B"],correctIndex:0,sourceKind:"pyq"}]),topic,ids)).toThrow("year or source");
    });
});
describe("exam persistence",()=>{
    it("resumes saved sessions across account switches and rejects stale writes",()=>{
        bindWorkspaceAccount("exam-a");
        const old=loadExamState();const saved=saveExamState(start());
        expect(loadExamState()).toEqual(saved);expect(isPortableWorkspaceKey(EXAM_KEY)).toBe(true);
        expect(()=>saveExamState(old)).toThrow("another context");
        resetWorkspaceScopeForTests();bindWorkspaceAccount("exam-b");
        expect(loadExamState()).toEqual(emptyExamState());
        resetWorkspaceScopeForTests();bindWorkspaceAccount("exam-a");
        expect(loadExamState()).toEqual(saved);
        const complete=saveExamState(expireSession(loadExamState(),now+100_000));
        expect(complete.attempts).toHaveLength(1);expect(complete.active).toBeNull();
    });
    it("preserves damaged data instead of silently overwriting it",()=>{
        bindWorkspaceAccount("exam-damaged");
        workspaceStorage.setItem(EXAM_KEY,"{invalid");
        expect(()=>loadExamState()).toThrow();
        expect(()=>saveExamState(bank())).toThrow();
        expect(workspaceStorage.getItem(EXAM_KEY)).toBe("{invalid");
    });
});
