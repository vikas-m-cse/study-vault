import { useSyncExternalStore } from "react";
const QUERY="(max-width: 900px)";
function snapshot(){return typeof window.matchMedia==="function"?window.matchMedia(QUERY).matches:window.innerWidth<=900;}
function subscribe(listener:()=>void){
    if(typeof window.matchMedia==="function"){const query=window.matchMedia(QUERY);query.addEventListener("change",listener);return ()=>query.removeEventListener("change",listener);}
    window.addEventListener("resize",listener);return ()=>window.removeEventListener("resize",listener);
}
export function useCompactLayout(){return useSyncExternalStore(subscribe,snapshot,()=>false);}
