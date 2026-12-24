import { EXAM_KEY } from "./examStorage";
import { assertExamState } from "./examCore";
import { PLANNER_KEY, assertPlannerState } from "./plannerStorage";
import { PDF_ANNOTATIONS_KEY, assertAnnotationState } from "./documentStorage";
import { FOCUS_HISTORY_KEY } from "./analyticsEvidence";
import { validDateKey } from "./adaptivePlanner";

export const CHECKPOINT_DOMAINS=["exam","planner","focus_history","pdf_annotations"] as const;
export type CheckpointDomain=typeof CHECKPOINT_DOMAINS[number];
export const CHECKPOINT_KEYS:Record<CheckpointDomain,string>={exam:EXAM_KEY,planner:PLANNER_KEY,focus_history:FOCUS_HISTORY_KEY,pdf_annotations:PDF_ANNOTATIONS_KEY};
export const CHECKPOINT_LABELS:Record<CheckpointDomain,string>={exam:"Exam bank & submitted results",planner:"Adaptive study planner",focus_history:"Completed focus sessions",pdf_annotations:"PDF bookmarks & highlights"};
export const MAX_CHECKPOINT_BYTES=750_000;
export type StudyCheckpoint={schema:1;domain:CheckpointDomain;value:unknown};
const rec=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const integer=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const string=(v:unknown,max:number):v is string=>typeof v==="string"&&v.length<=max;
export function assertCheckpoint(value:unknown,domain:CheckpointDomain):asserts value is StudyCheckpoint{
    if(!rec(value)||value.schema!==1||value.domain!==domain||!Object.hasOwn(value,"value")||new TextEncoder().encode(JSON.stringify(value)).length>MAX_CHECKPOINT_BYTES)throw new Error("Invalid or oversized study checkpoint.");
    const data=value.value;
    switch(domain){
        case "exam":assertExamState(data);if(data.active!==null)throw new Error("Finish or submit the active exam before transferring exam data.");break;
        case "planner":assertPlannerState(data);break;
        case "pdf_annotations":assertAnnotationState(data);break;
        case "focus_history":
            if(!Array.isArray(data)||data.length>300||!data.every(r=>rec(r)&&string(r.id,180)&&r.id.length>0&&string(r.date,10)&&validDateKey(r.date)&&string(r.subject,500)&&string(r.topic,4000)&&integer(r.plannedMinutes,1,1440)&&integer(r.actualSeconds,0,86_400)&&integer(r.interruptions,0)&&typeof r.completed==="boolean"&&integer(r.endedAt,1))||new Set(data.map(r=>r.id)).size!==data.length)throw new Error("Invalid completed focus history.");
            break;
    }
}
function normalize(value:unknown):unknown{
    if(Array.isArray(value))return value.map(normalize);
    if(rec(value))return Object.fromEntries(Object.keys(value).sort().map(k=>[k,normalize(value[k])]));
    return value;
}
export const sameCheckpoint=(a:unknown,b:unknown)=>JSON.stringify(normalize(a))===JSON.stringify(normalize(b));
export function makeCheckpoint(domain:CheckpointDomain,raw:string):StudyCheckpoint{
    const checkpoint={schema:1 as const,domain,value:JSON.parse(raw)};assertCheckpoint(checkpoint,domain);return checkpoint;
}
export function describeCheckpoint(value:StudyCheckpoint|null):string{
    if(!value)return "No saved version";
    const data=value.value;
    if(value.domain==="exam"){assertExamState(data);return data.topics.length+" topics · "+data.questions.length+" questions · "+data.attempts.length+" submitted sessions";}
    if(value.domain==="planner"){assertPlannerState(data);return data.goals.length+" goals · "+data.logs.length+" study logs · "+data.targets.length+" target days";}
    if(value.domain==="pdf_annotations"){assertAnnotationState(data);return data.annotations.length+" annotations";}
    return (Array.isArray(data)?data.length:0)+" completed/stopped sessions";
}
