import { assertPdfIndex, MAX_INDEX_TEXT, MAX_PAGE_TEXT } from "./documentCore";
import type { PdfIndex, PdfIndexPage } from "../types/document";

export const MAX_OCR_PAGES=25;
export const MAX_OCR_PIXELS=8_000_000;
export type OcrReading={page:number;text:string;confidence:number};
const scanIssue=(s:string)=>/^\d+ pages have no selectable text\./.test(s)||s.startsWith("OCR:");
/** Only blank, not-yet-processed pages qualify; native PDF passages are never replaced. */
export function pendingScanPages(index:PdfIndex):number[]{
    assertPdfIndex(index);
    return index.pages.filter(p=>!p.text.trim()&&p.method!=="ocr").map(p=>p.page);
}
/** Prepare a new exact-revision index. No mutation, native text and anchors are retained. */
export function applyOcrReadings(index:PdfIndex,readings:OcrReading[],now:number):PdfIndex{
    assertPdfIndex(index);
    const eligible=new Set(pendingScanPages(index));
    if(readings.length>MAX_OCR_PAGES||new Set(readings.map(r=>r.page)).size!==readings.length||readings.some(r=>!eligible.has(r.page)||typeof r.text!=="string"||!Number.isFinite(r.confidence)||r.confidence<0||r.confidence>100))throw new Error("Invalid OCR results for this PDF revision.");
    const byPage=new Map(readings.map(r=>[r.page,r]));
    let available=MAX_INDEX_TEXT-index.pages.reduce((n,p)=>n+p.text.length,0);
    const pages:PdfIndexPage[]=index.pages.map(p=>{
        const r=byPage.get(p.page);if(!r)return p;
        const normalized=r.text.replace(/\r\n?/g,"\n").trim();
        const text=normalized.slice(0,Math.min(MAX_PAGE_TEXT,available));available-=text.length;
        return {page:p.page,text,truncated:text.length<normalized.length||p.truncated,method:"ocr",ocrConfidence:Math.round(r.confidence)};
    });
    const remaining=pages.filter(p=>!p.text.trim()&&p.method!=="ocr").length,ocr=pages.filter(p=>p.method==="ocr");
    const issues=index.issues.filter(s=>!scanIssue(s));
    if(remaining)issues.push(remaining+" pages have no selectable text. Use local OCR for scans.");
    if(ocr.length)issues.push("OCR: "+ocr.length+" machine-read pages. Verify text against the page image; recognition may be incorrect.");
    const empty=ocr.filter(p=>!p.text.trim()).length;
    if(empty)issues.push("OCR: "+empty+" processed pages returned no text. Rebuild the index to try again.");
    if(pages.some(p=>p.method==="ocr"&&p.truncated))issues.push("OCR: some recognized text reached extraction limits or had an incomplete native extraction.");
    const result:PdfIndex={...index,pages,issues:issues.slice(0,1002),complete:false,indexedAt:now};assertPdfIndex(result);return result;
}
export function ocrScale(width:number,height:number):number{
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw new Error("Invalid page dimensions.");
    return Math.min(3,Math.sqrt(MAX_OCR_PIXELS/(width*height)),4096/Math.max(width,height));
}
