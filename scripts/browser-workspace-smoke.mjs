import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { mkdir } from "node:fs/promises";
const mod=process.env.PLAYWRIGHT_MODULE;
assert.ok(mod,"Set PLAYWRIGHT_MODULE to the installed Playwright index.mjs");
const {chromium}=await import(pathToFileURL(mod).href);
const url="http://127.0.0.1:4173";
const preview=spawn(process.execPath,["node_modules/vite/bin/vite.js","preview","--host","127.0.0.1","--port","4173","--strictPort"],{stdio:"inherit"});
let browser;
try{
    for(let i=0;i<100;i++){if(await fetch(url).then(r=>r.ok).catch(()=>false))break;if(i===99)throw new Error("Preview did not start");await new Promise(r=>setTimeout(r,200));}
    browser=await chromium.launch({headless:true});
    const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:"block"});
    const user={id:"6faa2c67-3729-4c3a-968f-a7b4df7c8d41",aud:"authenticated",role:"authenticated",email:"learner@example.test",app_metadata:{},user_metadata:{},created_at:"2026-01-01T00:00:00.000Z"};
    const token=Buffer.from(JSON.stringify({alg:"HS256",typ:"JWT"})).toString("base64url")+"."+Buffer.from(JSON.stringify({sub:user.id,aud:"authenticated",role:"authenticated",exp:Math.floor(Date.now()/1000)+3600})).toString("base64url")+".synthetic";
    const session={access_token:token,refresh_token:"synthetic",expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:"bearer",user};
    // No actual account, remote credentials or writes. All Supabase-shaped requests are intercepted.
    await context.addInitScript(({session})=>{if(location.origin==="http://127.0.0.1:4173"&&!localStorage.getItem("sb-studyvault-test-auth-token"))localStorage.setItem("sb-studyvault-test-auth-token",JSON.stringify(session));},{session});
    await context.route("https://studyvault-test.supabase.co/**",async route=>{
        const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS","access-control-allow-headers":"*","content-type":"application/json"};
        if(route.request().method()==="OPTIONS"){await route.fulfill({status:204,headers});return;}
        await route.fulfill({status:200,headers,body:JSON.stringify(route.request().url().includes("/auth/v1/user")?user:[])});
    });
    const page=await context.newPage();
    const errors=[];page.on("pageerror",error=>errors.push(error.message));
    await page.goto(url);
    await page.getByRole("heading",{name:"Build knowledge that stays."}).waitFor({timeout:20000});
    await mkdir("artifacts/workspace-ux",{recursive:true});
    const verifyReflow=async(label)=>{const size=await page.evaluate(()=>({actual:document.documentElement.scrollWidth,viewport:innerWidth,main:document.querySelectorAll("main").length}));assert.ok(size.actual<=size.viewport+1,label+": page has horizontal overflow ("+size.actual+" > "+size.viewport+")");assert.equal(size.main,1,label+": one main landmark");};
    await verifyReflow("desktop dashboard");await page.screenshot({path:"artifacts/workspace-ux/dashboard-desktop.png",fullPage:true});
    const search=page.getByRole("button",{name:"Open search"});await search.click();
    await page.getByRole("dialog",{name:"Search your knowledge"}).waitFor();
    assert.equal(await page.getByRole("combobox",{name:"Search your knowledge"}).evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press("Escape");await page.getByRole("dialog",{name:"Search your knowledge"}).waitFor({state:"detached"});
    assert.equal(await search.evaluate(el=>el===document.activeElement),true);
    await page.setViewportSize({width:390,height:844});await page.getByRole("button",{name:"Open navigation"}).waitFor();await verifyReflow("mobile dashboard");await page.screenshot({path:"artifacts/workspace-ux/dashboard-mobile.png",fullPage:true});
    const menu=page.getByRole("button",{name:"Open navigation"});await menu.click();
    const drawer=page.getByRole("dialog",{name:"Workspace navigation"});await drawer.waitFor();
    await page.keyboard.press("Escape");await drawer.waitFor({state:"detached"});
    assert.equal(await menu.evaluate(el=>el===document.activeElement),true);
    await menu.click();await drawer.getByRole("button",{name:"Settings",exact:true}).click();
    await page.getByRole("heading",{name:"Settings",exact:true}).waitFor();
    await verifyReflow("mobile settings");
    await page.getByRole("checkbox",{name:/Reduce motion/}).check();
    assert.equal(await page.locator("html").getAttribute("data-ws-reduce-motion"),"");
    await page.screenshot({path:"artifacts/workspace-ux/settings-mobile.png",fullPage:true});
    await page.reload();await page.getByRole("heading",{name:"Build knowledge that stays."}).waitFor({timeout:20000});
    await page.getByRole("button",{name:"Open navigation"}).click();await page.getByRole("dialog",{name:"Workspace navigation"}).getByRole("button",{name:"Settings",exact:true}).click();
    await page.getByRole("heading",{name:"Settings",exact:true}).waitFor();
    assert.equal(await page.getByRole("checkbox",{name:/Reduce motion/}).isChecked(),true);
    await page.setViewportSize({width:320,height:720});await verifyReflow("320px settings");
    await page.getByRole("button",{name:"Open navigation"}).click();await page.getByRole("dialog",{name:"Workspace navigation"}).getByRole("button",{name:"Dashboard",exact:true}).click();
    await page.getByRole("heading",{name:"Build knowledge that stays."}).waitFor();await verifyReflow("320px dashboard");
    await page.screenshot({path:"artifacts/workspace-ux/dashboard-320.png",fullPage:true});
    assert.deepEqual(errors,[],"Unexpected browser exceptions");
    console.log("Workspace browser smoke passed: desktop, 390px, 320px; search focus, mobile drawer and saved preferences.");
}finally{await browser?.close();preview.kill();}
