import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { Note, TipTapNode } from "../types/note";
import { sha256CodeUnits, stableConceptId } from "../services/conceptIdentity";
import { buildReviewConcepts, getReviewRatingPlan } from "../services/reviewSession";
import { ALIASES_KEY, confirmRecovery, loadAliases, readRevisionEntries, readReviewSchedules, recoveryItems, writeReviewSchedule } from "../services/conceptRecovery";
import { getLearningEvents, getMastery, recordLearningEvent } from "../services/learningCore";
import { bindWorkspaceAccount, isPortableWorkspaceKey, resetWorkspaceScopeForTests, workspaceStorage } from "../services/workspaceScope";
import { buildKnowledgeDocuments, buildKnowledgeGraph, nextNoteLinks, searchKnowledge, suggestNoteLinks } from "../services/knowledgeGraph";

const now=1_800_000_000_000;
const para=(text:string):TipTapNode=>({type:"paragraph",content:[{type:"text",text}]});
const heading=(text:string):TipTapNode=>({type:"heading",content:[{type:"text",text}]});
const note=(id:string,title:string,body:TipTapNode[],extra:Partial<Note>={}):Note=>({id,title,content:{type:"doc",content:body},plainText:body.map(b=>b.content?.[0]?.text??"").join("\n"),tags:[],pinned:false,favourite:false,status:"active",createdAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString(),linkedNoteIds:[],...extra});
const force=[heading("Force"),para("Force changes motion.")];
const energy=[heading("Energy"),para("Energy can be transferred.")];
const mechanics=()=>note("n","Mechanics",[...force,...energy]);
const scheduleKey="studyvault-review-v2",masteryKey="studyvault-learning-core-v1",eventsKey="studyvault-learning-events-v1",recapKey="studyvault-revision-recap-v1";
function seedLegacy(id="n::0",answer="Force changes motion."){
    const {schedule,outcome,confidence}=getReviewRatingPlan("good",undefined,now);
    workspaceStorage.setItem(scheduleKey,JSON.stringify({[id]:schedule}));
    recordLearningEvent({conceptId:id,questionType:"recall",outcome,confidence,at:now,nextReviewAt:schedule.nextReviewAt,reviewLevel:schedule.level});
    workspaceStorage.setItem(recapKey,JSON.stringify([{conceptId:id,noteId:"n",noteTitle:"Mechanics",title:"Force",prompt:"Explain Force",answer,reviewedAt:now,rating:"good"}]));
    return schedule;
}
describe("content-versioned review identity",()=>{
    it("produces a canonical SHA-256 fingerprint over exact UTF-16BE code units",()=>{
        const text="α Newton 🚀";
        const bytes=Buffer.from(text,"utf16le").swap16();
        expect(sha256CodeUnits(text)).toBe(createHash("sha256").update(bytes).digest("hex"));
        expect(sha256CodeUnits("")).toBe(createHash("sha256").update("").digest("hex"));
    });
    it("survives heading reorder, inserted unrelated sections and note renaming; changed sources get new IDs",()=>{
        const initial=buildReviewConcepts(mechanics());
        const moved=buildReviewConcepts(note("n","Renamed",[...energy,heading("Mass"),para("Mass measures inertia."),...force]));
        expect(moved.find(c=>c.title==="Force")?.id).toBe(initial[0].id);
        expect(moved.find(c=>c.title==="Energy")?.id).toBe(initial[1].id);
        const edited=buildReviewConcepts(note("n","Mechanics",[heading("Force"),para("Force equals mass times acceleration."),...energy]));
        expect(edited[0].id).not.toBe(initial[0].id);expect(edited[1].id).toBe(initial[1].id);
        expect(stableConceptId("other","Force","Force changes motion.")).not.toBe(initial[0].id);
    });
    it("never gives changed content the previous revision's mastery",()=>{
        const original=buildReviewConcepts(mechanics())[0];
        recordLearningEvent({conceptId:original.id,questionType:"recall",at:now,outcome:"correct",confidence:80});
        const edited=buildReviewConcepts(note("n","Mechanics",[heading("Force"),para("New material.")]))[0];
        expect(getMastery()[edited.id]).toBeUndefined();
        expect(getMastery()[original.id].attempts).toBe(1);
    });
});
describe("explicit legacy recovery",()=>{
    it("requires an exact saved source and explicit confirmation, then projects one identity without modifying raw records",()=>{
        bindWorkspaceAccount("student-a");const schedule=seedLegacy();
        const concepts=buildReviewConcepts(note("n","Mechanics",[...energy,...force]));const target=concepts.find(c=>c.title==="Force")!;
        const before=[scheduleKey,masteryKey,eventsKey,recapKey].map(k=>workspaceStorage.getItem(k));
        expect(readReviewSchedules()[target.id]).toBeUndefined();
        expect(recoveryItems(concepts)[0].candidate?.id).toBe(target.id);
        confirmRecovery(concepts,"n::0",target.id,now);
        expect([scheduleKey,masteryKey,eventsKey,recapKey].map(k=>workspaceStorage.getItem(k))).toEqual(before);
        expect(readReviewSchedules()).toEqual({[target.id]:schedule});
        expect(getMastery()[target.id].attempts).toBe(1);
        expect(getMastery()["n::0"]).toBeUndefined();
        expect(getLearningEvents()[0].conceptId).toBe(target.id);
        expect(readRevisionEntries()[0].conceptId).toBe(target.id);
        expect(recoveryItems(concepts)).toHaveLength(0);
        expect(()=>confirmRecovery(concepts,"n::0",target.id)).toThrow("no longer available");
        expect(isPortableWorkspaceKey(ALIASES_KEY)).toBe(true);
    });
    it("keeps original history after new reviews and never double-counts an accepted alias",()=>{
        bindWorkspaceAccount("student-a"); const schedule=seedLegacy();const concepts=buildReviewConcepts(mechanics()),id=concepts[0].id;
        confirmRecovery(concepts,"n::0",id,now);
        const next=getReviewRatingPlan("again",schedule,now+1000);
        writeReviewSchedule(id,next.schedule);
        recordLearningEvent({conceptId:id,questionType:"recall",outcome:"incorrect",confidence:30,at:now+1000,nextReviewAt:next.schedule.nextReviewAt,reviewLevel:0});
        expect(Object.values(readReviewSchedules()).reduce((n,r)=>n+r.attempts,0)).toBe(2);
        expect(getMastery()[id].attempts).toBe(2);
        expect(getLearningEvents().map(e=>e.conceptId)).toEqual([id,id]);
        expect(JSON.parse(workspaceStorage.getItem(masteryKey)!)["n::0"].attempts).toBe(1);
        expect(JSON.parse(workspaceStorage.getItem(eventsKey)!)[0].conceptId).toBe("n::0");
        expect(JSON.parse(workspaceStorage.getItem(scheduleKey)!)["n::0"]).toEqual(schedule);
    });
    it("refuses mismatched, missing, ambiguous or already practised targets and retains the original evidence",()=>{
        seedLegacy("n::0","Different answer");
        const concepts=buildReviewConcepts(mechanics());expect(recoveryItems(concepts)[0].candidate).toBeNull();
        expect(()=>confirmRecovery(concepts,"n::0",concepts[0].id)).toThrow();
        seedLegacy();
        const duplicates=buildReviewConcepts(note("n","Mechanics",[heading("A"),para("Force changes motion."),heading("B"),para("Force changes motion.")]));
        expect(recoveryItems(duplicates)[0].candidate).toBeNull();
        recordLearningEvent({conceptId:concepts[0].id,questionType:"recall",at:now+1,outcome:"correct",confidence:80});
        expect(recoveryItems(concepts)[0].candidate).toBeNull();
        workspaceStorage.removeItem(recapKey);expect(recoveryItems(concepts)[0].candidate).toBeNull();
        expect(loadAliases()).toEqual([]);
        expect(getMastery()["n::0"].attempts).toBe(2);
    });
    it("isolates confirm decisions by account; corrupt alias data cannot silently relink history",()=>{
        bindWorkspaceAccount("student-a");seedLegacy();const concepts=buildReviewConcepts(mechanics());
        confirmRecovery(concepts,"n::0",concepts[0].id);
        resetWorkspaceScopeForTests();bindWorkspaceAccount("student-b");expect(loadAliases()).toEqual([]);
        workspaceStorage.setItem(ALIASES_KEY,"{bad");expect(()=>recoveryItems(concepts)).toThrow();expect(workspaceStorage.getItem(ALIASES_KEY)).toBe("{bad");
        resetWorkspaceScopeForTests();bindWorkspaceAccount("student-a");expect(loadAliases()).toHaveLength(1);
    });
});
describe("knowledge graph and local retrieval",()=>{
    const a=()=>note("a","Newton's laws",[para("Force equals mass times acceleration.")],{tags:["Physics"],linkedNoteIds:["b","b","a","archived","missing"]});
    const b=()=>note("b","Dynamics",[heading("Acceleration"),para("Acceleration is change of velocity over time.")],{tags:["physics"],linkedNoteIds:["a"]});
    const unrelated=()=>note("c","Chemical bonding",[para("Atoms form chemical bonds.")],{tags:["chemistry"]});
    it("models explicit directional edges, backlinks and unavailable targets without inventing links",()=>{
        const graph=buildKnowledgeGraph([a(),b(),unrelated(),note("archived","Archived",[],{status:"archived"})]);
        expect(graph.edges).toEqual(expect.arrayContaining([{from:"a",to:"b"},{from:"b",to:"a"}]));
        expect(graph.edges).toHaveLength(2);expect(graph.incoming.get("a")).toEqual(["b"]);
        expect(graph.unavailable.get("a")).toEqual(["archived","missing"]);expect(graph.isolated).toBe(1);
        expect(nextNoteLinks(a(),"c",graph.notes,"link")).toContain("c");
        expect(()=>nextNoteLinks(a(),"a",graph.notes,"link")).toThrow();
        expect(nextNoteLinks(a(),"b",graph.notes,"unlink")).not.toContain("b");
        expect(suggestNoteLinks(graph,"a")).toEqual([]);
    });
    it("ranks real multiword passage matches and never indexes archived notes",()=>{
        const graph=buildKnowledgeGraph([a(),b(),unrelated(),note("archived","Force acceleration",[],{status:"archived"})]);
        const docs=buildKnowledgeDocuments(graph.notes);
        const hits=searchKnowledge(docs,"force acceleration");
        expect(hits[0].document.note.id).toBe("a");
        expect(hits[0].terms).toEqual(["force","acceleration"]);
        expect(hits.every(h=>h.document.note.id!=="archived")).toBe(true);
        expect(searchKnowledge(docs,"nonexistent term")).toEqual([]);
    });
});
