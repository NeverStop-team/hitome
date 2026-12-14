'use strict';
const $=x=>document.getElementById(x),F=HitomeFaces,uid=()=>crypto.randomUUID();
let db,photos=[],people=[],records=new Map(),tab='photos',selected=new Set(),mergeSelected=new Set(),busy=false,cancelled=false,pendingRefresh=false,refreshing=false,access='none',limit=120,urls=[],polling=false,lastRevision=-1,lastSync=0,scanWasActive=false,counts=new Map();
const nameOf=g=>g?.name||'人物 '+(people.indexOf(g)+1), ids=p=>[...new Set((records.get(p.id)?.faces||[]).map(f=>f.personId))], count=id=>counts.get(id)||0;
function openDB(){return HitomeStorage.open();}
function all(s){return new Promise((res,rej)=>{let q=db.transaction(s).objectStore(s).getAll();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});}
function write(fn){return new Promise((res,rej)=>{let tx=db.transaction(['records','people'],'readwrite');tx.oncomplete=res;tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error||Error('保存中断'));try{fn(tx.objectStore('records'),tx.objectStore('people'));}catch(e){tx.abort();rej(e);}});}
function msg(s){$('message').textContent=s;$('message').hidden=!s;}
function job(s,n){$('job').hidden=false;$('jobText').textContent=s;$('progress').value=n;}
function el(t,c,s){let n=document.createElement(t);if(c)n.className=c;if(s!==undefined)n.textContent=s;return n;}
function image(src){let i=el('img');i.loading='lazy';i.decoding='async';i.alt='';i.src=src;return i;}
function avatar(g){if(!(g.thumb instanceof Blob))return el('div','avatar');let u=URL.createObjectURL(g.thumb);urls.push(u);return image(u);}
function person(g){let b=el('button','person'+(selected.has(g.id)?' active':''));b.append(avatar(g),el('span','',nameOf(g)),el('small','',count(g.id)+'枚'));b.onclick=()=>selectPerson(g.id);return b;}
function selectPerson(id){tab='photos';selected.has(id)?selected.delete(id):selected.add(id);limit=120;render();}
function setTab(t){tab=t;selected.clear();mergeSelected.clear();limit=120;render();}
function lock(v){busy=v;$('refresh').disabled=false;$('scanMode').disabled=v;$('reanalyse').disabled=v;$('applyPartial').disabled=v;$('discardReview').disabled=v;$('restorePrevious').disabled=v;$('reset').disabled=v;$('cancel').disabled=false;if(!v)$('job').hidden=true;render();}
function render(){
 counts=new Map();for(let p of photos)for(let id of ids(p))counts.set(id,(counts.get(id)||0)+1);
 for(let u of urls)URL.revokeObjectURL(u);urls=[];
 const remain=photos.filter(p=>!records.has(p.id)).length;$('reanalyse').disabled=busy||access!=='full'||!photos.length;$('applyPartial').disabled=busy||access!=='full'||!photos.length; $('permission').hidden=access!=='none';$('partial').hidden=access!=='partial';$('scan').disabled=busy||!remain;$('scan').textContent=remain?'人物を分類 ('+remain+')':'人物を分類';
 $('heading').textContent=tab==='people'?'人物':tab==='unassigned'?'人物未分類':selected.size?'選択した人物':'写真・動画';$('summary').textContent=access==='none'?'アクセスを許可してください。':photos.filter(p=>p.type!=='video').length+'枚の写真 · '+photos.filter(p=>p.type==='video').length+'本の動画 · '+people.length+'人'+(remain?' · '+remain+'件未解析':'');
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 let ordered=people.slice().sort((a,b)=>count(b.id)-count(a.id));$('peopleStrip').hidden=!people.length||tab!=='photos'||access==='none';$('strip').replaceChildren(...ordered.slice(0,24).map(person));
 $('peopleView').hidden=tab!=='people'||access==='none';$('photoView').hidden=tab==='people'||access==='none';$('peopleGrid').replaceChildren();if(tab==='people'){for(const g of ordered){let c=el('div','person-card'),r=el('div','row'),check=el('input'),b=el('button','small','名前を編集');check.type='checkbox';check.checked=mergeSelected.has(g.id);check.disabled=busy;b.disabled=busy;check.onchange=()=>{check.checked?mergeSelected.add(g.id):mergeSelected.delete(g.id);$('merge').disabled=busy||mergeSelected.size<2;};b.onclick=()=>rename(g);r.append(check,b);c.append(person(g),r);$('peopleGrid').append(c);}if(!ordered.length)$('peopleGrid').append(el('p','muted','人物を分類するとここに表示されます。'));}$('merge').disabled=busy||mergeSelected.size<2;
 $('selectedPeople').replaceChildren();for(let id of selected){let g=people.find(g=>g.id===id);if(g){let b=el('button','chip',nameOf(g)+' ×');b.onclick=()=>selectPerson(id);$('selectedPeople').append(b);}}
 let q=$('search').value.toLowerCase().trim(),list=photos.filter(p=>($('mediaType').value==='all'||$('mediaType').value===(p.type||'photo'))&&(tab!=='unassigned'||!ids(p).length)&&[...selected].every(id=>ids(p).includes(id))&&(!q||[p.name,p.album,...ids(p).map(id=>nameOf(people.find(g=>g.id===id)))].join(' ').toLowerCase().includes(q))),sort=$('sort').value;
 list.sort((a,b)=>sort==='old'?a.date-b.date:sort==='name'?a.name.localeCompare(b.name,'ja'):b.date-a.date);
 let entries=[];if(sort==='person'){for(let g of ordered){let group=list.filter(p=>ids(p).includes(g.id));if(group.length){entries.push({label:nameOf(g)});entries.push(...group.map(p=>({p})));}}let rest=list.filter(p=>!ids(p).length);if(rest.length){entries.push({label:'人物未分類'});entries.push(...rest.map(p=>({p})));}}else entries=list.map(p=>({p}));
 const gallery=$('gallery');gallery.replaceChildren();let shown=0;for(let e of entries){if(shown>=limit)break;if(e.label){gallery.append(el('div','group-label',e.label));continue;}let p=e.p,b=el('button','photo');b.title=p.name;b.setAttribute('aria-label',p.name);b.append(image(p.path+'thumb'));if(p.type==='video'){let sec=Math.floor((p.duration||0)/1000);b.append(el('span','video-mark','▶ '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')));}if(ids(p).length)b.append(el('small','',ids(p).length+'人'));b.onclick=()=>view(p);gallery.append(b);shown++;}if(!list.length&&access!=='none')gallery.append(el('p','muted','該当する写真がありません。'));$('more').hidden=entries.filter(e=>e.p).length<=limit;
}
function rebuildGroups(rs,old){let m=new Map();for(let r of rs.values())for(let f of r.faces||[]){let g=m.get(f.personId);if(!g){let prev=old.find(p=>p.id===f.personId);g={id:f.personId,name:prev?.name||'',samples:[],thumb:f.thumb};m.set(g.id,g);}if(g.samples.length<12)g.samples.push(f.descriptor);}return [...m.values()];}
async function readSnapshot(light=true){return new Promise((res,rej)=>{
 let tx=db.transaction(['records','people']),saved=[],groups=[],r=tx.objectStore('records').openCursor(),p=tx.objectStore('people').openCursor();
 r.onsuccess=()=>{let c=r.result;if(c){let v=c.value;if(v&&typeof v.id==='string'&&Array.isArray(v.faces)){saved.push(light?{id:v.id,key:v.key,faces:v.faces.filter(f=>f&&typeof f.personId==='string').map(f=>({personId:f.personId}))}:v);}c.continue();}};
 p.onsuccess=()=>{let c=p.result;if(c){let v=c.value;if(v&&typeof v.id==='string')groups.push(light?{id:v.id,name:v.name,thumb:v.thumb}:v);c.continue();}};
 tx.oncomplete=()=>res([saved,groups]);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error||Error('分類データの読み込み中断'));
});}
async function refresh(){if(!db)return;if(refreshing){pendingRefresh=true;return;}refreshing=true;try{
 let data;
 try{data=JSON.parse(NativeGallery.list());}catch(e){console.error('MediaStore',e);msg('写真・動画一覧の更新に失敗しました。再度更新してください。');return;}
 access=data.access;
 if(data.error){msg(data.error+'。取得できた項目を表示します。');if(!data.items?.length&&access!=='none')return;}
 if(!Array.isArray(data.items))throw Error('Invalid media response');
 photos=data.items.filter(p=>p&&typeof p.id==='string'&&typeof p.key==='string'&&typeof p.path==='string');
 let available=new Map(photos.map(p=>[p.id,p.key]));
 records=new Map([...records].filter(([id,r])=>r&&available.has(id)&&available.get(id)===r.key));
 let visible=new Set([...records.values()].flatMap(r=>r.faces.map(f=>f.personId)));
 people=people.filter(g=>visible.has(g.id));selected=new Set([...selected].filter(id=>visible.has(id)));render();
 try{
  let [saved,groups]=await readSnapshot(true);
  records=new Map(saved.filter(r=>r&&available.has(r.id)&&available.get(r.id)===r.key).map(r=>[r.id,r]));
  visible=new Set([...records.values()].flatMap(r=>r.faces.map(f=>f.personId)));
  people=groups.filter(g=>g&&visible.has(g.id));selected=new Set([...selected].filter(id=>visible.has(id)));
  mergeSelected=new Set([...mergeSelected].filter(id=>visible.has(id)));
  render();
 }catch(e){console.error('IndexedDB',e);msg('分類データの読み込みに失敗しました。写真・動画一覧は引き続き使えます。');}
 }catch(e){console.error('Gallery refresh',e);msg('一覧の更新に失敗しました。再度更新してください。');}finally{refreshing=false;if(pendingRefresh){pendingRefresh=false;setTimeout(refresh,0);}}}
window.galleryChanged=()=>{refresh();};
async function poll(){
 if(!db||polling)return;polling=true;
 try{let s=JSON.parse(NativeGallery.scanStatus());if(s.active){
  if(!busy)lock(true);scanWasActive=true;job(s.message,s.total?(s.done+s.failed)/s.total:0);$('cancel').disabled=s.cancelled;
  if(s.revision!==lastRevision&&Date.now()-lastSync>30000&&!document.hidden){lastSync=Date.now();await refresh();}
 }else if(scanWasActive){scanWasActive=false;lock(false);msg(s.message);await refresh();}
 lastRevision=s.revision;
 }catch(e){console.warn(e);}finally{polling=false;}
}
function startScan(rebuild=false,partial=false){if(busy||refreshing||access==='none'||(rebuild&&access!=='full'))return;msg('');if(NativeGallery.startScan(rebuild?(partial?'partial':$('scanMode').value==='quality'?'quality':'adaptive'):$('scanMode').value,rebuild)){if($('settingsDialog').open)$('settingsDialog').close();scanWasActive=true;lock(true);job('AIを準備中…',0);poll();}else poll();}
function scan(){startScan(false);}
$('reanalyse').onclick=()=>{if(busy||access!=='full')return;if(confirm('写真・動画を選択した方式（適応型または精度優先）で再解析します。完了するまでは現在の分類を保持し、完了後も以前の分類へ戻せます。途中から再開できます。開始しますか？'))startScan(true);};
$('applyPartial').onclick=()=>{if(busy||access!=='full')return;if(confirm('成功した再解析分だけを反映します。未完了分は以前の分類を残しますが、人物グループが分かれる場合があります。実行しますか？'))startScan(true,true);};
$('discardReview').onclick=async()=>{if(busy||!confirm('未完了の再解析データだけを破棄しますか？ 現在の分類は残ります。'))return;lock(true);try{await HitomeStorage.clearReview(db);msg('再解析の途中データを破棄しました。');}catch(e){msg('破棄できませんでした。');}finally{lock(false);}};
$('restorePrevious').onclick=async()=>{if(busy||!confirm('直前の再解析前の分類へ戻しますか？ 現在の新しい分類は置き換わります。'))return;lock(true);try{await HitomeStorage.restore(db);selected.clear();mergeSelected.clear();await refresh();$('settingsDialog').close();msg('以前の分類に戻しました。');}catch(e){msg('以前の分類データがないか、復元できませんでした。');}finally{lock(false);}};
async function rename(g){if(busy||refreshing)return;let n=prompt('人物の名前',g.name);if(n===null)return;try{await write((r,p)=>{let q=p.get(g.id);q.onsuccess=()=>{if(q.result)p.put({...q.result,name:n.trim().slice(0,80)});};});await refresh();}catch(e){msg('保存できませんでした。');}}
async function merge(){if(busy||refreshing||mergeSelected.size<2)return;let list=[...mergeSelected],id=list[0];if(!confirm('選択した人物を統合しますか？'))return;lock(true);try{
 let [saved,groups]=await readSnapshot(false),target=groups.find(g=>g.id===id);if(!target)throw Error('Missing target');
 let changed=saved.filter(r=>r.faces.some(f=>list.includes(f.personId))).map(r=>({...r,faces:r.faces.map(f=>list.includes(f.personId)?{...f,personId:id}:f)}));
 let merged={...target,samples:groups.filter(g=>list.includes(g.id)).flatMap(g=>g.samples||[]).slice(0,12)};
 await write((r,p)=>{for(let x of changed)r.put(x);for(let x of list.slice(1))p.delete(x);p.put(merged);});mergeSelected.clear();await refresh();
 }catch(e){msg('統合できませんでした。');}finally{lock(false);}}
function view(p){$('viewName').textContent=p.name;$('viewImage').src=p.path+'view';$('playVideo').hidden=p.type!=='video';$('playVideo').onclick=()=>NativeGallery.playVideo(p.path);$('viewPeople').replaceChildren();for(let id of ids(p)){let g=people.find(g=>g.id===id);if(g){let b=el('button','chip',nameOf(g));b.onclick=()=>{$('viewer').close();selected.clear();selectPerson(id);};$('viewPeople').append(b);}}$('viewer').showModal();}
window.closePhoto=()=>{for(let id of ['viewer','settingsDialog'])if($(id).open){$(id).close();return true;}return false;};$('viewer').onclose=()=>$('viewImage').removeAttribute('src');
$('allow').onclick=$('morePermission').onclick=()=>NativeGallery.requestAccess();$('permissionSettings').onclick=$('changeAccess').onclick=()=>NativeGallery.openSettings();$('refresh').onclick=refresh;$('scan').onclick=scan;$('cancel').onclick=()=>{NativeGallery.stopScan();$('cancel').disabled=true;};$('allPeople').onclick=()=>setTab('people');$('merge').onclick=merge;$('search').oninput=$('sort').onchange=$('mediaType').onchange=()=>{limit=120;render();};$('more').onclick=()=>{limit+=120;render();};$('closeView').onclick=()=>$('viewer').close();$('settings').onclick=()=>$('settingsDialog').showModal();$('closeSettings').onclick=()=>$('settingsDialog').close();document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
$('scanMode').value=localStorage.getItem('hitome-scan-mode-v31')||'adaptive';$('scanMode').onchange=()=>localStorage.setItem('hitome-scan-mode-v31',$('scanMode').value);
$('reset').onclick=async()=>{if(busy||!confirm('現在の顔の分類・再解析途中データ・復元用の分類をすべて削除しますか？ 元の写真や動画は削除しません。'))return;try{await HitomeStorage.write(db,HitomeStorage.names,s=>{for(let n of HitomeStorage.names)s(n).clear();});records.clear();people=[];selected.clear();mergeSelected.clear();$('settingsDialog').close();render();}catch(e){msg('削除に失敗しました。');}};
(async()=>{try{db=await openDB();await poll();await refresh();setInterval(poll,1200);document.addEventListener('visibilitychange',()=>{if(!document.hidden){poll();refresh();}});}catch(e){msg('アプリ内の保存領域を開けません。');}})();