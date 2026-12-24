import type { HighlightColor, PdfAnnotation, PdfIndex, PdfRect, PdfSourceRef, PdfTextAnchor } from "../types/document";
import type { Resource } from "../types/resource";
export const MAX_PDF_BYTES=100*1024*1024;
export const MAX_INDEX_PAGES=1000;
export const MAX_PAGE_TEXT=150_000;
export const MAX_INDEX_TEXT=8_000_000;
export const MAX_QUOTE=4000;
export const MAX_RECTS=180;
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const text=(v:unknown,max:number,min=0):v is string=>typeof v==="string"&&v.length<=max&&v.trim().length>=min;
const int=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const number=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
export const validPdfHash=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
export const isPdfResource=(r:Resource)=>r.type==="PDF"||(r.type==="Document"&&Boolean(r.file&&(r.file.type==="application/pdf"||r.file.name?.toLowerCase().endsWith(".pdf"))));
export function isTextAnchor(v:unknown):v is PdfTextAnchor{
    return record(v)&&int(v.start,0,MAX_PAGE_TEXT)&&int(v.end,v.start+1,MAX_PAGE_TEXT)&&text(v.exact,MAX_QUOTE,1)&&v.end-v.start===v.exact.length&&text(v.prefix,64)&&text(v.suffix,64);
}
export function isPdfSourceRef(v:unknown):v is PdfSourceRef{
    return record(v)&&text(v.resourceId,180,1)&&validPdfHash(v.fileHash)&&text(v.title,500,1)&&int(v.page,1)&&isTextAnchor(v.anchor);
}
export function isPdfRect(v:unknown):v is PdfRect{
    return record(v)&&number(v.x,0,1)&&number(v.y,0,1)&&number(v.width,0.000001,1)&&number(v.height,0.000001,1)&&v.x+v.width<=1.000001&&v.y+v.height<=1.000001;
}
export function isPdfAnnotation(v:unknown):v is PdfAnnotation{
    return record(v)&&text(v.id,180,1)&&text(v.resourceId,180,1)&&validPdfHash(v.fileHash)&&text(v.title,500,1)&&int(v.page,1)&&
        (v.kind==="highlight"||v.kind==="bookmark")&&(v.kind==="highlight"?isTextAnchor(v.anchor):v.anchor===null)&&
        Array.isArray(v.rects)&&v.rects.length<=MAX_RECTS&&v.rects.every(isPdfRect)&&(v.kind!=="bookmark"||!v.rects.length)&&
        (v.color==="yellow"||v.color==="mint"||v.color==="blue"||v.color==="rose")&&text(v.comment,4000)&&int(v.createdAt,1)&&int(v.updatedAt,v.createdAt);
}
export function assertPdfIndex(v:unknown):asserts v is PdfIndex{
    if(!record(v)||v.schema!==1||!text(v.id,180,1)||!validPdfHash(v.fileHash)||!int(v.pageCount,1)||!int(v.indexedAt,1)||!Array.isArray(v.issues)||v.issues.length>1002||!v.issues.every(s=>text(s,300,1))||typeof v.complete!=="boolean"||
        !Array.isArray(v.pages)||v.pages.length>MAX_INDEX_PAGES||!v.pages.every(p=>record(p)&&int(p.page,1,Number(v.pageCount))&&text(p.text,MAX_PAGE_TEXT)&&typeof p.truncated==="boolean"&&(p.method===undefined?p.ocrConfidence===undefined:p.method==="ocr"&&number(p.ocrConfidence,0,100)))||
        v.pages.some((p,i)=>p.page!==i+1)||v.pages.reduce((sum,p)=>sum+p.text.length,0)>MAX_INDEX_TEXT||
        (v.complete&&(v.pages.length!==v.pageCount||v.pages.some(p=>p.truncated)||v.issues.length>0)))throw new Error("Saved PDF index is invalid.");
}
export type PageRun={index:number;start:number;end:number;value:string};
export type ExtractedPage={text:string;runs:PageRun[];truncated:boolean};
/** Deterministic transcript plus offsets for the PDF.js text-layer items. */
export function extractPageText(items:readonly {str:string;hasEOL?:boolean}[],limit=MAX_PAGE_TEXT):ExtractedPage{
    let content="";const runs:PageRun[]=[];let truncated=false;
    for(let index=0;index<items.length;index++){
        const item=items[index];const value=item.str.replace(/\r\n?/g,"\n");
        if(content.length+value.length>limit){truncated=true;break;}
        const start=content.length;content+=value;runs.push({index,start,end:content.length,value});
        const next=items[index+1];const separator=item.hasEOL?"\n":value&&next?.str&&!/\s$/.test(value)&&!/^\s/.test(next.str)?" ":"";
        if(separator&&content.length<limit)content+=separator;
        else if(separator){truncated=true;break;}
    }
    return {text:content,runs,truncated};
}
export function makeTextAnchor(pageText:string,start:number,end:number):PdfTextAnchor{
    if(!int(start,0,pageText.length)||!int(end,start+1,pageText.length)||end-start>MAX_QUOTE)throw new Error("Select between 1 and 4,000 characters of the page text.");
    while(start<end&&/\s/.test(pageText[start]))start++;
    while(end>start&&/\s/.test(pageText[end-1]))end--;
    if(end===start)throw new Error("Select non-empty text.");
    const anchor={start,end,exact:pageText.slice(start,end),prefix:pageText.slice(Math.max(0,start-64),start),suffix:pageText.slice(end,end+64)};
    if(!isTextAnchor(anchor))throw new Error("The selected text is outside the supported range.");
    return anchor;
}
/** Exact offsets first; a moved quote requires unique surrounding context. */
export function resolveAnchor(pageText:string,anchor:PdfTextAnchor):{start:number;end:number}|null{
    if(pageText.slice(anchor.start,anchor.end)===anchor.exact)return {start:anchor.start,end:anchor.end};
    const matches:number[]=[];let at=pageText.indexOf(anchor.exact);
    while(at!==-1){
        const before=pageText.slice(Math.max(0,at-anchor.prefix.length),at),after=pageText.slice(at+anchor.exact.length,at+anchor.exact.length+anchor.suffix.length);
        if(before===anchor.prefix&&after===anchor.suffix)matches.push(at);
        if(matches.length>1)return null;
        at=pageText.indexOf(anchor.exact,at+1);
    }
    return matches.length===1?{start:matches[0],end:matches[0]+anchor.exact.length}:null;
}
export function sourceFromAnnotation(annotation:PdfAnnotation):PdfSourceRef|null{
    return annotation.anchor?{resourceId:annotation.resourceId,fileHash:annotation.fileHash,title:annotation.title,page:annotation.page,anchor:annotation.anchor}:null;
}
export function makeSource(resourceId:string,fileHash:string,title:string,page:number,anchor:PdfTextAnchor):PdfSourceRef{
    const source={resourceId,fileHash,title:title.slice(0,500),page,anchor};if(!isPdfSourceRef(source))throw new Error("Invalid PDF source.");return source;
}
export function sourceLabel(source:PdfSourceRef):string{return ("PDF: "+source.title).slice(0,194)+" · p. "+source.page+" · "+source.fileHash.slice(0,12);}
export function newAnnotation(source:{resourceId:string;fileHash:string;title:string;page:number},anchor:PdfTextAnchor|null,rects:PdfRect[],comment:string,color:HighlightColor,id:string,now:number):PdfAnnotation{
    const annotation:PdfAnnotation={...source,title:source.title.slice(0,500),id,kind:anchor?"highlight":"bookmark",anchor,rects:anchor?rects.slice(0,MAX_RECTS):[],comment:comment.trim(),color,createdAt:now,updatedAt:now};
    if(!isPdfAnnotation(annotation))throw new Error("Invalid annotation or selection.");
    return annotation;
}
export type PageHit={resourceId:string;fileHash:string;title:string;page:number;count:number;excerpt:string;start:number;end:number;method?:"ocr"};
const compact=(value:string)=>value.replace(/\s+/g," ").trim();
/** Exact case-insensitive phrase search with a literal multi-word query; never fabricated excerpts. */
export function searchPdfIndex(index:PdfIndex,title:string,query:string,maxResults=100):PageHit[]{
    const phrase=compact(query).toLowerCase();if(!phrase||phrase.length>200)return [];
    const result:PageHit[]=[];
    for(const page of index.pages){
        // Collapse whitespace while retaining mapping to exact original UTF-16 offsets.
        let normalized="";const offsets:number[]=[];let previousSpace=true;
        // Lowercase one code point at a time; map expanded code units to the original position.
        for(let i=0;i<page.text.length;){const cp=page.text.codePointAt(i)!,ch=String.fromCodePoint(cp);
            if(/\s/.test(ch)){if(!previousSpace){offsets.push(i);normalized+=" ";}previousSpace=true;}
            else {const lowered=ch.toLowerCase();normalized+=lowered;for(let k=0;k<lowered.length;k++)offsets.push(i);previousSpace=false;}i+=ch.length;}
        let at=normalized.indexOf(phrase);if(at===-1)continue;const start=offsets[at],last=offsets[at+phrase.length-1],end=last+String.fromCodePoint(page.text.codePointAt(last)!).length;
        let count=0;while(at!==-1){count++;at=normalized.indexOf(phrase,at+phrase.length);}
        const from=Math.max(0,start-65),to=Math.min(page.text.length,end+120);
        result.push({resourceId:index.id,fileHash:index.fileHash,title,page:page.page,count,start,end,...(page.method==="ocr"?{method:"ocr" as const}:{}),excerpt:(from?"…":"")+compact(page.text.slice(from,to))+(to<page.text.length?"…":"")});
        if(result.length>=maxResults)break;
    }
    return result;
}
export async function sha256Bytes(bytes:ArrayBuffer):Promise<string>{
    if(!crypto.subtle)throw new Error("PDF revision verification requires a secure browser context.");
    const digest=await crypto.subtle.digest("SHA-256",bytes);
    return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
const fileHashes=new WeakMap<Blob,Promise<string>>();
export function hashPdfFile(file:Blob):Promise<string>{
    if(file.size>MAX_PDF_BYTES)return Promise.reject(new Error("This PDF is larger than the 100 MB reader limit."));
    const existing=fileHashes.get(file);if(existing)return existing;
    const promise=file.arrayBuffer().then(sha256Bytes);fileHashes.set(file,promise);void promise.catch(()=>fileHashes.delete(file));return promise;
}
