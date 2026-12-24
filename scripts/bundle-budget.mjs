import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const manifest=JSON.parse(readFileSync("dist/.vite/manifest.json","utf8"));
const entry=Object.keys(manifest).find(key=>manifest[key].isEntry);
assert.ok(entry,"Missing entry manifest");
const seen=new Set(),files=new Set();
function visit(key){if(seen.has(key))return;seen.add(key);const chunk=manifest[key];assert.ok(chunk,"Missing imported chunk "+key);if(chunk.file.endsWith(".js"))files.add(chunk.file);for(const dependency of chunk.imports??[])visit(dependency);}
visit(entry);
let bytes=0,gzip=0;
for(const file of files){const data=readFileSync("dist/"+file);bytes+=data.length;gzip+=gzipSync(data).length;}
console.log("Initial static JavaScript graph:",files.size,"chunks;",bytes,"bytes;",gzip,"gzip bytes");
for(const page of ["src/Notes.tsx","src/Documents.tsx","src/StudyAssistant.tsx","src/ExamPrep.tsx","src/Progress.tsx"]){assert.ok(manifest[page]?.isDynamicEntry,"Expected deferred chunk for "+page);assert.ok(!seen.has(page),"Unexpected eager import: "+page);}
assert.ok(bytes<661320,"Static JS graph must remain below the previous eager build (661.32 kB)");
assert.ok(gzip<211680,"Compressed static JS graph must remain below previous eager build (211.68 kB)");
