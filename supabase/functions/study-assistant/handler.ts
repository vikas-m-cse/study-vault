import { MAX_REQUEST_BYTES, validateAssistantRequest, parseProviderResponse, type AssistantRequest } from "../_shared/studyAssistantProtocol.ts";

type Dependencies={enabled:boolean;allowedOrigins:string[];authenticate:(token:string)=>Promise<string|null>;reserve:(userId:string)=>Promise<boolean>;generate:(request:AssistantRequest)=>Promise<unknown>};
class RequestError extends Error{readonly status:number;constructor(status:number,message:string){super(message);this.status=status;}}
async function readJson(req:Request):Promise<unknown>{
    if(!req.headers.get("content-type")?.toLowerCase().startsWith("application/json"))throw new RequestError(415,"Expected JSON.");
    const length=req.headers.get("content-length");if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_REQUEST_BYTES))throw new RequestError(413,"Request too large.");
    if(!req.body)throw new RequestError(400,"Request body required.");
    const reader=req.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let size=0,body="";
    try{
        while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_REQUEST_BYTES){await reader.cancel().catch(()=>undefined);throw new RequestError(413,"Request too large.");}body+=decoder.decode(value,{stream:true});}
        body+=decoder.decode();return JSON.parse(body);
    }catch(e){if(e instanceof RequestError)throw e;throw new RequestError(400,"Invalid JSON request.");}
    finally{reader.releaseLock();}
}
export function createAssistantHandler(deps:Dependencies){
    return async(req:Request):Promise<Response>=>{
        const origin=req.headers.get("origin");
        const headers:Record<string,string>={"Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"};
        const send=(status:number,value:unknown)=>new Response(JSON.stringify(value),{status,headers:{...headers,"Content-Type":"application/json; charset=utf-8"}});
        if(origin&&!deps.allowedOrigins.includes(origin))return send(403,{error:"Origin not allowed."});
        if(origin){headers["Access-Control-Allow-Origin"]=origin;headers["Access-Control-Allow-Headers"]="authorization, apikey, content-type, x-client-info";headers["Access-Control-Allow-Methods"]="POST, OPTIONS";}
        if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
        if(req.method!=="POST")return send(405,{error:"Only POST requests are supported."});
        if(!deps.enabled)return send(503,{error:"AI is not enabled for this deployment. Local evidence search remains available."});
        const bearer=req.headers.get("authorization")?.match(/^Bearer ([^\s]{10,8192})$/i);
        if(!bearer)return send(401,{error:"A signed-in account is required."});
        let userId:string|null;
        try{userId=await deps.authenticate(bearer[1]);}catch{return send(503,{error:"Account verification unavailable."});}
        if(!userId)return send(401,{error:"Your session is no longer valid."});
        let request:AssistantRequest;
        try{request=validateAssistantRequest(await readJson(req));}catch(e){return send(e instanceof RequestError?e.status:400,{error:e instanceof Error?e.message:"Invalid request."});}
        // Durable admission is mandatory, and charged before any potentially billable provider request.
        try{if(!await deps.reserve(userId))return send(429,{error:"The daily study assistant limit has been reached. Use local evidence search or try again after UTC midnight."});}
        catch{return send(503,{error:"Usage limits are unavailable. No AI request was sent."});}
        try{
            const raw=await deps.generate(request);
            const answer=parseProviderResponse(raw,request.sources);
            return send(200,{answer});
        }catch{
            // Never leak provider bodies, prompts, source text, credentials or account identifiers in diagnostics.
            return send(502,{error:"The assistant could not return a complete, source-checked answer. Try a narrower question or use the local excerpts."});
        }
    };
}
