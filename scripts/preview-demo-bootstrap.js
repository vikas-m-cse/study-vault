/* Isolated preview only, never included in the production build. All synthetic API
 * requests are handled in memory/browser storage, never sent to Supabase. */
(() => {
  const target="https://studyvault-test.supabase.co", key="sb-studyvault-test-auth-token";
  const user={id:"6faa2c67-3729-4c3a-968f-a7b4df7c8d41",aud:"authenticated",role:"authenticated",email:"demo@studyvault.example",app_metadata:{},user_metadata:{},created_at:"2026-01-01T00:00:00.000Z"};
  const encode=value=>btoa(JSON.stringify(value)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
  const session=()=>{const exp=Math.floor(Date.now()/1000)+86400;return {access_token:encode({alg:"HS256",typ:"JWT"})+"."+encode({sub:user.id,aud:"authenticated",role:"authenticated",exp})+".demo",refresh_token:"local-demo-only",expires_at:exp,expires_in:86400,token_type:"bearer",user};};
  localStorage.setItem(key,JSON.stringify(session()));
  const cloudKey="studyvault-preview-only-rows", cloud=new Map(Object.entries(JSON.parse(localStorage.getItem(cloudKey)||"{}"))),files=new Map();
  const fetchReal=window.fetch.bind(window);
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
  const unavailable=()=>json({message:"This integration is disabled in the local demo."},403);
  window.fetch=async (input,init)=>{
    const request=new Request(input,init),url=new URL(request.url);
    if(url.origin!==target)return fetchReal(request);
    const path=url.pathname, method=request.method;
    if(path==="/auth/v1/user")return method==="GET"?json(user):unavailable();
    if(path==="/auth/v1/token")return json(session());
    if(path==="/auth/v1/logout")return json({});
    if(path.startsWith("/auth/")||path.startsWith("/functions/"))return unavailable();
    if(path==="/rest/v1/rpc/apply_workspace_mutation"){
      const p=await request.json(),id=p.p_collection+":"+p.p_record_id,prior=cloud.get(id);
      if(p.p_account_id!==user.id)return unavailable();
      if(prior?.last_operation_id===p.p_operation_id)return json({status:"applied",record:prior});
      if((prior?.revision??0)!==p.p_expected_revision)return json({status:"conflict",record:prior??null});
      const row={collection:p.p_collection,record_id:p.p_record_id,data:p.p_data,revision:p.p_expected_revision+1,last_operation_id:p.p_operation_id,updated_at:new Date().toISOString(),deleted_at:p.p_deleted?new Date().toISOString():null};
      cloud.set(id,row);try{localStorage.setItem(cloudKey,JSON.stringify(Object.fromEntries(cloud)));}catch{/* app's indexedDB remains authoritative */}
      return json({status:"applied",record:row});
    }
    if(path==="/rest/v1/workspace_records"&&method==="GET"){
      const collection=url.searchParams.get("collection")?.slice(3),record=url.searchParams.get("record_id");
      let rows=[...cloud.values()].filter(row=>(!collection||row.collection===collection)&&(!record||(record.startsWith("eq.")?row.record_id===record.slice(3):row.record_id>record.slice(3)))).sort((a,b)=>a.record_id.localeCompare(b.record_id));
      rows=rows.slice(0,Number(url.searchParams.get("limit")||200));
      return json(rows);
    }
    if(path.startsWith("/storage/v1/object/")){
      const filePath=path.replace("/storage/v1/object/authenticated/","/storage/v1/object/").slice("/storage/v1/object/".length);
      if(method==="POST"||method==="PUT"){files.set(filePath,await request.blob());return json({Key:filePath});}
      if(method==="GET")return files.has(filePath)?new Response(files.get(filePath)):json({message:"Demo copy is available only on this device."},404);
    }
    return unavailable();
  };
  document.title="StudyVault — local interactive preview";
})();