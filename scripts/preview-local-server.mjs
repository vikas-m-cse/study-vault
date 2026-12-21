import http from "node:http";
import { readFile,stat } from "node:fs/promises";
import { resolve,sep,extname,dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"dist");
const types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".webmanifest":"application/manifest+json",".wasm":"application/wasm",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".woff":"font/woff",".woff2":"font/woff2",".ttf":"font/ttf",".otf":"font/otf",".gz":"application/octet-stream"};
const policy="default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://studyvault-test.supabase.co; worker-src 'self' blob:; frame-src 'none'; manifest-src 'self'";
const server=http.createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname),file=resolve(root,"."+pathname);
    if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return;}
    const selected=pathname==="/"?resolve(root,"index.html"):file;
    if(!(await stat(selected)).isFile()){res.writeHead(404).end();return;}
    const data=await readFile(selected);
    res.writeHead(200,{"Content-Type":types[extname(selected)]||"application/octet-stream","Content-Security-Policy":policy,"X-Content-Type-Options":"nosniff","Cache-Control":"no-cache"});res.end(data);
  }catch{res.writeHead(404).end("Not found");}
});
const requested=Number(process.env.PREVIEW_PORT||4174);
server.listen(requested,"127.0.0.1",()=>{
  const url="http://127.0.0.1:"+server.address().port;
  console.log("StudyVault interactive demo: "+url+" (no live credentials or cloud connections)");
  console.log("Keep this window open while viewing. Press Ctrl+C to stop.");
  if(process.platform==="win32"&&!process.argv.includes("--no-open"))spawn("cmd.exe",["/d","/c","start","",url],{windowsHide:true,stdio:"ignore"}).unref();
});
server.on("error",error=>{console.error("Cannot start preview:",error.message);process.exitCode=1;});
