import { workspaceStorage } from "./workspaceScope";
import { openStudyVaultDB, STORE_PDF_INDEX } from "./database";
import { assertPdfIndex, isPdfAnnotation, hashPdfFile, isPdfResource } from "./documentCore";
import type { PdfAnnotation, PdfIndex } from "../types/document";
import type { Resource } from "../types/resource";

export const PDF_ANNOTATIONS_KEY="studyvault-pdf-annotations-v1";
export type AnnotationState={schema:1;revision:number;annotations:PdfAnnotation[]};
const empty=():AnnotationState=>({schema:1,revision:0,annotations:[]});
export function assertAnnotationState(value:unknown):asserts value is AnnotationState{
    if(!value||typeof value!=="object"||!("schema" in value)||value.schema!==1||!("revision" in value)||typeof value.revision!=="number"||!Number.isSafeInteger(value.revision)||value.revision<0||
        !("annotations" in value)||!Array.isArray(value.annotations)||!value.annotations.every(isPdfAnnotation)||new Set(value.annotations.map(a=>a.id)).size!==value.annotations.length)throw new Error("Saved PDF annotations are invalid. Export a backup before recovery.");
}
export function loadAnnotations():AnnotationState{
    const raw=workspaceStorage.getItem(PDF_ANNOTATIONS_KEY);if(raw===null)return empty();
    let value:unknown;try{value=JSON.parse(raw);}catch{throw new Error("Saved PDF annotations could not be read. Export a backup before recovery.");}
    assertAnnotationState(value);return value;
}
export function saveAnnotations(state:AnnotationState):AnnotationState{
    const previous=loadAnnotations();
    if(previous.revision!==state.revision)throw new Error("Annotations changed in another context. Refresh before saving.");
    const next={...state,revision:state.revision+1};assertAnnotationState(next);workspaceStorage.setItem(PDF_ANNOTATIONS_KEY,JSON.stringify(next));return next;
}
export function putAnnotation(state:AnnotationState,annotation:PdfAnnotation):AnnotationState{
    if(!isPdfAnnotation(annotation))throw new Error("Invalid PDF annotation.");
    const old=state.annotations.find(a=>a.id===annotation.id);
    if(old&&(old.resourceId!==annotation.resourceId||old.fileHash!==annotation.fileHash||old.page!==annotation.page))throw new Error("Annotations cannot be moved to a different source revision.");
    return {...state,annotations:[...state.annotations.filter(a=>a.id!==annotation.id),annotation]};
}
export function removeAnnotation(state:AnnotationState,id:string):AnnotationState{return {...state,annotations:state.annotations.filter(a=>a.id!==id)};}
export function annotationsFor(state:AnnotationState,id:string,hash:string,page?:number):PdfAnnotation[]{
    return state.annotations.filter(a=>a.resourceId===id&&a.fileHash===hash&&(page===undefined||a.page===page)).sort((a,b)=>a.page-b.page||a.createdAt-b.createdAt);
}
function request<T>(r:IDBRequest<T>):Promise<T>{return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??new Error("PDF index request failed."));});}
function completed(tx:IDBTransaction):Promise<void>{return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error??new Error("PDF index save failed."));tx.onabort=()=>reject(tx.error??new Error("PDF index transaction aborted."));});}
export async function readPdfIndex(resourceId:string):Promise<PdfIndex|null>{
    const db=await openStudyVaultDB(),tx=db.transaction(STORE_PDF_INDEX,"readonly"),done=completed(tx);
    const value:unknown=await request(tx.objectStore(STORE_PDF_INDEX).get(resourceId));await done;
    if(value===undefined)return null;assertPdfIndex(value);return value;
}
export async function writePdfIndex(index:PdfIndex):Promise<void>{
    assertPdfIndex(index);const db=await openStudyVaultDB(),tx=db.transaction(STORE_PDF_INDEX,"readwrite"),done=completed(tx);
    await request(tx.objectStore(STORE_PDF_INDEX).put(index));await done;
}
export async function clearPdfIndex(resourceId:string):Promise<void>{
    const db=await openStudyVaultDB(),tx=db.transaction(STORE_PDF_INDEX,"readwrite"),done=completed(tx);
    await request(tx.objectStore(STORE_PDF_INDEX).delete(resourceId));await done;
}
export async function readAllPdfIndexes():Promise<PdfIndex[]>{
    const db=await openStudyVaultDB(),tx=db.transaction(STORE_PDF_INDEX,"readonly"),done=completed(tx);
    const records:unknown[]=await request(tx.objectStore(STORE_PDF_INDEX).getAll());await done;
    const indexes:PdfIndex[]=[];
    for(const value of records){try{assertPdfIndex(value);indexes.push(value);}catch{/* Derived corrupt cache is not returned as searchable text. */}}
    return indexes;
}
/** Search only indexes with the exact currently available file bytes, not stale resource IDs. */
export async function verifyPdfIndexes(resources:Resource[],indexes:PdfIndex[]=[]):Promise<PdfIndex[]>{
    const candidates=indexes.length?indexes:await readAllPdfIndexes();
    const byId=new Map(resources.filter(isPdfResource).map(r=>[r.id,r]));
    const verified:PdfIndex[]=[];
    for(const index of candidates){
        const resource=byId.get(index.id);if(!resource?.file)continue;
        try{if(await hashPdfFile(resource.file)===index.fileHash)verified.push(index);}catch{/* Unavailable attachments cannot be verified. */}
    }
    return verified;
}
