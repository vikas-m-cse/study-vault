import type { WorkspaceCollection, WorkspaceRecord } from "./cloudSync";
import { isValidTipTapDocument } from "./noteSerialization";
import { parseAttachmentPath } from "./attachmentPath";
const collections:WorkspaceCollection[]=["subjects","folders","resources","notes","timetable","timetable_completions"];
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==="object"&&!Array.isArray(value));
const strings=(value:unknown)=>Array.isArray(value)&&value.every(item=>typeof item==="string");
export function validateCloudRecord(row:WorkspaceRecord,accountId:string):void {
    if (!row||!collections.includes(row.collection) || typeof row.record_id!=="string" || !row.record_id.trim() || row.record_id.length>512 || !Number.isSafeInteger(row.revision) || row.revision < 1) throw new Error("Invalid cloud record identity.");
    const value=row.data;
    if (row.collection === "subjects" && (!Number.isSafeInteger(Number(row.record_id)) || String(Number(row.record_id)) !== row.record_id)) throw new Error("Invalid cloud subject ID.");
    if (row.collection === "timetable" && row.record_id !== "plan" || row.collection === "timetable_completions" && row.record_id !== "by-date") throw new Error("Invalid timetable identity.");
    if(row.deleted_at!==null&&(typeof row.deleted_at!=="string"||!Number.isFinite(Date.parse(row.deleted_at))))throw new Error("Invalid cloud deletion marker.");
    if (row.deleted_at) return;
    if (row.collection === "timetable") {
        if (!Array.isArray(value) || !value.every(item => object(item) && ["id","title","start","end"].every(key => typeof item[key] === "string") &&
            typeof item.start === "string" && typeof item.end === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.start) && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.end) &&
            ["class","study","break","meal","personal"].includes(String(item.category)) && ["everyday","weekdays","weekend"].includes(String(item.days)))) throw new Error("Invalid cloud timetable.");
        return;
    }
    if (row.collection === "timetable_completions") {
        if (!object(value) || !Object.entries(value).every(([date, ids]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && strings(ids))) throw new Error("Invalid cloud timetable completions.");
        return;
    }
    if (!object(value) || String(value.id) !== row.record_id || (row.collection !== "subjects" && typeof value.id !== "string")) throw new Error("Invalid cloud data identity.");
    const fields = (keys: string[]) => keys.every(key => typeof value[key] === "string");
    if (row.collection === "subjects" && (typeof value.id !== "number" || !fields(["name","description","color"]))) throw new Error("Invalid cloud subject.");
    if (row.collection === "folders" && !fields(["name","createdAt"])) throw new Error("Invalid cloud folder.");
    if (row.collection === "notes" && (!fields(["title","plainText","createdAt","updatedAt"]) || !isValidTipTapDocument(value.content) || !strings(value.tags) || !strings(value.linkedNoteIds) || typeof value.pinned !== "boolean" ||
        typeof value.favourite !== "boolean" || !["active","archived","trash"].includes(String(value.status)))) throw new Error("Invalid cloud note.");
    if (row.collection === "resources" && (!fields(["title","description","createdAt"]) || !Number.isSafeInteger(value.subjectId) || (value.url!==undefined&&typeof value.url!=="string") || (value.content!==undefined&&typeof value.content!=="string") ||
        !["PDF","Document","Image","Link","Note"].includes(String(value.type)) ||
        (value.cloudFilePath !== undefined && (typeof value.cloudFilePath !== "string" || !value.cloudFilePath.startsWith(accountId+"/"))))) throw new Error("Invalid cloud resource.");
    if(row.collection==="resources"&&typeof value.cloudFilePath==="string")parseAttachmentPath(value.cloudFilePath,accountId,row.record_id);
}


export function validateCloudCollection(rows:WorkspaceRecord[],collection:WorkspaceCollection,accountId:string){
    const ids=new Set<string>();for(const row of rows){if(row.collection!==collection||ids.has(row.record_id))throw new Error("Cloud collection contains inconsistent record identities. No local data was changed.");validateCloudRecord(row,accountId);ids.add(row.record_id);}
}
