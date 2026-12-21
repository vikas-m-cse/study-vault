import { describe, expect, it } from "vitest";
import type { Note } from "../types/note";
import type { Resource } from "../types/resource";
import type { PdfIndex } from "../types/document";
import { plainTextToTipTapDocument } from "../services/noteSerialization";
import { availableSources, buildAssistantRequest, noteSourceStillMatches, retrieveEvidence, termsFor } from "../services/assistantRetrieval";
import { reviewedAssistantNote } from "../services/assistantStudy";
import { parseProviderResponse, providerPayload, validateAssistantAnswer, validateAssistantRequest, MAX_EXCERPT, type AssistantAnswer } from "../../supabase/functions/_shared/studyAssistantProtocol.ts";

const now="2026-12-21T00:00:00Z";
function note(id:string,text:string,extra:Partial<Note>={}):Note{return {id,title:id,plainText:text,content:plainTextToTipTapDocument(text),subjectId:1,tags:[],pinned:false,favourite:false,status:"active",createdAt:now,updatedAt:now,linkedNoteIds:[],...extra};}
const a=note("Mechanics","Newton's second law: force equals mass times acceleration. A net force changes momentum.");
const unrelated=note("Chemistry","Sodium chloride dissolves in water.");
const pdf:Resource={id:"physics",title:"Physics PDF",description:"",type:"PDF",subjectId:1,createdAt:now};
const index:PdfIndex={schema:1,id:pdf.id,fileHash:"e".repeat(64),pageCount:2,pages:[{page:1,text:"The acceleration of a body depends on its net force and mass.",truncated:false},{page:2,text:"Energy is conserved in an isolated system.",truncated:false}],complete:true,issues:[],indexedAt:Date.parse(now)};
const catalog=()=>availableSources([a,unrelated,note("archive","force mass",{status:"archived"}),note("AI draft","force mass",{tags:["ai-assisted"]})],[pdf],[index]);
const req=()=>buildAssistantRequest("explain","Explain force and mass",retrieveEvidence(catalog(),["note:"+a.id,"pdf:"+pdf.id],"Explain force and mass").evidence);
const answer:AssistantAnswer={status:"answered",message:"",blocks:[{title:"Newton's law",body:"Net force depends on mass and acceleration.",citations:[{id:"S1",quote:"force equals mass times acceleration"}]}]};
function provider(value:unknown){return {status:"completed",output:[{type:"message",status:"completed",content:[{type:"output_text",text:JSON.stringify(value)}]}]};}
describe("source-grounded assistant retrieval",()=>{
    it("only searches active, explicitly selected note sources and verified indexed PDF pages",()=>{
        expect(catalog().map(s=>s.key)).not.toContain("note:archive");expect(catalog().map(s=>s.key)).not.toContain("note:AI draft");
        expect(availableSources([a],[pdf],[]).map(s=>s.key)).toEqual(["note:"+a.id]);
        const result=retrieveEvidence(catalog(),["pdf:"+pdf.id],"Explain force and mass");
        expect(result.evidence).toHaveLength(1);const [e]=result.evidence;
        expect(e.source.kind).toBe("pdf");if(e.source.kind==="pdf"){expect(e.source.reference.page).toBe(1);expect(e.source.reference.anchor.exact).toBe(e.text);expect(e.source.reference.fileHash).toBe(index.fileHash);}
        expect(result.evidence.some(x=>x.key==="note:"+a.id)).toBe(false);
        expect(()=>retrieveEvidence(catalog(),["note:missing"],"force")).toThrow("no longer available");
    });
    it("abstains on stopword-only or irrelevant questions and rejects unrelevant title-only matches",()=>{
        expect(termsFor("what is the explanation?")).toEqual(["explanation"]);
        expect(retrieveEvidence(catalog(),["note:"+a.id],"Explain what it is").evidence).toEqual([]);
        expect(retrieveEvidence(catalog(),["note:"+a.id],"sodium chloride").evidence).toEqual([]);
        expect(retrieveEvidence(catalog(),["note:"+a.id],"Mechanics").evidence).toEqual([]);
    });
    it("deduplicates overlapping excerpts, bounds their size, and preserves exact raw quotes",()=>{
        const big=note("large",("Force acceleration. "+ "x".repeat(850)+"\n").repeat(30));
        const result=retrieveEvidence(availableSources([big],[],[]),["note:large"],"force acceleration");
        expect(result.evidence.length).toBeGreaterThan(0);expect(result.evidence.length).toBeLessThanOrEqual(3);
        for(const e of result.evidence){expect(e.text.length).toBeLessThanOrEqual(MAX_EXCERPT);expect(noteSourceStillMatches(e,big)).toBe(true);expect(noteSourceStillMatches(e,{...big,updatedAt:"2026-12-22T00:00:00Z"})).toBe(false);}
        const partial=retrieveEvidence(availableSources([],[pdf],[{...index,complete:false}]),["pdf:"+pdf.id],"force");
        expect(partial.truncated).toBe(true);
    });
    it("sends only opaque source labels and exactly the approved snippets",()=>{
        const evidence=retrieveEvidence(catalog(),["note:"+a.id,"pdf:"+pdf.id],"force mass").evidence;
        const selected=evidence.filter(e=>e.key.startsWith("pdf:"));const request=buildAssistantRequest("revision","force mass",selected);
        expect(validateAssistantRequest(request)).toEqual(request);expect(request.sources).toEqual(selected.map(e=>({id:e.id,text:e.text})));
        expect(JSON.stringify(request)).not.toContain(pdf.id);expect(JSON.stringify(request)).not.toContain(index.fileHash);
        const payload=providerPayload(request,"configured-model");expect(payload.store).toBe(false);expect(payload.max_output_tokens).toBe(1600);expect(payload).not.toHaveProperty("tools");
    });
    it("requires consent and rejects duplicates, oversized inputs or unexpected fields",()=>{
        const request=req();
        expect(()=>validateAssistantRequest({...request,consent:false})).toThrow();
        expect(()=>validateAssistantRequest({...request,question:"x".repeat(601)})).toThrow();
        expect(()=>validateAssistantRequest({...request,sources:[request.sources[0],request.sources[0]]})).toThrow();
        expect(()=>validateAssistantRequest({...request,model:"user override"})).toThrow();
        expect(()=>validateAssistantRequest({...request,sources:[{id:"S1",text:"x".repeat(1401)}]})).toThrow();
    });
    it("rejects citations outside approved evidence, altered quotes and unsupported answer blocks",()=>{
        const sources=[{id:"S1",text:a.plainText}];
        expect(validateAssistantAnswer(answer,sources)).toEqual(answer);
        expect(parseProviderResponse(provider(answer),sources)).toEqual(answer);
        expect(()=>validateAssistantAnswer({...answer,blocks:[{...answer.blocks[0],citations:[{id:"S2",quote:answer.blocks[0].citations[0].quote}]}]},sources)).toThrow("quote");
        expect(()=>validateAssistantAnswer({...answer,blocks:[{...answer.blocks[0],citations:[{id:"S1",quote:"force equals mass times velocity"}]}]},sources)).toThrow("quote");
        expect(()=>validateAssistantAnswer({...answer,blocks:[{...answer.blocks[0],citations:[]}]},sources)).toThrow();
        expect(()=>validateAssistantAnswer({...answer,message:"Uncited additional fact."},sources)).toThrow();
        expect(()=>parseProviderResponse({...provider(answer),status:"incomplete"},sources)).toThrow();
        expect(()=>parseProviderResponse({status:"completed",output:[{type:"message",status:"completed",content:[{type:"refusal",refusal:"Unable"}]}]},sources)).toThrow();
    });
    it("requires abstention to have no generated factual answer",()=>{
        expect(validateAssistantAnswer({status:"insufficient",message:"Untrusted model-generated message.",blocks:[]},req().sources)).toMatchObject({status:"insufficient",message:"The approved excerpts do not adequately support a complete answer. Choose more relevant material or narrow the topic."});
        expect(()=>validateAssistantAnswer({...answer,status:"insufficient",message:"Not enough evidence."},req().sources)).toThrow();
    });
    it("saves reviewable draft content and exact PDF citations without linking changed notes",()=>{
        const es=retrieveEvidence(catalog(),["note:"+a.id,"pdf:"+pdf.id],"force mass").evidence;
        const noteEvidence=es.find(e=>e.source.kind==="note")!,pdfEvidence=es.find(e=>e.source.kind==="pdf")!;
        const verified:AssistantAnswer={status:"answered",message:"",blocks:[{title:"Force",body:"Force, mass and acceleration.",citations:[{id:noteEvidence.id,quote:"force equals mass times acceleration"},{id:pdfEvidence.id,quote:"net force and mass"}]}]};
        const create=(notes:Note[])=>reviewedAssistantNote({title:"Reviewed physics",question:"force mass",answer:verified,evidence:es,notes,id:"draft",now});
        const saved=create([a]);expect(saved.tags).toContain("ai-assisted");expect(saved.linkedNoteIds).toEqual([a.id]);expect(saved.documentSources?.[0].fileHash).toBe(index.fileHash);expect(saved.plainText).toContain("force equals mass times acceleration");
        expect(create([{...a,plainText:"Changed"}]).linkedNoteIds).toEqual([]);
        expect(()=>reviewedAssistantNote({title:"",question:"force",answer:verified,evidence:es,notes:[a],id:"draft",now})).toThrow();
    });
});
