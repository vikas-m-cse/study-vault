import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
const origin="https://studyvault.test";
const script=await readFile(resolve("dist/sw.js"),"utf8");
const handlers={},buckets=new Map(),requests=[];
const caches={
    async open(name){if(!buckets.has(name))buckets.set(name,new Map());const bucket=buckets.get(name);
        return {async put(key,response){bucket.set(key,response.clone());},async match(key){return bucket.get(key)?.clone();}};},
    async keys(){return [...buckets.keys()];},async delete(name){return buckets.delete(name);}
};
const ctx=vm.createContext({self:{location:{origin},clients:{async claim(){}},addEventListener:(name,handler)=>handlers[name]=handler},URL,Response,crypto:webcrypto,caches,
    fetch:async(url,opts)=>{requests.push([url,opts]);const path=new URL(url).pathname;return new Response(await readFile(resolve("dist","."+decodeURIComponent(path))));}});
vm.runInContext(script,ctx);
const names=vm.runInContext("({name:CACHE,shell:Object.keys(SHELL),optional:Object.keys(OPTIONAL)})",ctx);
function lifecycle(name){return new Promise((resolve,reject)=>handlers[name]({waitUntil:p=>Promise.resolve(p).then(resolve,reject)}));}
function request(path,{method="GET",mode="cors",headers=new Map(),base=origin}={}){let promised;handlers.fetch({request:{url:base+path,method,mode,headers},respondWith:p=>promised=p});return promised;}
await lifecycle("install");await caches.open("studyvault-static-v1-old");await caches.open("unrelated-cache");await lifecycle("activate");
assert.equal(buckets.has("studyvault-static-v1-old"),false);
assert.equal(buckets.has("unrelated-cache"),true);
assert.equal(buckets.get(names.name).size,names.shell.length);
assert.ok(!buckets.get(names.name).has(origin+names.optional[0]));
const count=requests.length;
assert.equal((await request("/?code=auth-code",{mode:"navigate"})).status,200);
assert.equal(requests.length,count);
assert.equal(request("/rest/v1/workspace_records"),undefined);
assert.equal(request("/auth/v1/token",{method:"POST"}),undefined);
assert.equal(request("/index.html?user=secret"),undefined);
assert.equal(request(names.shell[0],{base:"https://another-origin.test"}),undefined);
assert.equal(request(names.optional[0],{headers:new Map([["range","bytes=0-10"]])}),undefined);
const optional=names.optional.find(p=>p.endsWith("eng.traineddata.gz"));assert.ok(optional);
assert.equal((await request(optional)).status,200);
assert.ok(buckets.get(names.name).has(origin+optional));
assert.equal(requests.at(-1)[1].credentials,"omit");
// A missing/mismatched cache entry must not silently accept a different release's bytes.
buckets.get(names.name).delete(origin+names.shell[0]);
ctx.fetch=async()=>new Response("wrong bytes");
assert.equal((await request(names.shell[0])).status,503);
assert.equal(buckets.get(names.name).has(origin+names.shell[0]),false);
console.log("Verified offline worker: complete shell, exact version integrity, optional cache, API/auth bypass and old-release cleanup.");
