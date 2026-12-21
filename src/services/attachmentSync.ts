import { MAX_ATTACHMENT_BYTES,safeDownloadName } from "./resourceSafety";
import { supabase } from "../lib/supabase";
import { CloudSyncError } from "./cloudSync";
import { assertWorkspaceAccount } from "./workspaceScope";

async function requireUserId(): Promise<string> {
    if (!supabase) throw new CloudSyncError("Supabase is not configured.");
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
        throw new CloudSyncError("Sign in before synchronizing attachments.", { cause: error });
    }
    try { assertWorkspaceAccount(data.user.id); }
    catch (error) { throw new CloudSyncError("Attachment sync stopped because the signed-in account changed.", { cause: error }); }
    return data.user.id;
}

function safeFileName(name: string): string {
    const cleaned = name.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "");
    return cleaned.slice(-120) || "attachment";
}

async function sha256(blob: Blob): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Upload an attachment into the private bucket under the current user's UUID. */
export async function uploadResourceAttachment(
    resourceId: string,
    file: File
): Promise<string> {
    if (file.size>MAX_ATTACHMENT_BYTES) throw new CloudSyncError("This attachment exceeds the 100 MB cloud upload limit. Your local file is retained.");
    if (!resourceId.trim()) throw new CloudSyncError("A resource ID is required for its attachment.");
    const userId = await requireUserId();
    if (!supabase) throw new CloudSyncError("Supabase is not configured.");

    const digest = await sha256(file);
    const path = `${userId}/${encodeURIComponent(resourceId)}/${digest}/${safeFileName(file.name)}`;
    const { error } = await supabase.storage
        .from("studyvault-files")
        .upload(path, file, {
            upsert: false,
            contentType: file.type || "application/octet-stream",
            cacheControl: "3600",
        });

    if (error) {
        // A lost response or identical prior upload can be reused only after verification.
        const { data: existing, error: downloadError } = await supabase.storage.from("studyvault-files").download(path);
        if (downloadError || !existing || await sha256(existing) !== digest) {
            throw new CloudSyncError(`Could not upload attachment "${file.name}".`, { cause: error });
        }
    }
    return path;
}

/** Check the exact account/resource path and verify content-addressed downloads. Legacy
 * three-part paths remain readable, but have no historic hash to compare. */
export function parseAttachmentPath(path:string,accountId:string,resourceId?:string):{name:string;digest:string|null}{
    const parts=path.split("/");
    if(parts[0]!==accountId)throw new CloudSyncError("This attachment does not belong to the signed-in account.");
    if(parts.length!==3&&parts.length!==4)throw new CloudSyncError("Invalid attachment path.");
    if(parts.some(part=>!part||part==="."||part===".."||part.includes("\\")||Array.from(part).some(c=>c.charCodeAt(0)<32)))throw new CloudSyncError("Invalid attachment path.");
    if(resourceId!==undefined&&parts[1]!==encodeURIComponent(resourceId)&&parts[1]!==resourceId)throw new CloudSyncError("This attachment belongs to a different resource.");
    const digest=parts.length===4?parts[2]:null;
    if(digest!==null&&!/^[a-f0-9]{64}$/.test(digest))throw new CloudSyncError("Invalid attachment content address.");
    let name=parts.at(-1)!;try{name=decodeURIComponent(name);}catch{/* Preserve an older filename literally. */}
    return {name:safeDownloadName(name),digest};
}
export async function verifyAttachmentContent(blob:Blob,expected:string|null):Promise<void>{
    if(blob.size>MAX_ATTACHMENT_BYTES)throw new CloudSyncError("This cloud attachment exceeds the 100 MB retrieval limit.");
    if(expected!==null&&await sha256(blob)!==expected)throw new CloudSyncError("The downloaded attachment failed its integrity check. Your existing local file has not been replaced.");
}
export async function downloadResourceAttachment(path:string,resourceId?:string):Promise<File>{
    const userId=await requireUserId();
    const {name,digest}=parseAttachmentPath(path,userId,resourceId);
    if(!supabase)throw new CloudSyncError("Supabase is not configured.");
    const {data,error}=await supabase.storage.from("studyvault-files").download(path);
    if(error||!data)throw new CloudSyncError("Could not download this StudyVault attachment.",{cause:error});
    await verifyAttachmentContent(data,digest);
    await requireUserId();
    return new File([data],name,{type:data.type||"application/octet-stream"});
}
