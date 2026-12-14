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

function localContrast(src){
 const c=document.createElement('canvas');c.width=src.width;c.height=src.height;
 const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(src,0,0);
 const w=c.width,h=c.height,p=ctx.getImageData(0,0,w,h),d=p.data,nx=12,ny=12,bg=new Float32Array(nx*ny);
 for(let ty=0;ty<ny;ty++)for(let tx=0;tx<nx;tx++){
   const hist=new Uint32Array(256);let n=0;
   for(let y=Math.floor(ty*h/ny);y<Math.floor((ty+1)*h/ny);y+=2)for(let x=Math.floor(tx*w/nx);x<Math.floor((tx+1)*w/nx);x+=2){let i=(y*w+x)*4;hist[Math.round(.299*d[i]+.587*d[i+1]+.114*d[i+2])]++;n++;}
   let q=255,sum=0;for(;q>0;q--){sum+=hist[q];if(sum>=Math.max(1,n*.20))break;}bg[ty*nx+tx]=Math.max(55,q);
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const gx=Math.max(0,Math.min(nx-1,x/w*nx-.5)),gy=Math.max(0,Math.min(ny-1,y/h*ny-.5)),ix=Math.floor(gx),iy=Math.floor(gy),jx=Math.min(nx-1,ix+1),jy=Math.min(ny-1,iy+1),fx=gx-ix,fy=gy-iy;
   const b=(bg[iy*nx+ix]*(1-fx)+bg[iy*nx+jx]*fx)*(1-fy)+(bg[jy*nx+ix]*(1-fx)+bg[jy*nx+jx]*fx)*fy;
   const i=(y*w+x)*4,v=.299*d[i]+.587*d[i+1]+.114*d[i+2],out=Math.round(Math.max(0,Math.min(255,255-(b-v)*Math.min(3,Math.max(1.5,400/b)))));
   d[i]=d[i+1]=d[i+2]=out;
 }
 ctx.putImageData(p,0,0);return c;
}

async function read(c,progress,status,glare=false){
 const ocr=await get(status);
 progress(.15);
 status('PaddleOCRで文字の位置を検出・認識しています…');
 const [r]=await ocr.predict(c,{textDetLimitSideLen:960,textDetLimitType:'max',textDetMaxSideLimit:2400,textDetBoxThresh:.5,textRecScoreThresh:0});
 let result=resultData(r);
 if(glare||!result.text||result.confidence<75||result.suspicious){
   const [retry]=await ocr.predict(localContrast(c),{textDetLimitSideLen:1536,textDetLimitType:'max',textDetMaxSideLimit:2400,textDetBoxThresh:.4,textRecScoreThresh:0});
   const other=resultData(retry);
   if(other.text&&(!result.text||other.confidence>result.confidence)){other.alternatives=result.text&&result.text!==other.text?[result.text]:[];result=other;}
   else if(other.text&&other.text!==result.text)result.alternatives=[other.text];
   if(result.alternatives.length)result.suspicious=true;
 }
 progress(1);return result;
}
async function dispose(){const o=instance;instance=null;if(o)await Promise.resolve(o.dispose()).catch(()=>{});}
root.HitomePaddle={read,dispose,resultData};
})(globalThis);
