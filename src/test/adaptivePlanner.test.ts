import { describe, expect, it } from "vitest";
import { addDays, buildStudyPlan, emptyPlannerState, localDateKey, targetForDay, timetableCapacity, validDateKey, type PlannerConcept, type PlannerInputs, type PlannerState, type StudyGoal } from "../services/adaptivePlanner";

const today="2026-12-21";
const timestamp=(day:string,hour=12)=>new Date(`${day}T${String(hour).padStart(2,"0")}:00:00`).getTime();
const now=timestamp(today);
const subjects=[{id:1,name:"Physics"},{id:2,name:"Mathematics"}];
const goal=(patch:Partial<StudyGoal>={}):StudyGoal=>({id:"g1",title:"Physics final",subjectId:1,examDate:addDays(today,4),targetMinutes:100,difficulty:3,readiness:50,...patch});
const concept=(id:string,dueAt:number|null,score:number|null=null,subjectId=1):PlannerConcept=>({id,noteId:id,title:id,subjectId,dueAt,practiceScore:score});
const state=(minutes=60):PlannerState=>{const value=emptyPlannerState();value.settings.minutesByWeekday=Array(7).fill(minutes);return value;};
const run=(patch:Partial<PlannerInputs>={})=>buildStudyPlan({today,now,subjects,state:state(),concepts:[],timetable:null,reviewedEstimateByDate:{},...patch});

describe("adaptive workload planner",()=>{
    it("uses local civil dates across month and year boundaries",()=>{
        expect(addDays("2026-12-31",1)).toBe("2027-01-01");
        expect(addDays("2028-02-28",1)).toBe("2028-02-29");
        expect(validDateKey("2026-02-29")).toBe(false);
        expect(localDateKey(now)).toBe(today);
    });
    it("plans nothing without evidence or goals",()=>{
        const plan=run();
        expect(plan.days).toHaveLength(7);
        expect(plan.days.every(d=>d.planned===0&&d.unallocated===60)).toBe(true);
        expect(plan.goals).toEqual([]);
    });
    it("keeps every scheduled day within the available budget and blocks post-exam prep",()=>{
        const initial=state(60);initial.goals=[goal({targetMinutes:300,examDate:addDays(today,3)})];
        const plan=run({state:initial,concepts:Array.from({length:10},(_,i)=>concept("c"+i,now-1000))});
        for(const d of plan.days){
            expect(d.planned+d.unallocated+d.logged+d.reviewedEstimate).toBe(d.capacity);
            expect(d.sessions.every(s=>s.minutes>0&&s.minutes<=initial.settings.sessionMinutes)).toBe(true);
            if(d.date>=initial.goals[0].examDate)expect(d.sessions.some(s=>s.kind==="study")).toBe(false);
        }
        expect(plan.goals[0].capacityShortfall).toBeGreaterThan(0);
        expect(plan.goals[0].planned).toBeLessThanOrEqual(180);
    });
    it("prioritizes scheduled overdue retrieval ahead of unreviewed material and ranks weak attempts",()=>{
        const initial=state(10);
        const plan=run({state:initial,concepts:[
            concept("new",null),concept("recent",now-1000,90),concept("weak",now-1000,15),
            concept("old",timestamp(addDays(today,-3)),99),
        ]});
        expect(plan.days[0].sessions.flatMap(s=>s.conceptIds)).toEqual(["old","weak"]);
        expect(plan.days[1].sessions.flatMap(s=>s.conceptIds)).toEqual(["recent","new"]);
    });
    it("does not schedule a future review on an earlier day or duplicate concepts across the preview",()=>{
        const plan=run({concepts:[concept("future",timestamp(addDays(today,2))),concept("new",null)]});
        expect(plan.days[0].sessions.flatMap(s=>s.conceptIds)).toEqual(["new"]);
        expect(plan.days[2].sessions.flatMap(s=>s.conceptIds)).toEqual(["future"]);
        expect(plan.days.flatMap(d=>d.sessions.flatMap(s=>s.conceptIds))).toEqual(["new","future"]);
    });
    it("caps first-recall workload per day",()=>{
        const initial=state(90);initial.settings.maxNewConcepts=2;
        const plan=run({state:initial,concepts:Array.from({length:15},(_,i)=>concept("n"+i,null))});
        expect(plan.days.every(d=>d.sessions.filter(s=>s.kind==="first-recall").flatMap(s=>s.conceptIds).length===2)).toBe(true);
        expect(plan.unplannedNew).toBe(1);
    });
    it("subtracts logged work and estimated reviewed concepts from today and never overbooks",()=>{
        const initial=state(60);initial.goals=[goal({targetMinutes:100,examDate:addDays(today,1)})];
        initial.logs=[{id:"l1",goalId:"g1",title:"Physics final",subjectId:1,date:today,minutes:30}];
        const plan=run({state:initial,reviewedEstimateByDate:{[today]:20}});
        expect(plan.days[0]).toMatchObject({capacity:60,logged:30,reviewedEstimate:20,planned:10,unallocated:0});
        expect(plan.goals[0]).toMatchObject({logged:30,remaining:70,planned:10,outsidePreview:60});
    });
    it("leaves no remaining planned work when actual records already exceed the allowance",()=>{
        const initial=state(30);initial.goals=[goal()];
        initial.logs=[{id:"l1",goalId:"g1",title:"Physics final",subjectId:1,date:today,minutes:45}];
        const plan=run({state:initial,reviewedEstimateByDate:{[today]:5}});
        expect(plan.days[0]).toMatchObject({planned:0,excessRecorded:20,unallocated:0});
    });
    it("reschedules a deferred goal and honors a date-specific unavailable day",()=>{
        const initial=state(60);initial.goals=[goal({targetMinutes:90,examDate:addDays(today,5)})];
        initial.deferred=[{date:today,goalId:"g1"}];initial.settings.dateOverrides[addDays(today,1)]=0;
        const plan=run({state:initial});
        expect(plan.days[0].sessions).toEqual([]);
        expect(plan.days[1]).toMatchObject({capacity:0,planned:0});
        expect(plan.days.slice(2,5).flatMap(d=>d.sessions).reduce((n,s)=>n+s.minutes,0)).toBe(90);
    });
    it("front-loads higher difficulty/low-readiness and observed practice gaps",()=>{
        const initial=state(120);
        initial.goals=[goal({id:"prepared",targetMinutes:240,examDate:addDays(today,8),difficulty:1,readiness:100,subjectId:1}),
            goal({id:"challenging",targetMinutes:240,examDate:addDays(today,8),difficulty:5,readiness:0,subjectId:2})];
        const plan=run({state:initial,concepts:[concept("strong",timestamp(addDays(today,30)),95,1),concept("weak",timestamp(addDays(today,30)),20,2)]});
        const minutes=(id:string)=>plan.days[0].sessions.filter(s=>s.goalId===id).reduce((n,s)=>n+s.minutes,0);
        expect(minutes("challenging")).toBeGreaterThan(minutes("prepared"));
        expect(plan.goals.find(g=>g.goal.id==="challenging")?.practiceScore).toBe(20);
    });
    it("warns about shared deadline capacity rather than double-counting daily allowances",()=>{
        const initial=state(60);initial.goals=[goal({targetMinutes:80,examDate:addDays(today,2)}),goal({id:"g2",subjectId:2,targetMinutes:80,examDate:addDays(today,2)})];
        const plan=run({state:initial});
        expect(plan.goals.every(g=>g.capacityShortfall>=40)).toBe(true);
        expect(plan.goals.reduce((sum,g)=>sum+g.planned,0)).toBeLessThanOrEqual(120);
    });
    it("counts explicitly saved but unlogged work, not assumed missed study",()=>{
        const initial=state(60);initial.goals=[goal()];
        const yesterday=addDays(today,-1);
        initial.targets=[{date:yesterday,goals:[{goalId:"g1",minutes:40}]}];
        initial.logs=[{id:"l",goalId:"g1",title:"Physics",subjectId:1,date:yesterday,minutes:15}];
        const plan=run({state:initial});
        expect(plan.missedTargetMinutes).toBe(25);
        expect(plan.goals[0].remaining).toBe(85);
        expect(targetForDay(plan.days[0],initial.logs).goals[0].minutes).toBe(plan.days[0].sessions.filter(s=>s.kind==="study").reduce((n,s)=>n+s.minutes,0));
    });
    it("counts the union of timetable study windows and excludes overlapping classes",()=>{
        const timetable=[
            {start:"09:00",end:"10:00",category:"study",days:"everyday" as const},
            {start:"09:30",end:"10:30",category:"study",days:"weekdays" as const},
            {start:"10:00",end:"10:15",category:"class",days:"weekdays" as const},
        ];
        expect(timetableCapacity(timetable,1)).toBe(75);
        expect(timetableCapacity(timetable,0)).toBe(60);
        const initial=state(120);initial.settings.useTimetable=true;
        expect(run({state:initial,timetable}).days[0].capacity).toBe(75);
        expect(run({state:initial,timetable:[]}).days[0].capacity).toBe(0);
        expect(run({state:initial,timetable:null}).timetableUnavailable).toBe(true);
    });
    it("does not allocate goals already complete, past deadline, or associated with a removed subject",()=>{
        const initial=state();initial.goals=[goal({id:"past",examDate:today}),goal({id:"removed",subjectId:999}),goal({id:"done",targetMinutes:5})];
        initial.logs=[{id:"l",goalId:"done",title:"Done",subjectId:1,date:today,minutes:5}];
        const plan=run({state:initial});
        expect(plan.days.every(d=>d.sessions.length===0)).toBe(true);
        expect(plan.goals.find(g=>g.goal.id==="past")?.deadlineReached).toBe(true);
        expect(plan.goals.find(g=>g.goal.id==="done")?.capacityShortfall).toBe(0);
    });
});

it("connects current exam evidence to real planned sessions without adding extra time",()=>{
    const initial=state(60);initial.goals=[goal({targetMinutes:300})];
    const plan=run({state:initial,examSignals:[{subjectId:1,answered:4,correct:1,retryCount:3,topicId:"t",topicTitle:"Force",topicReason:"retry"}]});
    const session=plan.days.flatMap(d=>d.sessions).find(s=>s.kind==="study");
    expect(session).toMatchObject({recommendedTopicId:"t",recommendedTopicTitle:"Force"});
    expect(session?.reason).toContain("exam MCQs 1/4");
    expect(session?.reason).toContain("Retry Force");
    expect(plan.days.every(d=>d.planned+d.logged+d.reviewedEstimate<=d.capacity)).toBe(true);
});
