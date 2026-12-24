export type OfflineState="unsupported"|"preparing"|"ready"|"update-ready"|"error";
export type OfflineStatus={state:OfflineState;online:boolean};
let registration:ServiceWorkerRegistration|null=null;
let registrationPromise:Promise<ServiceWorkerRegistration|null>|null=null;
let failed=false;
const listeners=new Set<()=>void>();
const notify=()=>listeners.forEach(f=>f());
function supported(){return import.meta.env.PROD&&"serviceWorker" in navigator&&window.isSecureContext;}
export function offlineStatus():OfflineStatus{
    const online=navigator.onLine;
    if(!supported())return {online,state:"unsupported"};
    if(registration?.waiting)return {online,state:"update-ready"};
    if(navigator.serviceWorker.controller?.scriptURL===new URL(import.meta.env.BASE_URL+"sw.js",location.origin).href)return {online,state:"ready"};
    return {online,state:failed?"error":"preparing"};
}
export function subscribeOffline(listener:()=>void):()=>void{
    listeners.add(listener);
    window.addEventListener("online",listener);window.addEventListener("offline",listener);
    return ()=>{listeners.delete(listener);window.removeEventListener("online",listener);window.removeEventListener("offline",listener);};
}
/** Register only an actual production build. No access to account-scoped content. */
export function initializeOffline():Promise<ServiceWorkerRegistration|null>{
    if(!supported())return Promise.resolve(null);
    if(registrationPromise)return registrationPromise;
    navigator.serviceWorker.addEventListener("controllerchange",notify);
    registrationPromise=navigator.serviceWorker.register(import.meta.env.BASE_URL+"sw.js",{scope:import.meta.env.BASE_URL,updateViaCache:"none"}).then(result=>{
        registration=result;failed=false;
        const observe=()=>{const worker=result.installing;if(worker){worker.addEventListener("statechange",()=>{if(worker.state==="redundant"&&!result.active)failed=true;notify();});}notify();};
        result.addEventListener("updatefound",observe);observe();
        void result.update().catch(()=>undefined);
        return result;
    }).catch(()=>{failed=true;notify();return null;});
    return registrationPromise;
}
/** Cache exact static document assets through the verified installed worker. */
export function prepareDocumentAssets(onProgress:(done:number,total:number)=>void):Promise<void>{
    const worker=navigator.serviceWorker?.controller;
    if(!worker||offlineStatus().state==="unsupported"||offlineStatus().state==="error")return Promise.reject(new Error("Open the installed StudyVault release before preparing documents."));
    const channel=new MessageChannel();
    return new Promise((resolve,reject)=>{
        let timer:number;
        function finish(error?:Error){window.clearTimeout(timer);channel.port1.close();if(error)reject(error);else resolve();}
        function arm(){window.clearTimeout(timer);timer=window.setTimeout(()=>finish(new Error("Document preparation timed out. Try again when connected.")),60_000);}
        channel.port1.onmessage=({data})=>{
            if(data?.type==="progress"){onProgress(data.done,data.total);arm();}
            else if(data?.type==="complete")finish();
            else if(data?.type==="error")finish(new Error(String(data.message)));
        };
        arm();
        try{worker.postMessage({type:"PREPARE_DOCUMENT_ASSETS"},[channel.port2]);}catch(e){finish(e instanceof Error?e:new Error("Could not prepare documents."));}
    });
}
export async function requestPersistentStorage():Promise<boolean>{
    if(!navigator.storage?.persist)return false;
    if(await navigator.storage.persisted?.())return true;
    return navigator.storage.persist();
}
