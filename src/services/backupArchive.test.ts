import {describe,it,expect} from "vitest";
import {buildBackupArchive,readBackupArchive,MAX_ARCHIVE_BYTES} from "./backupArchive";
describe("binary backup archive safety",()=>{
    it("rejects impossible sizes before decoding or touching study data",async()=>{
        await expect(readBackupArchive(new Blob([]))).rejects.toThrow("Unsupported archive size");
        const oversized=new Blob([]);
        Object.defineProperty(oversized,"size",{value:MAX_ARCHIVE_BYTES+1});
        await expect(readBackupArchive(oversized)).rejects.toThrow("Unsupported archive size");
        await expect(buildBackupArchive({},[{id:"large",blob:oversized}])).rejects.toThrow("cannot be archived safely");
    });
    it("rejects unknown magic before trying to parse a manifest",async()=>{
        await expect(readBackupArchive(new Blob([new Uint8Array(50)]))).rejects.toThrow("Invalid StudyVault archive header");
    });
});
