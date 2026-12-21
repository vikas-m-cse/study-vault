import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Knowledge from "../Knowledge";
import Notes from "../Notes";
import type { Note } from "../types/note";
import { createNote, getNote } from "../services/noteStorage";
import { bindWorkspaceAccount, workspaceStorage } from "../services/workspaceScope";
import { buildReviewConcepts, getReviewRatingPlan } from "../services/reviewSession";
import { recordLearningEvent } from "../services/learningCore";
import { readReviewSchedules } from "../services/conceptRecovery";
const note=(id:string,title:string,text:string,links:string[]=[]):Note=>({id,title,content:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text}]}]},plainText:text,tags:[],pinned:false,favourite:false,status:"active",createdAt:"2026-01-01T00:00:00Z",updatedAt:"2026-01-01T00:00:00Z",linkedNoteIds:links});
const a=note("a","Newton's laws","Force equals mass times acceleration.",["b"]);
const b=note("b","Dynamics","Acceleration changes velocity.");
const props={subjects:[],focusNoteId:"a",onOpenNote:vi.fn(),onOpenReview:vi.fn()};
describe("knowledge workspace",()=>{
    it("follows saved links, shows backlinks and searches passages from real notes",async()=>{
        bindWorkspaceAccount("knowledge-ui");
        await createNote(a);await createNote(b);
        render(<Knowledge {...props}/>);
        expect(await screen.findByRole("heading",{name:"Newton's laws"})).toBeTruthy();
        fireEvent.click(screen.getByRole("button",{name:/Dynamics Linked from selected note/}));
        expect(await screen.findByRole("heading",{name:"Dynamics"})).toBeTruthy();
        expect(screen.getByRole("button",{name:/Newton's laws Links to selected note/})).toBeTruthy();
        fireEvent.click(screen.getByRole("button",{name:"Search"}));
        fireEvent.change(screen.getByRole("searchbox",{name:"Search note passages"}),{target:{value:"force mass"}});
        expect(await screen.findByText(a.plainText)).toBeTruthy();
        fireEvent.click(screen.getAllByRole("button",{name:"Open source"})[0]);
        expect(props.onOpenNote).toHaveBeenCalledWith("a");
    });
    it("persists a note link using the existing autosave and shows the receiving note's backlink",async()=>{
        bindWorkspaceAccount("knowledge-ui");
        await createNote({...a,linkedNoteIds:[]});await createNote(b);
        render(<Notes resources={[]} subjects={[]} openNoteId="a"/>);
        expect(await screen.findByDisplayValue("Newton's laws")).toBeTruthy();
        fireEvent.click(screen.getByRole("button",{name:"Note details"}));
        fireEvent.change(screen.getByLabelText("Link to another note"),{target:{value:"b"}});
        fireEvent.click(screen.getByRole("button",{name:"Add link"}));
        await waitFor(async()=>expect((await getNote("a"))?.linkedNoteIds).toEqual(["b"]),{timeout:3000});
        fireEvent.click(screen.getByRole("button",{name:/^Dynamics$/}));
        expect(await screen.findByDisplayValue("Dynamics")).toBeTruthy();
        fireEvent.click(screen.getByRole("button",{name:"Note details"}));
        expect(await screen.findByText("Backlinks (1)")).toBeTruthy();
    });
    it("requires explicit confirmation to recover a matching saved answer",async()=>{
        bindWorkspaceAccount("knowledge-ui");await createNote(a);
        const id="a::0",now=Date.now(),{schedule,outcome,confidence}=getReviewRatingPlan("good",undefined,now);
        workspaceStorage.setItem("studyvault-review-v2",JSON.stringify({[id]:schedule}));
        workspaceStorage.setItem("studyvault-revision-recap-v1",JSON.stringify([{conceptId:id,noteId:a.id,noteTitle:a.title,title:a.title,prompt:"Recall",answer:a.plainText,reviewedAt:now,rating:"good"}]));
        recordLearningEvent({conceptId:id,questionType:"recall",outcome,confidence,at:now});
        const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
        try{
            render(<Knowledge {...props}/>);
            fireEvent.click(await screen.findByRole("button",{name:"History recovery (1)"}));
            fireEvent.click(await screen.findByRole("button",{name:"Confirm recovery"}));
            const stable=buildReviewConcepts(a)[0].id;
            expect(readReviewSchedules()[stable]).toBeUndefined();
            confirm.mockReturnValue(true);
            fireEvent.click(screen.getByRole("button",{name:"Confirm recovery"}));
            expect(await screen.findByText("No unresolved positional history.")).toBeTruthy();
            expect(readReviewSchedules()[stable]).toEqual(schedule);
        }finally{confirm.mockRestore();}
    });
});
