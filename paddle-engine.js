/* Experimental local OCR via the official PaddleOCR.js browser SDK. */
(function(root){
'use strict';
let instance=null, pending=null;
const SDK='https://cdn.jsdelivr.net/npm/@paddleocr/paddleocr-js@0.4.2/+esm';
async function get(status){
 if(instance)return instance;
 if(pending)return pending;
 status('PaddleOCRのモデルを準備中… 初回は通信が必要です。');
 pending=(async()=>{
   const {PaddleOCR}=await import(SDK);
   if(!PaddleOCR?.create)throw Error('PaddleOCR SDK unavailable');
   instance=await PaddleOCR.create({lang:'japan',ocrVersion:'PP-OCRv6',ortOptions:{backend:'wasm',numThreads:1,simd:true}});
   return instance;
 })();
 try{return await pending;}finally{pending=null;}
}
function resultData(result){
 const items=Array.isArray(result?.items)?result.items:[];
 const lines=items.filter(x=>typeof x.text==='string'&&x.text.trim());
 const text=lines.map(x=>x.text.trim()).join('\n');
 const scores=lines.map(x=>Number(x.score)).filter(Number.isFinite);
 const confidence=scores.length?100*scores.reduce((a,b)=>a+b,0)/scores.length:0;
 return {text,confidence,score:confidence,suspicious:!text||!scores.length||scores.some(s=>s<.75),alternatives:[],engine:'PaddleOCR'};
}
async function read(c,progress,status){
 const ocr=await get(status);
 progress(.15);
 status('PaddleOCRで文字の位置を検出・認識しています…');
 const [r]=await ocr.predict(c,{textDetLimitSideLen:960,textDetLimitType:'max',textDetMaxSideLimit:2400,textDetBoxThresh:.5,textRecScoreThresh:0});
 let result=resultData(r);
 if(!result.text||result.confidence<75){
   const [retry]=await ocr.predict(c,{textDetLimitSideLen:1536,textDetLimitType:'max',textDetMaxSideLimit:2400,textDetBoxThresh:.4,textRecScoreThresh:0});
   const other=resultData(retry);
   if(other.text&&(!result.text||other.confidence>result.confidence)){other.alternatives=result.text&&result.text!==other.text?[result.text]:[];result=other;}
   else if(other.text&&other.text!==result.text)result.alternatives=[other.text];
 }
 progress(1);return result;
}
async function dispose(){const o=instance;instance=null;if(o)await Promise.resolve(o.dispose()).catch(()=>{});}
root.HitomePaddle={read,dispose,resultData};
})(globalThis);
