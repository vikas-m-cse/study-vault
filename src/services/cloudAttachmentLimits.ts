import { MAX_ATTACHMENT_BYTES } from "./resourceSafety";

const MIB=1024*1024;
/** This is a client policy, not a measurement of the live storage project.
 * Free-tier uploads are capped conservatively; raise only after verifying server limits. */
export function cloudAttachmentLimit(value:unknown=import.meta.env.VITE_CLOUD_ATTACHMENT_LIMIT_MIB):number {
    const parsed=typeof value==="string"&&/^\d+$/.test(value)?Number(value):50;
    return Number.isSafeInteger(parsed)&&parsed>0&&parsed<=MAX_ATTACHMENT_BYTES/MIB?parsed*MIB:50*MIB;
}
export const CLOUD_ATTACHMENT_LIMIT_BYTES=cloudAttachmentLimit();
export const CLOUD_ATTACHMENT_LIMIT_LABEL=`${CLOUD_ATTACHMENT_LIMIT_BYTES/MIB} MiB`;
export class CloudAttachmentLimitError extends Error {
    readonly fileBytes:number;
    constructor(fileBytes:number){super(`This file exceeds the configured ${CLOUD_ATTACHMENT_LIMIT_LABEL} cloud upload limit. Its original bytes stay on this device. Keep an independent copy.`);this.name="CloudAttachmentLimitError";this.fileBytes=fileBytes;}
}
export function assertCloudAttachmentSize(bytes:number):void{
    if(bytes>CLOUD_ATTACHMENT_LIMIT_BYTES)throw new CloudAttachmentLimitError(bytes);
}
