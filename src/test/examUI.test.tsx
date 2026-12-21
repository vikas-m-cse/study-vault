import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ExamPrep from "../ExamPrep";
import { bindWorkspaceAccount } from "../services/workspaceScope";
import { loadExamState, saveExamState } from "../services/examStorage";
import { emptyExamState, startSession, upsertQuestion, upsertTopic, type ExamQuestion, type Topic } from "../services/examCore";
import type { Subject } from "../Subjects";

const subjects:Subject[]=[{id:1,name:"Physics",description:"Mechanics",color:"blue"}];
const topic:Topic={id:"t",subjectId:1,chapter:"Mechanics",title:"Force",status:"studying",noteId:null,resourceId:null};
const question:ExamQuestion={id:"q",revision:1,topicId:"t",subjectId:1,kind:"mcq",prompt:"SI unit of force?",choices:["Newton","Joule"],correctIndex:0,marks:4,penalty:1,explanation:"Force is measured in newtons.",sourceKind:"original",sourceLabel:"",year:null};
const props={subjects,resources:[],focusSubjectId:null,focusTopicId:null,onOpenNote:vi.fn(),onOpenResource:vi.fn(),onOpenPlanner:vi.fn()};
const bank=()=>upsertQuestion(upsertTopic(emptyExamState(),topic),question);
describe("exam workspace UI",()=>{
    it("creates a syllabus topic and question, then saves a timed mock result",async()=>{
        bindWorkspaceAccount("exam-ui");
        const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
        try{
            render(<ExamPrep {...props}/>);
            fireEvent.click(screen.getByRole("button",{name:"Add topic"}));
            fireEvent.change(screen.getByLabelText("Chapter"),{target:{value:"Mechanics"}});
            fireEvent.change(screen.getByLabelText("Topic"),{target:{value:"Force"}});
            fireEvent.click(screen.getByRole("button",{name:"Save topic"}));
            expect(loadExamState().topics[0]).toMatchObject({title:"Force",chapter:"Mechanics"});
            fireEvent.click(screen.getByRole("button",{name:"Question bank"}));
            fireEvent.click(screen.getByRole("button",{name:"Add question"}));
            fireEvent.change(screen.getByLabelText("Question prompt"),{target:{value:"SI unit of force?"}});
            fireEvent.change(screen.getByLabelText("Answer choices (one per line)"),{target:{value:"Newton\nJoule"}});
            fireEvent.change(screen.getByLabelText("Corrective explanation (optional)"),{target:{value:"Force is measured in newtons."}});
            fireEvent.click(screen.getByRole("button",{name:"Save question"}));
            expect(loadExamState().questions).toHaveLength(1);
            fireEvent.click(screen.getByRole("button",{name:"Practice"}));
            fireEvent.click(screen.getByRole("button",{name:/Mock examination/}));
            fireEvent.click(screen.getByRole("button",{name:"Start mock exam"}));
            fireEvent.click(screen.getByRole("radio",{name:"Newton"}));
            expect(screen.queryByText("Force is measured in newtons.")).toBeNull();
            expect(screen.queryByRole("button",{name:"Check answer"})).toBeNull();
            expect(loadExamState().active).not.toBeNull();
            fireEvent.click(screen.getByRole("button",{name:"Submit exam"}));
            expect(await screen.findByText("1 / 1")).toBeTruthy();
            expect(loadExamState().attempts).toHaveLength(1);
            expect(loadExamState().active).toBeNull();
        }finally{confirm.mockRestore();}
    });
    it("resumes the saved question, reveals practice feedback only after checking, and locks the response",async()=>{
        bindWorkspaceAccount("exam-ui");
        saveExamState(startSession(bank(),{mode:"practice",subjectId:null,topicId:null,source:"all",kind:"all",count:1,durationMinutes:null},Date.now(),"resume"));
        render(<ExamPrep {...props}/>);
        expect(await screen.findByText("SI unit of force?")).toBeTruthy();
        fireEvent.click(screen.getByRole("radio",{name:"Joule"}));
        expect(screen.queryByText(/Explanation:/)).toBeNull();
        fireEvent.click(screen.getByRole("button",{name:"Check answer"}));
        expect(screen.getByText(/Explanation:/)).toBeTruthy();
        expect(screen.getByRole("radio",{name:"Joule"})).toHaveProperty("disabled",false);
        expect(screen.getByRole("radio",{name:"Joule"}).closest("fieldset")).toHaveProperty("disabled",true);
        await waitFor(()=>expect(loadExamState().active?.responses['["q",1]'].checked).toBe(true));
    });
    it("automatically submits an expired saved mock when reopening Exam Prep",async()=>{
        bindWorkspaceAccount("exam-ui");
        saveExamState(startSession(bank(),{mode:"mock",subjectId:null,topicId:null,source:"all",kind:"all",count:1,durationMinutes:1},Date.now()-61_000,"expired"));
        render(<ExamPrep {...props}/>);
        expect(await screen.findByText("Attempt results",{}, {timeout:3000})).toBeTruthy();
        expect(loadExamState().attempts[0].submitReason).toBe("timeout");
    });
});
