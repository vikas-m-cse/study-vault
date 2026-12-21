import { readReviewSchedules } from "./conceptRecovery";
import { loadExamState } from "./examStorage";
import { subjectSignals, type ExamSubjectSignal } from "./examCore";
import { workspaceStorage } from "./workspaceScope";
import { emptyPlannerState, validDateKey, REVIEW_MINUTES, MAX_DAILY_MINUTES, localDateKey, type PlannerState, type PlannerConcept, type TimetableBlock } from "./adaptivePlanner";
import { buildReviewConcepts, type ReviewSchedule } from "./reviewSession";
import { readAnalyticsEvents } from "./analyticsEvidence";
import { conceptSignals, isSpacedReview } from "./analyticsCore";
import type { LearningEvent } from "./learningCore";
import { getAllNotes } from "./noteStorage";

export const PLANNER_KEY = "studyvault-adaptive-planner-v1";
const TIMETABLE_KEY = "studyvault-daily-timetable-v1";
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const int = (value: unknown,min: number,max: number): value is number => typeof value==="number" && Number.isSafeInteger(value) && value>=min && value<=max;
const text = (value: unknown): value is string => typeof value==="string" && value.trim().length>0;
const date = (value: unknown): value is string => typeof value==="string" && validDateKey(value);
const unique = (keys: string[]) => new Set(keys).size===keys.length;
const maxGoalMinutes = 100_000;

export function assertPlannerState(value: unknown): asserts value is PlannerState {
    if (!record(value) || !record(value.settings) || !Array.isArray(value.goals) || !Array.isArray(value.logs) || !Array.isArray(value.deferred) || !Array.isArray(value.targets)) throw new Error("The adaptive planner data is not valid.");
    const s = value.settings;
    if (!Array.isArray(s.minutesByWeekday) || s.minutesByWeekday.length!==7 || !s.minutesByWeekday.every(m=>int(m,0,MAX_DAILY_MINUTES)) ||
        ![15,25,50].includes(Number(s.sessionMinutes)) || typeof s.sessionMinutes!=="number" || ![7,14].includes(Number(s.horizon)) || typeof s.horizon!=="number" || typeof s.useTimetable!=="boolean" || !record(s.dateOverrides) || !Object.entries(s.dateOverrides).every(([d,m])=>validDateKey(d)&&int(m,0,MAX_DAILY_MINUTES)) || !int(s.maxNewConcepts,0,50)) throw new Error("Invalid planner availability.");
    if (!value.goals.every(g=>record(g)&&text(g.id)&&text(g.title)&&g.title.length<=160&&int(g.subjectId,Number.MIN_SAFE_INTEGER,Number.MAX_SAFE_INTEGER)&&date(g.examDate)&&int(g.targetMinutes,1,maxGoalMinutes)&&int(g.difficulty,1,5)&&int(g.readiness,0,100)) ||
        !unique(value.goals.map(g=>String(g.id)))) throw new Error("Invalid planner goals.");
    if (!value.logs.every(l=>record(l)&&text(l.id)&&text(l.goalId)&&text(l.title)&&int(l.subjectId,Number.MIN_SAFE_INTEGER,Number.MAX_SAFE_INTEGER)&&date(l.date)&&int(l.minutes,1,MAX_DAILY_MINUTES)) ||
        !unique(value.logs.map(l=>String(l.id)))) throw new Error("Invalid planner study logs.");
    if (!value.deferred.every(d=>record(d)&&text(d.goalId)&&date(d.date)) || !unique(value.deferred.map(d=>`${d.date}:${d.goalId}`))) throw new Error("Invalid planner deferrals.");
    if (!value.targets.every(t=>record(t)&&date(t.date)&&Array.isArray(t.goals)&&t.goals.every(g=>record(g)&&text(g.goalId)&&int(g.minutes,1,Number.MAX_SAFE_INTEGER))&&unique(t.goals.map(g=>String(g.goalId)))) ||
        !unique(value.targets.map(t=>String(t.date)))) throw new Error("Invalid planner daily targets.");
}
export function loadPlannerState(): PlannerState {
    const raw = workspaceStorage.getItem(PLANNER_KEY);
    if (raw===null) return emptyPlannerState();
    let parsed: unknown;
    try { parsed=JSON.parse(raw); } catch { throw new Error("Saved planner data cannot be read. Export a backup before changing it."); }
    assertPlannerState(parsed);
    return parsed;
}
export function savePlannerState(state: PlannerState): void {
    assertPlannerState(state);
    workspaceStorage.setItem(PLANNER_KEY,JSON.stringify(state));
}

export type PlannerEvidence = { concepts: PlannerConcept[]; timetable: TimetableBlock[] | null; reviewedEstimateByDate: Record<string,number>; examSignals?: ExamSubjectSignal[]; examEvidenceUnavailable?: boolean; reviewEvidenceUnavailable?: boolean };
export async function loadPlannerEvidence(now = Date.now()): Promise<PlannerEvidence> {
    const notes = (await getAllNotes()).filter(note=>note.status==="active");
    const scheduleRaw = readReviewSchedules();
    let events:LearningEvent[]=[];let reviewEvidenceUnavailable=false;
    try{events=readAnalyticsEvents();}catch{reviewEvidenceUnavailable=true;}
    const signals=conceptSignals(events,now);
    const concepts = notes.flatMap(note=>buildReviewConcepts(note)).map(concept=>{
        const candidate = scheduleRaw[concept.id];
        const schedule = record(candidate) ? candidate as Partial<ReviewSchedule> : undefined;
        const signal=signals.get(concept.id);
        const score=signal?.score??null;
        return {id:concept.id,noteId:concept.noteId,title:concept.title,subjectId:concept.subjectId,
            dueAt:schedule?.lastReviewedAt && Number.isFinite(schedule.lastReviewedAt) ? Number.isFinite(schedule.nextReviewAt) ? schedule.nextReviewAt! : now : null,
            practiceScore:score===null||!Number.isFinite(score)?null:Math.max(0,Math.min(100,score)),
            lastOutcome:signal?.lastOutcome,recentMisses:signal?.recentMisses,delayedMiss:signal?.delayedMiss,observations:signal?.days} satisfies PlannerConcept;
    });
    const ids = new Set(concepts.map(c=>c.id));
    const reviewedEstimateByDate: Record<string,number> = {};
    const seen = new Set<string>();
    for (const event of events) {
        if (!event || !isSpacedReview(event) || !ids.has(event.conceptId) || !Number.isFinite(event.at) || event.at>now) continue;
        const day=localDateKey(event.at);
        reviewedEstimateByDate[day]=(reviewedEstimateByDate[day]??0)+REVIEW_MINUTES;
        seen.add(`${day}:${event.conceptId}`);
    }
    // Review history may predate learning events; count a last-review timestamp only if no recorded event exists on that day.
    for (const concept of concepts) {
        const s=scheduleRaw[concept.id];
        if (!record(s)||typeof s.lastReviewedAt!=="number"||!Number.isFinite(s.lastReviewedAt)||s.lastReviewedAt>now) continue;
        const day=localDateKey(s.lastReviewedAt);
        if (!seen.has(`${day}:${concept.id}`)) reviewedEstimateByDate[day]=(reviewedEstimateByDate[day]??0)+REVIEW_MINUTES;
    }
    const timetableRaw=workspaceStorage.getItem(TIMETABLE_KEY);
    let timetable: TimetableBlock[]|null=null;
    if (timetableRaw!==null) {
        const parsed: unknown=JSON.parse(timetableRaw);
        if (!Array.isArray(parsed) || !parsed.every(block=>record(block)&&typeof block.start==="string"&&typeof block.end==="string"&&typeof block.category==="string"&&["everyday","weekdays","weekend"].includes(String(block.days)))) throw new Error("Saved timetable could not be read.");
        timetable=parsed as TimetableBlock[];
    }
    try { return {concepts,timetable,reviewedEstimateByDate,examSignals:subjectSignals(loadExamState()),reviewEvidenceUnavailable}; }
    catch { return {concepts,timetable,reviewedEstimateByDate,examEvidenceUnavailable:true,reviewEvidenceUnavailable}; }
}
