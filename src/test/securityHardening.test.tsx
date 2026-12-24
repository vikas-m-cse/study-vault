import { isValidTipTapDocument,safeEditorDocument } from "../services/noteSerialization";
import { afterEach,describe,expect,it,vi } from "vitest";
import { fireEvent,render,screen,waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { safeWebUrl,openWebResource,safeDownloadName,validateNewAttachment } from "../services/resourceSafety";
import { parseAttachmentPath,verifyAttachmentContent } from "../services/attachmentSync";
import { createHash,webcrypto } from "node:crypto";
import PasswordRecoveryScreen from "../components/PasswordRecoveryScreen";
import { clearRecovery,markVerifiedRecovery,recoveryRequested,verifiedRecoveryAccount } from "../services/passwordRecovery";
import Resources from "../Resources";
import type { Resource } from "../types/resource";

const invalidUrls=["javascript:alert(1)","data:text/html,<h1>bad</h1>","blob:https://example.test/abc","file:///etc/hosts","//example.test","https://user:pw@example.test","https://example.test\\evil","https://exam\nple.test","https://"];
afterEach(()=>{sessionStorage.clear();history.replaceState(null,"","/");});
describe("resource and account hardening",()=>{
    it.each(invalidUrls)("blocks unsafe saved URL %s",(value)=>{expect(safeWebUrl(value)).toBeNull();const open=vi.spyOn(window,"open").mockReturnValue(null);expect(()=>openWebResource(value)).toThrow("valid HTTP or HTTPS");expect(open).not.toHaveBeenCalled();});
    it("opens ordinary web links without an opener or referrer",()=>{const open=vi.spyOn(window,"open").mockReturnValue(null);expect(safeWebUrl(" HTTPS://example.test/notes ")).toBe("https://example.test/notes");openWebResource("https://example.test/notes");expect(open).toHaveBeenCalledWith("https://example.test/notes","_blank","noopener,noreferrer");});
    it("normalizes file names and rejects mismatched or empty uploads",()=>{expect(safeDownloadName("../../evil\\bad.html")).not.toMatch(/[/\\]/);expect(()=>validateNewAttachment(new File(["x"],"malicious.html"),"Document")).toThrow("extension");expect(()=>validateNewAttachment(new File([],"empty.pdf"),"PDF")).toThrow("empty");});
    it("checks attachment ownership, resource identity and downloaded content",async()=>{const bytes=new Blob(["lecture"]);const digest=createHash("sha256").update("lecture").digest("hex");vi.stubGlobal("crypto",webcrypto);
        expect(parseAttachmentPath("u/r/"+digest+"/notes.pdf","u","r")).toEqual({name:"notes.pdf",digest});
        expect(parseAttachmentPath("u/r/legacy.pdf","u","r").digest).toBeNull();
        expect(()=>parseAttachmentPath("other/r/"+digest+"/a.pdf","u","r")).toThrow("signed-in account");
        expect(()=>parseAttachmentPath("u/other/"+digest+"/a.pdf","u","r")).toThrow("different resource");
        await expect(verifyAttachmentContent(bytes,digest)).resolves.toBeUndefined();await expect(verifyAttachmentContent(bytes,"0".repeat(64))).rejects.toThrow("integrity check");vi.unstubAllGlobals();
    });
    it("does not open a dangerous legacy link automatically or on explicit selection",async()=>{const open=vi.spyOn(window,"open").mockReturnValue(null);const resource:Resource={id:"old",title:"Legacy link",description:"",type:"Link",subjectId:1,createdAt:"2026-01-01",url:"javascript:alert(1)"};render(<Resources resources={[resource]} subjects={[]} onAddResource={vi.fn()} onEditResource={vi.fn()} onDeleteResource={vi.fn(async()=>undefined)} focusResourceId="old"/>);await waitFor(()=>expect(document.activeElement).toBe(screen.getByRole("button",{name:"Open Legacy link"})));expect(open).not.toHaveBeenCalled();await userEvent.setup().click(screen.getByRole("button",{name:"Open Legacy link"}));expect(await screen.findByRole("alert")).toBeTruthy();expect(open).not.toHaveBeenCalled();});
    it("a URL marker alone does not verify a recovery session",()=>{history.replaceState(null,"","/?recovery=1");expect(recoveryRequested()).toBe(true);expect(verifiedRecoveryAccount()).toBeNull();markVerifiedRecovery("student");expect(verifiedRecoveryAccount()).toBe("student");clearRecovery();expect(recoveryRequested()).toBe(false);});
    it("does not render a password form for an unverified account",()=>{render(<PasswordRecoveryScreen verified={false} onUpdate={vi.fn()} onExit={vi.fn()}/>);expect(screen.getByRole("heading",{name:"Recovery link unavailable"})).toBeTruthy();expect(screen.queryByLabelText("New password")).toBeNull();});
    it("checks confirmation before updating a recovery password",async()=>{const update=vi.fn(async()=>undefined),exit=vi.fn(async()=>undefined);render(<PasswordRecoveryScreen verified email="student@example.test" onUpdate={update} onExit={exit}/>);const user=userEvent.setup();await user.type(screen.getByLabelText("New password"),"synthetic-password-123");await user.type(screen.getByLabelText("Confirm new password"),"different-password");await user.click(screen.getByRole("button",{name:"Update password"}));expect(update).not.toHaveBeenCalled();expect(screen.getByRole("alert").textContent).toContain("do not match");fireEvent.change(screen.getByLabelText("Confirm new password"),{target:{value:"synthetic-password-123"}});await user.click(screen.getByRole("button",{name:"Update password"}));expect(await screen.findByRole("heading",{name:"Password updated"})).toBeTruthy();expect(update).toHaveBeenCalledWith("synthetic-password-123");await user.click(screen.getByRole("button",{name:"Return to sign in"}));expect(exit).toHaveBeenCalledTimes(1);});
});

describe("untrusted rich text",()=>{
    it("rejects unexpected node types and object-valued attributes",()=>{expect(isValidTipTapDocument({type:"doc",content:[{type:"iframe",attrs:{src:"https://example.test"}}]})).toBe(false);expect(isValidTipTapDocument({type:"doc",content:[{type:"paragraph",attrs:{textAlign:["evil"]}}]})).toBe(false);});
    it("bounds nesting and prevents executable link marks",()=>{let nested:unknown={type:"paragraph"};for(let i=0;i<70;i++)nested={type:"blockquote",content:[nested]};expect(isValidTipTapDocument({type:"doc",content:[nested]})).toBe(false);
        const doc={type:"doc" as const,content:[{type:"paragraph",content:[{type:"text",text:"unsafe",marks:[{type:"link",attrs:{href:"javascript:alert(1)"}}]},{type:"text",text:"safe",marks:[{type:"link",attrs:{href:"https://example.test",target:"_opener",rel:""}}]}]}]};
        const output=safeEditorDocument(doc);expect(output.content[0].content?.[0].marks).toEqual([]);expect(output.content[0].content?.[1].marks?.[0].attrs).toMatchObject({href:"https://example.test/",target:"_blank",rel:"noopener noreferrer nofollow"});
    });
});
