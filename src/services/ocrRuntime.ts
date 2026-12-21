import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { AnnotationMode } from "pdfjs-dist";
import type { PdfDocument } from "./pdfRuntime";
import { applyOcrReadings, ocrScale, MAX_OCR_PAGES, pendingScanPages, type OcrReading } from "./ocrCore";
import type { PdfIndex } from "../types/document";

const assetRoot=()=>new URL(import.meta.env.BASE_URL+"ocr-assets/v6.0.1/",window.location.origin).href;
function bounded<T>(task:Promise<T>,signal:AbortSignal,timeoutMs:number,cancel:()=>void):Promise<T>{
    return new Promise((resolve,reject)=>{
        let settled=false;
        const finish=(action:()=>void)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener("abort",aborted);action();};
        const aborted=()=>finish(()=>{cancel();reject(new DOMException("OCR canceled","AbortError"));});
        const timer=setTimeout(()=>finish(()=>{cancel();reject(new Error("OCR timed out. Try another page or reconnect to load the local model."));}),timeoutMs);
        signal.addEventListener("abort",aborted,{once:true});
        task.then(v=>finish(()=>resolve(v)),e=>finish(()=>reject(e)));
        if(signal.aborted)aborted();
    });
}
async function pageImage(doc:PdfDocument,n:number,signal:AbortSignal):Promise<HTMLCanvasElement>{
    signal.throwIfAborted();
    const page=await doc.getPage(n);
    signal.throwIfAborted();
    const base=page.getViewport({scale:1}),viewport=page.getViewport({scale:ocrScale(base.width,base.height)});
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.floor(viewport.width));canvas.height=Math.max(1,Math.floor(viewport.height));
    const rendering=page.render({canvas,viewport,annotationMode:AnnotationMode.DISABLE,background:"#ffffff"});
    try{await bounded(rendering.promise,signal,30_000,()=>rendering.cancel());return canvas;}
    catch(e){canvas.width=0;canvas.height=0;throw e;}
}
/** On-device worker and same-origin model. Sequential, bounded, cancelable; no cloud request contains page bytes. */
export async function scanPdfPages(doc:PdfDocument,index:PdfIndex,signal:AbortSignal,progress:(done:number,total:number,status:string)=>void):Promise<PdfIndex>{
    const pending=pendingScanPages(index).slice(0,MAX_OCR_PAGES);
    if(!pending.length)throw new Error("No unprocessed scan pages in this index.");
    if(doc.numPages!==index.pageCount)throw new Error("The PDF page count changed. Rebuild its index.");
    signal.throwIfAborted();
    let worker:Worker|undefined,abandoned=false,done=0;
    function stop(){abandoned=true;if(worker)void worker.terminate().catch(()=>undefined);}
    const assets=assetRoot();
    progress(0,pending.length,"Loading local English OCR model");
    const opening=createWorker("eng",OEM.LSTM_ONLY,{workerPath:assets+"worker.min.js",corePath:assets,langPath:assets.replace(/\/$/,""),workerBlobURL:false,cacheMethod:"none",logger:({status,progress:portion})=>{if(!signal.aborted&&!abandoned)progress(done,pending.length,status+" "+Math.round(portion*100)+"%");},errorHandler:()=>{/* bounded caller handles worker errors/timeouts */}}).then(w=>{
        if(abandoned||signal.aborted){void w.terminate().catch(()=>undefined);throw new DOMException("OCR canceled","AbortError");}
        worker=w;return w;
    });
    try{
        const engine=await bounded(opening,signal,60_000,stop);
        await bounded(engine.setParameters({tessedit_pageseg_mode:PSM.AUTO}),signal,15_000,stop);
        const readings:OcrReading[]=[];
        for(const page of pending){
            signal.throwIfAborted();
            progress(done,pending.length,"Reading page "+page);
            const image=await pageImage(doc,page,signal);
            try{
                const result=await bounded(engine.recognize(image),signal,90_000,stop);
                readings.push({page,text:result.data.text,confidence:Math.max(0,Math.min(100,result.data.confidence||0))});
            }finally{image.width=0;image.height=0;}
            done++;progress(done,pending.length,"Page "+page+" processed");
        }
        signal.throwIfAborted();return applyOcrReadings(index,readings,Date.now());
    }finally{stop();}
}
