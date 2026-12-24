import { createAssistantHandler } from "./handler.ts";
import { providerPayload, type AssistantRequest } from "../_shared/studyAssistantProtocol.ts";

const base=(Deno.env.get("SUPABASE_URL")??"").replace(/\/$/,"");
const anon=Deno.env.get("SUPABASE_ANON_KEY")??"";
const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
const key=Deno.env.get("OPENAI_API_KEY")??"";
const model=Deno.env.get("STUDY_AI_MODEL")??"";
const allowedOrigins=(Deno.env.get("STUDY_AI_ALLOWED_ORIGINS")??"").split(",").map(s=>s.trim()).filter(Boolean).filter(s=>{
    try{const u=new URL(s);return u.origin===s&&(u.protocol==="https:"||(u.protocol==="http:"&&["localhost","127.0.0.1"].includes(u.hostname)));}catch{return false;}
});
const betaUsers=(Deno.env.get("STUDY_AI_ALLOWED_USER_IDS")??"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean);
const enabled=Deno.env.get("STUDY_AI_ENABLED")==="true"&&Boolean(base&&anon&&service&&key&&model&&allowedOrigins.length);
const timeout=(ms:number)=>AbortSignal.timeout(ms);
async function authenticate(token:string):Promise<string|null>{
    const response=await fetch(base+"/auth/v1/user",{method:"GET",headers:{apikey:anon,Authorization:"Bearer "+token},signal:timeout(7000),redirect:"error"});
    if(response.status===401||response.status===403)return null;
    if(!response.ok)throw new Error("Authentication unavailable.");
    const user:unknown=await response.json();
    if(!user||typeof user!=="object"||!("id" in user)||typeof user.id!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(user.id)||("is_anonymous" in user&&user.is_anonymous===true))return null;
    if(betaUsers.length&&!betaUsers.includes(user.id.toLowerCase()))return null;
    return user.id;
}
async function reserve(userId:string):Promise<boolean>{
    const response=await fetch(base+"/rest/v1/rpc/reserve_study_assistant_request",{method:"POST",headers:{apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"},body:JSON.stringify({p_user_id:userId}),signal:timeout(7000),redirect:"error"});
    if(!response.ok)throw new Error("Quota admission unavailable.");
    const allowed:unknown=await response.json();
    if(typeof allowed!=="boolean")throw new Error("Invalid quota response.");
    return allowed;
}
async function generate(request:AssistantRequest):Promise<unknown>{
    const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(providerPayload(request,model)),signal:timeout(45000),redirect:"error"});
    if(!response.ok)throw new Error("Provider request unsuccessful.");
    return response.json();
}
Deno.serve(createAssistantHandler({enabled,allowedOrigins,authenticate,reserve,generate}));
