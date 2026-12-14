'use strict';
const F=HitomeFaces,C=ScanControl;
function openDB(){return new Promise((res,rej)=>{let q=indexedDB.open('hitome-native-faces',1);q.onupgradeneeded=()=>{q.result.createObjectStore('records',{keyPath:'id'});q.result.createObjectStore('people',{keyPath:'id'});};q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});}
function snapshot(db){return new Promise((res,rej)=>{let tx=db.transaction(['records','people']),r=tx.objectStore('records').getAll(),g=tx.objectStore('people').getAll();tx.oncomplete=()=>res([r.result,g.result]);tx.onerror=()=>rej(tx.error);});}
function save(db,item,changed){return new Promise((res,rej)=>{let tx=db.transaction(['records','people'],'readwrite');tx.oncomplete=res;tx.onabort=()=>rej(tx.error||Error('保存中断'));tx.onerror=()=>rej(tx.error);tx.objectStore('records').put(item);for(let g of changed)tx.objectStore('people').put(g);});}
function rebuild(records,old){let m=new Map();for(let r of records)for(let f of r.faces||[]){let g=m.get(f.personId);if(!g){g={id:f.personId,name:old.find(p=>p.id===f.personId)?.name||'',samples:[],thumb:f.thumb};m.set(g.id,g);}if(g.samples.length<12)g.samples.push(f.descriptor);}return [...m.values()];}
async function cleanup(db,records,groups){return new Promise((res,rej)=>{let tx=db.transaction(['records','people'],'readwrite');tx.oncomplete=res;tx.onabort=()=>rej(tx.error||Error('保存中断'));let r=tx.objectStore('records'),p=tx.objectStore('people');r.clear();p.clear();for(let x of records)r.put(x);for(let x of groups)p.put(x);});}
function videoTimes(duration){
 if(duration<=0)return [0];
 const count=Math.min(24,Math.max(3,Math.ceil(duration/5000)));
 return [...new Set(Array.from({length:count},(_,i)=>Math.min(Math.max(0,duration-1),Math.floor(duration*(i+.5)/count))))];
}
(async()=>{let db,done=0,total=0,failed=0;try{
 db=await openDB();let [records,groups]=await snapshot(db),data=JSON.parse(C.list());if(data.error||data.access==='none')throw Error('写真一覧の取得失敗');
 let keys=new Map(data.items.map(p=>[p.id,p.key])),clean=records.filter(r=>keys.get(r.id)===r.key);
 // Preserve old classifications if permission scope changes.
 if(clean.length!==records.length)groups=rebuild(clean,groups);
 let known=new Set(clean.map(r=>r.id)),todo=data.items.filter(p=>!known.has(p.id));total=todo.length;
 C.progress(0,total,0,'AIを準備中…');if(!total){C.complete('すべての写真・動画を分類済みです。');return;}if(C.cancelled()){C.complete('分類を中止しました。');return;}
 await F.load();
 for(let i=0;i<todo.length&&!C.cancelled();i++){
  let p=todo[i];C.progress(done,total,failed,'顔を解析中 '+(done+failed)+' / '+total);
  try{
   let next=groups.map(g=>({...g,samples:g.samples.slice()})),faces=[];
   if(p.type==='video'){
    let duration=Math.max(0,p.duration||0),times=videoTimes(duration),ok=0,failedFrames=0,byPerson=new Map();
    for(let k=0;k<times.length&&!C.cancelled();k++){
     C.progress(done,total,failed,'動画を解析中 '+(done+failed+1)+' / '+total+' · '+(k+1)+' / '+times.length+'フレーム');
     try{
      let r=await fetch(p.path+'frame/'+times[k]);if(!r.ok)throw Error('動画フレーム取得失敗');
      let frameFaces=await F.detect(await r.blob());F.assign(frameFaces,next,()=>crypto.randomUUID());ok++;
      for(let f of frameFaces){let prev=byPerson.get(f.personId);if(!prev||f.confidence>prev.confidence)byPerson.set(f.personId,f);}
     }catch(e){console.warn(e);failedFrames++;}
     await new Promise(r=>setTimeout(r,0));
    }
    if(C.cancelled())break;if(!ok||failedFrames)throw Error('動画の一部フレームを読み込めませんでした');
    faces=[...byPerson.values()];
   }else{
    let r=await fetch(p.path+'scan');if(!r.ok)throw Error('画像取得失敗');faces=await F.detect(await r.blob());if(C.cancelled())break;F.assign(faces,next,()=>crypto.randomUUID());
   }
   const changedIds=new Set(faces.map(f=>f.personId));await save(db,{id:p.id,key:p.key,faces},next.filter(g=>changedIds.has(g.id)));groups=next;done++;
  }catch(e){console.warn(e);if(e?.name==='QuotaExceededError'||e?.name==='UnknownError')throw e;failed++;}
  C.progress(done,total,failed,'顔を解析中 '+(done+failed)+' / '+total);
  await new Promise(r=>setTimeout(r,0));
 }
 C.complete(done+'件を解析'+(failed?'・失敗 '+failed+'件（再試行可能）':'')+(C.cancelled()?'（中止）':'')+'。');
 }catch(e){console.error(e);C.complete('分類を中断しました（'+done+'枚完了）。続きから再開できます。');}finally{db?.close();}})();