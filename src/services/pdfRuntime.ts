import { AnnotationMode, getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy, type PDFDocumentLoadingTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "pdfjs-dist/web/pdf_viewer.css";
import { extractPageText, makeTextAnchor, MAX_INDEX_PAGES, MAX_INDEX_TEXT, MAX_PDF_BYTES, MAX_RECTS, type ExtractedPage } from "./documentCore";
import type { PdfIndex, PdfRect, PdfTextAnchor } from "../types/document";

GlobalWorkerOptions.workerSrc=workerUrl;
export type PdfDocument=PDFDocumentProxy;
export function beginPdfLoad(bytes:ArrayBuffer,password:string):PDFDocumentLoadingTask{
    if(bytes.byteLength>MAX_PDF_BYTES)throw new Error("This PDF exceeds the 100 MB reader limit.");
    const assetBase=new URL(import.meta.env.BASE_URL+"pdf-assets/",window.location.origin).href;
    return getDocument({data:new Uint8Array(bytes),password:password||undefined,cMapUrl:assetBase+"cmaps/",cMapPacked:true,standardFontDataUrl:assetBase+"standard_fonts/",wasmUrl:assetBase+"wasm/",iccUrl:assetBase+"iccs/",enableXfa:false,enableHWA:false,maxImageSize:30_000_000,canvasMaxAreaInBytes:64*1024*1024});
}
export async function indexDocument(doc:PdfDocument,id:string,fileHash:string,signal:AbortSignal,onProgress:(done:number,total:number)=>void):Promise<PdfIndex>{
    const pages:PdfIndex["pages"]=[],issues:string[]=[];
    const count=Math.min(doc.numPages,MAX_INDEX_PAGES);let used=0;
    for(let pageNumber=1;pageNumber<=count;pageNumber++){
        signal.throwIfAborted();
        if(used>=MAX_INDEX_TEXT){issues.push("Document text limit reached. Remaining pages were not indexed.");break;}
        try{
            const page=await doc.getPage(pageNumber);
            const content=await page.getTextContent();
            const result=extractPageText(content.items.filter(item=>"str" in item),Math.min(MAX_INDEX_TEXT-used,150_000));
            pages.push({page:pageNumber,text:result.text,truncated:result.truncated});used+=result.text.length;
            if(result.truncated)issues.push("Page "+pageNumber+" exceeded the extraction limit.");
        }catch(e){
            signal.throwIfAborted();
            if(e instanceof Error&&e.name==="AbortError")throw e;
            issues.push("Page "+pageNumber+" text could not be extracted.");
            pages.push({page:pageNumber,text:"",truncated:true});
        }
        onProgress(pageNumber,count);
        // Yield between pages so cancellation and UI remain responsive.
        await new Promise<void>(resolve=>setTimeout(resolve,0));
    }
    signal.throwIfAborted();
    const blank=pages.filter(p=>!p.text.trim()).length;
    if(blank)issues.push(blank+" pages have no selectable text. Use local OCR for scans.");
    if(doc.numPages>MAX_INDEX_PAGES)issues.push("Only the first "+MAX_INDEX_PAGES+" pages can be indexed.");
    return {schema:1,id,fileHash,pageCount:doc.numPages,pages,complete:pages.length===doc.numPages&&issues.length===0,indexedAt:Date.now(),issues};
}
export type RenderedPdfPage={page:number;zoom:number;model:ExtractedPage;frame:HTMLDivElement;textLayer:HTMLDivElement;divs:HTMLElement[];visualSelection:boolean};
type RenderHandle={promise:Promise<RenderedPdfPage>;cancel:()=>void};
/** Render one page at a time to a fresh, cancelable canvas. No PDF scripts or interactive actions are loaded. */
export function renderPdfPage(doc:PdfDocument,pageNumber:number,zoom:number,host:HTMLDivElement):RenderHandle{
    let canceled=false,renderTask:ReturnType<Awaited<ReturnType<PdfDocument["getPage"]>>["render"]>|null=null,layer:TextLayer|null=null;
    const promise=(async()=>{
        const page=await doc.getPage(pageNumber);
        if(canceled)throw new DOMException("Page render canceled","AbortError");
        const base=page.getViewport({scale:1});
        const width=Math.max(240,Math.min(900,(host.clientWidth||860)-24));
        const scale=Math.min(4,width/base.width*zoom,Math.sqrt(10_000_000/(base.width*base.height)));
        const viewport=page.getViewport({scale});
        const ratio=Math.max(1,Math.min(window.devicePixelRatio||1,2,Math.sqrt(12_000_000/(viewport.width*viewport.height))));
        if(!Number.isFinite(viewport.width)||!Number.isFinite(viewport.height)||viewport.width<=0||viewport.height<=0)throw new Error("PDF page has invalid dimensions.");
        const frame=document.createElement("div");frame.className="doc-sheet";
        frame.style.width=viewport.width+"px";frame.style.height=viewport.height+"px";
        frame.style.setProperty("--scale-factor",String(viewport.scale));frame.style.setProperty("--total-scale-factor",String(viewport.scale));frame.style.setProperty("--scale-round-x","1px");frame.style.setProperty("--scale-round-y","1px");
        const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.ceil(viewport.width*ratio));canvas.height=Math.max(1,Math.ceil(viewport.height*ratio));
        canvas.style.width=viewport.width+"px";canvas.style.height=viewport.height+"px";canvas.setAttribute("aria-label","PDF page "+pageNumber);
        const textLayer=document.createElement("div");textLayer.className="textLayer doc-text-layer";textLayer.style.width=viewport.width+"px";textLayer.style.height=viewport.height+"px";
        frame.append(canvas,textLayer);host.replaceChildren(frame);
        renderTask=page.render({canvas,viewport,transform:ratio===1?undefined:[ratio,0,0,ratio,0,0],annotationMode:AnnotationMode.DISABLE});
        const [content]=await Promise.all([page.getTextContent(),renderTask.promise]);const model=extractPageText(content.items.filter(item=>"str" in item));
        if(canceled)throw new DOMException("Page render canceled","AbortError");
        let divs:HTMLElement[],visualSelection:boolean;
        try{
            layer=new TextLayer({textContentSource:content,container:textLayer,viewport});await layer.render();
            if(canceled)throw new DOMException("Page render canceled","AbortError");
            divs=layer.textDivs;
            visualSelection=model.runs.every(run=>divs[run.index]?.textContent===run.value);
            textLayer.setAttribute("aria-label","Selectable text of PDF page "+pageNumber);
        }catch(e){
            if(canceled)throw e;
            // Canvas + transcript still work even for fonts/layouts the selectable layer cannot align.
            textLayer.replaceChildren();divs=[];visualSelection=false;
        }
        return {page:pageNumber,zoom,model,frame,textLayer,divs,visualSelection};
    })();
    return {promise,cancel:()=>{canceled=true;renderTask?.cancel();layer?.cancel();}};
}
function normalizeRects(frame:HTMLElement,rects:Iterable<DOMRect>):PdfRect[]{
    const bounds=frame.getBoundingClientRect();if(bounds.width<=0||bounds.height<=0)return [];
    const result:PdfRect[]=[];
    for(const r of rects){
        const left=Math.max(bounds.left,r.left),right=Math.min(bounds.right,r.right),top=Math.max(bounds.top,r.top),bottom=Math.min(bounds.bottom,r.bottom);
        if(right-left<.25||bottom-top<.25)continue;
        result.push({x:(left-bounds.left)/bounds.width,y:(top-bounds.top)/bounds.height,width:(right-left)/bounds.width,height:(bottom-top)/bounds.height});
        if(result.length>=MAX_RECTS)break;
    }
    return result;
}
function rangeOffset(rendered:RenderedPdfPage,node:Node,offset:number):number|null{
    const run=rendered.model.runs.find(r=>{const div=rendered.divs[r.index];return div&&(div===node||div.contains(node));});
    if(!run)return null;
    try{const range=document.createRange();range.selectNodeContents(rendered.divs[run.index]);range.setEnd(node,offset);return run.start+Math.min(run.value.length,range.toString().length);}catch{return null;}
}
export function selectionOnPdf(rendered:RenderedPdfPage):{anchor:PdfTextAnchor;rects:PdfRect[]}|null{
    if(!rendered.visualSelection)return null;
    const selected=window.getSelection();if(!selected||selected.isCollapsed||selected.rangeCount!==1)return null;
    const range=selected.getRangeAt(0);
    if(!rendered.textLayer.contains(range.startContainer)||!rendered.textLayer.contains(range.endContainer))return null;
    const start=rangeOffset(rendered,range.startContainer,range.startOffset),end=rangeOffset(rendered,range.endContainer,range.endOffset);
    if(start===null||end===null)return null;
    const anchor=makeTextAnchor(rendered.model.text,start,end);
    return {anchor,rects:normalizeRects(rendered.frame,Array.from(range.getClientRects()))};
}
export function rectsForTextAnchor(rendered:RenderedPdfPage,start:number,end:number):PdfRect[]{
    if(!rendered.visualSelection)return [];
    const rects:DOMRect[]=[];
    for(const run of rendered.model.runs){
        if(run.end<=start||run.start>=end||run.end===run.start)continue;
        const node=rendered.divs[run.index]?.firstChild;
        if(!node||node.nodeType!==Node.TEXT_NODE||node.textContent!==run.value)return [];
        try{const range=document.createRange();range.setStart(node,Math.max(0,start-run.start));range.setEnd(node,Math.min(run.value.length,end-run.start));rects.push(...Array.from(range.getClientRects()));}catch{return [];}
    }
    return normalizeRects(rendered.frame,rects);
}
