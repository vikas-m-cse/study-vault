import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import StudyAssistant from "../StudyAssistant";
import { createNote, getAllNotes } from "../services/noteStorage";
import { plainTextToTipTapDocument } from "../services/noteSerialization";
import type { AssistantRequest } from "../../supabase/functions/_shared/studyAssistantProtocol.ts";
const {generate}=vi.hoisted(()=>({generate:vi.fn()}));
vi.mock("../services/assistantClient",()=>({assistantRemoteEnabled:true,requestAssistant:generate}));
vi.mock("../services/cloudAutoSync",()=>({syncNote:vi.fn().mockResolvedValue(undefined)}));
const text="Force equals mass times acceleration.";
const date="2026-12-21T00:00:00Z";
async function seed(id:string,title:string,body:string){
    await createNote({id,title,plainText:body,content:plainTextToTipTapDocument(body),tags:[],pinned:false,favourite:false,status:"active",createdAt:date,updatedAt:date,linkedNoteIds:[]});
}
async function mount(){
    await seed("physics","Physics notes",text);await seed("other","Other notes","The force on a charged particle depends on the electric field.");
    const onOpenNote=vi.fn();render(<StudyAssistant resources={[]} subjects={[]} onOpenNote={onOpenNote} onOpenDocument={vi.fn()} onOpenDocuments={vi.fn()}/>);
    await screen.findByText("Physics notes");return onOpenNote;
}
async function search(){
    fireEvent.click(screen.getByRole("checkbox",{name:/Physics notes/}));
    fireEvent.change(screen.getByLabelText("Question or topic"),{target:{value:"Explain force"}});
    fireEvent.click(screen.getByRole("button",{name:"Find local evidence"}));
    await screen.findByText(text);
}
describe("study assistant UI",()=>{
    beforeEach(()=>{generate.mockReset();generate.mockImplementation(async(request:AssistantRequest)=>({status:"answered",message:"",blocks:[{title:"Law of motion",body:"Force is mass times acceleration.",citations:[{id:request.sources[0].id,quote:text}]}]}));});
    it("retrieves only selected material locally, with no automatic provider call",async()=>{
        await mount();await search();
        expect(generate).not.toHaveBeenCalled();expect(screen.queryByText(/charged particle/)).toBeNull();
        const send=screen.getByRole("button",{name:"Send approved excerpts"}) as HTMLButtonElement;
        expect(send.disabled).toBe(true);
        fireEvent.click(screen.getByRole("checkbox",{name:/I approve sending/}));expect(send.disabled).toBe(false);
        fireEvent.click(screen.getByRole("checkbox",{name:/S1 · Physics notes/}));expect(send.disabled).toBe(true);
        fireEvent.click(screen.getByRole("checkbox",{name:/S1 · Physics notes/}));expect(send.disabled).toBe(true);
        expect(generate).not.toHaveBeenCalled();
    });
    it("sends only approved evidence after consent and saves a reviewed draft with note links",async()=>{
        const open=await mount();await search();
        fireEvent.click(screen.getByRole("checkbox",{name:/I approve sending/}));
        fireEvent.click(screen.getByRole("button",{name:"Send approved excerpts"}));
        await screen.findByText("Law of motion");
        expect(generate).toHaveBeenCalledTimes(1);
        expect(generate.mock.calls[0][0]).toEqual({version:1,mode:"explain",question:"Explain force",sources:[{id:"S1",text}],consent:true});
        const save=screen.getByRole("button",{name:"Save reviewed draft"}) as HTMLButtonElement;expect(save.disabled).toBe(true);
        fireEvent.click(screen.getByRole("checkbox",{name:/I reviewed this draft/}));fireEvent.click(save);
        const button=await screen.findByRole("button",{name:/Open saved note/});
        const note=(await getAllNotes()).find(n=>n.tags.includes("ai-assisted"));expect(note?.linkedNoteIds).toEqual(["physics"]);expect(note?.plainText).toContain(text);
        fireEvent.click(button);expect(open).toHaveBeenCalledWith(note?.id);
    });
    it("does not synthesize an answer when selected evidence lacks the topic",async()=>{
        await mount();fireEvent.click(screen.getByRole("checkbox",{name:/Physics notes/}));
        fireEvent.change(screen.getByLabelText("Question or topic"),{target:{value:"Sodium chloride"}});
        fireEvent.click(screen.getByRole("button",{name:"Find local evidence"}));
        await waitFor(()=>expect(screen.getByText("No matching passages")).toBeTruthy());
        expect(screen.queryByRole("button",{name:"Send approved excerpts"})).toBeNull();expect(generate).not.toHaveBeenCalled();
    });
});
