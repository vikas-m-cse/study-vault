export type PdfTextAnchor={start:number;end:number;exact:string;prefix:string;suffix:string};
export type PdfSourceRef={resourceId:string;fileHash:string;title:string;page:number;anchor:PdfTextAnchor};
export type PdfRect={x:number;y:number;width:number;height:number};
export type HighlightColor="yellow"|"mint"|"blue"|"rose";
export type PdfAnnotation={id:string;resourceId:string;fileHash:string;title:string;page:number;kind:"highlight"|"bookmark";anchor:PdfTextAnchor|null;rects:PdfRect[];color:HighlightColor;comment:string;createdAt:number;updatedAt:number};
export type PdfIndexPage={page:number;text:string;truncated:boolean;method?:"ocr";ocrConfidence?:number};
export type PdfIndex={schema:1;id:string;fileHash:string;pageCount:number;pages:PdfIndexPage[];complete:boolean;issues:string[];indexedAt:number};
export type PdfFocus={resourceId:string;page?:number;source?:PdfSourceRef};
