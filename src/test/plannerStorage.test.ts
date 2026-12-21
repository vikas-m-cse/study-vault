import { describe, expect, it } from "vitest";
import { bindWorkspaceAccount, resetWorkspaceScopeForTests, isPortableWorkspaceKey, workspaceStorage } from "../services/workspaceScope";
import { emptyPlannerState, localDateKey } from "../services/adaptivePlanner";
import { PLANNER_KEY, loadPlannerEvidence, loadPlannerState, savePlannerState } from "../services/plannerStorage";
import { buildReviewConcepts } from "../services/reviewSession";
import { createNote } from "../services/noteStorage";
import { recordLearningEvent } from "../services/learningCore";
import type { Note } from "../types/note";

const note:Note={id:"note-a",title:"Newton",content:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Force equals mass times acceleration."}]}]},plainText:"Force equals mass times acceleration.",tags:[],pinned:false,favourite:false,status:"active",createdAt:"2026-01-01T00:00:00Z",updatedAt:"2026-01-01T00:00:00Z",linkedNoteIds:[]};

describe("planner persistence and learning evidence",()=>{
    it("saves settings and goals in the correct account and portable backup namespace",()=>{
        bindWorkspaceAccount("student-a");
        const state=emptyPlannerState();state.settings.minutesByWeekday[1]=75;
        state.goals=[{id:"g",title:"Exam",subjectId:1,examDate:"2027-01-10",targetMinutes:200,difficulty:3,readiness:40}];
        savePlannerState(state);
        expect(loadPlannerState()).toEqual(state);
        expect(isPortableWorkspaceKey(PLANNER_KEY)).toBe(true);
        resetWorkspaceScopeForTests();bindWorkspaceAccount("student-b");
        expect(loadPlannerState()).toEqual(emptyPlannerState());
        resetWorkspaceScopeForTests();bindWorkspaceAccount("student-a");
        expect(loadPlannerState()).toEqual(state);
    });
    it("refuses invalid saved data and never replaces it with defaults",()=>{
        bindWorkspaceAccount("student-a");
        workspaceStorage.setItem(PLANNER_KEY,"{invalid");
        expect(()=>loadPlannerState()).toThrow();
        expect(workspaceStorage.getItem(PLANNER_KEY)).toBe("{invalid");
        const state=emptyPlannerState();state.settings.minutesByWeekday[0]=-1;
        expect(()=>savePlannerState(state)).toThrow("availability");
        expect(workspaceStorage.getItem(PLANNER_KEY)).toBe("{invalid");
    });
    it("reuses Review concept IDs, schedule and actual rated outcomes without modifying review data",async()=>{
        bindWorkspaceAccount("student-a");
        await createNote(note);
        await createNote({...note,id:"archived",status:"archived"});
        const now=new Date("2026-12-21T12:00:00").getTime();
        const id=buildReviewConcepts(note)[0].id;
        const schedule={ [id]:{level:1,nextReviewAt:now+60000,lastReviewedAt:now-1000,streak:1,attempts:1} };
        workspaceStorage.setItem("studyvault-review-v2",JSON.stringify(schedule));
        recordLearningEvent({conceptId:id,questionType:"recall",outcome:"incorrect",confidence:30,at:now-1000,nextReviewAt:now+60000,reviewLevel:1});
        const evidence=await loadPlannerEvidence(now);
        expect(evidence.concepts).toHaveLength(1);
        expect(evidence.concepts[0]).toMatchObject({id,dueAt:now+60000,lastOutcome:"incorrect"});
        expect(evidence.reviewedEstimateByDate[localDateKey(now)]).toBe(5);
        expect(workspaceStorage.getItem("studyvault-review-v2")).toBe(JSON.stringify(schedule));
    });
    it("does not fabricate an upcoming review schedule for a new note",async()=>{
        bindWorkspaceAccount("student-a");
        await createNote(note);
        const evidence=await loadPlannerEvidence();
        expect(evidence.concepts[0]).toMatchObject({dueAt:null,practiceScore:null});
        expect(evidence.timetable).toBeNull();
        expect(evidence.reviewedEstimateByDate).toEqual({});
    });
});
