import type { ExamSubjectSignal } from "./examCore";
/** Pure, deterministic study workload planner. All budgets are estimated minutes. */
export const REVIEW_MINUTES = 5;
export const MAX_DAILY_MINUTES = 720;
const DAY_MS = 86_400_000;

export type StudyGoal = {
    id: string; title: string; subjectId: number; examDate: string;
    targetMinutes: number; difficulty: 1 | 2 | 3 | 4 | 5; readiness: number;
};
export type PlannerSettings = {
    minutesByWeekday: number[]; sessionMinutes: 15 | 25 | 50; horizon: 7 | 14; useTimetable: boolean; dateOverrides: Record<string,number>; maxNewConcepts: number;
};
export type StudyLog = { id: string; goalId: string; title: string; subjectId: number; date: string; minutes: number; };
export type DeferredGoal = { goalId: string; date: string };
export type DayTarget = { date: string; goals: { goalId: string; minutes: number }[] };
export type PlannerState = { settings: PlannerSettings; goals: StudyGoal[]; logs: StudyLog[]; deferred: DeferredGoal[]; targets: DayTarget[] };
export type PlannerConcept = {
    id: string; noteId: string; title: string; subjectId?: number;
    /** Null means not yet scheduled in Review. */
    dueAt: number | null;
    practiceScore: number | null;
    lastOutcome?: "correct" | "partial" | "incorrect";
    recentMisses?:number;
    delayedMiss?:boolean;
    observations?:number;
};
export type TimetableBlock = { start: string; end: string; category: string; days: "everyday" | "weekdays" | "weekend" };
export type PlannerInputs = {
    state: PlannerState; today: string; now: number; concepts: PlannerConcept[];
    subjects: { id: number; name: string }[];
    /** Null means no saved timetable; an explicit empty timetable has zero study time. */
    timetable: TimetableBlock[] | null;
    reviewedEstimateByDate: Record<string, number>;
    examSignals?: ExamSubjectSignal[];
};
export type PlannedSession = {
    id: string; kind: "review" | "first-recall" | "study"; date: string;
    subjectId?: number; title: string; minutes: number; reason: string;
    goalId?: string; conceptIds: string[]; recommendedTopicId?: string; recommendedTopicTitle?: string;
};
export type PlannedDay = { date: string; capacity: number; logged: number; reviewedEstimate: number; sessions: PlannedSession[]; planned: number; unallocated: number; excessRecorded: number };
export type GoalForecast = {
    goal: StudyGoal; logged: number; remaining: number; planned: number; outsidePreview: number;
    deadlineReached: boolean; capacityShortfall: number; practiceScore: number | null;
};
export type StudyPlan = { days: PlannedDay[]; goals: GoalForecast[]; reviewDueToday: number; newConcepts: number; unplannedReviews: number; unplannedNew: number; missedTargetMinutes: number; timetableUnavailable: boolean };

export function emptyPlannerState(): PlannerState {
    return { settings: { minutesByWeekday: [120,90,90,90,90,90,120], sessionMinutes: 25, horizon: 7, useTimetable: false, dateOverrides: {}, maxNewConcepts: 8 }, goals: [], logs: [], deferred: [], targets: [] };
}
export function localDateKey(timestamp: number | Date = new Date()): string {
    const date = new Date(timestamp);
    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}
function dayNumber(key: string): number {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number(key.slice(0,4)) < 1000) return NaN;
    const time = Date.parse(`${key}T00:00:00.000Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === key ? time / DAY_MS : NaN;
}
export const validDateKey = (key: string): boolean => Number.isFinite(dayNumber(key));
export function addDays(key: string, offset: number): string {
    return new Date((dayNumber(key) + offset) * DAY_MS).toISOString().slice(0,10);
}
export function daysBetween(a: string, b: string): number { return dayNumber(b) - dayNumber(a); }
export function weekday(key: string): number { return new Date(dayNumber(key) * DAY_MS).getUTCDay(); }
const sum = (values: number[]) => values.reduce((a,b) => a+b, 0);
const finiteMinutes = (value: number) => Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
const timeMinutes = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? Number(value.slice(0,2))*60+Number(value.slice(3)) : NaN;

/** Count union of study windows, subtracting overlapping non-study blocks. */
export function timetableCapacity(blocks: TimetableBlock[], dayOfWeek: number): number {
    const study = new Uint8Array(1440);
    const occupied = new Uint8Array(1440);
    for (const block of blocks) {
        const weekend = dayOfWeek === 0 || dayOfWeek === 6;
        if (block.days !== "everyday" && !(block.days === "weekend" && weekend) && !(block.days === "weekdays" && !weekend)) continue;
        const start = timeMinutes(block.start), end = timeMinutes(block.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
        (block.category === "study" ? study : occupied).fill(1, start, end);
    }
    let total = 0;
    for (let i=0; i<1440; i++) if (study[i] && !occupied[i]) total++;
    return total;
}

export function buildStudyPlan(input: PlannerInputs): StudyPlan {
    const { state, today, now, concepts, subjects, timetable, reviewedEstimateByDate, examSignals=[] } = input;
    const examBySubject=new Map(examSignals.map(s=>[s.subjectId,s]));
    if (!validDateKey(today)) throw new Error("A valid planning date is required.");
    const { settings } = state;
    const week = Array.from({ length:7 }, (_, i) => {
        const configured = Math.min(MAX_DAILY_MINUTES, finiteMinutes(settings.minutesByWeekday[i]));
        return settings.useTimetable && timetable !== null ? Math.min(configured, timetableCapacity(timetable, i)) : configured;
    });
    const capacity = (date: string) => {
        const override=settings.dateOverrides[date];
        if (override===undefined) return week[weekday(date)]??0;
        const configured=Math.min(MAX_DAILY_MINUTES,finiteMinutes(override));
        return settings.useTimetable&&timetable!==null?Math.min(configured,timetableCapacity(timetable,weekday(date))):configured;
    };
    const deferred = new Set(state.deferred.map(item => `${item.date}:${item.goalId}`));
    // Calendar arithmetic works across DST and month/year boundaries, without walking long ranges.
    function rawCapacity(start: string, endExclusive: string): number {
        const length = Math.max(0, daysBetween(start,endExclusive));
        const weeks = Math.floor(length/7);
        const recurring=weeks*sum(week)+sum(Array.from({length:length%7},(_,i)=>week[weekday(addDays(start,i))]??0));
        const adjustments=sum(Object.keys(settings.dateOverrides).filter(date=>date>=start&&date<endExclusive).map(date=>capacity(date)-(week[weekday(date)]??0)));
        return recurring+adjustments;
    }
    function goalCapacity(goal: StudyGoal, start: string): number {
        return Math.max(0, rawCapacity(start,goal.examDate) - sum(state.deferred.filter(d=>d.goalId===goal.id && d.date>=start && d.date<goal.examDate).map(d=>capacity(d.date))));
    }
    const subjectsById = new Map(subjects.map(subject => [subject.id, subject.name]));
    const actualLogs = state.logs.filter(log => log.date <= today);
    const loggedByGoal = new Map<string, number>();
    const loggedByDate = new Map<string, number>();
    for (const log of actualLogs) {
        loggedByGoal.set(log.goalId,(loggedByGoal.get(log.goalId)??0)+log.minutes);
        loggedByDate.set(log.date,(loggedByDate.get(log.date)??0)+log.minutes);
    }
    const remaining = new Map(state.goals.map(goal=>[goal.id, Math.max(0,goal.targetMinutes-(loggedByGoal.get(goal.id)??0))]));
    const startRemaining = new Map(remaining);
    const evidence = new Map<number, number[]>();
    for (const concept of concepts) {
        if (concept.subjectId !== undefined && concept.practiceScore !== null && Number.isFinite(concept.practiceScore)) {
            const values = evidence.get(concept.subjectId)??[];
            values.push(concept.practiceScore); evidence.set(concept.subjectId, values);
        }
    }
    const observed = (goal: StudyGoal) => {
        const data = evidence.get(goal.subjectId);
        return data?.length ? Math.round(sum(data)/data.length) : null;
    };
    const goalNeed = (goal: StudyGoal) => {
        const signal=examBySubject.get(goal.subjectId);
        const examNeed=signal?(signal.answered>0?.25*(1-signal.correct/signal.answered):0)+.05*Math.min(5,signal.retryCount):0;
        return 1+(goal.difficulty-1)*.075+(100-goal.readiness)*.003+(observed(goal)===null?0:(100-observed(goal)!)*.003)+examNeed;
    };
    const reviewQueue = concepts.filter(c=>c.dueAt !== null && Number.isFinite(c.dueAt));
    const newQueue = concepts.filter(c=>c.dueAt === null);
    const dueDate = (c: PlannerConcept) => localDateKey(c.dueAt!);
    const scheduledIds = new Set<string>();
    const days: PlannedDay[] = [];
    const nearestExam = (subjectId: number | undefined) => state.goals.filter(g=>g.subjectId===subjectId && g.examDate>today && (startRemaining.get(g.id)??0)>0).map(g=>g.examDate).sort()[0]??"9999-12-31";
    const reviewOrder = (a: PlannerConcept,b: PlannerConcept) =>
        dueDate(a).localeCompare(dueDate(b)) ||
        Number(Boolean(b.delayedMiss))-Number(Boolean(a.delayedMiss)) ||
        (b.recentMisses??0)-(a.recentMisses??0) ||
        Number(b.lastOutcome==="incorrect")-Number(a.lastOutcome==="incorrect") ||
        (a.practiceScore??100)-(b.practiceScore??100) ||
        (a.dueAt??0)-(b.dueAt??0) || a.id.localeCompare(b.id);
    reviewQueue.sort(reviewOrder);
    newQueue.sort((a,b)=>nearestExam(a.subjectId).localeCompare(nearestExam(b.subjectId)) || a.id.localeCompare(b.id));
    for (let dayIndex=0; dayIndex<settings.horizon; dayIndex++) {
        const date = addDays(today,dayIndex);
        const cap = capacity(date);
        const logged = loggedByDate.get(date)??0;
        const reviewedEstimate = finiteMinutes(reviewedEstimateByDate[date]??0);
        let free = Math.max(0,cap-logged-reviewedEstimate);
        const sessions: PlannedSession[] = [];
        const addReview = (concept: PlannerConcept, kind: "review"|"first-recall") => {
            const subject = concept.subjectId===undefined ? "Unassigned notes" : subjectsById.get(concept.subjectId)??"Unassigned subject";
            const last = sessions[sessions.length-1];
            if (last?.kind===kind && last.subjectId===concept.subjectId && last.minutes+REVIEW_MINUTES<=settings.sessionMinutes) {
                last.conceptIds.push(concept.id); last.minutes += REVIEW_MINUTES;
            } else {
                sessions.push({id:`${date}:recall:${sessions.length}`, kind,date,subjectId:concept.subjectId,title:subject,
                    minutes:REVIEW_MINUTES, conceptIds:[concept.id],
                    reason:kind==="first-recall"?"First retrieval from your active notes.":"Scheduled retrieval; earlier dates, delayed misses and repeated recent difficulties first."});
            }
            free-=REVIEW_MINUTES; scheduledIds.add(concept.id);
        };
        const allocateReviews = (queue: PlannerConcept[], kind: "review"|"first-recall", allowance: number) => {
            let budget = Math.min(free, allowance);
            for (const concept of queue) {
                if (budget < REVIEW_MINUTES || free < REVIEW_MINUTES) break;
                if (scheduledIds.has(concept.id) || (kind==="review" && dueDate(concept)>date)) continue;
                addReview(concept,kind); budget-=REVIEW_MINUTES;
            }
        };
        const active = state.goals.filter(goal=>goal.examDate>date && subjectsById.has(goal.subjectId) &&
            (remaining.get(goal.id)??0)>0 && !deferred.has(`${date}:${goal.id}`));
        // Reserve a share for exam preparation, while due reviews take precedence over first recalls.
        const reviewBudget = active.length ? Math.min(free, Math.max(free>=10?REVIEW_MINUTES:0, Math.floor(free*0.4/REVIEW_MINUTES)*REVIEW_MINUTES)) : free;
        allocateReviews(reviewQueue,"review",reviewBudget);
        const goalBudget = free;
        const ranked = active.map(goal=>{
            const need = remaining.get(goal.id)??0;
            const future = goalCapacity(goal,addDays(date,1));
            const total = goalBudget+future;
            const pressure = total>0 ? need/total : Infinity;
            const urgent = Math.max(0, need-future);
            const paced = total>0 ? Math.ceil(need*goalBudget/total*goalNeed(goal)/5)*5 : 0;
            const target = Math.min(need, Math.max(urgent, goalBudget>0?Math.min(15,need):0,paced));
            return {goal, pressure, urgent, target, allocated:0};
        }).sort((a,b)=>a.goal.examDate.localeCompare(b.goal.examDate)||b.pressure-a.pressure||goalNeed(b.goal)-goalNeed(a.goal)||a.goal.id.localeCompare(b.goal.id));
        function give(entry: typeof ranked[number], amount: number) {
            const minutes = Math.min(free,settings.sessionMinutes,amount,remaining.get(entry.goal.id)??0);
            if (minutes<=0) return false;
            const goal = entry.goal;
            const daysLeft = daysBetween(date,goal.examDate);
            const practice = observed(goal);
            const exam=examBySubject.get(goal.subjectId);
            const examReason=exam?(exam.answered?` · exam MCQs ${exam.correct}/${exam.answered}`:"")+(exam.retryCount?` · ${exam.retryCount} to revisit`:"")+(exam.topicTitle?` · ${exam.topicReason==="retry"?"Retry":"Assess"} ${exam.topicTitle}`:""):"";
            sessions.push({id:`${date}:study:${goal.id}:${sessions.length}`,kind:"study",date,subjectId:goal.subjectId,title:goal.title,minutes,goalId:goal.id,conceptIds:[],recommendedTopicId:exam?.topicId??undefined,recommendedTopicTitle:exam?.topicTitle??undefined,
                reason:`${daysLeft===1?"Exam tomorrow":`Exam in ${daysLeft} days`} · difficulty ${goal.difficulty}/5${practice===null?"":` · recent self-ratings ${practice}%`}${examReason}`});
            free-=minutes; entry.allocated+=minutes; remaining.set(goal.id,(remaining.get(goal.id)??0)-minutes);
            return true;
        }
        for (const entry of ranked) while (free>0 && entry.allocated<entry.urgent && give(entry,entry.urgent-entry.allocated)) { /* urgency first */ }
        // Round-robin at session granularity across the remaining daily targets.
        while (free>0) {
            let progressed=false;
            for (const entry of ranked) if (entry.allocated<entry.target && give(entry,entry.target-entry.allocated)) progressed=true;
            if (!progressed) break;
        }
        allocateReviews(reviewQueue,"review",free);
        allocateReviews(newQueue,"first-recall",Math.min(free,settings.maxNewConcepts*REVIEW_MINUTES));
        const planned = sum(sessions.map(s=>s.minutes));
        days.push({date,capacity:cap,logged,reviewedEstimate,sessions,planned,unallocated:free,excessRecorded:Math.max(0, logged+reviewedEstimate-cap)});
    }

    const todayRecorded = (loggedByDate.get(today)??0)+finiteMinutes(reviewedEstimateByDate[today]??0);
    const goals = state.goals.map(goal=>{
        const logged = loggedByGoal.get(goal.id)??0;
        const initial = startRemaining.get(goal.id)??0;
        const future = remaining.get(goal.id)??0;
        const cumulative = sum(state.goals.filter(other=>other.examDate>today && other.examDate<=goal.examDate && subjectsById.has(other.subjectId)).map(other=>startRemaining.get(other.id)??0));
        const reviewReserved = sum(days.filter(day=>day.date<goal.examDate).flatMap(day=>day.sessions.filter(s=>s.kind!=="study").map(s=>s.minutes)));
        const sharedAvailable = Math.max(0,rawCapacity(today,goal.examDate)-todayRecorded-reviewReserved);
        const individualAvailable = Math.max(0,goalCapacity(goal,today)-(deferred.has(`${today}:${goal.id}`)?0:todayRecorded));
        return {goal,logged,remaining:initial,planned:initial-future,outsidePreview:future,deadlineReached:goal.examDate<=today,
            capacityShortfall:initial===0?0:goal.examDate<=today?initial:Math.max(0,initial-individualAvailable,cumulative-sharedAvailable,goal.examDate<=addDays(today,settings.horizon)?future:0),practiceScore:observed(goal)};
    });
    const priorTargets=state.targets.filter(target=>target.date<today && target.date>=addDays(today,-7));
    const missedTargetMinutes=sum(priorTargets.flatMap(target=>target.goals.map(goal=>Math.max(0,goal.minutes-sum(actualLogs.filter(log=>log.date===target.date && log.goalId===goal.goalId).map(log=>log.minutes))))));
    const last=days[days.length-1]?.date??today;
    return {days,goals,reviewDueToday:reviewQueue.filter(c=>c.dueAt!<=now).length,newConcepts:newQueue.length,
        unplannedReviews:reviewQueue.filter(c=>dueDate(c)<=last&&!scheduledIds.has(c.id)).length,
        unplannedNew:newQueue.filter(c=>!scheduledIds.has(c.id)).length,missedTargetMinutes,
        timetableUnavailable:settings.useTimetable&&timetable===null};
}

/** A target is an explicit intention; unfinished time is unlogged, not proof of missed learning. */
export function targetForDay(day: PlannedDay, logs: StudyLog[]): DayTarget {
    const amounts = new Map<string,number>();
    for (const session of day.sessions) if (session.goalId) amounts.set(session.goalId,(amounts.get(session.goalId)??0)+session.minutes);
    for (const log of logs.filter(l=>l.date===day.date)) amounts.set(log.goalId,(amounts.get(log.goalId)??0)+log.minutes);
    return { date:day.date, goals:[...amounts].map(([goalId,minutes])=>({goalId,minutes})) };
}
