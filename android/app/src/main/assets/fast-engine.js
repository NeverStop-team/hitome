(function(root){
'use strict';
const F=root.HitomeFaces;
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
async function image(blob){let u=URL.createObjectURL(blob),im=new Image();try{im.src=u;await im.decode();let s=Math.min(1,1600/Math.max(im.naturalWidth,im.naturalHeight)),c=canvas(Math.max(1,Math.round(im.naturalWidth*s)),Math.max(1,Math.round(im.naturalHeight*s)));c.getContext('2d',{willReadFrequently:true}).drawImage(im,0,0,c.width,c.height);return c;}finally{URL.revokeObjectURL(u);}}
const jpeg=c=>new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(Error('画像変換失敗')),'image/jpeg',.85));
function validBoxes(boxes){return Array.isArray(boxes)&&boxes.length<=60&&boxes.every(b=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]>=0&&b[1]>=0&&b[2]>0&&b[3]>0&&b[0]+b[2]<=1.000001&&b[1]+b[3]<=1.000001);}
let fallbackCount=0,nativeCount=0,broken=false;
async function detect(blob,header,fast){
 if(!fast)return F.detect(blob);
 if(!broken&&header!==null){
  try{
   let boxes=JSON.parse(header);if(!validBoxes(boxes))throw Error('Invalid native boxes');
   if(!boxes.length){nativeCount++;return [];}
   let api=await F.load(),c=await image(blob);
   let parents=boxes.map(b=>({detection:new api.FaceDetection(.55,new api.Rect(...b),{width:c.width,height:c.height})}));
   // Same full landmark and descriptor networks/alignment as the legacy path.
   const found=await new api.DetectAllFaceLandmarksTask(Promise.resolve(parents),c,false).withFaceDescriptors();
   let out=[];
   for(let f of found){
    let b=f.detection.box;if(b.width<24||b.height<24)continue;
    let side=Math.max(b.width,b.height)*1.35,x=b.x+b.width/2-side/2,y=b.y+b.height/2-side*.48,t=canvas(112,112),ctx=t.getContext('2d');
    ctx.fillStyle='#e7e8e3';ctx.fillRect(0,0,112,112);ctx.drawImage(c,x,y,side,side,0,0,112,112);
    out.push({descriptor:Array.from(f.descriptor),confidence:.55,thumb:await jpeg(t),box:{x:b.x/c.width,y:b.y/c.height,w:b.width/c.width,h:b.height/c.height}});
   }
   nativeCount++;return out;
  }catch(e){broken=true;console.warn('Native bridge fallback',String(e));}
 }
 fallbackCount++;return F.detect(blob);
}
function nearest(desc,groups,excluded){
 let best=null,first=Infinity,second=Infinity;
 for(const g of groups){
  if(excluded.has(g.id)||!g.samples?.length)continue;
  let a=Infinity,b=Infinity,c=Infinity;
  for(const s of g.samples){let d=F.distance(desc,s);if(d<a){c=b;b=a;a=d;}else if(d<b){c=b;b=d;}else if(d<c)c=d;}
  let n=Math.min(3,g.samples.length),d=a*.65+(a+(n>1?b:0)+(n>2?c:0))/n*.35;
  if(d<first){second=first;first=d;best=g.id;}else if(d<second)second=d;
 }
 return best!==null&&first<=.49&&second-first>=.045?best:null;
}
// Copy only modified groups, not every sample array per image. A failed item
// never mutates committed groups.
function begin(groups){return {list:groups.slice(),index:new Map(groups.map((g,i)=>[g.id,i])),changed:new Map()};}
function assign(faces,state,idFactory){
 let used=new Set();
 for(const f of faces){
  let id=nearest(f.descriptor,state.list,used);
  if(!id){id=idFactory();let g={id,name:'',samples:[],thumb:f.thumb};state.index.set(id,state.list.length);state.list.push(g);state.changed.set(id,g);}
  let idx=state.index.get(id),g=state.list[idx];
  if(g.samples.length<12){
   if(!state.changed.has(id)){g={...g,samples:g.samples.slice()};state.list[idx]=g;state.changed.set(id,g);}
   g.samples.push(f.descriptor);
  }
  f.personId=id;used.add(id);
 }
 return faces;
}
async function request(path){let r=await fetch(path);if(!r.ok)throw Error('画像取得失敗 '+r.status);return {blob:await r.blob(),header:r.headers.get('X-Hitome-Faces')};}
function prefetch(path){return request(path).then(value=>({value}),error=>({error}));}
async function take(p){let r=await p;if(r.error)throw r.error;return r.value;}
root.HitomeFast={detect,nearest,begin,assign,prefetch,take,validBoxes,stats:()=>({nativeCount,fallbackCount})};
})(globalThis);