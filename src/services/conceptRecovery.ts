import { workspaceStorage } from "./workspaceScope";
import { isLegacyConceptId, isStableConceptId } from "./conceptIdentity";
import type { ReviewConcept, ReviewSchedule, ReviewRating } from "./reviewSession";
import type { ConceptMastery, LearningEvent } from "./learningCore";

export const ALIASES_KEY="studyvault-concept-recovery-v1";
const SCHEDULE_KEY="studyvault-review-v2",MASTERY_KEY="studyvault-learning-core-v1",EVENTS_KEY="studyvault-learning-events-v1",RECAP_KEY="studyvault-revision-recap-v1";
type Alias={legacyId:string;stableId:string;noteId:string;confirmedAt:number};
export type RevisionEntry={conceptId:string;noteId:string;noteTitle:string;title:string;subjectName?:string;prompt:string;answer:string;reviewedAt:number;rating:ReviewRating};
export type RecoveryItem={legacyId:string;attempts:number;snapshot:RevisionEntry|null;candidate:ReviewConcept|null;reason:string};
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
function read<T>(key:string,fallback:T):T{
    const raw=workspaceStorage.getItem(key);return raw===null?fallback:JSON.parse(raw) as T;
}
export function loadAliases():Alias[]{
    const raw=read<unknown>(ALIASES_KEY,[]);
    if(!Array.isArray(raw)||!raw.every(a=>record(a)&&typeof a.legacyId==="string"&&typeof a.stableId==="string"&&typeof a.noteId==="string"&&isLegacyConceptId(a.legacyId,a.noteId)&&isStableConceptId(a.stableId)&&a.stableId.startsWith(a.noteId+"::v2:")&&typeof a.confirmedAt==="number"&&Number.isFinite(a.confirmedAt))||
        new Set(raw.map(a=>a.legacyId)).size!==raw.length||new Set(raw.map(a=>a.stableId)).size!==raw.length)throw new Error("Saved concept recovery links are invalid; no history was moved.");
    return raw as Alias[];
}
export function safeAliases():Alias[]{try{return loadAliases();}catch{return [];}}
export function projectConceptRecord<T>(records:Record<string,T>,aliases:Alias[]=safeAliases()):Record<string,T>{
    const projected={...records};
    for(const {legacyId,stableId} of aliases){
        if(!Object.hasOwn(projected,stableId)&&Object.hasOwn(records,legacyId))projected[stableId]=records[legacyId];
        delete projected[legacyId];
    }
    return projected;
}
export function projectConceptEvents<T extends {conceptId:string}>(entries:T[],aliases:Alias[]=safeAliases()):T[]{
    const targets=new Map(aliases.map(a=>[a.legacyId,a.stableId]));
    return entries.map(e=>targets.has(e.conceptId)?{...e,conceptId:targets.get(e.conceptId)!}:e);
}
export function readReviewSchedules():Record<string,ReviewSchedule>{
    const records=read<Record<string,ReviewSchedule>>(SCHEDULE_KEY,{});
    if(!record(records))throw new Error("Review schedule has an invalid format.");
    return projectConceptRecord(records);
}
/** Update just the current canonical record; never overwrite original positional records. */
export function writeReviewSchedule(id:string,schedule:ReviewSchedule):void{
    const records=read<Record<string,ReviewSchedule>>(SCHEDULE_KEY,{});
    if(!record(records))throw new Error("Review schedule has an invalid format.");
    workspaceStorage.setItem(SCHEDULE_KEY,JSON.stringify({...records,[id]:schedule}));
}
function isSnapshot(v:unknown):v is RevisionEntry{
    return record(v)&&typeof v.conceptId==="string"&&typeof v.noteId==="string"&&typeof v.noteTitle==="string"&&typeof v.title==="string"&&typeof v.prompt==="string"&&typeof v.answer==="string"&&typeof v.reviewedAt==="number"&&Number.isFinite(v.reviewedAt)&&["again","hard","good","easy"].includes(String(v.rating));
}
function rawSnapshots():RevisionEntry[]{
    const raw=read<unknown>(RECAP_KEY,[]);
    if(!Array.isArray(raw)||!raw.every(isSnapshot))throw new Error("Review recap data has an invalid format.");
    return raw;
}
export function readRevisionEntries():RevisionEntry[]{
    try{
        const entries=projectConceptEvents(rawSnapshots()),latest=new Map<string,RevisionEntry>();
        for(const entry of entries){const previous=latest.get(entry.conceptId);if(!previous||previous.reviewedAt<=entry.reviewedAt)latest.set(entry.conceptId,entry);}
        return [...latest.values()].sort((a,b)=>a.reviewedAt-b.reviewedAt);
    }catch{return [];}
}
export function writeRevisionEntry(entry:RevisionEntry):void{
    const entries=rawSnapshots().filter(e=>e.conceptId!==entry.conceptId);
    workspaceStorage.setItem(RECAP_KEY,JSON.stringify([...entries,entry].slice(-100)));
}
export function recoveryItems(concepts:ReviewConcept[]):RecoveryItem[]{
    const aliases=loadAliases(),mapped=new Set(aliases.map(a=>a.legacyId)),used=new Set(aliases.map(a=>a.stableId));
    const schedules=read<Record<string,ReviewSchedule>>(SCHEDULE_KEY,{}),mastery=read<Record<string,ConceptMastery>>(MASTERY_KEY,{}),events=read<LearningEvent[]>(EVENTS_KEY,[]),snapshots=rawSnapshots();
    if(!record(schedules)||!record(mastery)||!Array.isArray(events)||!events.every(e=>record(e)&&typeof e.conceptId==="string"))throw new Error("Legacy review history has an invalid format; it was left unchanged.");
    const latest=new Map<string,RevisionEntry>();
    for(const snapshot of snapshots){if(!latest.has(snapshot.conceptId)||latest.get(snapshot.conceptId)!.reviewedAt<=snapshot.reviewedAt)latest.set(snapshot.conceptId,snapshot);}
    const ids=new Set([...Object.keys(schedules),...Object.keys(mastery),...events.map(e=>e.conceptId),...snapshots.map(e=>e.conceptId)].filter(id=>isLegacyConceptId(id)&&!mapped.has(id)));
    const idsWithEvents=new Set(events.map(e=>e.conceptId));
    return [...ids].sort().map(legacyId=>{
        const snapshot=latest.get(legacyId)??null;
        // Positional IDs alone cannot prove content identity. Require an exact saved answer
        // and one unique current matching revision, even if the section has since moved.
        let candidate:ReviewConcept|null=null,reason="No saved source snapshot; preserved as unassigned history.";
        if(snapshot&&isLegacyConceptId(legacyId,snapshot.noteId)){
            const matches=concepts.filter(c=>c.noteId===snapshot.noteId&&c.answer===snapshot.answer);
            const titled=matches.filter(c=>c.title===snapshot.title);
            candidate=matches.length===1?matches[0]:titled.length===1?titled[0]:null;
            reason=candidate?"Saved answer matches. Confirm that the earlier attempts belong to this content.":"No unique unchanged current answer; history remains unassigned.";
            if(candidate&&(used.has(candidate.id)||Object.hasOwn(schedules,candidate.id)||Object.hasOwn(mastery,candidate.id)||idsWithEvents.has(candidate.id))){
                candidate=null;reason="Current concept already has history; older attempts remain unassigned.";
            }
        }
        const attempts=Math.max(0,Number(schedules[legacyId]?.attempts)||0,Number(mastery[legacyId]?.attempts)||0,events.filter(e=>e.conceptId===legacyId).length);
        return {legacyId,attempts,snapshot,candidate,reason};
    });
}
/** Confirm one match, atomically recording a read-time alias; no existing evidence is rewritten or removed. */
export function confirmRecovery(concepts:ReviewConcept[],legacyId:string,stableId:string,now=Date.now()):void{
    const item=recoveryItems(concepts).find(x=>x.legacyId===legacyId&&x.candidate?.id===stableId);
    if(!item?.candidate)throw new Error("This recovery match is no longer available. Refresh and review the source.");
    const aliases=loadAliases();
    workspaceStorage.setItem(ALIASES_KEY,JSON.stringify([...aliases,{legacyId,stableId,noteId:item.candidate.noteId,confirmedAt:now}]));
    if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("studyvault:learning-updated"));
}
