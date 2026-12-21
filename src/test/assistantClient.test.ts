import { describe, expect, it, vi } from "vitest";
import { assistantRemoteEnabled, requestAssistant } from "../services/assistantClient";
vi.mock("../lib/supabase",()=>({supabase:null}));

describe("disabled assistant deployment",()=>{
    it("never makes a provider or gateway request when the feature is not configured",async()=>{
        expect(assistantRemoteEnabled).toBe(false);
        const fetchMock=vi.fn();vi.stubGlobal("fetch",fetchMock);
        try{
            await expect(requestAssistant({version:1,mode:"explain",question:"Force?",sources:[{id:"S1",text:"Force equals mass times acceleration."}],consent:true},new AbortController().signal)).rejects.toThrow("not been enabled");
            expect(fetchMock).not.toHaveBeenCalled();
        }finally{vi.unstubAllGlobals();}
    });
});
