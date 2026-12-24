/** Untrusted persisted URLs and attachment bytes must not become executable same-origin pages. */
export const MAX_ATTACHMENT_BYTES=100*1024*1024;
export function safeWebUrl(value:unknown):string|null{
    if(typeof value!=="string")return null;
    const text=value.trim();
    if(!/^https?:\/\//i.test(text)||Array.from(text).some(char=>{const n=char.charCodeAt(0);return n<=32||(n>=127&&n<=159)||char==="\\";})||text.length>8192)return null;
    try{const url=new URL(text);return (url.protocol==="http:"||url.protocol==="https:")&&url.hostname&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
export function openWebResource(value:unknown):void{
    const url=safeWebUrl(value);
    if(!url)throw new Error("This saved link is not a valid HTTP or HTTPS URL. Edit the resource before opening it.");
    window.open(url,"_blank","noopener,noreferrer");
}
export function safeDownloadName(name:string):string{
    const cleaned=Array.from(name.normalize("NFKC")).map(char=>{const n=char.charCodeAt(0);return n<32||(n>=127&&n<=159)||(n>=0x202a&&n<=0x202e)||(n>=0x2066&&n<=0x2069)||'<>:"/\\|?*'.includes(char)?"_":char;}).join("").replace(/^\.+/,"").replace(/[. ]+$/,"").trim();
    return cleaned.slice(-180)||"studyvault-attachment";
}
/** Download as opaque bytes. Never navigate to an arbitrary HTML/SVG/file blob. */
export function downloadAttachment(file:Blob,name:string):void{
    const blob=new Blob([file],{type:"application/octet-stream"});
    const url=URL.createObjectURL(blob),anchor=document.createElement("a");
    anchor.href=url;anchor.download=safeDownloadName(name);anchor.rel="noopener noreferrer";
    anchor.hidden=true;document.body.append(anchor);
    try{anchor.click();}finally{anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),60_000);}
}
export function validateNewAttachment(file:File,type:"PDF"|"Document"|"Image"){
    if(!file.size)throw new Error("The selected attachment is empty.");
    if(file.size>MAX_ATTACHMENT_BYTES)throw new Error("Attachments must be 100 MB or smaller. Your existing data has not been changed.");
    const extension=file.name.lastIndexOf(".")>0?file.name.split(".").at(-1)!.toLowerCase():"";
    const allowed=type==="PDF"?["pdf"]:type==="Document"?["pdf","doc","docx","odt","txt","rtf","ppt","pptx","xls","xlsx","csv"]:["png","jpg","jpeg","gif","webp","bmp","tif","tiff","heic","heif","avif","svg"];
    if(!allowed.includes(extension))throw new Error("This file extension does not match the selected resource type. Choose a supported file.");
}
