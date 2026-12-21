import { getAllNotes } from "./noteStorage";
import { buildReviewConcepts } from "./reviewSession";
import { readAnalyticsEvents, readAnalyticsFocus, readAnalyticsSchedules } from "./analyticsEvidence";
import { loadExamState } from "./examStorage";
import { loadPlannerState } from "./plannerStorage";
import type { AnalyticsInput } from "./analyticsCore";

export type AnalyticsSnapshot=Omit<AnalyticsInput,"now"|"period"|"scope">&{issues:string[]};
/** Independent read-only streams. A damaged stream stays unavailable; healthy ones still render. */
export async function loadAnalyticsSnapshot():Promise<AnalyticsSnapshot>{
    const issues:string[]=[];
    function read<T>(loader:()=>T,name:string):T|null{
        try{return loader();}catch{issues.push(name+" could not be read. Your saved data has not been changed.");return null;}
    }
    let concepts:AnalyticsSnapshot["concepts"]=null;
    try{concepts=(await getAllNotes()).filter(n=>n.status==="active").flatMap(n=>buildReviewConcepts(n));}
    catch{issues.push("Saved notes could not be read. Current review coverage is unavailable.");}
    return {concepts,schedules:read(readAnalyticsSchedules,"Review schedule"),events:read(readAnalyticsEvents,"Learning outcomes"),exam:read(loadExamState,"Exam history"),planner:read(loadPlannerState,"Study planner"),focus:read(readAnalyticsFocus,"Focus history"),issues};
}
