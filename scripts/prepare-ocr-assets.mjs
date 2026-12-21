import { cp, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const target=resolve(root,"public/ocr-assets/v6.0.1");
await mkdir(target,{recursive:true});
const copy=(source,name)=>cp(resolve(root,"node_modules",source),resolve(target,name),{force:true});
await copy("tesseract.js/dist/worker.min.js","worker.min.js");
for(const name of ["tesseract-core-lstm.wasm.js","tesseract-core-simd-lstm.wasm.js","tesseract-core-lstm.wasm","tesseract-core-simd-lstm.wasm"]){
    await copy("tesseract.js-core/"+name,name);
}
await copy("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz","eng.traineddata.gz");
