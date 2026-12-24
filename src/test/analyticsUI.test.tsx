import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import Progress from "../Progress";
import type { Note } from "../types/note";
import { buildReviewConcepts } from "../services/reviewSession";
import { bindWorkspaceAccount, workspaceStorage } from "../services/workspaceScope";
import { EVENT_KEY } from "../services/learningCore";
import { readAnalyticsEvents } from "../services/analyticsEvidence";
import { loadAnalyticsSnapshot } from "../services/analyticsStorage";

const notes:Note[]=[{id:"note-1",title:"Recall topic",content:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Source explanation for the recall topic."}]}]},plainText:"Source explanation for the recall topic.",tags:[],pinned:false,favourite:false,status:"active",createdAt:"2026-01-01T00:00:00Z",updatedAt:"2026-01-01T00:00:00Z",linkedNoteIds:[]}];
vi.mock("../services/noteStorage",()=>({getAllNotes:vi.fn(async()=>notes)}));
beforeEach(()=>localStorage.clear());

describe("analytics dashboard",()=>{
    it("opens a targeted session with exact concept IDs and scopes evidence",async()=>{
        bindWorkspaceAccount("analytics-ui");
        const id=buildReviewConcepts(notes[0])[0].id;
        const now=Date.now();
        workspaceStorage.setItem(EVENT_KEY,JSON.stringify([{conceptId:id,at:now-86400000,questionType:"recall",outcome:"incorrect",confidence:20,source:"review"}]));
        const onOpenReview=vi.fn();
        render(<Progress subjects={[{id:1,name:"Physics",description:"",color:"blue"}]} onOpenReview={onOpenReview}/>);
        fireEvent.click(await screen.findByRole("button",{name:"Start targeted review"}));
        expect(onOpenReview).toHaveBeenCalledWith([id]);
        fireEvent.change(screen.getByLabelText("Subject"),{target:{value:"1"}});
        expect(screen.queryByRole("button",{name:"Start targeted review"})).toBeNull();
        expect(screen.getByRole("heading",{name:"No reviews due now"})).toBeTruthy();
        fireEvent.change(screen.getByLabelText("Time period"),{target:{value:"7"}});
        expect((screen.getByLabelText("Time period") as HTMLSelectElement).value).toBe("7");
    });
    it("leaves corrupt and unrelated account evidence untouched and reports stream failure",async()=>{
        bindWorkspaceAccount("analytics-ui");
        const raw="{invalid";
        workspaceStorage.setItem(EVENT_KEY,raw);
        localStorage.setItem("studyvault:account:other:"+EVENT_KEY,"[]");
        expect(()=>readAnalyticsEvents()).toThrow();
        const snapshot=await loadAnalyticsSnapshot();
        expect(snapshot.events).toBeNull();
        expect(snapshot.exam).not.toBeNull();
        expect(snapshot.issues).toEqual(expect.arrayContaining([expect.stringContaining("Learning outcomes")]));
        expect(workspaceStorage.getItem(EVENT_KEY)).toBe(raw);
        expect(localStorage.getItem("studyvault:account:other:"+EVENT_KEY)).toBe("[]");
    });
});
