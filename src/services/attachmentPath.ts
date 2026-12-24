import { safeDownloadName } from "./resourceSafety";
export function parseAttachmentPath(path:string,accountId:string,resourceId?:string):{name:string;digest:string|null}{
    const parts=path.split("/");
    if(parts[0]!==accountId)throw new Error("This attachment does not belong to the signed-in account.");
    if(parts.length!==3&&parts.length!==4)throw new Error("Invalid attachment path.");
    if(parts.some(part=>!part||part==="."||part===".."||part.includes("\\")||Array.from(part).some(c=>c.charCodeAt(0)<32)))throw new Error("Invalid attachment path.");
    if(resourceId!==undefined&&parts[1]!==encodeURIComponent(resourceId)&&parts[1]!==resourceId)throw new Error("This attachment belongs to a different resource.");
    const digest=parts.length===4?parts[2]:null;
    if(digest!==null&&!/^[a-f0-9]{64}$/.test(digest))throw new Error("Invalid attachment content address.");
    let name=parts.at(-1)!;try{name=decodeURIComponent(name);}catch{/* Preserve an older filename literally. */}
    return {name:safeDownloadName(name),digest};
}
