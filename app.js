'use strict';
const $=id=>document.getElementById(id), now=new Date(),pad=n=>String(n).padStart(2,'0');
$('year').value=now.getFullYear();$('month').value=now.getMonth()+1;
let torchOn=false,torchChanging=false,torchUntil=0;let selected=null,lastFrame=null,previewUrl=null,events=[],busy=false,worker=null,workerPromise=null,stream=null,opening=false,tick=0,prev=null,stable=0,frames=[],generation=0,workerLang='';
const mode=()=>$('mode').value, isPaddle=()=>mode()==='paddle', isText=()=>mode()!=='schedule', language=()=>mode()==='japanese'?'jpn':'jpn+eng';
const status=s=>$('status').textContent=s, hint=s=>$('cameraHint').textContent=s;
function canvas(w,h){let c=document.createElement('canvas');c.width=w;c.height=h;return c;}
function lock(v){busy=v;for(let id of ['file','camera','sample','capture','parse','add','clear','download','year','month','raw','mode','nameBand','auto'])$(id).disabled=v;$('ocr').disabled=v||(!selected&&!lastFrame);$('download').disabled=v||!events.length;$('progress').hidden=!v;if(v)$('progress').value=0;}
function choose(file){if(busy||!file||!file.type.startsWith('image/'))return;stopCamera();$('captureNotice').hidden=true;selected=file;lastFrame=null;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(file);$('preview').src=previewUrl;$('preview').hidden=false;$('ocr').disabled=false;status('写真を選択しました。');}
$('file').onchange=e=>{choose(e.target.files[0]);e.target.value=''};$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=e=>{e.preventDefault();choose(e.dataTransfer.files[0])};
async function fileCanvas(file){let u=URL.createObjectURL(file),im=new Image();try{im.src=u;await im.decode();let k=Math.min(1,(isText()?2400:1800)/Math.max(im.naturalWidth,im.naturalHeight)),c=canvas(Math.round(im.naturalWidth*k),Math.round(im.naturalHeight*k));c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c;}finally{URL.revokeObjectURL(u)}}
function pixels(c){let a=c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height);return HitomeOCR.gray(a.data,c.width,c.height);}
function cellCanvas(im){let c=canvas(im.w,im.h),ctx=c.getContext('2d'),p=ctx.createImageData(im.w,im.h);for(let i=0;i<im.a.length;i++){let k=i*4;p.data[k]=p.data[k+1]=p.data[k+2]=im.a[i];p.data[k+3]=255}ctx.putImageData(p,0,0);return c;}
function loadOCR(){return new Promise((resolve,reject)=>{if(window.Tesseract)return resolve();let s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('認識エンジンの取得に失敗'))};document.head.append(s)})}
async function getWorker(lang=language()){if(workerPromise)return workerPromise;if(worker&&workerLang===lang)return worker;if(worker){await worker.terminate();worker=null;workerLang='';}workerPromise=(async()=>{await loadOCR();worker=await Tesseract.createWorker(lang,1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js',logger:m=>{if(busy&&m.status==='loading language traineddata')status('認識モデルを取得中… '+Math.round((m.progress||0)*100)+'%')}});workerLang=lang;return worker;})();try{return await workerPromise;}finally{workerPromise=null}}

// Keep the original colors and framing for ordinary text. Only the table
// detector uses the colored-annotation removal in HitomeOCR.gray.
function textImage(src,center=false){
 let x=center?Math.round(src.width*.1):0,y=center?Math.round(src.height*.16):0,w=src.width-2*x,h=src.height-2*y;
 let k=Math.min(2,2400/Math.max(w,h)),out=canvas(Math.round(w*k)+32,Math.round(h*k)+32),ctx=out.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(src,x,y,w,h,16,16,out.width-32,out.height-32);
 let p=ctx.getImageData(16,16,out.width-32,out.height-32),hist=new Uint32Array(256);
 for(let i=0;i<p.data.length;i+=4){let v=Math.round(.299*p.data[i]+.587*p.data[i+1]+.114*p.data[i+2]);hist[v]++;}
 let total=p.width*p.height,lo=0,hi=255,n=0;for(;lo<255;lo++){n+=hist[lo];if(n>=total*.02)break;}n=0;for(;hi>0;hi--){n+=hist[hi];if(n>=total*.02)break;}
 if(hi-lo>28){for(let i=0;i<p.data.length;i+=4){let v=Math.round(.299*p.data[i]+.587*p.data[i+1]+.114*p.data[i+2]);v=Math.max(0,Math.min(255,Math.round((v-lo)*255/(hi-lo))));p.data[i]=p.data[i+1]=p.data[i+2]=v;}ctx.putImageData(p,16,16);}return out;
}

// Identify only long, thin, nearly continuous straight strokes. Short kanji
// strokes are retained. Run on a copy so the unmodified image remains available.
function borderMask(g,w,h){
 const mask=new Uint8Array(w*h);
 function axis(vertical){const major=vertical?h:w,minor=vertical?w:h,flags=new Uint8Array(minor), spans=[];
 for(let p=0;p<minor;p++){let start=-1,last=-1,best=0,bs=0,be=0;for(let q=0;q<major;q++){const i=vertical?q*w+p:p*w+q;if(g[i]<125){if(start<0||q-last>3)start=q;last=q;if(q-start+1>best){best=q-start+1;bs=start;be=q;}}}if(best>=major*.62){flags[p]=1;spans[p]=[bs,be];}}
 for(let p=0;p<minor;){if(!flags[p]){p++;continue;}let e=p+1;while(e<minor&&flags[e])e++;if(e-p<=Math.max(3,Math.round(minor*.025))){for(let k=p;k<e;k++){let [s,t]=spans[k];for(let q=s;q<=t;q++)mask[vertical?q*w+k:k*w+q]=1;}}p=e;}
 }
 axis(false);axis(true);return mask;
}
function withoutBorders(src){const out=canvas(src.width,src.height),ctx=out.getContext('2d',{willReadFrequently:true});ctx.drawImage(src,0,0);let p=ctx.getImageData(0,0,out.width,out.height),g=new Uint8Array(out.width*out.height);for(let i=0;i<g.length;i++){let j=i*4;g[i]=Math.round(.299*p.data[j]+.587*p.data[j+1]+.114*p.data[j+2]);}let mask=borderMask(g,out.width,out.height);for(let i=0;i<mask.length;i++)if(mask[i]){let j=i*4;p.data[j]=p.data[j+1]=p.data[j+2]=255;}ctx.putImageData(p,0,0);return out;}
const latin=/[A-Za-zＡ-Ｚａ-ｚ]/u;
const latinBlacklist='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ';
function centerBand(src){let x=Math.round(src.width*.06),y=Math.round(src.height*.30),w=src.width-2*x,h=src.height-2*y,out=canvas(w,h);out.getContext('2d').drawImage(src,x,y,w,h,0,0,w,h);return out;}

function textScore(d,preferJapanese=false){let s=String(d?.text||'').trim(),chars=Array.from(s).filter(c=>!/\s/.test(c));if(!chars.length)return -Infinity;let good=chars.filter(c=>/[\p{L}\p{N}]/u.test(c)).length,jp=chars.filter(c=>/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(c)).length;let conf=Number(d.confidence);if(!Number.isFinite(conf))conf=0;return conf+12*good/chars.length+Math.min(6,Math.log2(good+1)*2)-(preferJapanese&&jp===0?30:0)-(preferJapanese?chars.filter(c=>latin.test(c)).length/chars.length*65:0);}
async function readText(w,c,progress,preferJapanese=false){
 let candidates=[],run=async(im,psm,strict=false)=>{await w.setParameters({tessedit_pageseg_mode:String(psm),tessedit_char_whitelist:'',tessedit_char_blacklist:strict?latinBlacklist:'',user_defined_dpi:'300'});let {data}=await w.recognize(im);candidates.push(data);};
 let cleaned=withoutBorders(textImage(c));
 await run(c,11);progress(.18);
 await run(cleaned,6,preferJapanese);progress(.36);
 await run(cleaned,11,preferJapanese);progress(.54);
 await run(withoutBorders(textImage(c,true)),preferJapanese?7:11,preferJapanese);progress(.72);
 if(preferJapanese){await run(cleaned,7,true);progress(.88);}else{await run(textImage(c),6);progress(.88);}
 let best=candidates.reduce((a,b)=>textScore(b,preferJapanese)>textScore(a,preferJapanese)?b:a);
 let alternatives=[...new Set(candidates.map(d=>String(d.text||'').trim()).filter(s=>s&&s!==String(best.text||'').trim()))].slice(0,4);
 progress(1);return {text:best.text||'',confidence:best.confidence,score:textScore(best,preferJapanese),alternatives,suspicious:preferJapanese&&latin.test(best.text||'')};
}

async function readFrame(c,progress){if(isPaddle())return HitomePaddle.read(c,progress,status,glareInfo(HitomeScan.measure(c)).likely);let w=await getWorker();if(isText())return readText(w,c,progress,mode()==='japanese');let recognize=async(im,kind,psm=7)=>{await w.setParameters({tessedit_pageseg_mode:String(psm),tessedit_char_blacklist:'',tessedit_char_whitelist:kind==='date'?'0123456789/.-':kind==='weekday'?'月火水木金土日':kind==='time'?'0123456789:-~':''});return (await w.recognize(cellCanvas(im))).data;};
let result=await HitomeOCR.scan(pixels(c),recognize,progress);if(result?.rows?.length)return {rows:result.rows};return readText(w,c,progress,false);}
function preview(c){c.toBlob(b=>{if(!b)return;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(b);$('preview').src=previewUrl;$('preview').hidden=false;},'image/jpeg',.92)}
async function recognizeFrames(list){if(busy||!list||(Array.isArray(list)&&!list.length))return;lock(true);try{if(typeof list==='function'){status('撮影完了。保存した画像を準備しています…');await new Promise(resolve=>{let timer=setTimeout(resolve,100);if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);resolve();}));});list=list();}status('認識エンジンを準備中…');if(isPaddle()){if(worker){await worker.terminate().catch(()=>{});worker=null;workerLang='';}}else{await HitomePaddle.dispose();await getWorker();}let results=[];for(let i=0;i<list.length;i++){status('画像 '+(i+1)+' / '+list.length+' を解析中…');let r=await readFrame(list[i],p=>{$('progress').value=(i+p)/list.length;status((isText()?'文字を読み取り中 ':'予定表を読み取り中 ')+Math.round((i+p)/list.length*100)+'%')});results.push(r);}
let tables=results.filter(r=>r.rows?.length);if(tables.length){let rows=tables[0].rows;if(tables.length>1)rows=HitomeScan.merge(rows,tables[1].rows);$('alternatives').hidden=true;$('raw').value=['日付 | 曜日 | 時間 | 内容 | 場所 | メモ',...rows.map(r=>[r.date||'?',r.weekday||'?',r.start?(r.start+(r.end?'–'+r.end:'')):'?',r.title||'?',r.location,r.memo].map(x=>String(x||'').replace(/\|/g,'｜')).join(' | '))].join('\n');extract();rows.forEach((r,i)=>{if(events[i]&&r.needsReview)events[i].needsReview=true});render();status(rows.length+'件を認識しました。'+(tables.length>1?'2枚の結果を照合しました。':'')+' 内容を確認してください。');}
else{let best=results.reduce((a,b)=>(b.score??-Infinity)>(a.score??-Infinity)?b:a);if(isPaddle()&&results.length>1){const other=results.filter(r=>r!==best&&r.text?.trim()&&r.text.trim()!==best.text?.trim());best={...best,alternatives:[...new Set([...(best.alternatives||[]),...other.map(r=>r.text.trim())])],suspicious:best.suspicious||other.length>0};}$('raw').value=best.text||'';$('alternatives').textContent=best.alternatives?.length?'別の認識候補（原稿と照合）：\n'+best.alternatives.join('\n────────\n'):'';$('alternatives').hidden=!best.alternatives?.length;if(!isText())extract();$('rawDetails').open=true;let low=best.suspicious||!best.text?.trim()||Number(best.confidence)<55||(mode()==='japanese'&&!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(best.text));status((isPaddle()?'PaddleOCR：':'')+(low?'文字を正確に読み取れなかった可能性があります。原稿と照合してください。':isText()?'文字を読み取りました。認識結果を確認してください。':'通常の文字認識を行いました。結果を確認してください。'));}}
catch(e){console.error(e);status(isPaddle()?'PaddleOCRを起動または実行できませんでした。初回の通信・端末の空きメモリを確認してください。旧文字認識モードでも試せます。':'読み取りに失敗しました。通信状態や画像を確認してください。');if(isPaddle())await HitomePaddle.dispose();if(worker){await worker.terminate().catch(()=>{});worker=null;}}
finally{lock(false);stopCamera();}}
$('ocr').onclick=async()=>{if(busy||(!selected&&!lastFrame))return;try{let c=selected?await fileCanvas(selected):lastFrame;if(!busy)await recognizeFrames([c]);}catch(e){status('画像を開けませんでした。')}};

function torchSupported(track){try{const t=track?.getCapabilities?.().torch;return t===true||(Array.isArray(t)&&t.includes(true));}catch(e){return false;}}
function torchUI(track=null){const button=$('torch');button.disabled=busy||torchChanging||!torchSupported(track);button.textContent=torchOn?'ライト ON':'ライト OFF';button.setAttribute('aria-pressed',String(torchOn));$('torchHelp').textContent=track&&!torchSupported(track)?'このカメラではライトを操作できません。':'';}
async function changeTorch(track,on){
 if(!torchSupported(track)||track.readyState!=='live')return false;
 const base=track.getConstraints?.()||{},advanced=(base.advanced||[]).map(v=>{let o={...v};delete o.torch;return o;}).filter(v=>Object.keys(v).length);
 await track.applyConstraints({...base,advanced:[...advanced,{torch:on}]});
 const actual=track.getSettings?.().torch;
 return typeof actual==='boolean'?actual===on:true;
}
async function toggleTorch(){
 const track=stream?.getVideoTracks()[0],g=generation;if(torchChanging||busy||!torchSupported(track))return;
 torchChanging=true;stable=0;prev=null;frames=[];torchUI(track);
 try{const next=!torchOn;if(!await changeTorch(track,next))throw Error('Torch setting rejected');if(g!==generation)return;torchOn=next;torchUntil=Date.now()+450;}
 catch(e){if(g===generation){$('torchHelp').textContent='ライトを変更できませんでした。';console.warn(e);}}
 finally{if(g===generation){torchChanging=false;stable=0;prev=null;frames=[];const message=$('torchHelp').textContent;torchUI(track);if(message)$('torchHelp').textContent=message;}}
}

function releaseStream(s){const tracks=s?.getTracks?.()||[];for(const t of tracks){try{t.stop();}catch(e){console.warn('Track stop failed',e);}}return tracks;}
function stopCamera(){
 generation++;clearTimeout(tick);tick=0;torchOn=false;torchChanging=false;torchUntil=0;torchUI();
 const video=$('video'),attached=video.srcObject,owned=stream;stream=null;
 const tracks=[...releaseStream(owned),...(attached&&attached!==owned?releaseStream(attached):[])];
 try{video.pause();}catch(e){}
 video.srcObject=null;video.removeAttribute('src');try{video.load();}catch(e){}
 const overlay=$('overlay');overlay.getContext('2d').clearRect(0,0,overlay.width,overlay.height);
 $('live').hidden=true;prev=null;stable=0;frames=[];
 const released=tracks.every(t=>t.readyState==='ended');
 if(!released)console.warn('Camera track still active');
 return released;
}
function overlay(m){let c=$('overlay'),v=$('video'),w=v.clientWidth,h=v.clientHeight;if(!w||!h)return;c.width=w;c.height=h;let ctx=c.getContext('2d'),ratio=Math.min(w/v.videoWidth,h/v.videoHeight),vw=v.videoWidth*ratio,vh=v.videoHeight*ratio,x0=(w-vw)/2,y0=(h-vh)/2;ctx.clearRect(0,0,w,h);if(!m?.quad)return;ctx.beginPath();m.quad.forEach(([x,y],i)=>{let a=x0+x*vw,b=y0+y*vh;i?ctx.lineTo(a,b):ctx.moveTo(a,b)});ctx.closePath();ctx.strokeStyle=stable>=3?'#77efab':'#ffffff';ctx.fillStyle='rgba(107,230,157,.09)';ctx.lineWidth=2;ctx.fill();ctx.stroke();}

// A lightweight readiness heuristic, not OCR: enough contrast and local
// edges near the center to avoid auto-capturing a blank wall or sheet.

function glareInfo(m){
 if(!m?.pixels||m.width<40||m.height<30)return {likely:false,score:0};
 const {pixels:p,width:w,height:h}=m;
 const nx=8,ny=6,tiles=[];
 for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
   let sum=0,bright=0,edge=0,n=0;
   for(let j=Math.floor(y*h/ny)+2;j<Math.floor((y+1)*h/ny)-2;j++)for(let i=Math.floor(x*w/nx)+2;i<Math.floor((x+1)*w/nx)-2;i++){
     const k=j*w+i,v=p[k];sum+=v;bright+=v>=247?1:0;edge+=Math.abs(p[k+1]-p[k-1])+Math.abs(p[k+w]-p[k-w])>38?1:0;n++;
   }
   tiles.push({mean:sum/Math.max(1,n),bright:bright/Math.max(1,n),edge:edge/Math.max(1,n)});
 }
 let score=0;
 for(let y=1;y<ny-1;y++)for(let x=1;x<nx-1;x++){
   const t=tiles[y*nx+x];if(t.bright<.70||t.edge>.07)continue;
   const ns=[tiles[y*nx+x-1],tiles[y*nx+x+1],tiles[(y-1)*nx+x],tiles[(y+1)*nx+x]];
   if(ns.filter(q=>t.mean-q.mean>18&&q.bright<.55).length>=2&&ns.some(q=>q.edge>.055))score+=t.bright;
 }
 return {likely:score>=.70,score};
}

function textReady(m){
 if(!m||m.mean<55||m.mean>248||m.sharp<90)return false;
 const {pixels:p,width:w,height:h}=m;let edges=0,n=0,lo=255,hi=0;
 for(let y=Math.max(1,Math.floor(h*.25));y<Math.min(h-1,Math.ceil(h*.75));y++)for(let x=Math.max(1,Math.floor(w*.1));x<Math.min(w-1,Math.ceil(w*.9));x++){
  let i=y*w+x,v=p[i];lo=Math.min(lo,v);hi=Math.max(hi,v);n++;
  if(Math.abs(p[i+1]-p[i-1])+Math.abs(p[i+w]-p[i-w])>45)edges++;
 }
 return n>0&&hi-lo>55&&edges/n>.012;
}
function liveTick(g){
 if(g!==generation||!stream||busy)return;
 const v=$('video');
 if(torchChanging||Date.now()<torchUntil){tick=setTimeout(()=>liveTick(g),160);return;}
 if(v.readyState>=2){try{
   const m=HitomeScan.measure(v),motion=HitomeScan.movement(prev,m),text=isText(),auto=$('auto').checked;
   const glare=glareInfo(m);let good=!!m&&!glare.likely&&(text?textReady(m):!!m.quad&&m.mean>70&&m.sharp>90)&&motion<6;
   stable=good?stable+1:0;if(!good||!auto)frames=[];
   if(good&&auto&&stable%2===1){const c=HitomeScan.snapshot(v,text?2400:1800);frames.push({c,quad:text?null:m.quad,quality:m.sharp/(1+glare.score*2)});if(frames.length>3)frames.shift();}
   if(text){
     const ov=$('overlay'),ww=v.clientWidth,hh=v.clientHeight;if(ww&&hh){ov.width=ww;ov.height=hh;const ctx=ov.getContext('2d');if(mode()==='japanese'&&$('nameBand').checked){const k=Math.min(ww/v.videoWidth,hh/v.videoHeight),vw=v.videoWidth*k,vh=v.videoHeight*k;if(Number.isFinite(vw)&&Number.isFinite(vh)){ctx.strokeStyle='#80e8a6';ctx.lineWidth=2;ctx.strokeRect((ww-vw)/2+vw*.06,(hh-vh)/2+vh*.30,vw*.88,vh*.40);}}}
     hint(glare.likely?'光の反射か白飛びの可能性があります。少し角度を変えてください。':!auto?'撮影ボタンを押すとすぐにカメラが閉じます。':stable>=1?'自動撮影の準備中…':'文字を中央に大きく映してください。手動撮影もできます。');
   }else{overlay(m);hint(glare.likely?'光の反射か白飛びの可能性があります。少し角度を変えてください。':!m?.quad?'紙全体を画面に入れてください。':m.mean<=70?'少し明るい場所で撮影してください。':m.sharp<=90?'ピントを合わせてください。':stable>=1?'自動撮影の準備中…':'紙全体を映してください。手動撮影もできます。');}
   prev=m;
   if(auto&&stable>=3&&frames.length>=2){capture(true);return;}
 }catch(e){console.warn(e);hint('自動検出できません。撮影ボタンを押してください。');}}
 tick=setTimeout(()=>liveTick(g),160);
}
async function capture(auto=false){
 if(busy||torchChanging||!stream||$('video').readyState<2)return;
 clearTimeout(tick);
 let saved=auto?frames.slice().sort((a,b)=>b.quality-a.quality).slice(0,2):[];
 try{
   if(!saved.length)saved.push({c:HitomeScan.snapshot($('video'),isText()?2400:1800),quad:null,manual:true});
   if(!saved[0].c.width||!saved[0].c.height)throw Error('Empty snapshot');
 }catch(e){stopCamera();status('撮影できませんでした。カメラを開き直してください。');return;}
 // The canvas owns its pixels; do not keep the camera running during OCR.
 lastFrame=saved[0].c;selected=null;
 const released=stopCamera();
 $('captureNotice').textContent=released?'撮影完了・カメラ停止済み。スマホを動かして大丈夫です。':'撮影完了。画像認識はカメラ映像に依存しません。';
 $('captureNotice').hidden=false;
 if(typeof navigator.vibrate==='function'){try{navigator.vibrate(35);}catch(e){}}
 preview(lastFrame);
 await recognizeFrames(()=>{
   if(!isText())for(let f of saved)if(f.manual){f.quad=HitomeScan.measure(f.c)?.quad;}
   let list=saved.map(f=>isText()?(mode()==='japanese'&&$('nameBand').checked?centerBand(f.c):f.c):HitomeScan.rectify(f.c,f.quad));
   if(!isText()&&saved[0].quad&&!auto)list.push(saved[0].c);
   return list;
 });
}
$('camera').onclick=async()=>{if(busy||opening)return;if(!navigator.mediaDevices?.getUserMedia){status('カメラを使用するにはHTTPSで開いてください。');return;}opening=true;$('camera').disabled=true;stopCamera();$('captureNotice').hidden=true;let g=generation;try{const acquired=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1440}}});if(g!==generation){releaseStream(acquired);return;}stream=acquired;torchUI(stream.getVideoTracks()[0]);$('live').hidden=false;$('autoLabel').hidden=false;$('video').srcObject=stream;await $('video').play();if(g!==generation||!stream)return;hint('紙全体を画面に入れてください。');liveTick(g);}catch(e){stopCamera();status('カメラを起動できませんでした。ブラウザのカメラ許可を確認してください。');}finally{opening=false;$('camera').disabled=busy;}};
$('mode').onchange=()=>{stopCamera();$('nameBandLabel').hidden=mode()!=='japanese';$('alternatives').hidden=true;$('raw').value='';$('rawDetails').open=isText();if(isPaddle())status('PaddleOCR：文字の位置を自動検出する別モデルです。初回はモデルの取得が必要です。同じ写真で比較できます。');else if(isText())status('文字認識モード：名札・看板など。カメラで文字を大きく映してください。');else status('予定表モード：紙全体を映してください。');};$('torch').onclick=toggleTorch;$('auto').onchange=()=>{stable=0;prev=null;frames=[];};$('capture').onclick=()=>capture(false);$('stop').onclick=stopCamera;window.addEventListener('pagehide',()=>{stopCamera();HitomePaddle.dispose();if(worker)worker.terminate().catch(()=>{});worker=null;});document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera()});
function validDate(y,m,d){if(!Number.isInteger(y)||y<1900||y>2100||m<1||m>12||d<1||d>31)return '';let t=new Date(y,m-1,d);return t.getMonth()===m-1&&t.getDate()===d?y+'-'+pad(m)+'-'+pad(d):'';}
function parseTable(text,year){let out=[],skipped=0;for(let line of text.split(/\r?\n/)){if(!line.trim()||/^日付\s*\|/.test(line))continue;let cells=line.split(/\s*\|\s*/);if(cells.length!==6){skipped++;continue}let [d,weekday,t,title,location,memo]=cells,m=d.match(/^(\d{1,2})\/(\d{1,2})$/),date=m?validDate(year,+m[1],+m[2]):'',ts=HitomeOCR.times(t),mismatch=date&&/^[月火水木金土日]$/.test(weekday)&&'日月火水木金土'[new Date(date+'T12:00:00').getDay()]!==weekday;out.push({title:title==='?'?'':title,date,start:ts[0]||'',end:ts[1]||'',allDay:false,location,memo,weekday,needsReview:!date||!ts[0]||!ts[1]||title==='?'||!title||mismatch});}return {out,skipped};}
function parseText(text,year,month){let out=[],lastDate='',skipped=0;for(let line of text.normalize('NFKC').split(/\r?\n/)){line=line.trim();if(!line)continue;let m=line.match(/(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日/)||line.match(/(?:(\d{4})[\/.\-])?(\d{1,2})[\/.\-](\d{1,2})(?!\d)/),date='';if(m){year=+(m[1]||year);month=+m[2];date=validDate(year,month,+m[3]);line=line.replace(m[0],' ');if(!date){skipped++;continue}}else{let header=line.match(/^(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月(?:\s*(?:予定|行事|シフト).*)?$/);if(header){year=+(header[1]||year);month=+header[2];lastDate='';continue}let day=line.match(/^(\d{1,2})\s*日(?:\s|\(|$)/);if(day){date=validDate(year,month,+day[1]);line=line.replace(day[0],' ');if(!date){skipped++;continue}}}
line=line.replace(/\([月火水木金土日](?:曜(?:日)?)?\)/g,' ').trim();if(date)lastDate=date;const times=[];line=line.replace(/(午前|午後)?\s*(\d{1,2})\s*(?::\s*(\d{2})|時(?:\s*(\d{1,2})\s*分)?)/g,(_,ap,h,mi,mj)=>{h=+h;let min=+(mi||mj||0);if(ap==='午後'&&h<12)h+=12;if(ap==='午前'&&h===12)h=0;if(h<24&&min<60)times.push(pad(h)+':'+pad(min));return ' '});let title=line.replace(/^[\s:：・〜～~–—-]+|[\s:：・〜～~–—-]+$/g,'').replace(/\s+[〜～~–—-]\s+/g,' ').replace(/\s{2,}/g,' ').trim();if(!date&&!(lastDate&&times.length)){skipped++;continue}if(!title&&!times.length)continue;out.push({title:title||'予定',date:date||lastDate,start:times[0]||'',end:times[1]||'',allDay:!times.length})}return {out,skipped};}
function make(tag,attrs={},txt=''){let e=document.createElement(tag);Object.assign(e,attrs);if(txt)e.textContent=txt;return e;}
function render(){let root=$('events');root.replaceChildren();$('count').textContent=events.length+'件';$('download').disabled=busy||!events.length;if(!events.length){root.append(make('div',{className:'empty'},'読み取った予定がここに表示されます。'));return}events.forEach((ev,i)=>{let box=make('div',{className:'event'}),title=make('input',{value:ev.title,className:'eventtitle',placeholder:'予定の名前'});title.setAttribute('aria-label','予定名');title.oninput=()=>ev.title=title.value;box.append(title);let fields=make('div',{className:'fields'});function field(parent,label,key,type='text'){let l=make('label',{},label),inp=make('input',{type,value:ev[key]||''});inp.oninput=()=>ev[key]=inp.value;l.append(inp);parent.append(l);}field(fields,'日付','date','date');let wrap=make('label',{},'終日 '),check=make('input',{type:'checkbox',checked:!!ev.allDay});check.onchange=()=>{ev.allDay=check.checked;render()};wrap.append(check);fields.append(wrap);if(!ev.allDay){field(fields,'開始','start','time');field(fields,'終了（任意）','end','time');}box.append(fields);if(ev.weekday&&ev.weekday!=='?')box.append(make('small',{className:'hint'},'原稿の曜日：'+ev.weekday));if(ev.needsReview)box.append(make('p',{className:'warning'},'要確認：原稿と日付・曜日・認識結果を照合してください。'));field(box,'場所','location');field(box,'メモ','memo');let b=make('button',{},'削除');b.onclick=()=>{if(!busy){events.splice(i,1);render()}};box.append(b);root.append(box);});}
function extract(){let raw=$('raw').value,parsed=/^日付\s*\|/.test(raw.trim())?parseTable(raw,+$('year').value):parseText(raw,+$('year').value,+$('month').value);events=parsed.out;render();$('parseinfo').textContent=events.length+'件抽出しました。'+(parsed.skipped?' 日付などを特定できない行を'+parsed.skipped+'件スキップしました。':'')+' 内容を確認してください。';}
$('copyText').onclick=async()=>{try{await navigator.clipboard.writeText($('raw').value);status('認識した文字をコピーしました。');}catch(e){$('raw').focus();$('raw').select();status('文字を選択しました。端末のコピー機能を使用してください。');}};$('parse').onclick=extract;$('sample').onclick=()=>{$('raw').value=$('year').value+'年4月\n4月12日 10:00〜11:30 入学説明会\n4月15日 健康診断\n4月20日 13:00〜14:00 保護者面談';extract()};
$('add').onclick=()=>{events.push({title:'',date:validDate(now.getFullYear(),now.getMonth()+1,now.getDate()),start:'09:00',end:'10:00',allDay:false});render()};
$('clear').onclick=()=>{if(events.length&&confirm('予定をすべて削除しますか？')){events=[];render();}};
const esc=s=>String(s).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
function nextDay(s){const [y,m,d]=s.split('-').map(Number),t=new Date(y,m-1,d+1);return ''+t.getFullYear()+pad(t.getMonth()+1)+pad(t.getDate());}
function fold(s){let result='',n=0;for(const c of s){let b=new TextEncoder().encode(c).length;if(n+b>75){result+='\r\n ';n=1;}result+=c;n+=b;}return result;}
function toICS(es){let rows=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Hitome//Calendar//JA','CALSCALE:GREGORIAN'];for(let e of es){let d=e.date.replaceAll('-',''),stamp=new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';rows.push('BEGIN:VEVENT','UID:'+(globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2))+'@hitome.local','DTSTAMP:'+stamp,'SUMMARY:'+esc(e.title));if(e.location)rows.push('LOCATION:'+esc(e.location));if(e.memo)rows.push('DESCRIPTION:'+esc(e.memo));if(e.allDay)rows.push('DTSTART;VALUE=DATE:'+d,'DTEND;VALUE=DATE:'+nextDay(e.date));else{rows.push('DTSTART:'+d+'T'+e.start.replace(':','')+'00');if(e.end)rows.push('DTEND:'+d+'T'+e.end.replace(':','')+'00');}rows.push('END:VEVENT');}rows.push('END:VCALENDAR');return rows.map(fold).join('\r\n')+'\r\n';}
$('download').onclick=()=>{if(events.some(e=>!e.title.trim()||!e.date||(!e.allDay&&(!e.start||(e.end&&e.end<=e.start))))){$('parseinfo').textContent='予定名・日付・開始・終了時刻を確認してください。';return;}if(events.some(e=>e.needsReview)&&!confirm('確認が必要と判定された予定があります。原稿と照合して保存しますか？'))return;let u=URL.createObjectURL(new Blob([toICS(events)],{type:'text/calendar;charset=utf-8'})),a=make('a',{href:u,download:'hitome.ics'});a.click();setTimeout(()=>URL.revokeObjectURL(u),5000);$('parseinfo').textContent='カレンダーファイルを作成しました。';};
let installPrompt;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true;}};window.addEventListener('appinstalled',()=>{$('install').hidden=true});if('serviceWorker' in navigator&&location.protocol!=='file:')window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(console.warn));render();