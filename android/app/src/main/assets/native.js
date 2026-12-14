'use strict';
const $=x=>document.getElementById(x),F=HitomeFaces,uid=()=>crypto.randomUUID();
let db,photos=[],people=[],records=new Map(),tab='photos',selected=new Set(),mergeSelected=new Set(),busy=false,cancelled=false,pendingRefresh=false,refreshing=false,access='none',limit=120,urls=[],polling=false,lastRevision=-1,lastSync=0,scanWasActive=false,counts=new Map();
const nameOf=g=>g?.name||'人物 '+(people.indexOf(g)+1), ids=p=>[...new Set((records.get(p.id)?.faces||[]).map(f=>f.personId))], count=id=>counts.get(id)||0;
function openDB(){return new Promise((res,rej)=>{let q=indexedDB.open('hitome-native-faces',1);q.onupgradeneeded=()=>{q.result.createObjectStore('records',{keyPath:'id'});q.result.createObjectStore('people',{keyPath:'id'});};q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});}
function all(s){return new Promise((res,rej)=>{let q=db.transaction(s).objectStore(s).getAll();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});}
function write(fn){return new Promise((res,rej)=>{let tx=db.transaction(['records','people'],'readwrite');tx.oncomplete=res;tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error||Error('保存中断'));try{fn(tx.objectStore('records'),tx.objectStore('people'));}catch(e){tx.abort();rej(e);}});}
function msg(s){$('message').textContent=s;$('message').hidden=!s;}
function job(s,n){$('job').hidden=false;$('jobText').textContent=s;$('progress').value=n;}
function el(t,c,s){let n=document.createElement(t);if(c)n.className=c;if(s!==undefined)n.textContent=s;return n;}
function image(src){let i=el('img');i.loading='lazy';i.decoding='async';i.alt='';i.src=src;return i;}
function avatar(g){if(!g.thumb)return el('div','avatar');let u=URL.createObjectURL(g.thumb);urls.push(u);return image(u);}
function person(g){let b=el('button','person'+(selected.has(g.id)?' active':''));b.append(avatar(g),el('span','',nameOf(g)),el('small','',count(g.id)+'枚'));b.onclick=()=>selectPerson(g.id);return b;}
function selectPerson(id){tab='photos';selected.has(id)?selected.delete(id):selected.add(id);limit=120;render();}
function setTab(t){tab=t;selected.clear();mergeSelected.clear();limit=120;render();}
function lock(v){busy=v;$('refresh').disabled=v;$('reset').disabled=v;$('cancel').disabled=false;if(!v)$('job').hidden=true;render();}
function render(){
 counts=new Map();for(let p of photos)for(let id of ids(p))counts.set(id,(counts.get(id)||0)+1);
 for(let u of urls)URL.revokeObjectURL(u);urls=[];
 const remain=photos.filter(p=>!records.has(p.id)).length; $('permission').hidden=access!=='none';$('partial').hidden=access!=='partial';$('scan').disabled=busy||!remain;$('scan').textContent=remain?'人物を分類 ('+remain+')':'人物を分類';
 $('heading').textContent=tab==='people'?'人物':tab==='unassigned'?'人物未分類':selected.size?'選択した人物':'写真';$('summary').textContent=access==='none'?'アクセスを許可してください。':photos.length+'枚 · '+people.length+'人'+(remain?' · '+remain+'枚未解析':'');
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 let ordered=people.slice().sort((a,b)=>count(b.id)-count(a.id));$('peopleStrip').hidden=!people.length||tab!=='photos'||access==='none';$('strip').replaceChildren(...ordered.slice(0,24).map(person));
 $('peopleView').hidden=tab!=='people'||access==='none';$('photoView').hidden=tab==='people'||access==='none';$('peopleGrid').replaceChildren();if(tab==='people'){for(const g of ordered){let c=el('div','person-card'),r=el('div','row'),check=el('input'),b=el('button','small','名前を編集');check.type='checkbox';check.checked=mergeSelected.has(g.id);check.disabled=busy;b.disabled=busy;check.onchange=()=>{check.checked?mergeSelected.add(g.id):mergeSelected.delete(g.id);$('merge').disabled=busy||mergeSelected.size<2;};b.onclick=()=>rename(g);r.append(check,b);c.append(person(g),r);$('peopleGrid').append(c);}if(!ordered.length)$('peopleGrid').append(el('p','muted','人物を分類するとここに表示されます。'));}$('merge').disabled=busy||mergeSelected.size<2;
 $('selectedPeople').replaceChildren();for(let id of selected){let g=people.find(g=>g.id===id);if(g){let b=el('button','chip',nameOf(g)+' ×');b.onclick=()=>selectPerson(id);$('selectedPeople').append(b);}}
 let q=$('search').value.toLowerCase().trim(),list=photos.filter(p=>(tab!=='unassigned'||!ids(p).length)&&[...selected].every(id=>ids(p).includes(id))&&(!q||[p.name,p.album,...ids(p).map(id=>nameOf(people.find(g=>g.id===id)))].join(' ').toLowerCase().includes(q))),sort=$('sort').value;
 list.sort((a,b)=>sort==='old'?a.date-b.date:sort==='name'?a.name.localeCompare(b.name,'ja'):b.date-a.date);
 let entries=[];if(sort==='person'){for(let g of ordered){let group=list.filter(p=>ids(p).includes(g.id));if(group.length){entries.push({label:nameOf(g)});entries.push(...group.map(p=>({p})));}}let rest=list.filter(p=>!ids(p).length);if(rest.length){entries.push({label:'人物未分類'});entries.push(...rest.map(p=>({p})));}}else entries=list.map(p=>({p}));
 const gallery=$('gallery');gallery.replaceChildren();let shown=0;for(let e of entries){if(shown>=limit)break;if(e.label){gallery.append(el('div','group-label',e.label));continue;}let p=e.p,b=el('button','photo');b.title=p.name;b.setAttribute('aria-label',p.name);b.append(image(p.path+'thumb'));if(ids(p).length)b.append(el('small','',ids(p).length+'人'));b.onclick=()=>view(p);gallery.append(b);shown++;}if(!list.length&&access!=='none')gallery.append(el('p','muted','該当する写真がありません。'));$('more').hidden=entries.filter(e=>e.p).length<=limit;
}
function rebuildGroups(rs,old){let m=new Map();for(let r of rs.values())for(let f of r.faces||[]){let g=m.get(f.personId);if(!g){let prev=old.find(p=>p.id===f.personId);g={id:f.personId,name:prev?.name||'',samples:[],thumb:f.thumb};m.set(g.id,g);}if(g.samples.length<12)g.samples.push(f.descriptor);}return [...m.values()];}
async function readSnapshot(){return new Promise((res,rej)=>{let tx=db.transaction(['records','people']),r=tx.objectStore('records').getAll(),p=tx.objectStore('people').getAll();tx.oncomplete=()=>res([r.result,p.result]);tx.onerror=()=>rej(tx.error);});}
async function refresh(){if(!db)return;if(refreshing){pendingRefresh=true;return;}refreshing=true;try{
 let data=JSON.parse(NativeGallery.list());access=data.access;if(data.error)throw Error(data.error);photos=data.items;
 let [saved,groups]=await readSnapshot(),available=new Map(photos.map(p=>[p.id,p.key]));let clean=new Map(saved.filter(r=>available.get(r.id)===r.key));
 let next=clean.size!==saved.length?rebuildGroups(clean,groups):groups;
 // Service is the sole writer during classification.
 if(!JSON.parse(NativeGallery.scanStatus()).active&&clean.size!==saved.length){await write((r,g)=>{r.clear();g.clear();for(let x of clean.values())r.put(x);for(let x of next)g.put(x);});}
 records=clean;people=next;selected=new Set([...selected].filter(id=>people.some(g=>g.id===id)));mergeSelected.clear();render();
 }catch(e){console.error(e);photos=[];people=[];selected.clear();render();msg('写真を読み込めませんでした。アクセス許可を確認してください。');}finally{refreshing=false;if(pendingRefresh&&!busy){pendingRefresh=false;setTimeout(refresh,0);}}}
window.galleryChanged=()=>{if($('viewer').open)$('viewer').close();refresh();};
async function poll(){
 if(!db||polling)return;polling=true;
 try{let s=JSON.parse(NativeGallery.scanStatus());if(s.active){
  if(!busy)lock(true);scanWasActive=true;job(s.message,s.total?(s.done+s.failed)/s.total:0);$('cancel').disabled=s.cancelled;
  if(s.revision!==lastRevision&&Date.now()-lastSync>8000){lastSync=Date.now();await refresh();}
 }else if(scanWasActive||busy){scanWasActive=false;lock(false);msg(s.message);await refresh();}
 lastRevision=s.revision;
 }catch(e){console.warn(e);}finally{polling=false;}
}
function scan(){if(busy||refreshing||access==='none')return;msg('');if(NativeGallery.startScan()){scanWasActive=true;lock(true);job('AIを準備中…',0);poll();}else poll();}
async function rename(g){if(busy)return;let n=prompt('人物の名前',g.name);if(n===null)return;let next={...g,name:n.trim().slice(0,80)};try{await write((r,p)=>p.put(next));people=people.map(x=>x.id===g.id?next:x);render();}catch(e){msg('保存できませんでした。');}}
async function merge(){if(busy||mergeSelected.size<2)return;let list=[...mergeSelected],id=list[0];if(!confirm('選択した人物を統合しますか？'))return;let next=new Map([...records].map(([k,r])=>[k,{...r,faces:r.faces.map(f=>list.includes(f.personId)?{...f,personId:id}:f)}]));let groups=rebuildGroups(next,people);try{await write((r,p)=>{r.clear();p.clear();for(let x of next.values())r.put(x);for(let x of groups)p.put(x);});records=next;people=groups;mergeSelected.clear();render();}catch(e){msg('統合できませんでした。');}}
function view(p){$('viewName').textContent=p.name;$('viewImage').src=p.path+'view';$('viewPeople').replaceChildren();for(let id of ids(p)){let g=people.find(g=>g.id===id);if(g){let b=el('button','chip',nameOf(g));b.onclick=()=>{$('viewer').close();selected.clear();selectPerson(id);};$('viewPeople').append(b);}}$('viewer').showModal();}
window.closePhoto=()=>{for(let id of ['viewer','settingsDialog'])if($(id).open){$(id).close();return true;}return false;};$('viewer').onclose=()=>$('viewImage').removeAttribute('src');
$('allow').onclick=$('morePermission').onclick=()=>NativeGallery.requestAccess();$('permissionSettings').onclick=$('changeAccess').onclick=()=>NativeGallery.openSettings();$('refresh').onclick=refresh;$('scan').onclick=scan;$('cancel').onclick=()=>{NativeGallery.stopScan();$('cancel').disabled=true;};$('allPeople').onclick=()=>setTab('people');$('merge').onclick=merge;$('search').oninput=$('sort').onchange=()=>{limit=120;render();};$('more').onclick=()=>{limit+=120;render();};$('closeView').onclick=()=>$('viewer').close();$('settings').onclick=()=>$('settingsDialog').showModal();$('closeSettings').onclick=()=>$('settingsDialog').close();document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
$('reset').onclick=async()=>{if(busy||!confirm('顔の分類データだけを削除しますか？'))return;try{await write((r,p)=>{r.clear();p.clear();});records.clear();people=[];selected.clear();mergeSelected.clear();$('settingsDialog').close();render();}catch(e){msg('削除に失敗しました。');}};
(async()=>{try{db=await openDB();await poll();await refresh();setInterval(poll,1200);document.addEventListener('visibilitychange',()=>{if(!document.hidden){poll();refresh();}});}catch(e){msg('アプリ内の保存領域を開けません。');}})();