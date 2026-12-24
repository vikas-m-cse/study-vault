import { describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { extractPageText, makeTextAnchor, resolveAnchor, makeSource, newAnnotation, isPdfSourceRef, isPdfAnnotation, assertPdfIndex, searchPdfIndex, hashPdfFile } from "../services/documentCore";
import { annotationsFor, loadAnnotations, saveAnnotations, putAnnotation, removeAnnotation, PDF_ANNOTATIONS_KEY, readPdfIndex, writePdfIndex, verifyPdfIndexes, clearPdfIndex } from "../services/documentStorage";
import { bindWorkspaceAccount, resetWorkspaceScopeForTests, workspaceStorage, isPortableWorkspaceKey } from "../services/workspaceScope";
import { passageNote, addPassageQuestion } from "../services/documentStudy";
import { createNote, getAllNotes } from "../services/noteStorage";
import { emptyExamState, upsertTopic, snapshotQuestion, type Topic } from "../services/examCore";
import { loadExamState, saveExamState } from "../services/examStorage";
import type { Resource } from "../types/resource";
import type { PdfIndex } from "../types/document";

const hash="a".repeat(64),changed="b".repeat(64),now=1800000000000;
const passage="Newton's second law states that force is mass times acceleration.";
const anchor=makeTextAnchor(passage,0,passage.length);
const source=makeSource("pdf",hash,"Mechanics",2,anchor);
const index=(fileHash=hash):PdfIndex=>({schema:1,id:"pdf",fileHash,pageCount:2,pages:[{page:1,text:"Energy and power.",truncated:false},{page:2,text:"Force  is\nMASS times acceleration. Force is mass.",truncated:false}],complete:true,issues:[],indexedAt:now});
const topic:Topic={id:"topic",subjectId:1,chapter:"Mechanics",title:"Newton's laws",status:"studying",noteId:null,resourceId:null};
const resource=(file:Blob):Resource=>({id:"pdf",title:"Mechanics",description:"",type:"PDF",subjectId:1,createdAt:new Date(now).toISOString(),file:file as File});

describe("PDF document intelligence",()=>{
    it("builds deterministic text runs and reports a bounded extraction",()=>{
        const result=extractPageText([{str:"Force"},{str:"is",hasEOL:true},{str:"mass"}]);
        expect(result.text).toBe("Force is\nmass");expect(result.runs.map(r=>[r.start,r.end])).toEqual([[0,5],[6,8],[9,13]]);
        expect(extractPageText([{str:"Force"},{str:"acceleration"}],6)).toMatchObject({text:"Force ",truncated:true});
    });
    it("retains exact quotes and offsets, relocating only a uniquely contextualized passage",()=>{
        const text="prefix mass suffix",a=makeTextAnchor(text,7,11);
        expect(resolveAnchor(text,a)).toEqual({start:7,end:11});
        expect(resolveAnchor("Else "+text,a)).toEqual({start:12,end:16});
        expect(resolveAnchor("Other mass word",a)).toBeNull();
        expect(resolveAnchor("x"+text+" "+text,a)).toBeNull();
        expect(()=>makeTextAnchor("  ",0,2)).toThrow();
        expect(isPdfSourceRef({...source,fileHash:"invalid"})).toBe(false);
    });
    it("returns real page text for literal case/whitespace-insensitive phrase searches",()=>{
        const hits=searchPdfIndex(index(),"Mechanics","force is mass");
        expect(hits).toHaveLength(1);expect(hits[0]).toMatchObject({page:2,count:2,start:0});
        const raw=index().pages[1].text.slice(hits[0].start,hits[0].end);
        expect(raw).toBe("Force  is\nMASS");expect(searchPdfIndex(index(),"Mechanics","nonexistent")).toEqual([]);
        expect(()=>assertPdfIndex({...index(),pages:[index().pages[1]]})).toThrow();
    });
    it("keeps durable annotations isolated between revisions and accounts",()=>{
        bindWorkspaceAccount("pdf-a");
        const a=newAnnotation(source,anchor,[{x:.1,y:.3,width:.4,height:.02}],"My comment","mint","highlight",now);
        const mark=newAnnotation({...source,page:1},null,[],"","yellow","bookmark",now);
        expect(isPdfAnnotation({...a,rects:[{x:.9,y:0,width:.2,height:.2}]})).toBe(false);
        const initial=loadAnnotations(),s=saveAnnotations(putAnnotation(putAnnotation(initial,a),mark));
        expect(annotationsFor(s,"pdf",hash).map(x=>x.id)).toEqual(["bookmark","highlight"]);
        expect(annotationsFor(s,"pdf",changed)).toEqual([]);
        expect(()=>saveAnnotations(initial)).toThrow("changed");
        expect(()=>putAnnotation(s,{...a,fileHash:changed})).toThrow("different source");
        expect(isPortableWorkspaceKey(PDF_ANNOTATIONS_KEY)).toBe(true);
        resetWorkspaceScopeForTests();bindWorkspaceAccount("pdf-b");expect(loadAnnotations().annotations).toEqual([]);
        resetWorkspaceScopeForTests();bindWorkspaceAccount("pdf-a");
        expect(loadAnnotations()).toEqual(s);expect(saveAnnotations(removeAnnotation(s,"highlight")).annotations).toHaveLength(1);
    });
    it("never overwrites corrupt annotations",()=>{
        workspaceStorage.setItem(PDF_ANNOTATIONS_KEY,"{bad");
        expect(()=>loadAnnotations()).toThrow("backup");
        expect(()=>saveAnnotations({schema:1,revision:0,annotations:[]})).toThrow();
        expect(workspaceStorage.getItem(PDF_ANNOTATIONS_KEY)).toBe("{bad");
    });
    it("verifies index content against the exact original bytes and rejects stale or missing files",async()=>{
        vi.stubGlobal("crypto",webcrypto);
        try{
            const file=new Blob(["first PDF revision"],{type:"application/pdf"});
            const fingerprint=await hashPdfFile(file);expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
            const cached=index(fingerprint);await writePdfIndex(cached);expect(await readPdfIndex("pdf")).toEqual(cached);
            expect(await verifyPdfIndexes([resource(file)])).toEqual([cached]);
            expect(await verifyPdfIndexes([resource(new Blob(["changed PDF"]))])).toEqual([]);
            expect(await verifyPdfIndexes([{...resource(file),file:undefined}])).toEqual([]);
            await clearPdfIndex("pdf");expect(await readPdfIndex("pdf")).toBeNull();
        }finally{vi.unstubAllGlobals();}
    });
    it("persists note citations and immutable exam question source metadata",async()=>{
        const n=passageNote(source,"Second law",undefined,"note",new Date(now).toISOString());
        expect(n.plainText).toBe(passage);await createNote(n);
        expect((await getAllNotes()).find(note=>note.id==="note")?.documentSources).toEqual([source]);
        const state=addPassageQuestion(upsertTopic(emptyExamState(),topic),source,topic.id,1,"Explain Newton's second law.","q");
        saveExamState(state);const q=loadExamState().questions[0];expect(q.documentSource).toEqual(source);
        expect(snapshotQuestion(q,topic).documentSource).toEqual(source);
        expect(()=>addPassageQuestion(state,source,topic.id,2,"Wrong subject","q2")).toThrow("subject");
    });
});
