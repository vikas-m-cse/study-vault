import { supabase } from "../lib/supabase";
import { assertWorkspaceAccount } from "./workspaceScope";
import { validateAssistantAnswer, validateAssistantRequest, type AssistantRequest, type AssistantAnswer } from "../../supabase/functions/_shared/studyAssistantProtocol.ts";

const url=import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/,"");
const apiKey=import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
export const assistantRemoteEnabled=import.meta.env.VITE_STUDY_ASSISTANT_ENABLED==="true"&&Boolean(supabase&&url&&apiKey);
export async function requestAssistant(request:AssistantRequest,signal:AbortSignal):Promise<AssistantAnswer>{
    validateAssistantRequest(request);
    if(!assistantRemoteEnabled||!supabase)throw new Error("External AI has not been enabled by the deployment. Your local excerpts are available.");
    const {data,error}=await supabase.auth.getSession();
    if(error||!data.session)throw new Error("Sign in again before requesting AI assistance.");
    assertWorkspaceAccount(data.session.user.id);
    signal.throwIfAborted();
    const response=await fetch(url+"/functions/v1/study-assistant",{method:"POST",headers:{apikey:apiKey!,Authorization:"Bearer "+data.session.access_token,"Content-Type":"application/json"},body:JSON.stringify(request),signal,redirect:"error"});
    if(!response.ok){
        if(response.status===429)throw new Error("The daily assistant usage limit was reached. Local evidence search is still available.");
        if(response.status===401)throw new Error("Your session expired. Sign in again.");
        if(response.status===503)throw new Error("External AI is unavailable or not configured. No local sources were changed.");
        throw new Error("The assistant could not produce a complete source-checked response. Try a narrower question.");
    }
    const result:unknown=await response.json();
    if(!result||typeof result!=="object"||!("answer" in result))throw new Error("The assistant returned an invalid response.");
    return validateAssistantAnswer(result.answer,request.sources);
}
