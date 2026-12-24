import { workspaceStorage } from "./workspaceScope";
import { assertExamState, assertQuestion, emptyExamState, type ExamQuestion, type ExamState, type Topic } from "./examCore";

export const EXAM_KEY="studyvault-exam-prep-v1";
export function loadExamState():ExamState{
    const raw=workspaceStorage.getItem(EXAM_KEY);
    if(raw===null)return emptyExamState();
    let parsed:unknown;
    try{parsed=JSON.parse(raw);}catch{throw new Error("Exam data cannot be read. Export a backup before attempting recovery.");}
    assertExamState(parsed);return parsed;
}
/** Persist the whole transition (including submitted history and active-session retirement) in one scoped write. */
export function saveExamState(next:ExamState):ExamState{
    const current=loadExamState();
    if(next.revision!==current.revision)throw new Error("Exam preparation changed in another context. Reload before saving to protect both copies.");
    const saved={...next,revision:next.revision+1};
    assertExamState(saved);
    workspaceStorage.setItem(EXAM_KEY,JSON.stringify(saved));
    return saved;
}
const obj=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));

/** Validate a student-supplied JSON batch fully before committing any question. */
export function parseQuestionImport(raw:string,topic:Topic,makeId:()=>string=()=>crypto.randomUUID()):ExamQuestion[]{
    let value:unknown;
    try{value=JSON.parse(raw);}catch{throw new Error("Import must be a valid JSON array.");}
    if(!Array.isArray(value)||value.length<1||value.length>100)throw new Error("Import 1–100 questions at a time.");
    return value.map((item,index)=>{
        if(!obj(item))throw new Error(`Question ${index+1}: expected an object.`);
        const base={
            id:makeId(),revision:1,topicId:topic.id,subjectId:topic.subjectId,prompt:item.prompt,explanation:item.explanation??"",
            sourceKind:item.sourceKind??"original",sourceLabel:item.sourceLabel??"",year:item.year??null,
        };
        const candidate=item.kind==="written"?{...base,kind:"written",expectedAnswer:item.expectedAnswer}:
            {...base,kind:item.kind??"mcq",choices:item.choices,correctIndex:item.correctIndex,marks:item.marks??1,penalty:item.penalty??0};
        try{assertQuestion(candidate);}catch(error){throw new Error(`Question ${index+1}: ${error instanceof Error?error.message:"Invalid question."}`,{cause:error});}
        return candidate;
    });
}
