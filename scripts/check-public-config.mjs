import {loadEnv} from "vite";
export function validatePublicConfig(env,hostEnv={}){
    const url=env.VITE_SUPABASE_URL?.trim()||"",key=env.VITE_SUPABASE_ANON_KEY?.trim()||"";
    if(!url&&!key&&!hostEnv.VERCEL)return;
    if(!url||!key)throw new Error("Configure both the public Supabase URL and public key.");
    let parsed;try{parsed=new URL(url);}catch{throw new Error("Invalid public Supabase URL.");}
    if(parsed.protocol!=="https:"||parsed.username||parsed.password||parsed.pathname!=="/"||parsed.search||parsed.hash)throw new Error("Use an HTTPS Supabase project origin.");
    if(hostEnv.CI==="true"&&hostEnv.STUDYVAULT_SYNTHETIC_CI==="1"&&url==="https://studyvault-test.supabase.co"&&key==="synthetic-test-key"&&!hostEnv.VERCEL)return;
    if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return;
    try{if(key.split(".").length===3&&JSON.parse(Buffer.from(key.split(".")[1],"base64url").toString("utf8")).role==="anon")return;}catch{/* do not print credentials */}
    throw new Error("VITE_SUPABASE_ANON_KEY must be a publishable or legacy anon key. Never put secret/service-role keys in a browser build.");
}
validatePublicConfig(loadEnv("production",process.cwd(),"VITE_"),process.env);
console.log("Public build configuration validated.");
