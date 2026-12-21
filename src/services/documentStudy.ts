import type { PdfSourceRef } from "../types/document";
import type { Note } from "../types/note";
import type { ExamQuestion, ExamState, Topic } from "./examCore";
import { upsertQuestion } from "./examCore";
import { isPdfSourceRef, sourceLabel } from "./documentCore";
import { plainTextToTipTapDocument } from "./noteSerialization";
export function passageNote(source:PdfSourceRef,noteTitle:string,subjectId:number|undefined,id:string,now:string):Note{
    if(!isPdfSourceRef(source)||!noteTitle.trim()||noteTitle.length>160)throw new Error("Enter a valid note title.");
    const body=source.anchor.exact+"\n\nSource: "+source.title+" — page "+source.page+"\nFile revision: "+source.fileHash;
    return {id,title:noteTitle.trim(),content:plainTextToTipTapDocument(body),plainText:body,subjectId,tags:[],pinned:false,favourite:false,status:"active",createdAt:now,updatedAt:now,linkedNoteIds:[],documentSources:[source]};
}
export function passageQuestion(source:PdfSourceRef,topic:Topic,prompt:string,id:string):ExamQuestion{
    if(!isPdfSourceRef(source)||!prompt.trim()||prompt.length>2000)throw new Error("Enter your own recall question.");
    return {id,revision:1,topicId:topic.id,subjectId:topic.subjectId,kind:"written",prompt:prompt.trim(),expectedAnswer:source.anchor.exact,explanation:"Compare your recalled answer with the selected source passage.",sourceKind:"reference",sourceLabel:sourceLabel(source),year:null,documentSource:source};
}
export function addPassageQuestion(state:ExamState,source:PdfSourceRef,topicId:string,subjectId:number,prompt:string,id:string):ExamState{
    const topic=state.topics.find(t=>t.id===topicId&&t.subjectId===subjectId);if(!topic)throw new Error("Choose a current syllabus topic for this PDF's subject.");
    return upsertQuestion(state,passageQuestion(source,topic,prompt,id));
}
