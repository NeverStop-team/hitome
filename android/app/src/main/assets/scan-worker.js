'use strict';
const F=HitomeFaces,C=ScanControl,H=HitomeFast,Q=HitomeQuality,S=HitomeStorage,mode=C.mode(),review=C.reanalysis(),partialApply=review&&mode==='partial',adaptive=mode==='adaptive',quality=mode==='quality'||partialApply,fast=mode==='fast',native=fast||quality||adaptive;
function rebuild(records,old){let m=new Map();for(let r of records)for(let f of r.faces||[]){let g=m.get(f.personId);if(!g){g={id:f.personId,name:old.find(p=>p.id===f.personId)?.name||'',samples:[],thumb:f.thumb};m.set(g.id,g);}if(g.samples.length<12)g.samples.push(f.descriptor);}return [...m.values()];}
function videoTimes(duration){
 if(duration<=0)return [0];
 const count=Math.min(24,Math.max(3,Math.ceil(duration/5000)));
 return [...new Set(Array.from({length:count},(_,i)=>Math.min(Math.max(0,duration-1),Math.floor(duration*(i+.5)/count))))];
}
(async()=>{let db,done=0,total=0,failed=0;try{
 db=await S.open();let [records,groups]=await S.snapshot(db,review?['reviewRecords','reviewPeople']:['records','people']),data=JSON.parse(C.list());if(data.error||data.access==='none'||(review&&data.access!=='full'))throw Error('写真一覧の取得失敗');
 const originalKeys=new Map(data.items.map(p=>[p.id,p.key]));
 let keys=originalKeys,clean=records.filter(r=>r&&keys.has(r.id)&&keys.get(r.id)===r.key&&Array.isArray(r.faces));
 // Preserve old classifications if permission scope changes.
 if(clean.length!==records.length)groups=rebuild(clean,groups);
 let known=new Set(clean.map(r=>r.id)),todo=partialApply?[]:data.items.filter(p=>!known.has(p.id));total=todo.length;
 C.progress(0,total,0,'AIを準備中…');if(!total&&!review){C.complete('すべての写真・動画を分類済みです。');return;}if(C.cancelled()){C.complete('分類を中止しました。');return;}
 if(total)await F.load();
 const detect=(r,video,groups)=>adaptive?Q.adaptive(r.blob,r.header,video,groups):quality?Q.detect(r.blob,r.header,video):H.detect(r.blob,r.header,fast);
 const assign=(faces,state)=>(quality||adaptive)?Q.assign(faces,state,()=>crypto.randomUUID()):H.assign(faces,state,()=>crypto.randomUUID());
 const progressLabel=adaptive?(review?'適応型で再解析中 ':'適応型で解析中 '):review?'精度優先で再解析中 ':quality?'精度優先で解析中 ':fast?'高速解析中 ':'顔を解析中 ';
 const photoPath=p=>p.path+(native?'fastscan':'scan');
 let pending=null;
 for(let i=0;i<todo.length&&!C.cancelled();i++){
  let p=todo[i];C.progress(done,total,failed,progressLabel+(done+failed)+' / '+total);
  try{
   let state=H.begin(groups),faces=[];
   if(p.type==='video'){
    let duration=Math.max(0,p.duration||0),times=videoTimes(duration),ok=0,failedFrames=0,byPerson=new Map();
    const framePath=t=>p.path+(native?'fastframe/':'frame/')+t;
    let framePending=H.prefetch(framePath(times[0]));
    for(let k=0;k<times.length&&!C.cancelled();k++){
     C.progress(done,total,failed,'動画を解析中 '+(done+failed+1)+' / '+total+' · '+(k+1)+' / '+times.length+'フレーム');
     try{
      let current=framePending||H.prefetch(framePath(times[k]));framePending=k+1<times.length?H.prefetch(framePath(times[k+1])):null;
      let r=await H.take(current);if(C.cancelled())break;
      let frameFaces=await detect(r,true,state.list);assign(frameFaces,state);ok++;
      for(let f of frameFaces){let prev=byPerson.get(f.personId);if(!prev||f.confidence>prev.confidence)byPerson.set(f.personId,f);}
     }catch(e){console.warn(e);failedFrames++;}
     await new Promise(r=>setTimeout(r,0));
    }
    if(C.cancelled())break;if(!ok||failedFrames)throw Error('動画の一部フレームを読み込めませんでした');
    faces=[...byPerson.values()];
   }else{
    let current=pending||H.prefetch(photoPath(p));pending=i+1<todo.length&&todo[i+1].type!=='video'?H.prefetch(photoPath(todo[i+1])):null;
    let r=await H.take(current);if(C.cancelled())break;faces=await detect(r,false,state.list);if(C.cancelled())break;assign(faces,state);
   }
   if(C.cancelled())break;await S.save(db,review,{id:p.id,key:p.key,faces},[...state.changed.values()]);groups=state.list;done++;
  }catch(e){console.warn(e);if(e?.name==='QuotaExceededError'||e?.name==='UnknownError')throw e;failed++;}
  C.progress(done,total,failed,progressLabel+(done+failed)+' / '+total);
  await new Promise(r=>setTimeout(r,0));
 }
 console.info('Hitome adaptive stats '+JSON.stringify(Q.stats()));
 if(review){
  if(C.cancelled()){C.complete('再解析を中止しました。以前の分類はそのままです。再解析ボタンから続行できます。');return;}
  if(failed){C.complete('再解析で '+failed+' 件失敗しました。以前の分類は保持しています。再解析ボタンから失敗分を再試行できます。');return;}
  let [staged,stagedGroups,oldRecords,oldPeople]=await S.snapshot(db,['reviewRecords','reviewPeople','records','people']);
  staged=staged.filter(r=>originalKeys.has(r.id)&&originalKeys.get(r.id)===r.key);
  if(!staged.length||(!partialApply&&staged.length!==originalKeys.size)){C.complete('再解析が未完了です。以前の分類はそのままです。');return;}
  let referenced=new Set(staged.flatMap(r=>r.faces.map(f=>f.personId)));stagedGroups=stagedGroups.filter(g=>referenced.has(g.id));
  C.progress(done,total,failed,'人物グループを再照合中…');
  let result=await Q.reconcile(staged,stagedGroups,(i,n)=>C.progress(done,total,failed,'人物グループを再照合中 '+i+' / '+n),()=>C.cancelled());
  result.groups=Q.carryNames(result.groups,oldPeople);
  let kept=0;
  if(partialApply){
   let stagedIds=new Set(staged.map(r=>r.id)),rest=oldRecords.filter(r=>!stagedIds.has(r.id)&&originalKeys.has(r.id)&&originalKeys.get(r.id)===r.key);
   let used=new Set(rest.flatMap(r=>r.faces.map(f=>f.personId))),oldGroups=oldPeople.filter(g=>used.has(g.id));
   result.records.push(...rest);result.groups.push(...oldGroups);kept=rest.length;
  }
  const check=JSON.parse(C.list());
  if(C.cancelled()||check.error||check.access!=='full'||check.items.length!==originalKeys.size||check.items.some(p=>!originalKeys.has(p.id)||originalKeys.get(p.id)!==p.key)){C.complete('写真・動画の一覧が変更されたか、中止されました。以前の分類は保持しています。再解析から続行できます。');return;}
  C.progress(done,total,failed,'新しい分類を保存中…');
  await S.apply(db,result.records,result.groups,oldRecords,oldPeople);
  C.complete((partialApply?'成功分を反映：':'再解析完了：')+staged.length+'件・'+result.groups.length+'人。'+result.merged+'組を再統合しました。'+(partialApply?'以前の分類 '+kept+'件を保持。':'')+'設定から以前の分類に戻せます。');return;
 }
 console.info('Hitome scan stats '+JSON.stringify(H.stats()));
 C.complete(done+'件を解析'+(failed?'・失敗 '+failed+'件（再試行可能）':'')+(C.cancelled()?'（中止）':'')+'。');
 }catch(e){console.error(e);C.complete(review?'再解析を中断しました。以前の分類は保持しています。再解析から続行できます。':'分類を中断しました（'+done+'件完了）。続きから再開できます。');}finally{db?.close();}})();