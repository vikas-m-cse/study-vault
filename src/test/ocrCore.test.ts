import { describe,expect,it } from "vitest";
import { applyOcrReadings,ocrScale,pendingScanPages,MAX_OCR_PIXELS } from "../services/ocrCore";
import { assertPdfIndex,searchPdfIndex } from "../services/documentCore";
import { availableSources,retrieveEvidence } from "../services/assistantRetrieval";
import type { PdfIndex } from "../types/document";
import type { Resource } from "../types/resource";
const index:PdfIndex={schema:1,id:"r",fileHash:"a".repeat(64),pageCount:3,pages:[{page:1,text:"Native mechanics and force",truncated:false},{page:2,text:"",truncated:false},{page:3,text:"",truncated:false}],issues:["2 pages have no selectable text. Use local OCR for scans."],complete:false,indexedAt:100};
const resource:Resource={id:"r",title:"Scanned material",type:"PDF",description:"",subjectId:1,createdAt:"2026-12-21"};
describe("local scan OCR",()=>{
    it("retains native text, labels approximate search hits and excludes OCR from AI evidence",()=>{
        const result=applyOcrReadings(index,[{page:2,text:"Unique tectonic evidence from OCR",confidence:84.4}],200);
        expect(result.pages[0]).toEqual(index.pages[0]);expect(index.pages[1].text).toBe("");
        expect(pendingScanPages(result)).toEqual([3]);
        expect(searchPdfIndex(result,"Text","tectonic")[0]).toMatchObject({page:2,method:"ocr"});
        expect(result.pages[1]).toMatchObject({method:"ocr",ocrConfidence:84});
        const sources=availableSources([],[resource],[result]);
        expect(sources).toHaveLength(1);
        expect(retrieveEvidence(sources,["pdf:r"],"tectonic").evidence).toHaveLength(0);
        expect(retrieveEvidence(sources,["pdf:r"],"mechanics force").evidence.length).toBeGreaterThan(0);
        expect(availableSources([],[resource],[{...result,pages:[{page:1,text:"",truncated:false},result.pages[1],result.pages[2]]}])).toEqual([]);
    });
    it("rejects attempts to overwrite native or already-read pages, invalid metadata and unbounded dimensions",()=>{
        expect(()=>applyOcrReadings(index,[{page:1,text:"wrong",confidence:100}],200)).toThrow();
        const result=applyOcrReadings(index,[{page:2,text:"",confidence:0}],200);
        expect(pendingScanPages(result)).toEqual([3]);
        expect(()=>applyOcrReadings(result,[{page:2,text:"again",confidence:100}],300)).toThrow();
        expect(()=>assertPdfIndex({...index,pages:[{...index.pages[0],method:"ocr",ocrConfidence:101},...index.pages.slice(1)]})).toThrow();
        const scale=ocrScale(10000,9000);expect(10000*9000*scale*scale).toBeLessThanOrEqual(MAX_OCR_PIXELS+1);
        expect(()=>ocrScale(0,50)).toThrow();
    });
});
