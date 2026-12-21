// @vitest-environment node
import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPageText, makeTextAnchor, resolveAnchor, searchPdfIndex } from "../services/documentCore";
import type { PdfIndex } from "../types/document";

function samplePdf(){
    const content1="BT /F1 18 Tf 40 720 Td (Force equals mass times acceleration.) Tj ET";
    const content2="BT /F1 18 Tf 40 720 Td (Energy is conserved.) Tj ET";
    const objects=[
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        "<< /Length "+content1.length+" >>\nstream\n"+content1+"\nendstream",
        "<< /Length "+content2.length+" >>\nstream\n"+content2+"\nendstream",
    ];
    let out="%PDF-1.4\n";const offsets:number[]=[];
    for(let i=0;i<objects.length;i++){offsets.push(out.length);out+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n";}
    const xref=out.length;out+="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";
    for(const offset of offsets)out+=String(offset).padStart(10,"0")+" 00000 n \n";
    out+="trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
    return new TextEncoder().encode(out);
}
describe("real PDF.js parsing",()=>{
    it("parses a two-page PDF and produces page-specific, exact source references",async()=>{
        const task=getDocument({data:samplePdf(),useSystemFonts:true,disableFontFace:true});
        try{
            const pdf=await task.promise;expect(pdf.numPages).toBe(2);
            const pages:PdfIndex["pages"]=[];
            for(let page=1;page<=pdf.numPages;page++){
                const content=await (await pdf.getPage(page)).getTextContent();
                const model=extractPageText(content.items.filter(item=>"str" in item));
                pages.push({page,text:model.text,truncated:model.truncated});
            }
            expect(pages[0].text).toContain("Force equals mass times acceleration.");
            expect(pages[1].text).toContain("Energy is conserved.");
            const index:PdfIndex={schema:1,id:"fixture",fileHash:"c".repeat(64),pageCount:2,pages,complete:true,issues:[],indexedAt:Date.now()};
            const [hit]=searchPdfIndex(index,"Example","energy is conserved");
            expect(hit.page).toBe(2);
            const anchor=makeTextAnchor(pages[1].text,hit.start,hit.end);
            expect(anchor.exact).toBe("Energy is conserved");expect(resolveAnchor(pages[1].text,anchor)).toEqual({start:hit.start,end:hit.end});
        }finally{await task.destroy();}
    });
});
