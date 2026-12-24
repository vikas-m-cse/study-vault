import { useLayoutEffect, useRef, type RefObject } from "react";
type Layer={element:HTMLElement;previous:HTMLElement|null;dismiss:()=>void;canDismiss:()=>boolean;initial:string|undefined};
const layers:Layer[]=[];
const inerted=new Map<HTMLElement,boolean>();
let oldOverflow:string|null=null;
const selector="button:not([disabled]),a[href],input:not([disabled]):not([type=hidden]),textarea:not([disabled]),select:not([disabled]),[contenteditable=true],[tabindex]:not([tabindex='-1'])";
function candidates(element:HTMLElement):HTMLElement[]{
    return Array.from(element.querySelectorAll<HTMLElement>(selector)).filter(el=>el.tabIndex>=0&&!el.closest("[hidden],[aria-hidden=true],[inert]")&&getComputedStyle(el).display!=="none"&&getComputedStyle(el).visibility!=="hidden");
}
function restoreInert(){for(const [element,wasInert] of inerted)element.toggleAttribute("inert",wasInert);inerted.clear();}
function applyInert(){
    restoreInert();
    const top=layers.at(-1);
    if(!top){if(oldOverflow!==null){document.body.style.overflow=oldOverflow;oldOverflow=null;}return;}
    if(oldOverflow===null){oldOverflow=document.body.style.overflow;document.body.style.overflow="hidden";}
    for(let node:HTMLElement|null=top.element;node&&node!==document.body;node=node.parentElement){
        const parent:HTMLElement|null=node.parentElement;if(!parent)break;
        for(const sibling of Array.from(parent.children)){
            if(sibling===node||!(sibling instanceof HTMLElement)||["SCRIPT","STYLE","LINK"].includes(sibling.tagName))continue;
            if(!inerted.has(sibling))inerted.set(sibling,sibling.hasAttribute("inert"));
            sibling.setAttribute("inert","");
        }
    }
}
function focusFirst(layer:Layer){
    const preferred=layer.initial?layer.element.querySelector<HTMLElement>(layer.initial):null;
    (preferred??candidates(layer.element)[0]??layer.element).focus({preventScroll:true});
}
export function hasOpenModal(){return layers.length>0;}
function handleKey(event:KeyboardEvent){
    const top=layers.at(-1);if(!top)return;
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();if(top.canDismiss())top.dismiss();return;}
    if(event.key!=="Tab")return;
    const list=candidates(top.element),first=list[0],last=list.at(-1),active=document.activeElement;
    if(!first){event.preventDefault();top.element.focus();return;}
    if(event.shiftKey&&(active===first||!list.includes(active as HTMLElement))){event.preventDefault();last!.focus();}
    else if(!event.shiftKey&&(active===last||!list.includes(active as HTMLElement))){event.preventDefault();first.focus();}
}
function handleFocus(event:FocusEvent){const top=layers.at(-1);if(top&&event.target instanceof Node&&!top.element.contains(event.target))focusFirst(top);}
/** Modal stack: background is inert, Escape dismisses the top dialog, Tab stays within it, and focus returns to its opener. */
export function useModalFocus(ref:RefObject<HTMLElement|null>,onClose:()=>void,options:{enabled?:boolean;canDismiss?:boolean;initial?:string}={}){
    const {enabled=true,canDismiss=true,initial}=options;
    const latest=useRef({onClose,canDismiss});
    useLayoutEffect(()=>{latest.current={onClose,canDismiss};},[onClose,canDismiss]);
    useLayoutEffect(()=>{
        const element=ref.current;if(!enabled||!element)return;
        const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
        const layer:Layer={element,previous,initial,dismiss:()=>latest.current.onClose(),canDismiss:()=>latest.current.canDismiss};
        if(!layers.length){document.addEventListener("keydown",handleKey,true);document.addEventListener("focusin",handleFocus,true);}
        layers.push(layer);applyInert();focusFirst(layer);
        // Catch a newly mounted sibling portal (e.g. the floating timer).
        const observer=new MutationObserver(()=>{if(layers.at(-1)===layer)applyInert();});
        for(let node:HTMLElement|null=element;node&&node!==document.body;node=node.parentElement)if(node.parentElement)observer.observe(node.parentElement,{childList:true});
        return ()=>{
            observer.disconnect();
            const index=layers.indexOf(layer);if(index<0)return;const wasTop=index===layers.length-1;layers.splice(index,1);applyInert();
            if(!layers.length){document.removeEventListener("keydown",handleKey,true);document.removeEventListener("focusin",handleFocus,true);}
            if(wasTop){const top=layers.at(-1);if(previous?.isConnected&&!previous.closest("[inert]")&&(!top||top.element.contains(previous)))previous.focus({preventScroll:true});else if(top)focusFirst(top);}
        };
    },[enabled,initial,ref]);
}
