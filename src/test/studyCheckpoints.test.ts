import { beforeEach,describe,expect,it,vi } from "vitest";
import { bindWorkspaceAccount,workspaceStorage } from "../services/workspaceScope";
import { CHECKPOINT_KEYS,makeCheckpoint } from "../services/studyCheckpointCore";
import { emptyPlannerState } from "../services/adaptivePlanner";
import { emptyExamState } from "../services/examCore";
import { publishStudyCheckpoint,receiveStudyCheckpoint,reviewStudyCheckpoints } from "../services/studyCheckpoints";
import { listRecoveryCopies } from "../services/incomingCloudSync";
import type { WorkspaceRecord } from "../services/cloudSync";
const mocks=vi.hoisted(()=>({pull:vi.fn(),one:vi.fn(),push:vi.fn(),lease:vi.fn()}));
vi.mock("../services/cloudSync",()=>({pullWorkspaceCollection:mocks.pull,pullWorkspaceRecord:mocks.one,pushWorkspaceRecord:mocks.push,pushWorkspaceDeletion:vi.fn()}));
vi.mock("../services/workspaceLease",()=>({assertWorkspaceLease:mocks.lease}));
vi.mock("../lib/supabase",()=>({supabase:null}));
const planner=()=>emptyPlannerState();
const raw=(n:number)=>JSON.stringify({...planner(),settings:{...planner().settings,maxNewConcepts:n}});
const row=(n:number,revision=2):WorkspaceRecord=>({collection:"study_state",record_id:"planner",data:makeCheckpoint("planner",raw(n)),revision,updated_at:"2026-12-21T00:00:00Z",deleted_at:null,last_operation_id:"op"});
beforeEach(()=>{bindWorkspaceAccount("checkpoint-user");mocks.pull.mockReset().mockResolvedValue([]);mocks.one.mockReset().mockResolvedValue(null);mocks.push.mockReset().mockResolvedValue(undefined);mocks.lease.mockReset();});
describe("reviewed study-state checkpoints",()=>{
    it("publishes against the compared remote revision and rejects changed cloud versions",async()=>{
        workspaceStorage.setItem(CHECKPOINT_KEYS.planner,raw(8));mocks.pull.mockResolvedValue([row(3)]);mocks.one.mockResolvedValue(row(3));
        const preview=(await reviewStudyCheckpoints()).find(r=>r.domain==="planner")!;
        await publishStudyCheckpoint(preview);
        expect(mocks.push).toHaveBeenCalledWith("study_state","planner",makeCheckpoint("planner",raw(8)),expect.objectContaining({expectedRevision:2}));
        mocks.one.mockResolvedValue(row(4,3));
        await expect(publishStudyCheckpoint(preview)).rejects.toThrow("Another device changed");
        expect(mocks.push).toHaveBeenCalledTimes(1);
    });
    it("archives local data before replacing one scoped key and rejects stale local edits",async()=>{
        workspaceStorage.setItem(CHECKPOINT_KEYS.planner,raw(8));mocks.pull.mockResolvedValue([row(3)]);mocks.one.mockResolvedValue(row(3));
        const preview=(await reviewStudyCheckpoints()).find(r=>r.domain==="planner")!;
        workspaceStorage.setItem(CHECKPOINT_KEYS.planner,raw(9));
        await expect(receiveStudyCheckpoint(preview)).rejects.toThrow("Local study data changed");
        expect(await listRecoveryCopies()).toEqual([]);
        workspaceStorage.setItem(CHECKPOINT_KEYS.planner,raw(8));
        await receiveStudyCheckpoint(preview);
        expect(JSON.parse(workspaceStorage.getItem(CHECKPOINT_KEYS.planner)!)).toEqual(JSON.parse(raw(3)));
        expect((await listRecoveryCopies())[0]).toMatchObject({collection:"study_state",recordId:"planner",data:makeCheckpoint("planner",raw(8))});
    });
    it("keeps invalid local and remote records unavailable without modifying them",async()=>{
        const bad="{bad";workspaceStorage.setItem(CHECKPOINT_KEYS.exam,bad);
        mocks.pull.mockResolvedValue([{...row(3),data:{schema:1,domain:"planner",value:{invalid:true}}}]);
        const rows=await reviewStudyCheckpoints();
        expect(rows.find(r=>r.domain==="exam")?.issue).toBeTruthy();
        expect(rows.find(r=>r.domain==="planner")?.issue).toBeTruthy();
        expect(workspaceStorage.getItem(CHECKPOINT_KEYS.exam)).toBe(bad);
        expect(()=>makeCheckpoint("exam",JSON.stringify({...emptyExamState(),active:{}}))).toThrow();
        expect(()=>makeCheckpoint("focus_history",JSON.stringify([{id:"x",actualSeconds:-1}]))).toThrow();
        expect(mocks.push).not.toHaveBeenCalled();
    });
});
