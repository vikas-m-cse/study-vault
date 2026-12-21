import type { Note } from "../types/note";
import { buildReviewConcepts, type ReviewConcept } from "./reviewSession";
export type KnowledgeEdge={from:string;to:string};
export type KnowledgeGraph={notes:Note[];byId:Map<string,Note>;edges:KnowledgeEdge[];incoming:Map<string,string[]>;outgoing:Map<string,string[]>;unavailable:Map<string,string[]>;isolated:number};
export function buildKnowledgeGraph(all:Note[]):KnowledgeGraph{
    const notes=all.filter(n=>n.status==="active").sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
    const byId=new Map(notes.map(n=>[n.id,n])),incoming=new Map<string,string[]>(),outgoing=new Map<string,string[]>(),unavailable=new Map<string,string[]>(),edges:KnowledgeEdge[]=[];
    for(const note of notes){
        const links=[...new Set(note.linkedNoteIds)].filter(id=>id!==note.id);
        const reachable=links.filter(id=>byId.has(id));outgoing.set(note.id,reachable);
        unavailable.set(note.id,links.filter(id=>!byId.has(id)));
        for(const to of reachable){edges.push({from:note.id,to});incoming.set(to,[...(incoming.get(to)??[]),note.id]);}
    }
    const isolated=notes.filter(n=>!outgoing.get(n.id)?.length&&!incoming.get(n.id)?.length).length;
    return {notes,byId,edges,incoming,outgoing,unavailable,isolated};
}
export function nextNoteLinks(note:Note,targetId:string,all:Note[],action:"link"|"unlink"):string[]{
    if(action==="unlink")return note.linkedNoteIds.filter(id=>id!==targetId);
    if(note.status!=="active"||targetId===note.id||!all.some(n=>n.id===targetId&&n.status==="active"))throw new Error("Choose another active note.");
    return [...new Set([...note.linkedNoteIds,targetId])];
}
export type KnowledgeDocument={note:Note;concept:ReviewConcept|null;title:string;body:string;tags:string[];heading:string};
export type KnowledgeHit={document:KnowledgeDocument;score:number;terms:string[];excerpt:string};
const tokens=(value:string):string[]=>value.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const words=(v:string)=>new Set(tokens(v));
export function buildKnowledgeDocuments(notes:Note[]):KnowledgeDocument[]{
    return notes.filter(n=>n.status==="active").flatMap<KnowledgeDocument>(note=>{
        const concepts=buildReviewConcepts(note);
        if(!concepts.length)return [{note,concept:null,title:note.title,body:note.plainText,tags:note.tags,heading:""}];
        return concepts.map(concept=>({note,concept,title:note.title,body:concept.answer,tags:note.tags,heading:concept.sourceHeading??""}));
    });
}
function excerpt(text:string,query:string[]):string{
    const lowercase=text.toLowerCase(),positions=query.map(t=>lowercase.indexOf(t)).filter(i=>i>=0);
    const first=positions.length?Math.min(...positions):0,start=Math.max(0,first-60),end=Math.min(text.length,start+230);
    return (start>0?"…":"")+text.slice(start,end).replace(/\s+/g," ")+(end<text.length?"…":"");
}
/** Local weighted lexical retrieval. No embeddings or external AI provider are used. */
export function searchKnowledge(documents:KnowledgeDocument[],query:string):KnowledgeHit[]{
    const terms=[...new Set(tokens(query))].slice(0,20);if(!terms.length)return [];
    const indexed=documents.map(document=>({document,title:words(document.title),heading:words(document.heading),tags:words(document.tags.join(" ")),body:tokens(document.body)}));
    const df=new Map(terms.map(term=>[term,indexed.filter(d=>d.title.has(term)||d.heading.has(term)||d.tags.has(term)||d.body.includes(term)).length]));
    return indexed.flatMap(d=>{
        let score=0;const matches:string[]=[];
        for(const term of terms){
            const count=d.body.filter(w=>w===term).length;
            const weight=(d.title.has(term)?5:0)+(d.heading.has(term)?3:0)+(d.tags.has(term)?2:0)+Math.min(count,4);
            if(weight){matches.push(term);score+=weight*Math.log(1+(indexed.length-(df.get(term)??0)+.5)/((df.get(term)??0)+.5));}
        }
        if(!matches.length)return [];
        const phrase=query.trim().toLowerCase();if(phrase&&d.document.title.toLowerCase()===phrase)score+=15;
        score*=matches.length/terms.length;
        return [{document:d.document,score,terms:matches,excerpt:excerpt(d.document.body,terms)}];
    }).sort((a,b)=>b.score-a.score||b.terms.length-a.terms.length||a.document.title.localeCompare(b.document.title)||String(a.document.concept?.id??"").localeCompare(String(b.document.concept?.id??""))).slice(0,50);
}
export function suggestNoteLinks(graph:KnowledgeGraph,noteId:string):{note:Note;sharedTags:string[]}[]{
    const note=graph.byId.get(noteId);if(!note)return [];
    const existing=new Set([noteId,...(graph.incoming.get(noteId)??[]),...(graph.outgoing.get(noteId)??[])]);
    const tags=new Set(note.tags.map(t=>t.trim().toLowerCase()).filter(Boolean));
    return graph.notes.filter(n=>!existing.has(n.id)).map(n=>({note:n,sharedTags:[...new Set(n.tags.map(t=>t.trim().toLowerCase()).filter(t=>tags.has(t)))]})).filter(r=>r.sharedTags.length>0).sort((a,b)=>b.sharedTags.length-a.sharedTags.length||a.note.title.localeCompare(b.note.title)).slice(0,8);
}
