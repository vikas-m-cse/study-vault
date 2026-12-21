import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const server=spawn(process.execPath,["artifacts/StudyVault-refined-preview/preview-server.mjs","--no-open"],{stdio:"inherit",env:{...process.env,PREVIEW_PORT:"4174"}});
let browser;
try{
 for(let i=0;i<80;i++){if(await fetch("http://127.0.0.1:4174").then(r=>r.ok).catch(()=>false))break;if(i===79)throw Error("Preview server unavailable.");await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const remote=[];page.on("request",r=>{if(r.url().startsWith("https://studyvault-test.supabase.co"))remote.push(r.url());});
 await page.goto("http://127.0.0.1:4174");
 await page.getByRole("heading",{name:"Build knowledge that stays."}).waitFor({timeout:20000});
 const nav=page.getByRole("navigation",{name:"Workspace navigation"});
 await nav.getByRole("button",{name:"Notes",exact:true}).click();
 await page.getByRole("button",{name:"New note",exact:true}).first().click();
 await page.getByRole("textbox",{name:"Note title"}).fill("Preview verification");
 await page.locator(".tiptap[contenteditable=true]").fill("This note stays on this device.");
 await page.getByText("Saved locally",{exact:true}).waitFor();
 await page.reload();await page.getByRole("heading",{name:"Build knowledge that stays."}).waitFor({timeout:20000});
 await nav.getByRole("button",{name:"Notes",exact:true}).click();
 await page.getByText("Preview verification",{exact:true}).first().waitFor();
 await nav.getByRole("button",{name:"Subjects",exact:true}).click();
 await page.getByRole("button",{name:"Open Mathematics"}).click();
 await page.getByRole("heading",{name:"Mathematics",level:1}).waitFor();
 await page.locator(".sv-subject-detail-hero").getByRole("button",{name:"New note"}).click();
 await page.getByRole("heading",{name:"Notes",level:1,exact:true}).waitFor();
 await page.getByRole("textbox",{name:"Note title"}).fill("Mathematics preview");
 await page.locator(".tiptap[contenteditable=true]").fill("A subject-specific note.");
 await page.getByText("Saved locally",{exact:true}).waitFor();
 await nav.getByRole("button",{name:"Subjects",exact:true}).click();
 await page.getByRole("button",{name:"Open Mathematics"}).click();
 await page.getByRole("button",{name:"Open note Mathematics preview"}).waitFor();
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,"Mobile subject detail reflows.");
 assert.deepEqual(remote,[],"Preview must not contact real or synthetic Supabase servers.");
 console.log("Verified actual dashboard and persisted note in standalone preview; no remote cloud traffic.");
}catch(error){console.error(error);throw error;}finally{await browser?.close();server.kill();}
