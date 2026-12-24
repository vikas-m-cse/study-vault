import { cp, mkdir, access } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const source=resolve(root,"node_modules/pdfjs-dist");
const target=resolve(root,"public/pdf-assets");
await mkdir(target,{recursive:true});
for(const directory of ["cmaps","standard_fonts","wasm","iccs"]){
    try{await access(resolve(source,directory));}catch{continue;}
    await cp(resolve(source,directory),resolve(target,directory),{recursive:true,force:true});
}
