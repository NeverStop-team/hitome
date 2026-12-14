(function(root){
'use strict';
const names=['records','people','reviewRecords','reviewPeople','backupRecords','backupPeople','meta'];
function open(){return new Promise((res,rej)=>{let q=indexedDB.open('hitome-native-faces',2);q.onupgradeneeded=()=>{for(let n of names)if(!q.result.objectStoreNames.contains(n))q.result.createObjectStore(n,{keyPath:'id'});};q.onsuccess=()=>{q.result.onversionchange=()=>q.result.close();res(q.result);};q.onerror=()=>rej(q.error);q.onblocked=()=>rej(Error('DB upgrade blocked'));});}
function snapshot(db,stores){return new Promise((res,rej)=>{let tx=db.transaction(stores),qs=stores.map(n=>tx.objectStore(n).getAll());tx.oncomplete=()=>res(qs.map(q=>q.result));tx.onabort=()=>rej(tx.error||Error('read aborted'));tx.onerror=()=>rej(tx.error);});}
function write(db,stores,fn){return new Promise((res,rej)=>{let tx=db.transaction(stores,'readwrite');tx.oncomplete=res;tx.onabort=()=>rej(tx.error||Error('write aborted'));tx.onerror=()=>rej(tx.error);try{fn(n=>tx.objectStore(n));}catch(e){tx.abort();rej(e);}});}
function save(db,review,item,changed){let r=review?'reviewRecords':'records',p=review?'reviewPeople':'people';return write(db,[r,p],s=>{s(r).put(item);for(let g of changed)s(p).put(g);});}
function clearReview(db){return write(db,['reviewRecords','reviewPeople'],s=>{s('reviewRecords').clear();s('reviewPeople').clear();});}
function replace(store,arr){store.clear();for(let x of arr)store.put(x);}
function apply(db,records,people,oldRecords,oldPeople){return write(db,names,s=>{replace(s('backupRecords'),oldRecords);replace(s('backupPeople'),oldPeople);replace(s('records'),records);replace(s('people'),people);s('reviewRecords').clear();s('reviewPeople').clear();s('meta').put({id:'backup',available:true});});}
async function restore(db){let [oldR,oldP,meta]=await snapshot(db,['backupRecords','backupPeople','meta']);if(!meta.some(x=>x.id==='backup'&&x.available))throw Error('No backup');return write(db,names,s=>{replace(s('records'),oldR);replace(s('people'),oldP);s('reviewRecords').clear();s('reviewPeople').clear();s('backupRecords').clear();s('backupPeople').clear();s('meta').clear();});}
root.HitomeStorage={open,snapshot,write,save,clearReview,apply,restore,names};
})(globalThis);