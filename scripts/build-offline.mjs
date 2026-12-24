import { readdir, readFile, writeFile } from "node:fs/promises";
import { resolve, relative, sep, dirname } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),".."),dist=resolve(root,"dist");
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
async function walk(dir){
    const results=[];
    for(const entry of await readdir(dir,{withFileTypes:true})){
        const path=resolve(dir,entry.name);
        if(entry.isDirectory())results.push(...await walk(path));else if(entry.isFile())results.push(path);
    }
    return results;
}
const files=await walk(dist);
const shell={},optional={};
for(const file of files.sort()){
    const path="/"+relative(dist,file).split(sep).map(encodeURIComponent).join("/");
    if(path==="/index.html"||path==="/app.webmanifest"||path==="/studyvault-icon.svg"||path.startsWith("/assets/")){
        if(path.endsWith(".map"))continue;
        shell[path]=digest(await readFile(file));
    }else if(path.startsWith("/pdf-assets/")||path.startsWith("/ocr-assets/")){
        if(path.endsWith(".map"))continue;
        optional[path]=digest(await readFile(file));
    }
}
if(!shell["/index.html"]||!Object.keys(shell).some(path=>path.endsWith(".js"))||!Object.keys(optional).some(path=>path.endsWith("eng.traineddata.gz")))throw new Error("Missing offline or OCR build assets.");
const template=await readFile(resolve(root,"scripts/offline-worker-template.js"),"utf8");
const version=digest(JSON.stringify([shell,optional,template])).slice(0,24);
await writeFile(resolve(dist,"sw.js"),"const VERSION="+JSON.stringify(version)+";\nconst SHELL="+JSON.stringify(shell)+";\nconst OPTIONAL="+JSON.stringify(optional)+";\n"+template);
console.log("Offline release "+version+": "+Object.keys(shell).length+" shell files; "+Object.keys(optional).length+" optional runtime assets.");
