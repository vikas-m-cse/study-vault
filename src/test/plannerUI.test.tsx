import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdaptivePlanner from "../AdaptivePlanner";
import Review from "../Review";
import { bindWorkspaceAccount } from "../services/workspaceScope";
import { loadPlannerState, loadPlannerEvidence } from "../services/plannerStorage";
import { stableConceptId } from "../services/conceptIdentity";
import { getLearningEvents } from "../services/learningCore";
import { createNote } from "../services/noteStorage";
import { saveSubjects } from "../services/storage";
import type { Note } from "../types/note";
import type { Subject } from "../Subjects";

const subjects:Subject[]=[{id:1,name:"Physics",description:"Mechanics",color:"blue"}];
const note:Note={id:"force",title:"Newton's laws",subjectId:1,content:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Force equals mass times acceleration."}]}]},plainText:"Force equals mass times acceleration.",tags:[],pinned:false,favourite:false,status:"active",createdAt:"2026-01-01T00:00:00Z",updatedAt:"2026-01-01T00:00:00Z",linkedNoteIds:[]};
const forceId=stableConceptId(note.id,"",note.plainText);
const otherId=stableConceptId("other","","Unrelated concept");
function setup(){
    bindWorkspaceAccount("student-a");
    const review=vi.fn(); const props={subjects,onOpenReview:review,onOpenSubject:vi.fn(),onOpenTimetable:vi.fn(),onOpenFocus:vi.fn()};
    return {review,props};
}
describe("adaptive planner workflows",()=>{
    it("creates an exam, logs actual study and updates planned workload",async()=>{
        const {props}=setup();
        render(<AdaptivePlanner {...props}/>);
        await screen.findByText("Today's sessions");
        fireEvent.click(screen.getByRole("button",{name:"Exam goal"}));
        fireEvent.change(screen.getByLabelText("Exam or deadline"),{target:{value:"Mechanics final"}});
        fireEvent.change(screen.getByLabelText("Estimated work (minutes)"),{target:{value:"180"}});
        fireEvent.click(screen.getByRole("button",{name:"Save exam goal"}));
        expect(loadPlannerState().goals[0]).toMatchObject({title:"Mechanics final",subjectId:1,targetMinutes:180});
        fireEvent.click(screen.getAllByRole("button",{name:"Log study"})[0]);
        fireEvent.change(screen.getByLabelText(/Minutes studied for Mechanics final/),{target:{value:"20"}});
        fireEvent.click(screen.getByRole("button",{name:"Record study"}));
        expect(loadPlannerState().logs[0]).toMatchObject({title:"Mechanics final",minutes:20});
        expect(await screen.findByText("20m logged")).toBeTruthy();
        expect(screen.getByText("2h 40m remaining")).toBeTruthy();
    });
    it("saves a day-specific zero allowance and leaves the day free",async()=>{
        const {props}=setup();
        render(<AdaptivePlanner {...props}/>);
        await screen.findByText("Today's sessions");
        fireEvent.click(screen.getByRole("button",{name:"Adjust day allowance"}));
        fireEvent.change(screen.getByLabelText("Total study allowance for this date (minutes)"),{target:{value:"0"}});
        fireEvent.click(screen.getByRole("button",{name:"Save day allowance"}));
        expect(await screen.findByText("Rest day or no available study time.")).toBeTruthy();
        expect(Object.values(loadPlannerState().settings.dateOverrides)).toEqual([0]);
    });
    it("opens the planned concept IDs rather than an unrelated review queue",async()=>{
        const {props,review}=setup();
        await saveSubjects(subjects);
        await createNote(note);
        render(<AdaptivePlanner {...props}/>);
        fireEvent.click(await screen.findByRole("button",{name:"Start recall"}));
        expect(review).toHaveBeenCalledWith([forceId]);
    });
    it("planned recall constrains the actual Review session and records evidence",async()=>{
        const {props}=setup();
        await saveSubjects(subjects);
        await createNote(note);
        await createNote({...note,id:"other",title:"Other concept",plainText:"Unrelated concept",content:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Unrelated concept"}]}]}});
        render(<Review resources={[]} subjects={props.subjects} plannedConceptIds={[forceId]} onBackToPlanner={vi.fn()}/>);
        expect(await screen.findByRole("heading",{name:"Planned recall session"})).toBeTruthy();
        fireEvent.click(await screen.findByRole("button",{name:"I can't recall"}));
        fireEvent.click(screen.getByRole("button",{name:/Again: I could not recall/}));
        expect(await screen.findByRole("heading",{name:"Session complete."})).toBeTruthy();
        expect(screen.queryByRole("heading",{name:"Other concept"})).toBeNull();
        await waitFor(()=>expect(getLearningEvents()).toHaveLength(1));
        expect(getLearningEvents()[0]).toMatchObject({conceptId:forceId,outcome:"incorrect"});
        const evidence=await loadPlannerEvidence();
        expect(evidence.concepts.find(c=>c.id===forceId)?.dueAt).not.toBeNull();
        expect(evidence.concepts.find(c=>c.id===otherId)?.dueAt).toBeNull();
    });
});
