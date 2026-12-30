import {describe,it,expect} from "vitest";
import {cloudAttachmentLimit,assertCloudAttachmentSize,CLOUD_ATTACHMENT_LIMIT_BYTES} from "./cloudAttachmentLimits";
describe("cloud attachment policy",()=>{
    it("defaults to 50 MiB and rejects invalid public config",()=>{
        for(const v of [undefined,"","0","-1","NaN","101","51.5"])expect(cloudAttachmentLimit(v)).toBe(50*1024*1024);
        expect(cloudAttachmentLimit("100")).toBe(100*1024*1024);
    });
    it("allows the exact limit and rejects one extra byte",()=>{
        expect(()=>assertCloudAttachmentSize(CLOUD_ATTACHMENT_LIMIT_BYTES)).not.toThrow();
        expect(()=>assertCloudAttachmentSize(CLOUD_ATTACHMENT_LIMIT_BYTES+1)).toThrow("original bytes stay");
    });
});
