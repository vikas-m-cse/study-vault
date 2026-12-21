import type { Note } from "../types/note";
import type { Resource } from "../types/resource";
import type { PdfIndex, PdfSourceRef } from "../types/document";
import { makeSource, makeTextAnchor } from "./documentCore";
import { MAX_EVIDENCE_CHARS, MAX_EXCERPT, MAX_QUESTION, MAX_SOURCES, type AssistantRequest, type AssistantMode } from "../../supabase/functions/_shared/studyAssistantProtocol.ts";
export const MAX_SELECTED=12,MAX_SCAN=3_000_000;
export type LocalSource={key:string;title:string;subjectId?:number;kind:"note";note:Note}|{key:string;title:string;subjectId:number;kind:"pdf";resource:Resource;index:PdfIndex};
export type Evidence={id:string;key:string;title:string;text:string;score:number;terms:string[];source:{kind:"note";noteId:string;updatedAt:string;start:number;end:number}|{kind:"pdf";reference:PdfSourceRef}};
type Chunk={key:string;title:string;body:string;start:number;end:number;source:LocalSource;page?:number;words:Map<string,number>};
const STOP=new Set("a an and are as at be been but by can could did do does explain for from had has have how i if in into is it its me my of on or our please should show summarize than that the their them then there these they this those to understand use was were what when where which who why will with would you your about help tell give find summary revision practice question questions quiz review".split(" "));
export const termsFor=(value:string)=>[...new Set((value.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]).filter(t=>!STOP.has(t)))].slice(0,24);
const tokenize=(value:string)=>(value.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]);
function frequencies(value:string){const map=new Map<string,number>();for(const word of tokenize(value))map.set(word,(map.get(word)??0)+1);return map;}
export function availableSources(notes:Note[],resources:Resource[],verified:PdfIndex[]):LocalSource[]{
    const indexed=new Map(verified.map(i=>[i.id,i]));
    return [
        ...notes.filter(n=>n.status==="active"&&!n.tags.includes("ai-assisted")&&n.plainText.trim().length>=6).map(n=>({kind:"note" as const,key:"note:"+n.id,title:n.title,subjectId:n.subjectId,note:n})),
        ...resources.flatMap(r=>{const index=indexed.get(r.id);return index&&index.pages.some(p=>p.method!=="ocr"&&p.text.trim().length>=6)?[{kind:"pdf" as const,key:"pdf:"+r.id,title:r.title,subjectId:r.subjectId,resource:r,index}]:[];}),
    ].sort((a,b)=>a.title.localeCompare(b.title)||a.key.localeCompare(b.key));
}
function segment(text:string,source:LocalSource,page:number|undefined,max:number):Chunk[]{
    const result:Chunk[]=[];const limit=Math.min(text.length,max);
    for(let start=0;start<limit;){
        let end=Math.min(limit,start+MAX_EXCERPT);
        if(end<limit){
            const min=Math.min(end,start+900),slice=text.slice(min,end);
            const offset=Math.max(slice.lastIndexOf("\n"),slice.lastIndexOf(". "),slice.lastIndexOf(" "));
            if(offset>0)end=min+offset+1;
        }
        let a=start,b=end;
        while(a<b&&/\s/.test(text[a]))a++;
        while(b>a&&/\s/.test(text[b-1]))b--;
        const body=text.slice(a,b);
        if(body.length>=6)result.push({key:source.key,title:source.title,body,start:a,end:b,source,page,words:frequencies(body)});
        if(end>=limit)break;
        start=Math.max(start+1,end-150);
    }
    return result;
}
export type RetrievalResult={evidence:Evidence[];terms:string[];truncated:boolean;scanned:number};
export function retrieveEvidence(sources:LocalSource[],selectedKeys:string[],question:string):RetrievalResult{
    if(selectedKeys.length>MAX_SELECTED||new Set(selectedKeys).size!==selectedKeys.length)throw new Error("Choose up to "+MAX_SELECTED+" distinct sources.");
    const q=question.trim();if(q.length<2||q.length>MAX_QUESTION)throw new Error("Enter a topic or question up to "+MAX_QUESTION+" characters.");
    const terms=termsFor(q);const selected=sources.filter(s=>selectedKeys.includes(s.key));
    if(selected.length!==selectedKeys.length)throw new Error("A selected source is no longer available. Refresh your selection.");
    if(!terms.length||!selected.length)return {evidence:[],terms,truncated:false,scanned:0};
    const chunks:Chunk[]=[];let scanned=0,truncated=false;
    // Give every selected source a fair scan budget; do not let one giant PDF consume the entire corpus.
    const perSource=Math.floor(MAX_SCAN/selected.length);
    for(const source of selected){
        const texts=source.kind==="note"?[{text:source.note.plainText,page:undefined}]:source.index.pages.filter(p=>p.method!=="ocr");
        let used=0;
        for(const entry of texts){
            if(used>=perSource){truncated=true;break;}
            const size=Math.min(entry.text.length,perSource-used);
            if(size<entry.text.length)truncated=true;
            chunks.push(...segment(entry.text,source,entry.page,size));used+=size;scanned+=size;
        }
        if(source.kind==="pdf"&&!source.index.complete)truncated=true;
    }
    const n=chunks.length,df=new Map(terms.map(term=>[term,chunks.filter(c=>c.words.has(term)).length]));
    const average=chunks.reduce((sum,c)=>sum+c.body.length,0)/Math.max(1,n);
    const ranked=chunks.flatMap(chunk=>{
        const matches=terms.filter(t=>chunk.words.has(t));if(!matches.length)return [];
        const score=matches.reduce((sum,t)=>{
            const tf=chunk.words.get(t)??0,idf=Math.log(1+(n-(df.get(t)??0)+.5)/((df.get(t)??0)+.5));
            return sum+idf*(tf*2.2)/(tf+1.2*(.25+.75*chunk.body.length/Math.max(1,average)));
        },0)*(matches.length/terms.length)+matches.length*.25;
        return [{chunk,score,matches}];
    }).sort((a,b)=>b.score-a.score||b.matches.length-a.matches.length||a.chunk.key.localeCompare(b.chunk.key)||(a.chunk.page??0)-(b.chunk.page??0)||a.chunk.start-b.chunk.start);
    const evidence:Evidence[]=[];let size=0;
    // Deduplicate overlapping excerpts from the same page or note; preserve diversity.
    const accepted:Chunk[]=[],bySource=new Map<string,number>();
    for(const hit of ranked){
        if(evidence.length>=MAX_SOURCES)break;
        const c=hit.chunk;if(size+c.body.length>MAX_EVIDENCE_CHARS||(bySource.get(c.key)??0)>=3)continue;
        if(accepted.some(p=>p.key===c.key&&p.page===c.page&&c.start<p.end&&c.end>p.start))continue;
        const source:Evidence["source"]=c.source.kind==="note"?{kind:"note",noteId:c.source.note.id,updatedAt:c.source.note.updatedAt,start:c.start,end:c.end}:{kind:"pdf",reference:makeSource(c.source.resource.id,c.source.index.fileHash,c.source.title,c.page!,makeTextAnchor(c.source.index.pages.find(p=>p.page===c.page)!.text,c.start,c.end))};
        evidence.push({id:"S"+(evidence.length+1),key:c.key,title:c.title,text:c.body,source,score:hit.score,terms:hit.matches});accepted.push(c);size+=c.body.length;bySource.set(c.key,(bySource.get(c.key)??0)+1);
    }
    return {evidence,terms,truncated,scanned};
}
export function buildAssistantRequest(mode:AssistantMode,question:string,evidence:Evidence[]):AssistantRequest{
    return {version:1,mode,question:question.trim(),sources:evidence.map(e=>({id:e.id,text:e.text})),consent:true};
}
export function noteSourceStillMatches(evidence:Evidence,note:Note|undefined):boolean{
    const s=evidence.source;return s.kind==="note"&&Boolean(note&&note.status==="active"&&note.id===s.noteId&&note.updatedAt===s.updatedAt&&note.plainText.slice(s.start,s.end)===evidence.text);
}
