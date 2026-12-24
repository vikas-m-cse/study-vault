import { safeWebUrl } from "../services/resourceSafety";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import { ArrowLeft, ArrowRight, Bookmark, BookOpen, Download, FileText, Highlighter, Minus, Plus, Search, X } from "lucide-react";
import type { Resource } from "../types/resource";
import type { Subject } from "../Subjects";
import type { HighlightColor, PdfAnnotation, PdfFocus, PdfIndex, PdfRect, PdfSourceRef, PdfTextAnchor } from "../types/document";
import { hashPdfFile, makeSource, makeTextAnchor, newAnnotation, resolveAnchor, searchPdfIndex, sourceFromAnnotation, MAX_PDF_BYTES } from "../services/documentCore";
import { annotationsFor, clearPdfIndex, loadAnnotations, putAnnotation, readPdfIndex, removeAnnotation, saveAnnotations, writePdfIndex, type AnnotationState } from "../services/documentStorage";
import { beginPdfLoad, indexDocument, rectsForTextAnchor, renderPdfPage, selectionOnPdf, type PdfDocument, type RenderedPdfPage } from "../services/pdfRuntime";
import { downloadResourceAttachment } from "../services/attachmentSync";
import { pendingScanPages } from "../services/ocrCore";
import PassageStudyActions from "./PassageStudyActions";
import "../document.css";

type Props={resource:Resource;subjects:Subject[];focus:PdfFocus|null;onIndexChanged:()=>void;onOpenNote:(id:string)=>void;onOpenExam:()=>void;onBack:()=>void};
type Selection={anchor:PdfTextAnchor;rects:PdfRect[];page:number};
const colors:HighlightColor[]=["yellow","mint","blue","rose"];
function safeAnnotations(){try{return {state:loadAnnotations(),issue:""};}catch(e){return {state:{schema:1 as const,revision:0,annotations:[]},issue:e instanceof Error?e.message:"Annotations unavailable."};}}
function message(e:unknown,fallback:string){return e instanceof Error?e.message:fallback;}
function clamp(p:number,max:number){return Math.max(1,Math.min(max,Math.round(p)||1));}
function AnnotationCard({annotation,onOpen,onUpdate,onRemove,onUse}:{annotation:PdfAnnotation;onOpen:()=>void;onUpdate:(a:PdfAnnotation)=>boolean;onRemove:()=>void;onUse:(r:PdfSourceRef)=>void}){
    const [editing,setEditing]=useState(false),[comment,setComment]=useState(annotation.comment),[color,setColor]=useState(annotation.color);
    const source=sourceFromAnnotation(annotation);
    return <article className="doc-annotation-card"><div className="doc-row"><button type="button" className="doc-link" onClick={onOpen}>{annotation.kind==="bookmark"?<Bookmark size={14}/>:<Highlighter size={14}/>} Page {annotation.page}</button><span className={"doc-dot "+annotation.color}/></div>
        {annotation.anchor&&<blockquote>{annotation.anchor.exact}</blockquote>}{annotation.comment&&<p>{annotation.comment}</p>}
        {editing?<form className="doc-form" onSubmit={e=>{e.preventDefault();if(onUpdate({...annotation,comment:comment.trim(),color,updatedAt:Date.now()}))setEditing(false);}}><label>Annotation comment<textarea rows={3} maxLength={4000} value={comment} onChange={e=>setComment(e.target.value)}/></label><label>Color<select value={color} onChange={e=>setColor(e.target.value as HighlightColor)}>{colors.map(c=><option key={c}>{c}</option>)}</select></label><div className="doc-actions"><button className="doc-primary" type="submit">Save changes</button><button className="doc-button" type="button" onClick={()=>setEditing(false)}>Cancel</button></div></form>:<div className="doc-actions">{source&&<button className="doc-link" type="button" onClick={()=>onUse(source)}>Use passage</button>}<button className="doc-link" type="button" onClick={()=>setEditing(true)}>Edit</button><button className="doc-link" type="button" onClick={onRemove}>Remove</button></div>}
    </article>;
}
function Transcript({text,highlights,reference,container}:{text:string;highlights:PdfAnnotation[];reference:{start:number;end:number}|null;container:RefObject<HTMLDivElement|null>}){
    const ranges=highlights.flatMap(a=>{if(!a.anchor)return [];const result=resolveAnchor(text,a.anchor);return result?[{...result,color:a.color}]:[];});
    if(reference)ranges.push({...reference,color:"blue"});
    const boundaries=[...new Set([0,text.length,...ranges.flatMap(r=>[r.start,r.end])])].sort((a,b)=>a-b);
    return <div ref={container} className="doc-transcript" tabIndex={0} aria-label="Selectable extracted page text">{boundaries.slice(0,-1).map((start,i)=>{const end=boundaries[i+1],active=ranges.find(r=>r.start<=start&&r.end>=end);return active?<mark key={start} className={"doc-mark "+active.color}>{text.slice(start,end)}</mark>:<span key={start}>{text.slice(start,end)}</span>;})}</div>;
}
function transcriptSelection(host:HTMLDivElement,text:string):PdfTextAnchor|null{
    const selected=window.getSelection();if(!selected||selected.isCollapsed||selected.rangeCount!==1)return null;
    const range=selected.getRangeAt(0);if(!host.contains(range.startContainer)||!host.contains(range.endContainer))return null;
    const before=document.createRange();before.selectNodeContents(host);before.setEnd(range.startContainer,range.startOffset);
    const start=before.toString().length;before.setEnd(range.endContainer,range.endOffset);return makeTextAnchor(text,start,before.toString().length);
}

function ReaderWorkspace({doc,fileHash,resource,subjects,focus,onIndexChanged,onOpenNote,onOpenExam,onBack}:{doc:PdfDocument;fileHash:string}&Props){
    const [page,setPage]=useState(()=>clamp(focus?.page??focus?.source?.page??1,doc.numPages));
    const [pageValue,setPageValue]=useState(String(page));
    const [zoom,setZoom]=useState(1);
    const [rendered,setRendered]=useState<RenderedPdfPage|null>(null);
    const [renderIssue,setRenderIssue]=useState("");
    const canvasHost=useRef<HTMLDivElement>(null);
    const transcriptHost=useRef<HTMLDivElement>(null);
    const [showTranscript,setShowTranscript]=useState(false);
    const [selection,setSelection]=useState<Selection|null>(null);
    const [studySource,setStudySource]=useState<PdfSourceRef|null>(null);
    const [reference,setReference]=useState<PdfSourceRef|null>(focus?.source??null);
    const [color,setColor]=useState<HighlightColor>("yellow");
    const [comment,setComment]=useState("");
    const [issue,setIssue]=useState("");
    const [initial]=useState(safeAnnotations);
    const [annotations,setAnnotations]=useState(initial.state);
    const [index,setIndex]=useState<PdfIndex|null>(null);
    const [indexIssue,setIndexIssue]=useState("");
    const [indexProgress,setIndexProgress]=useState<{done:number;total:number;status?:string}|null>(null);
    const abortIndex=useRef<AbortController|null>(null);
    const [query,setQuery]=useState("");
    const [searched,setSearched]=useState("");
    const [side,setSide]=useState<"Annotations"|"Search"|"Passage">("Annotations");
    const current=rendered?.page===page&&rendered.zoom===zoom?rendered:null;
    const all=useMemo(()=>annotationsFor(annotations,resource.id,fileHash),[annotations,resource.id,fileHash]);
    const currentAnnotations=useMemo(()=>all.filter(a=>a.page===page),[all,page]);
    const stale=annotations.annotations.filter(a=>a.resourceId===resource.id&&a.fileHash!==fileHash).length;
    const resolvedReference=useMemo(()=>current&&reference?.page===page&&reference.fileHash===fileHash?resolveAnchor(current.model.text,reference.anchor):null,[current,reference,page,fileHash]);
    const selected=selection?.page===page?selection:null;
    const scannedPage=index?.pages.find(p=>p.page===page&&p.method==="ocr");
    const remainingScans=index?pendingScanPages(index).length:0;
    const hits=useMemo(()=>index?searchPdfIndex(index,resource.title,searched):[],[index,resource.title,searched]);
    useEffect(()=>{
        const host=canvasHost.current;if(!host)return;
        let live=true;const handle=renderPdfPage(doc,page,zoom,host);
        void handle.promise.then(value=>{if(live){setRendered(value);setRenderIssue("");}}).catch(e=>{if(live)setRenderIssue(message(e,"PDF page could not render."));});
        return ()=>{live=false;handle.cancel();};
    },[doc,page,zoom]);
    useEffect(()=>{
        let live=true;
        void readPdfIndex(resource.id).then(value=>{if(live)setIndex(value?.fileHash===fileHash&&value.pageCount===doc.numPages?value:null);}).catch(e=>{if(live)setIndexIssue(message(e,"Saved index could not be read. Rebuild it."));});
        return ()=>{live=false;abortIndex.current?.abort();};
    },[resource.id,fileHash,doc.numPages]);
    useEffect(()=>{
        if(!current)return;
        const layer=document.createElement("div");layer.className="doc-overlay";layer.setAttribute("aria-hidden","true");
        function paint(rects:PdfRect[],color:string){
            for(const rect of rects){const mark=document.createElement("span");mark.className="doc-pdf-mark "+color;mark.style.cssText="left:"+rect.x*100+"%;top:"+rect.y*100+"%;width:"+rect.width*100+"%;height:"+rect.height*100+"%";layer.append(mark);}
        }
        for(const a of currentAnnotations)if(a.anchor){const match=resolveAnchor(current.model.text,a.anchor);if(match)paint(a.rects.length?a.rects:rectsForTextAnchor(current,match.start,match.end),a.color);}
        if(resolvedReference)paint(rectsForTextAnchor(current,resolvedReference.start,resolvedReference.end),"reference");
        current.frame.append(layer);return ()=>layer.remove();
    },[current,currentAnnotations,resolvedReference]);
    function goTo(value:number,source:PdfSourceRef|null=null){
        const next=clamp(value,doc.numPages);setPage(next);setPageValue(String(next));setSelection(null);setComment("");setStudySource(null);setReference(source);setIssue("");setRenderIssue("");
    }
    function changeZoom(value:number){setZoom(Math.min(2.5,Math.max(.65,value)));setSelection(null);setRenderIssue("");}
    const persist=useCallback((transform:(state:AnnotationState)=>AnnotationState)=>{
        if(initial.issue){setIssue(initial.issue);return false;}
        try{const latest=loadAnnotations();if(latest.revision!==annotations.revision)throw new Error("Annotations changed. Reopen this document before saving.");const saved=saveAnnotations(transform(annotations));setAnnotations(saved);setIssue("");return true;}catch(e){setIssue(message(e,"Could not save annotations."));return false;}
    },[annotations,initial.issue]);
    function capture(){
        if(!current)return;
        try{
            const visual=selectionOnPdf(current);
            const fromTranscript=transcriptHost.current?transcriptSelection(transcriptHost.current,current.model.text):null;
            const anchor=visual?.anchor??fromTranscript;
            if(!anchor){setIssue("Select text on the rendered page or in its transcript, then choose Capture selection.");return;}
            const rects=visual?.rects??rectsForTextAnchor(current,anchor.start,anchor.end);
            const next={anchor,rects,page};setSelection(next);setStudySource(makeSource(resource.id,fileHash,resource.title,page,anchor));setSide("Passage");setIssue("");
        }catch(e){setIssue(message(e,"This selection could not be anchored. Try the transcript."));}
    }
    function saveHighlight(){
        if(!selected)return;
        try{const annotation=newAnnotation({resourceId:resource.id,fileHash,title:resource.title,page},selected.anchor,selected.rects,comment,color,crypto.randomUUID(),Date.now());
            if(persist(s=>putAnnotation(s,annotation))){setSelection(null);setComment("");setSide("Annotations");}
        }catch(e){setIssue(message(e,"Highlight could not be saved."));}
    }
    function bookmark(){
        if(all.some(a=>a.page===page&&a.kind==="bookmark")){setSide("Annotations");setIssue("Page already bookmarked.");return;}
        try{const annotation=newAnnotation({resourceId:resource.id,fileHash,title:resource.title,page},null,[],comment,color,crypto.randomUUID(),Date.now());
            if(persist(s=>putAnnotation(s,annotation))){setComment("");setSide("Annotations");}
        }catch(e){setIssue(message(e,"Bookmark could not be saved."));}
    }
    async function buildIndex(){
        if(abortIndex.current)return;
        if(index?.pages.some(p=>p.method==="ocr")&&!window.confirm("Rebuilding removes prior machine-read OCR text. Continue?"))return;
        const abort=new AbortController();abortIndex.current=abort;setIndexIssue("");setIndexProgress({done:0,total:Math.min(doc.numPages,1000)});
        try{
            const result=await indexDocument(doc,resource.id,fileHash,abort.signal,(done,total)=>{if(!abort.signal.aborted)setIndexProgress({done,total});});
            abort.signal.throwIfAborted();
            await writePdfIndex(result);
            if(!abort.signal.aborted){setIndex(result);onIndexChanged();}
        }catch(e){if(!abort.signal.aborted)setIndexIssue(message(e,"Index could not be built."));}
        finally{if(abortIndex.current===abort){abortIndex.current=null;setIndexProgress(null);}}
    }
    async function scanPages(){
        if(!index||abortIndex.current||!remainingScans)return;
        const base=index,abort=new AbortController();abortIndex.current=abort;setIndexIssue("");setIndexProgress({done:0,total:Math.min(remainingScans,25),status:"Preparing local OCR"});
        try{
            const {scanPdfPages}=await import("../services/ocrRuntime");
            const result=await scanPdfPages(doc,base,abort.signal,(done,total,status)=>{if(!abort.signal.aborted)setIndexProgress({done,total,status});});
            abort.signal.throwIfAborted();await writePdfIndex(result);
            if(!abort.signal.aborted){setIndex(result);onIndexChanged();}
        }catch(e){if(!abort.signal.aborted)setIndexIssue(message(e,"Local OCR could not finish. Previous index is unchanged."));}
        finally{if(abortIndex.current===abort){abortIndex.current=null;setIndexProgress(null);}}
    }
    async function resetIndex(){try{await clearPdfIndex(resource.id);setIndex(null);setSearched("");onIndexChanged();}catch(e){setIndexIssue(message(e,"Index could not be cleared."));}}
    function chooseHit(hit:typeof hits[number]){
        const extracted=index?.pages.find(p=>p.page===hit.page);
        if(!extracted)return;
        if(extracted.method==="ocr"){goTo(hit.page);setShowTranscript(true);return;}
        try{goTo(hit.page,makeSource(resource.id,fileHash,resource.title,hit.page,makeTextAnchor(extracted.text,hit.start,hit.end)));}catch{goTo(hit.page);}
    }
    return <section className="doc-reader">
        <div className="doc-reader-top"><div><button type="button" className="doc-link" onClick={onBack}><ArrowLeft size={14}/> Document library</button><h2>{resource.title}</h2><p className="doc-muted">{doc.numPages} pages · revision {fileHash.slice(0,12)} · local reader</p></div><button type="button" className="doc-button" onClick={bookmark} disabled={Boolean(initial.issue)}><Bookmark size={15}/> {all.some(a=>a.page===page&&a.kind==="bookmark")?"Bookmarked":"Bookmark page"}</button></div>
        {initial.issue&&<p role="alert" className="doc-alert">{initial.issue} Saved data remains unchanged.</p>}{issue&&<p role="alert" className="doc-alert">{issue}</p>}{stale>0&&<p className="doc-alert">{stale} annotation{stale===1?"":"s"} belong to an older PDF revision and are not applied to these bytes.</p>}
        <div className="doc-reader-toolbar"><div className="doc-actions"><button type="button" className="doc-icon" aria-label="Previous page" disabled={page<=1} onClick={()=>goTo(page-1)}><ArrowLeft size={17}/></button><form className="doc-page-form" onSubmit={(e:FormEvent)=>{e.preventDefault();goTo(Number(pageValue));}}><input type="number" aria-label="Page number" min={1} max={doc.numPages} value={pageValue} onChange={e=>setPageValue(e.target.value)} required/><span>/ {doc.numPages}</span><button className="doc-button" type="submit">Go</button></form><button type="button" className="doc-icon" aria-label="Next page" disabled={page>=doc.numPages} onClick={()=>goTo(page+1)}><ArrowRight size={17}/></button></div><div className="doc-actions"><button type="button" className="doc-icon" aria-label="Zoom out" disabled={zoom<=.65} onClick={()=>changeZoom(zoom-.2)}><Minus size={16}/></button><button type="button" className="doc-button" aria-label="Fit width" onClick={()=>changeZoom(1)}>{Math.round(zoom*100)}%</button><button type="button" className="doc-icon" aria-label="Zoom in" disabled={zoom>=2.5} onClick={()=>changeZoom(zoom+.2)}><Plus size={16}/></button><button type="button" className="doc-button" aria-pressed={showTranscript} onClick={()=>setShowTranscript(v=>!v)}><FileText size={15}/> Text</button></div></div>
        <div className="doc-reader-layout">
            <div className="doc-main-reader">
                {!current&&!renderIssue&&<p role="status" className="doc-muted">Rendering page {page}…</p>}{renderIssue&&<p role="alert" className="doc-alert">{renderIssue}</p>}
                <div className="doc-canvas-host" ref={canvasHost} onMouseUp={()=>{if(window.getSelection()?.toString().trim())capture();}}/>
                <div className="doc-selection-toolbar"><button type="button" className="doc-primary" disabled={!current||!current.model.text.trim()} onMouseDown={e=>e.preventDefault()} onClick={capture}><Highlighter size={15}/> Capture selection</button><span className="doc-muted">{current?.visualSelection?"Select the PDF text or use the transcript.":"Use the extracted transcript for selection."}</span></div>
                {current&&!current.model.text.trim()&&<p className="doc-alert">No extractable text on this page. You can still bookmark it; image-only pages need OCR (not included).</p>}
                {current?.model.truncated&&<p className="doc-alert">Some page text exceeds the extraction limit.</p>}
                {reference?.page===page&&current&&<div className="doc-reference"><strong>Referenced source · page {page}</strong><blockquote>{reference.anchor.exact}</blockquote>{!resolvedReference&&<p className="doc-alert">The saved quotation could not be uniquely located in this extraction.</p>}</div>}
                {scannedPage&&<div className="doc-transcript-wrap"><h3>Machine-read page preview</h3><p className="doc-muted">English OCR · engine score {scannedPage.ocrConfidence}% (not calibrated accuracy). Check against the scanned image. Not eligible for source-linked highlights or AI evidence.</p><div className="doc-transcript" tabIndex={0} aria-label="Machine-read page preview">{scannedPage.text||"No text recognized."}</div></div>}
                {current&&(showTranscript||!current.visualSelection)&&current.model.text.trim()&&<div className="doc-transcript-wrap" onMouseUp={()=>{if(window.getSelection()?.toString().trim())capture();}}><h3>Selectable page transcript</h3><Transcript text={current.model.text} highlights={currentAnnotations} reference={resolvedReference} container={transcriptHost}/></div>}
            </div>
            <aside className="doc-side"><nav className="doc-tabs" aria-label="Document tools">{(["Annotations","Search","Passage"] as const).map(t=><button type="button" key={t} aria-pressed={side===t} className={side===t?"active":""} onClick={()=>setSide(t)}>{t}</button>)}</nav>
                {side==="Annotations"&&<><div className="doc-row"><h3>Saved annotations</h3><span className="doc-muted">{all.length}</span></div>{all.length===0&&<p className="doc-empty">Select text to highlight it, or bookmark a page.</p>}{all.map(a=><AnnotationCard key={a.id} annotation={a} onOpen={()=>goTo(a.page,sourceFromAnnotation(a))} onUpdate={value=>persist(s=>putAnnotation(s,value))} onRemove={()=>{if(window.confirm("Remove this annotation? The PDF remains unchanged."))persist(s=>removeAnnotation(s,a.id));}} onUse={source=>{goTo(source.page,source);setStudySource(source);setSide("Passage");}}/>)}</>}
                {side==="Search"&&<><h3>Find in document</h3><p className="doc-muted">Extract searchable page text from this exact file. No external service receives it.</p>{index?<p className="doc-success">{index.pages.length}/{index.pageCount} pages indexed · {index.complete?"complete":"partial"}</p>:<p className="doc-muted">Not indexed yet.</p>}{indexProgress?<><progress value={indexProgress.done} max={indexProgress.total}/><p role="status" className="doc-muted">{indexProgress.status??"Indexing"} · {indexProgress.done}/{indexProgress.total}</p><button type="button" className="doc-button" onClick={()=>abortIndex.current?.abort()}>Cancel processing</button></>:<div className="doc-actions"><button className="doc-primary" type="button" onClick={()=>void buildIndex()}>{index?"Rebuild index":"Index all pages"}</button>{index&&<button className="doc-button" type="button" onClick={()=>void resetIndex()}>Clear index</button>}</div>}{index&&remainingScans>0&&!indexProgress&&<div className="doc-form"><p className="doc-muted">{remainingScans} pages without selectable text. Recognize up to 25 English pages per pass on this device. The model may need to download once.</p><button type="button" className="doc-primary" onClick={()=>void scanPages()}>OCR next {Math.min(remainingScans,25)} scan pages</button></div>}{indexIssue&&<p className="doc-alert" role="alert">{indexIssue}</p>}{index?.issues.map((i,n)=><p key={n} className="doc-muted">{i}</p>)}
                {index&&<><form className="doc-search-form" onSubmit={e=>{e.preventDefault();setSearched(query);}}><input aria-label="Search in PDF" value={query} maxLength={200} onChange={e=>setQuery(e.target.value)} placeholder="Exact phrase…"/><button type="submit" className="doc-button"><Search size={15}/> Find</button></form>{searched&&<p className="doc-muted">{hits.length} matching pages</p>}{hits.map(hit=><button type="button" className="doc-hit" key={hit.page} onClick={()=>chooseHit(hit)}><strong>Page {hit.page}{hit.method==="ocr"?" · OCR preview":""} · {hit.count} match{hit.count===1?"":"es"}</strong><span>{hit.excerpt}</span></button>)}</>}
                </>}
                {side==="Passage"&&<>{selected?<div className="doc-selected"><div className="doc-row"><h3>Selected passage</h3><button className="doc-icon" type="button" aria-label="Clear selection" onClick={()=>{setSelection(null);setStudySource(null);}}><X size={15}/></button></div><blockquote>{selected.anchor.exact}</blockquote><div className="doc-form"><label>Highlight color<select value={color} onChange={e=>setColor(e.target.value as HighlightColor)}>{colors.map(c=><option key={c}>{c}</option>)}</select></label><label>Comment (optional)<textarea rows={3} maxLength={4000} value={comment} onChange={e=>setComment(e.target.value)}/></label><button className="doc-primary" type="button" disabled={Boolean(initial.issue)} onClick={saveHighlight}><Highlighter size={15}/> Save highlight</button>{!selected.rects.length&&<p className="doc-muted">Highlight will appear in the transcript; visual geometry is unavailable.</p>}</div></div>:!studySource&&<p className="doc-empty">Capture a selection or choose Use passage on a saved highlight.</p>}
                {studySource&&<PassageStudyActions key={studySource.page+":"+studySource.anchor.start+":"+studySource.anchor.end} source={studySource} resource={resource} subjects={subjects} onOpenNote={onOpenNote} onOpenExam={onOpenExam}/>}</>}
            </aside>
        </div>
    </section>;
}

export default function PdfReader(props:Props){
    const {resource,focus}=props;
    const [downloaded,setDownloaded]=useState<File|null>(null);
    const [downloadBusy,setDownloadBusy]=useState(false);
    const [downloadIssue,setDownloadIssue]=useState("");
    const file=resource.file??downloaded;
    const [password,setPassword]=useState("");
    const [attempt,setAttempt]=useState({value:""});
    const [loaded,setLoaded]=useState<{doc:PdfDocument;fileHash:string;file:Blob}|null>(null);
    const [loadIssue,setLoadIssue]=useState<{text:string;password:boolean}|null>(null);
    const [allowCurrent,setAllowCurrent]=useState(false);
    useEffect(()=>{
        if(!file)return;
        let live=true,task:ReturnType<typeof beginPdfLoad>|null=null;
        async function open(){
            try{
                if(!file||file.size>MAX_PDF_BYTES)throw new Error("This PDF exceeds the 100 MB reader limit.");
                const fingerprint=await hashPdfFile(file),bytes=await file.arrayBuffer();
                if(!live)return;
                task=beginPdfLoad(bytes,attempt.value);
                const doc=await task.promise;
                if(live){setLoaded({doc,fileHash:fingerprint,file});setLoadIssue(null);setPassword("");}
            }catch(e){if(live)setLoadIssue({text:message(e,"This PDF could not be opened."),password:e instanceof Error&&e.name==="PasswordException"});}
        }
        void open();return ()=>{live=false;if(task)void task.destroy().catch(()=>undefined);};
    },[file,attempt]);
    async function download(){
        if(downloadBusy||!resource.cloudFilePath)return;
        setDownloadBusy(true);setDownloadIssue("");
        try{setDownloaded(await downloadResourceAttachment(resource.cloudFilePath,resource.id));}catch(e){setDownloadIssue(message(e,"Original PDF is unavailable."));}finally{setDownloadBusy(false);}
    }
    const active=loaded?.file===file?loaded:null;
    if(!file)return <section className="doc-panel doc-empty"><BookOpen size={28}/><h2>{resource.title}</h2><p>Original PDF bytes are required for secure local reading and versioned annotations.</p>{resource.cloudFilePath&&<button className="doc-primary" type="button" disabled={downloadBusy} onClick={()=>void download()}><Download size={15}/> {downloadBusy?"Downloading…":"Retrieve saved PDF"}</button>}{safeWebUrl(resource.url)&&<a className="doc-link" href={safeWebUrl(resource.url)??undefined} target="_blank" rel="noopener noreferrer">Open original link</a>}{downloadIssue&&<p role="alert" className="doc-alert">{downloadIssue}</p>}<button className="doc-button" type="button" onClick={props.onBack}>Back to documents</button></section>;
    if(loadIssue)return <section className="doc-panel"><h2>{resource.title}</h2><p role="alert" className="doc-alert">{loadIssue.password?"This PDF requires a password. Enter its document password; it will not be saved.":loadIssue.text}</p>{loadIssue.password&&<form className="doc-form" onSubmit={e=>{e.preventDefault();setLoadIssue(null);setLoaded(null);setAttempt({value:password});}}><label>PDF password<input type="password" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)} required/></label><button className="doc-primary" type="submit">Unlock PDF</button></form>}<button className="doc-button" type="button" onClick={props.onBack}>Back to documents</button></section>;
    if(!active)return <section className="doc-panel doc-empty"><p role="status">Opening PDF and verifying its file revision…</p><button className="doc-button" type="button" onClick={props.onBack}>Cancel</button></section>;
    if(focus?.source&&focus.source.fileHash!==active.fileHash&&!allowCurrent)return <section className="doc-panel"><h2>This source refers to another file revision</h2><p className="doc-alert">The saved source is from {focus.source.title}, page {focus.source.page}, revision {focus.source.fileHash.slice(0,12)}. The available PDF has changed. Its old quote and annotations will not be applied to this version.</p><blockquote>{focus.source.anchor.exact}</blockquote><div className="doc-actions"><button type="button" className="doc-primary" onClick={()=>setAllowCurrent(true)}>Open current version</button><button className="doc-button" type="button" onClick={props.onBack}>Back to documents</button></div></section>;
    return <ReaderWorkspace key={active.fileHash} {...props} doc={active.doc} fileHash={active.fileHash} focus={allowCurrent?null:focus}/>;
}
