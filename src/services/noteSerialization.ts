import { safeWebUrl } from "./resourceSafety";
import type { TipTapDocument, TipTapNode } from "../types/note";

const nodeTypes=new Set(["paragraph","text","heading","blockquote","bulletList","orderedList","listItem","taskList","taskItem","codeBlock","hardBreak","horizontalRule"]);
const markTypes=new Set(["bold","italic","strike","underline","code","link","highlight"]);
const MAX_DEPTH=64,MAX_NODES=100_000,MAX_TEXT=8_388_608;
function isRecord(value:unknown):value is Record<string,unknown>{return Boolean(value&&typeof value==="object"&&!Array.isArray(value));}
function validAttrs(value:unknown):boolean{
    return isRecord(value)&&Object.keys(value).length<=20&&Object.values(value).every(v=>v===null||typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v)||typeof v==="string"&&v.length<=8192);
}
/** Bounded validation of editor JSON, not arbitrary HTML or executable DOM specs. */
export function isValidTipTapDocument(value:unknown):value is TipTapDocument{
    if(!isRecord(value)||value.type!=="doc"||!Array.isArray(value.content)||value.content.length>MAX_NODES)return false;
    const stack:{value:unknown;depth:number}[]=value.content.map(node=>({value:node,depth:1}));
    const seen=new Set<object>();let nodes=0,text=0;
    while(stack.length){
        const {value:node,depth}=stack.pop()!;
        if(depth>MAX_DEPTH||++nodes>MAX_NODES||!isRecord(node)||seen.has(node)||typeof node.type!=="string"||!nodeTypes.has(node.type))return false;
        seen.add(node);
        if("attrs" in node&&!validAttrs(node.attrs))return false;
        if("text" in node){if(typeof node.text!=="string"||node.type!=="text")return false;text+=node.text.length;if(text>MAX_TEXT)return false;}
        if(node.type==="text"&&typeof node.text!=="string")return false;
        if("marks" in node&&(!Array.isArray(node.marks)||node.marks.length>16||!node.marks.every(mark=>isRecord(mark)&&typeof mark.type==="string"&&markTypes.has(mark.type)&&(!("attrs" in mark)||validAttrs(mark.attrs)))))return false;
        if("content" in node){if(!Array.isArray(node.content)||node.type==="text"||node.content.length+stack.length+nodes>MAX_NODES)return false;for(const child of node.content)stack.push({value:child,depth:depth+1});}
    }
    return true;
}

/** Throw a typed error when a value is not a valid TipTap document. */
export function validateTipTapDocument(value: unknown): asserts value is TipTapDocument {
    if (!isValidTipTapDocument(value)) {
        throw new Error("Invalid TipTap document.");
    }
}

/** Convert plain text into paragraph nodes without interpreting markup or HTML. */
export function plainTextToTipTapDocument(text: string): TipTapDocument {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");

    return {
        type: "doc",
        content: text.length === 0
            ? []
            : lines.map((line) => ({
                type: "paragraph",
                ...(line.length > 0 ? { content: [{ type: "text", text: line }] } : {}),
            })),
    };
}

function extractNodeText(node: TipTapNode): string {
    if (node.type === "text") return node.text ?? "";

    const children = (node.content ?? []).map(extractNodeText);
    const isBlock = node.type === "doc"
        || node.type === "paragraph"
        || node.type === "heading"
        || node.type === "blockquote"
        || node.type === "listItem"
        || node.type === "taskItem"
        || node.type === "codeBlock";

    return children.join(isBlock ? "\n" : "");
}

/** Extract searchable plain text from a validated TipTap document. */
export function tipTapDocumentToPlainText(document: TipTapDocument): string {
    validateTipTapDocument(document);
    return extractNodeText(document).replace(/\n+$/g, "");
}

/** Keep imported link marks from overriding the browser's opener/referrer protections. */
export function safeEditorDocument(document:TipTapDocument):TipTapDocument{
    const sanitize=(node:TipTapNode):TipTapNode=>{
        const {marks,content,...rest}=node;
        return {...rest,...(content?{content:content.map(sanitize)}:{}),...(marks?{marks:marks.flatMap(mark=>{
            if(mark.type!=="link")return [mark];
            const href=safeWebUrl(mark.attrs?.href);
            return href?[{type:"link",attrs:{href,target:"_blank",rel:"noopener noreferrer nofollow",class:null}}]:[];
        })}:{})};
    };
    return {type:"doc",content:document.content.map(sanitize)};
}
