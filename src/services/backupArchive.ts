/** StudyVault portable binary archive. A fixed header precedes a small JSON
 * manifest and raw attachment bytes. No third-party codec or base64 expansion.
 * The manifest and each attachment are checked before restoration begins. */
export const ARCHIVE_EXTENSION=".svbackup";
export const MAX_ARCHIVE_BYTES=2*1024*1024*1024;
const MAX_MANIFEST_BYTES=16*1024*1024;
const MAX_FILE_BYTES=100*1024*1024;
const MAGIC=new TextEncoder().encode("SVBACK02");
const HEADER_BYTES=MAGIC.length+4+32;
type ArchiveFile={record:Record<string,unknown>;size:number;sha256:string};
type Manifest={format:"studyvault-archive";version:2;backup:Record<string,unknown>;attachments:ArchiveFile[]};
const assert=(valid:unknown,message:string):void=>{if(!valid)throw new Error(message);};
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
async function hash(blob:Blob):Promise<Uint8Array>{return new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()));}
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);

export async function buildBackupArchive(backup:Record<string,unknown>,files:unknown[]):Promise<Blob>{
    const manifest:Manifest={format:"studyvault-archive",version:2,backup,attachments:[]};
    const blobs:Blob[]=[];
    let rawBytes=0;
    // Fail before hashing or allocating a combined output if source sizes exceed the format.
    for(const entry of files){
        if(!object(entry)||!(entry.blob instanceof Blob)||entry.blob.size>MAX_FILE_BYTES)throw new Error("An attachment cannot be archived safely. Your study data remains unchanged.");
        rawBytes+=entry.blob.size;
        if(rawBytes>MAX_ARCHIVE_BYTES-HEADER_BYTES)throw new Error("This archive would exceed 2 GiB. Keep your workspace and independent original file copies.");
    }
    for(const entry of files){
        const {blob,...record}=entry as Record<string,unknown>;
        const file=blob as Blob;
        manifest.attachments.push({record,size:file.size,sha256:hex(await hash(file))});
        blobs.push(file);
    }
    const metadata=new Blob([JSON.stringify(manifest)],{type:"application/json"});
    assert(metadata.size<=MAX_MANIFEST_BYTES,"Archive metadata exceeds the 16 MiB safety limit.");
    assert(HEADER_BYTES+metadata.size+rawBytes<=MAX_ARCHIVE_BYTES,"This archive would exceed 2 GiB. Your workspace remains unchanged.");
    const header=new Uint8Array(HEADER_BYTES);
    header.set(MAGIC);
    new DataView(header.buffer).setUint32(MAGIC.length,metadata.size,false);
    header.set(await hash(metadata),MAGIC.length+4);
    return new Blob([header,metadata,...blobs],{type:"application/octet-stream"});
}

export async function readBackupArchive(file:Blob):Promise<Record<string,unknown>>{
    assert(file.size>=HEADER_BYTES&&file.size<=MAX_ARCHIVE_BYTES,"Unsupported archive size.");
    const header=new Uint8Array(await file.slice(0,HEADER_BYTES).arrayBuffer());
    assert(MAGIC.every((value,i)=>header[i]===value),"Invalid StudyVault archive header.");
    const manifestLength=new DataView(header.buffer).getUint32(MAGIC.length,false);
    assert(manifestLength>0&&manifestLength<=MAX_MANIFEST_BYTES&&HEADER_BYTES+manifestLength<=file.size,"Invalid archive manifest length.");
    const metadata=file.slice(HEADER_BYTES,HEADER_BYTES+manifestLength);
    assert(hex(await hash(metadata))===hex(header.slice(MAGIC.length+4)),"Archive manifest integrity check failed.");
    const value:unknown=JSON.parse(await metadata.text());
    if(!object(value)||value.format!=="studyvault-archive"||value.version!==2||!object(value.backup)||!Array.isArray(value.attachments))throw new Error("Unsupported archive format.");
    const backup=value.backup;
    if(!object(backup.stores)||!Array.isArray(backup.stores.files)||backup.stores.files.length!==0)throw new Error("Invalid archive attachment manifest.");
    let cursor=HEADER_BYTES+manifestLength;
    const files:Record<string,unknown>[]=[];
    // Validate length, types and every checksum before touching the local database.
    for(const attachment of value.attachments){
        if(!object(attachment)||!object(attachment.record)||"blob" in attachment.record||typeof attachment.record.mimeType!=="string"||
           typeof attachment.size!=="number"||!Number.isSafeInteger(attachment.size)||attachment.size<0||attachment.size>MAX_FILE_BYTES||
           typeof attachment.sha256!=="string"||!/^[a-f0-9]{64}$/.test(attachment.sha256)||cursor+attachment.size>file.size){
            throw new Error("Invalid archive attachment metadata or length.");
        }
        const blob=file.slice(cursor,cursor+attachment.size,attachment.record.mimeType);
        assert(hex(await hash(blob))===attachment.sha256,"Archive attachment integrity check failed.");
        files.push({...attachment.record,blob});
        cursor+=attachment.size;
    }
    assert(cursor===file.size,"Archive contains unexpected extra bytes.");
    return {...backup,stores:{...backup.stores,files}};
}
