import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Documents from "../Documents";
import PassageStudyActions from "../components/PassageStudyActions";
import { makeSource, makeTextAnchor } from "../services/documentCore";
import { getAllNotes } from "../services/noteStorage";
import { emptyExamState, upsertTopic } from "../services/examCore";
import { saveExamState, loadExamState } from "../services/examStorage";
import type { Resource } from "../types/resource";
vi.mock("../components/PdfReader",()=>({default:({resource,onBack}:{resource:Resource;onBack:()=>void})=><section><h2>Reader: {resource.title}</h2><button onClick={onBack}>Close reader</button></section>}));
vi.mock("../services/cloudAutoSync",()=>({syncNote:vi.fn().mockResolvedValue(undefined)}));
const resource:Resource={id:"a",title:"Dynamics notes",type:"PDF",description:"",subjectId:1,createdAt:"2026-12-21T00:00:00Z"};
const source=makeSource(resource.id,"a".repeat(64),resource.title,3,makeTextAnchor("Momentum is conserved.",0,22));
describe("document workflow UI",()=>{
    it("opens the selected document and returns to the filtered library",async()=>{
        render(<Documents resources={[resource,{...resource,id:"b",title:"Chemistry"}]} subjects={[]} focus={null} onOpenNote={vi.fn()} onOpenExam={vi.fn()} onOpenResources={vi.fn()}/>);
        fireEvent.change(screen.getByPlaceholderText("Document title"),{target:{value:"Dynamics"}});
        expect(screen.queryByText("Chemistry")).toBeNull();
        fireEvent.click(screen.getByRole("button",{name:/Dynamics notes/}));expect(screen.getByText("Reader: Dynamics notes")).toBeTruthy();
        fireEvent.click(screen.getByRole("button",{name:"Close reader"}));expect(screen.getByRole("heading",{name:"Documents"})).toBeTruthy();
        await waitFor(()=>expect(screen.getByText(/verified indexed documents/)).toBeTruthy());
    });
    it("preserves the quotation when a source resource is missing",()=>{
        render(<Documents resources={[]} subjects={[]} focus={{resourceId:"a",source}} onOpenNote={vi.fn()} onOpenExam={vi.fn()} onOpenResources={vi.fn()}/>);
        expect(screen.getByText("Original document unavailable")).toBeTruthy();expect(screen.getByText(source.anchor.exact)).toBeTruthy();
    });
    it("creates an editable source-linked note and a student-written recall question",async()=>{
        saveExamState(upsertTopic(emptyExamState(),{id:"t",subjectId:1,chapter:"Dynamics",title:"Momentum",status:"studying",noteId:null,resourceId:null}));
        const onOpenNote=vi.fn();
        render(<PassageStudyActions source={source} resource={resource} subjects={[]} onOpenNote={onOpenNote} onOpenExam={vi.fn()}/>);
        fireEvent.click(screen.getByRole("button",{name:"Create note"}));fireEvent.click(screen.getByRole("button",{name:"Save linked note"}));
        await waitFor(()=>expect(screen.getByText("Source-linked note saved locally.")).toBeTruthy());
        const [note]=await getAllNotes();expect(note.documentSources).toEqual([source]);fireEvent.click(screen.getByRole("button",{name:/Open created note/}));expect(onOpenNote).toHaveBeenCalledWith(note.id);
        fireEvent.click(screen.getByRole("button",{name:"Create recall question"}));
        fireEvent.change(screen.getByLabelText("Syllabus topic"),{target:{value:"t"}});
        fireEvent.change(screen.getByLabelText("Your recall prompt"),{target:{value:"State the principle of momentum."}});
        fireEvent.click(screen.getByRole("button",{name:"Save written question"}));
        await waitFor(()=>expect(screen.getByText("Written recall question added to your bank.")).toBeTruthy());
        expect(loadExamState().questions[0]).toMatchObject({kind:"written",documentSource:source,expectedAnswer:source.anchor.exact});
    });
});
