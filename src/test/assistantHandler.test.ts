// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createAssistantHandler } from "../../supabase/functions/study-assistant/handler.ts";
import type { AssistantRequest } from "../../supabase/functions/_shared/studyAssistantProtocol.ts";

const origin="https://study.example";
const request:AssistantRequest={version:1,mode:"explain",question:"Explain force.",sources:[{id:"S1",text:"Force equals mass times acceleration."}],consent:true};
const valid={status:"answered",message:"",blocks:[{title:"Force",body:"The force depends on mass and acceleration.",citations:[{id:"S1",quote:"Force equals mass times acceleration."}]}]};
const provider=(answer:unknown)=>({status:"completed",output:[{type:"message",status:"completed",content:[{type:"output_text",text:JSON.stringify(answer)}]}]});
function harness(overrides:Partial<Parameters<typeof createAssistantHandler>[0]>={}){
    const deps={enabled:true,allowedOrigins:[origin],authenticate:vi.fn(async()=>"a-user"),reserve:vi.fn(async()=>true),generate:vi.fn(async()=>provider(valid)),...overrides};
    return {handler:createAssistantHandler(deps),deps};
}
function call(body:unknown=request,headers:Record<string,string>={},method="POST"){return new Request(origin+"/functions/v1/study-assistant",{method,headers:{"Content-Type":"application/json",Authorization:"Bearer token-123456",Origin:origin,...headers},...(method==="POST"?{body:JSON.stringify(body)}:{})});}
describe("assistant gateway security boundary",()=>{
    it("allows authenticated, consented requests only after a durable reservation",async()=>{
        const order:string[]=[];const h=harness({authenticate:vi.fn(async()=>{order.push("auth");return "user";}),reserve:vi.fn(async()=>{order.push("quota");return true;}),generate:vi.fn(async()=>{order.push("provider");return provider(valid);})});
        const response=await h.handler(call());expect(response.status).toBe(200);expect(await response.json()).toEqual({answer:valid});
        expect(order).toEqual(["auth","quota","provider"]);expect(response.headers.get("access-control-allow-origin")).toBe(origin);expect(response.headers.get("cache-control")).toBe("no-store");
    });
    it("fails closed if disabled, missing auth, invalid auth, or unapproved origin",async()=>{
        const disabled=harness({enabled:false});expect((await disabled.handler(call())).status).toBe(503);expect(disabled.deps.generate).not.toHaveBeenCalled();
        const unauth=harness({authenticate:vi.fn(async()=>null)});expect((await unauth.handler(call())).status).toBe(401);
        const h=harness();expect((await h.handler(call(request,{Authorization:""}))).status).toBe(401);
        expect((await h.handler(call(request,{Origin:"https://evil.example"}))).status).toBe(403);
        expect(h.deps.authenticate).not.toHaveBeenCalled();expect(h.deps.generate).not.toHaveBeenCalled();expect(unauth.deps.reserve).not.toHaveBeenCalled();
    });
    it("correctly handles preflight and rejects non-JSON, oversized or unconsented payloads",async()=>{
        const h=harness();expect((await h.handler(call(request,{},"OPTIONS"))).status).toBe(204);
        expect((await h.handler(call(request,{},"GET"))).status).toBe(405);
        expect((await h.handler(call({...request,consent:false}))).status).toBe(400);
        expect((await h.handler(call(request,{"Content-Type":"text/plain"}))).status).toBe(415);
        expect((await h.handler(call({question:"x".repeat(66_000)}))).status).toBe(413);
        expect(h.deps.reserve).not.toHaveBeenCalled();expect(h.deps.generate).not.toHaveBeenCalled();
    });
    it("never contacts provider if quotas are exhausted or unavailable",async()=>{
        const cap=harness({reserve:vi.fn(async()=>false)});expect((await cap.handler(call())).status).toBe(429);expect(cap.deps.generate).not.toHaveBeenCalled();
        const down=harness({reserve:vi.fn(async()=>{throw new Error("DB unreachable");})});expect((await down.handler(call())).status).toBe(503);expect(down.deps.generate).not.toHaveBeenCalled();
    });
    it("rejects malformed generated outputs without leaking provider details",async()=>{
        const fabricated=harness({generate:vi.fn(async()=>provider({...valid,blocks:[{...valid.blocks[0],citations:[{id:"S9",quote:"secret text"}]}]}))});
        const r=await fabricated.handler(call());expect(r.status).toBe(502);expect(await r.text()).not.toContain("secret text");
        const failing=harness({generate:vi.fn(async()=>{throw new Error("secret provider data");})});
        const e=await failing.handler(call());expect(e.status).toBe(502);expect(await e.text()).not.toContain("secret provider data");
    });
});
