const KEY="studyvault:password-recovery-user";
export function verifiedRecoveryAccount():string|null{
    try{return sessionStorage.getItem(KEY);}catch{return null;}
}
export function recoveryRequested():boolean{
    return new URLSearchParams(location.search).get("recovery")==="1"||
        new URLSearchParams(location.hash.slice(1)).get("type")==="recovery"||Boolean(verifiedRecoveryAccount());
}
export function markVerifiedRecovery(userId:string):void{
    try{sessionStorage.setItem(KEY,userId);}catch{/* Current page keeps the verified ID in memory. */}
}
export function clearRecovery():void{
    try{sessionStorage.removeItem(KEY);}catch{/* The sign-out still invalidates the session. */}
    // Do not retain a recovery token or continue through a forced reset route.
    const url=new URL(location.href);url.searchParams.delete("recovery");url.hash="";
    history.replaceState(null,"",url.pathname+url.search);
}
