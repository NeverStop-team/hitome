(function(root){
'use strict';
const F=root.HitomeFaces;
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
async function image(blob){let u=URL.createObjectURL(blob),im=new Image();try{im.src=u;await im.decode();let scale=Math.min(1,1600/Math.max(im.naturalWidth,im.naturalHeight)),c=canvas(Math.max(1,Math.round(im.naturalWidth*scale)),Math.max(1,Math.round(im.naturalHeight*scale)));c.getContext('2d',{willReadFrequently:true}).drawImage(im,0,0,c.width,c.height);return c;}finally{URL.revokeObjectURL(u);}}
const jpeg=c=>new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(Error('画像変換失敗')),'image/jpeg',.85));
function overlap(a,b){let x=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)),y=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)),i=x*y;return i/Math.max(1e-9,Math.min(a.w*a.h,b.w*b.h));}
function sameBox(a,b){return overlap(a,b)>.60&&Math.abs(a.x+a.w/2-b.x-b.w/2)<.40*Math.max(a.w,b.w)&&Math.abs(a.y+a.h/2-b.y-b.h/2)<.40*Math.max(a.h,b.h);}
function clip(b,w,h){let x=Math.max(0,b.x),y=Math.max(0,b.y),r=Math.min(w,b.x+b.w),d=Math.min(h,b.y+b.h);return {x,y,w:r-x,h:d-y};}
function add(list,b){let i=list.findIndex(a=>sameBox(a,b));if(i<0)list.push(b);else if(b.score>list[i].score)list[i]=b;}
function crop(c,b){let x=Math.floor(b.x),y=Math.floor(b.y),w=Math.max(1,Math.floor(b.w)),h=Math.max(1,Math.floor(b.h)),out=canvas(w,h);out.getContext('2d',{willReadFrequently:true}).drawImage(c,x,y,w,h,0,0,w,h);return {out,x,y,w,h};}
async function ssd(api,c,region,min=.55){let v=region?crop(c,region):{out:c,x:0,y:0,w:c.width,h:c.height};let found=await api.nets.ssdMobilenetv1.locateFaces(v.out,{minConfidence:min,maxResults:60});return found.map(f=>({...clip({x:f.box.x+v.x,y:f.box.y+v.y,w:f.box.width,h:f.box.height},c.width,c.height),score:f.score})).filter(b=>b.w>=20&&b.h>=20);}
async function detect(blob,header,video=false){
 let api=await F.load(),c=await image(blob),W=c.width,H=c.height,native=[];
 try{let arr=JSON.parse(header);if(root.HitomeFast.validBoxes(arr))native=arr.map(b=>({x:b[0]*W,y:b[1]*H,w:b[2]*W,h:b[3]*H}));}catch(e){}
 let full=await ssd(api,c,null,.55),candidates=[];
 for(let b of full){let agree=native.some(n=>sameBox(b,n));if(b.score>=.70||agree)add(candidates,{...b,agree});}
 // Validate detector-only candidates against a zoomed SSD crop rather than trusting an unscored rectangle.
 for(let n of native){if(candidates.some(b=>sameBox(b,n)))continue;
  let region=clip({x:n.x-n.w*.65,y:n.y-n.h*.65,w:n.w*2.3,h:n.h*2.3},W,H);
  let local=await ssd(api,c,region,.55);
  for(let b of local)if(sameBox(b,n))add(candidates,{...b,agree:true});
 }
 // Large photographs with distant faces benefit from a second, overlapping tiled pass.
 if(!video&&Math.max(W,H)>=1000&&(candidates.length===0||candidates.some(b=>Math.min(b.w,b.h)<Math.max(W,H)*.12))){
  for(let yy of [0,.40])for(let xx of [0,.40]){
   let region={x:Math.floor(xx*W),y:Math.floor(yy*H),w:Math.floor(W*.60),h:Math.floor(H*.60)};
   for(let b of await ssd(api,c,region,.70)){let agree=native.some(n=>sameBox(n,b))||full.some(n=>sameBox(n,b));if(b.score>=.78||agree)add(candidates,{...b,agree});}
  }
 }
 candidates=candidates.sort((a,b)=>b.score-a.score).slice(0,60);
 return extract(api,c,candidates);
}
async function extract(api,c,candidates){
 let W=c.width,H=c.height,out=[],candidateErrors=0;
 // A malformed or clipped detection must not discard other faces in the same image.
 for(let b of candidates){
  try{
   let detection=new api.FaceDetection(b.score,new api.Rect(b.x/W,b.y/H,b.w/W,b.h/H),{width:W,height:H});
   let result=await new api.DetectAllFaceLandmarksTask(Promise.resolve([{detection}]),c,false).withFaceDescriptors(),f=result[0];
   if(!f||!f.descriptor||f.descriptor.length!==128||!Array.from(f.descriptor).every(Number.isFinite))continue;
   let p=f.landmarks.positions;if(p.length!==68||!p.every(q=>Number.isFinite(q.x)&&Number.isFinite(q.y)))continue;
   let span=Math.hypot(p[36].x-p[45].x,p[36].y-p[45].y),depth=Math.hypot(p[30].x-p[8].x,p[30].y-p[8].y);
   if(span<b.w*.08||span>b.w*1.05||depth<b.h*.06||depth>b.h*.95)continue;
   let side=Math.max(b.w,b.h)*1.35,t=canvas(112,112),ctx=t.getContext('2d');
   ctx.fillStyle='#e7e8e3';ctx.fillRect(0,0,112,112);ctx.drawImage(c,b.x+b.w/2-side/2,b.y+b.h/2-side*.48,side,side,0,0,112,112);
   let q=Math.min(1,Math.min(b.w,b.h)/100)*.45+b.score*.45+(b.agree?.10:0);
   out.push({descriptor:Array.from(f.descriptor),confidence:b.score,quality:q,thumb:await jpeg(t),box:{x:b.x/W,y:b.y/H,w:b.w/W,h:b.h/H}});
  }catch(e){candidateErrors++;console.warn('Quality candidate failed',String(e));}
 }
 if(candidateErrors)throw Error('顔の特徴量生成に失敗: '+candidateErrors+'件');
 return out;
}
const valid=d=>Array.isArray(d)&&d.length===128&&d.every(Number.isFinite);
function score(desc,g){let ds=(g.samples||[]).filter(valid).map(s=>F.distance(desc,s)).sort((a,b)=>a-b);if(!ds.length)return Infinity;let n=Math.min(3,ds.length);return ds[0]*.65+ds.slice(0,n).reduce((a,b)=>a+b,0)/n*.35;}
function nearest(f,groups,used){let rank=[];for(let g of groups){if(used.has(g.id))continue;let d=score(f.descriptor,g);if(Number.isFinite(d))rank.push({id:g.id,d});}rank.sort((a,b)=>a.d-b.d);let a=rank[0],b=rank[1];return a&&a.d<=(f.quality<.48?.43:.49)&&(!b||b.d-a.d>=.045)?a.id:null;}
function assign(faces,state,idFactory){
 let used=new Set();
 for(let f of faces.sort((a,b)=>(b.quality||0)-(a.quality||0))){
  let id=nearest(f,state.list,used);
  if(!id){id=idFactory();let g={id,name:'',samples:[],qualities:[],thumb:f.thumb};state.index.set(id,state.list.length);state.list.push(g);state.changed.set(id,g);}
  let idx=state.index.get(id),g=state.list[idx];
  if(!state.changed.has(id)){g={...g,samples:g.samples.slice(),qualities:g.samples.map((_,i)=>g.qualities?.[i]??.55)};state.list[idx]=g;state.changed.set(id,g);}
  let q=f.quality||.5,ds=g.samples.map(s=>F.distance(f.descriptor,s)),close=Math.min(...ds);
  if(!g.samples.length||(q>=.48&&close>=.07)){
   if(g.samples.length<12){g.samples.push(f.descriptor);g.qualities.push(q);}
   else{let worst=g.qualities.indexOf(Math.min(...g.qualities));if(q>g.qualities[worst]+.12&&close<.44){g.samples[worst]=f.descriptor;g.qualities[worst]=q;}}
  }
  f.personId=id;used.add(id);
 }
 return faces;
}
function representatives(g){let all=(g.samples||[]).filter(valid);if(all.length<=3)return all;let first=all.reduce((best,d)=>all.reduce((s,v)=>s+F.distance(d,v),0)<all.reduce((s,v)=>s+F.distance(best,v),0)?d:best,all[0]);let near=all.filter(d=>d!==first).sort((a,b)=>F.distance(a,first)-F.distance(b,first));return [first,near[0],near[Math.floor(near.length/2)]].filter(Boolean);}
function pair(a,b){let ds=[];for(let x of a)for(let y of b)ds.push(F.distance(x,y));if(!ds.length)return Infinity;ds.sort((a,b)=>a-b);return ds[0]*.35+ds[Math.floor(ds.length/2)]*.65;}
async function reconcile(records,groups,progress=()=>{},cancelled=()=>false){
 let co=new Map();for(let r of records){let ids=[...new Set(r.faces.map(f=>f.personId))];for(let a of ids){if(!co.has(a))co.set(a,new Set());for(let b of ids)if(a!==b)co.get(a).add(b);}}
 let reps=groups.map(representatives),best=groups.map(()=>({i:-1,d:Infinity,second:Infinity}));
 for(let i=0;i<groups.length;i++){
  if(cancelled())throw Error('cancelled');
  for(let j=i+1;j<groups.length;j++){
   let a=groups[i],b=groups[j];if(co.get(a.id)?.has(b.id)||(a.name&&b.name&&a.name!==b.name))continue;
   let d=pair(reps[i],reps[j]);for(let [x,y] of [[i,j],[j,i]]){let v=best[x];if(d<v.d){v.second=v.d;v.d=d;v.i=y;}else if(d<v.second)v.second=d;}
  }
  if(i%16===0){progress(i,groups.length);await new Promise(r=>setTimeout(r,0));}
 }
 let mapping=new Map(),out=[];
 for(let i=0;i<groups.length;i++){let j=best[i].i;if(j<0||best[j].i!==i||mapping.has(groups[i].id)||mapping.has(groups[j].id))continue;
  let a=groups[i],b=groups[j],d=best[i].d,threshold=Math.min(reps[i].length,reps[j].length)<2?.39:.43;
  if(d>threshold||best[i].second-d<.045||best[j].second-d<.045)continue;
  let target=b.name&&!a.name?b:a,other=target===a?b:a;mapping.set(other.id,target.id);mapping.set(target.id,target.id);
  let samples=[],qualities=[];for(let g of [target,other])for(let k=0;k<(g.samples||[]).length;k++){if(samples.length>=12)break;samples.push(g.samples[k]);qualities.push(g.qualities?.[k]??.55);}
  out.push({...target,samples,qualities});
 }
 for(let g of groups)if(!mapping.has(g.id))out.push(g);
 return {records:records.map(r=>({...r,faces:r.faces.map(f=>({...f,personId:mapping.get(f.personId)||f.personId}))})),groups:out,merged:mapping.size/2};
}
function carryNames(groups,old){let named=old.filter(g=>g.name&&g.samples?.length),reps=groups.map(representatives),oldReps=named.map(representatives),claims=new Map();for(let i=0;i<groups.length;i++){let ranked=named.map((g,j)=>({g,d:pair(reps[i],oldReps[j])})).sort((a,b)=>a.d-b.d),a=ranked[0];if(a&&a.d<=.38&&(!ranked[1]||ranked[1].d-a.d>=.06)){let prev=claims.get(a.g.id);if(!prev||a.d<prev.d)claims.set(a.g.id,{i,d:a.d,name:a.g.name});}}let names=new Map([...claims.values()].map(v=>[v.i,v.name]));return groups.map((g,i)=>names.has(i)?{...g,name:names.get(i)}:g);}

let stats={items:0,nativeOnly:0,fullSSD:0,localSSD:0,tiles:0};
function decision(faces,groups){
 if(!faces.length)return 'verify';
 let used=new Set();
 for(let f of faces){
  if(!valid(f.descriptor)||f.quality<.63)return 'verify';
  let ranked=groups.filter(g=>!used.has(g.id)).map(g=>({id:g.id,d:score(f.descriptor,g)})).filter(x=>Number.isFinite(x.d)).sort((a,b)=>a.d-b.d);
  let a=ranked[0],b=ranked[1];
  // A well-separated existing identity needs no second detector.
  if(a&&a.d<=.40&&(!b||b.d-a.d>=.075)){used.add(a.id);continue;}
  // Clearly novel faces and ambiguous matches are validated once with SSD.
  return 'verify';
 }
 return 'accept';
}
async function adaptive(blob,header,video=false,groups=[]){
 stats.items++;
 let api=await F.load(),c=await image(blob),W=c.width,H=c.height,native=null;
 try{let arr=JSON.parse(header);if(root.HitomeFast.validBoxes(arr))native=arr.map(b=>({x:b[0]*W,y:b[1]*H,w:b[2]*W,h:b[3]*H,score:.76,agree:false}));}catch(e){}
 let first=[];
 if(native?.length){
  try{first=await extract(api,c,native);}catch(e){console.warn('Adaptive native candidate failed',String(e));}
  let small=native.some(b=>Math.min(b.w,b.h)<Math.max(44,Math.max(W,H)*.055));
  if(!small&&first.length===native.length&&decision(first,groups)==='accept'){stats.nativeOnly++;return first;}
 }
 // One full SSD pass at most, not the unconditional crop + tile cascade.
 stats.fullSSD++;let full=await ssd(api,c,null,.55),candidates=[];
 for(let b of full){let agree=native?.some(n=>sameBox(b,n))||false;if(b.score>=.70||agree)add(candidates,{...b,agree});}
 // Only retry a native-only small/uncertain face in a local crop. Bound the extra work.
 if(native){let missing=native.filter(n=>!candidates.some(b=>sameBox(b,n))).sort((a,b)=>a.w*a.h-b.w*b.h).slice(0,2);
  for(let n of missing){stats.localSSD++;let region=clip({x:n.x-n.w*.65,y:n.y-n.h*.65,w:n.w*2.3,h:n.h*2.3},W,H);
   for(let b of await ssd(api,c,region,.55))if(sameBox(b,n))add(candidates,{...b,agree:true});}
 }
 // No four-tile sweep on empty photos; only when there is evidence of a distant group.
 if(!video&&Math.max(W,H)>=1000&&candidates.length>=2&&candidates.some(b=>Math.min(b.w,b.h)<Math.max(W,H)*.065)){
  for(let yy of [0,.40])for(let xx of [0,.40]){stats.tiles++;let region={x:Math.floor(xx*W),y:Math.floor(yy*H),w:Math.floor(W*.60),h:Math.floor(H*.60)};
   for(let b of await ssd(api,c,region,.70)){let agree=native?.some(n=>sameBox(n,b))||full.some(n=>sameBox(n,b));if(b.score>=.78||agree)add(candidates,{...b,agree});}}
 }
 candidates.sort((a,b)=>b.score-a.score);
 let output=[],remaining=[];
 for(let b of candidates.slice(0,60)){
  // Reuse an already calculated descriptor when the verified box is nearly identical.
  let prior=first.find(f=>{let p={x:f.box.x*W,y:f.box.y*H,w:f.box.w*W,h:f.box.h*H};return sameBox(p,b)&&Math.abs(p.w-b.w)<b.w*.12&&Math.abs(p.h-b.h)<b.h*.12&&Math.abs(p.x-b.x)<b.w*.08&&Math.abs(p.y-b.y)<b.h*.08;});
  if(prior){let quality=Math.min(1,Math.min(b.w,b.h)/100)*.45+b.score*.45+(b.agree?.10:0);output.push({...prior,quality,confidence:b.score});}else remaining.push(b);
 }
 return output.concat(await extract(api,c,remaining));
}
root.HitomeQuality={detect,adaptive,decision,assign,nearest,reconcile,carryNames,sameBox,pair,stats:()=>({...stats})};
})(globalThis);