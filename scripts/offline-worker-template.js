/* Build-time manifest contains only public static files. Never cache an API, user file or auth response. */
const PREFIX="studyvault-static-v1-";
const CACHE=PREFIX+VERSION;
const absolute=path=>new URL(path,self.location.origin).href;
const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
async function verified(path,hash){
    const response=await fetch(absolute(path),{credentials:"omit",cache:"reload",redirect:"error"});
    if(!response.ok||response.type==="opaque")throw new Error("Static asset unavailable: "+path);
    const bytes=await response.clone().arrayBuffer();
    const actual=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
    if(actual!==hash)throw new Error("Static asset version mismatch: "+path);
    return response;
}
self.addEventListener("install",event=>{
    event.waitUntil((async()=>{
        const cache=await caches.open(CACHE);
        try{
            // Bound concurrent requests; installation succeeds only with a complete, verified shell.
            const entries=Object.entries(SHELL);
            for(let i=0;i<entries.length;i+=5)await Promise.all(entries.slice(i,i+5).map(async ([path,hash])=>cache.put(absolute(path),await verified(path,hash))));
        }catch(reason){await caches.delete(CACHE);throw reason;}
    })());
    // Deliberately do not skipWaiting: an open editor must not lose its active release.
});
self.addEventListener("activate",event=>{
    event.waitUntil((async()=>{
        for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);
        await self.clients.claim();
    })());
});
async function staticResponse(path,hash){
    const cache=await caches.open(CACHE);
    const existing=await cache.match(absolute(path));if(existing)return existing;
    const response=await verified(path,hash);
    // Optional assets can work even if storage quota prevents offline retention.
    try{await cache.put(absolute(path),response.clone());}catch{/* storage unavailable */}
    return response;
}
self.addEventListener("fetch",event=>{
    const req=event.request,url=new URL(req.url);
    if(req.method!=="GET"||url.origin!==self.location.origin||req.headers.has("range"))return;
    if(req.mode==="navigate"&&(url.pathname==="/"||url.pathname==="/index.html")){
        event.respondWith(staticResponse("/index.html",SHELL["/index.html"]).catch(()=>new Response("StudyVault is not yet available offline. Reconnect and open the app.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}})));return;
    }
    if(url.search||url.hash)return;
    const path=url.pathname;
    const hash=own(SHELL,path)?SHELL[path]:own(OPTIONAL,path)?OPTIONAL[path]:undefined;
    if(hash)event.respondWith(staticResponse(path,hash).catch(()=>new Response("Static asset unavailable",{status:503})));
});
self.addEventListener("message",event=>{
    if(event.data?.type!=="PREPARE_DOCUMENT_ASSETS"||!event.ports[0])return;
    const port=event.ports[0];
    event.waitUntil((async()=>{
        const entries=Object.entries(OPTIONAL);
        let done=0;
        try{
            for(const [path,hash] of entries){
                await staticResponse(path,hash);
                const cache=await caches.open(CACHE);
                if(!await cache.match(absolute(path)))throw new Error("Browser could not retain all document assets.");
                port.postMessage({type:"progress",done:++done,total:entries.length});
            }
            port.postMessage({type:"complete"});
        }catch{port.postMessage({type:"error",message:"Document assets could not be retained. Reconnect or free browser storage and try again."});}
    })());
});
