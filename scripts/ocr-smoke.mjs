import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createWorker, OEM, PSM } from "tesseract.js";
// Deterministic 24-bit BMP fixture: large high-contrast block lettering, no external image or network.
const glyphs={T:["11111","00100","00100","00100","00100","00100","00100"],E:["11111","10000","10000","11110","10000","10000","11111"],S:["01111","10000","10000","01110","00001","00001","11110"]};
const text="TEST TEST",pixel=12,width=720,height=180,stride=Math.ceil(width*3/4)*4;
const bmp=Buffer.alloc(54+stride*height,255);
bmp.fill(0,0,54);bmp.write("BM",0);bmp.writeUInt32LE(bmp.length,2);bmp.writeUInt32LE(54,10);bmp.writeUInt32LE(40,14);bmp.writeInt32LE(width,18);bmp.writeInt32LE(height,22);bmp.writeUInt16LE(1,26);bmp.writeUInt16LE(24,28);bmp.writeUInt32LE(stride*height,34);
for(let i=0;i<text.length;i++){const pattern=glyphs[text[i]];if(!pattern)continue;
    for(let y=0;y<7;y++)for(let x=0;x<5;x++)if(pattern[y][x]==="1")for(let dy=0;dy<pixel;dy++)for(let dx=0;dx<pixel;dx++){
        const px=35+i*pixel*6+x*pixel+dx,py=45+y*pixel+dy;
        const at=54+(height-1-py)*stride+px*3;bmp.fill(0,at,at+3);
    }
}
const watchdog=setTimeout(()=>{console.error("OCR smoke test timed out");process.exit(1);},90_000);
let worker;
try{
    worker=await createWorker("eng",OEM.LSTM_ONLY,{langPath:resolve("public/ocr-assets/v6.0.1"),cacheMethod:"none",logger:()=>undefined});
    await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_LINE});
    const result=await worker.recognize(bmp);
    assert.match(result.data.text.toUpperCase(),/TEST/);
    console.log("Local OCR smoke test recognized:",result.data.text.trim());
}finally{if(worker)await worker.terminate();clearTimeout(watchdog);}
