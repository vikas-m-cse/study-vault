import type { Note } from "../types/note";
import type { Evidence } from "./assistantRetrieval";
import { noteSourceStillMatches } from "./assistantRetrieval";
import { validateAssistantAnswer, type AssistantAnswer } from "../../supabase/functions/_shared/studyAssistantProtocol.ts";
import { plainTextToTipTapDocument } from "./noteSerialization";

export function reviewedAssistantNote({title,question,answer,evidence,notes,id,now}:{title:string;question:string;answer:AssistantAnswer;evidence:Evidence[];notes:Note[];id:string;now:string}):Note{
    if(!title.trim()||title.length>160||answer.status!=="answered")throw new Error("Only a reviewed answer with a valid title can be saved.");
    validateAssistantAnswer(answer,evidence.map(e=>({id:e.id,text:e.text})));
    const byId=new Map(evidence.map(e=>[e.id,e]));
    const cited=[...new Set(answer.blocks.flatMap(block=>block.citations.map(c=>c.id)))].map(id=>byId.get(id)!);
    const body=["AI-assisted study draft — check against the original sources.", "Topic: "+question, ...answer.blocks.flatMap(block=>[
        "",block.title,block.body,...block.citations.map(c=>{
            const e=byId.get(c.id)!;
            const locator=e.source.kind==="pdf"?" · page "+e.source.reference.page+" · PDF revision "+e.source.reference.fileHash.slice(0,12):" · note revision "+e.source.updatedAt;
            return "["+c.id+"] "+e.title+locator+"\n“"+c.quote+"”";
        })
    ])].join("\n");
    const linkedNoteIds=[...new Set(cited.flatMap(e=>e.source.kind==="note"&&noteSourceStillMatches(e,notes.find(n=>n.id===(e.source.kind==="note"?e.source.noteId:"")))?[e.source.noteId]:[]))];
    const documentSources=cited.flatMap(e=>e.source.kind==="pdf"?[e.source.reference]:[]);
    return {id,title:title.trim(),content:plainTextToTipTapDocument(body),plainText:body,tags:["ai-assisted","reviewed-draft"],pinned:false,favourite:false,status:"active",createdAt:now,updatedAt:now,linkedNoteIds,documentSources};
}
