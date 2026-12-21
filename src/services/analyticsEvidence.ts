import { loadAliases, projectConceptEvents, readReviewSchedules } from "./conceptRecovery";
import { EVENT_KEY, type LearningEvent } from "./learningCore";
import type { ReviewSchedule } from "./reviewSession";
import { workspaceStorage } from "./workspaceScope";
import { validDateKey } from "./adaptivePlanner";

const record=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const num=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const integer=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>num(v,min,max)&&Number.isSafeInteger(v);
const types=["recall","definition","why","how","compare","application","teach","reverse"];
function isEvent(v:unknown):v is LearningEvent{
    return record(v)&&typeof v.conceptId==="string"&&v.conceptId.length>0&&types.includes(String(v.questionType))&&["correct","partial","incorrect"].includes(String(v.outcome))&&num(v.confidence,0,100)&&integer(v.at,1)&&
        (v.source===undefined||v.source==="review"||v.source==="study-tool")&&(v.confidenceBefore===undefined||integer(v.confidenceBefore,0,100))&&
        (v.nextReviewAt===undefined||num(v.nextReviewAt,1))&&(v.reviewLevel===undefined||num(v.reviewLevel,0,5));
}
/** Strict read for analytics: corrupt evidence is unavailable rather than zero. Does not modify history. */
export function readAnalyticsEvents():LearningEvent[]{
    const raw=workspaceStorage.getItem(EVENT_KEY),aliases=loadAliases();
    const value:unknown=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(value)||!value.every(isEvent))throw new Error("Saved learning events are invalid.");
    return projectConceptEvents(value,aliases);
}
export function readAnalyticsSchedules():Record<string,ReviewSchedule>{
    loadAliases();const values=readReviewSchedules();
    if(!Object.values(values).every(v=>record(v)&&integer(v.lastReviewedAt,1)&&integer(v.nextReviewAt,1)&&integer(v.attempts,1)&&integer(v.level,0,5)&&integer(v.streak,0)))throw new Error("Saved review schedules are invalid.");
    return values;
}
export const FOCUS_HISTORY_KEY="studyvault-focus-history-v1";
export type FocusRecord={id:string;date:string;actualSeconds:number;completed:boolean;endedAt:number};
export function readAnalyticsFocus():FocusRecord[]{
    const raw=workspaceStorage.getItem(FOCUS_HISTORY_KEY),value:unknown=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(value)||!value.every(v=>record(v)&&typeof v.id==="string"&&v.id.length>0&&typeof v.date==="string"&&validDateKey(v.date)&&integer(v.actualSeconds,0,86_400)&&typeof v.completed==="boolean"&&integer(v.endedAt,1))||new Set(value.map(v=>v.id)).size!==value.length)throw new Error("Saved focus history is invalid.");
    return value.map(v=>({id:v.id,date:v.date,actualSeconds:v.actualSeconds,completed:v.completed,endedAt:v.endedAt}));
}
