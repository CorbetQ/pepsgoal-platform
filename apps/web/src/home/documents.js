let db;
function openDb() {
  return db ||= new Promise((ok,fail)=>{
    const req=indexedDB.open('pepshome.files',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('files',{keyPath:['home','doc']}).createIndex('home','home');
    req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);
  });
}
async function transaction(mode,work){
  const database=await openDb();return new Promise((ok,fail)=>{
    const tx=database.transaction('files',mode),store=tx.objectStore('files');let result;
    work(store,v=>{result=v;},()=>tx.abort());
    tx.oncomplete=()=>ok(result);tx.onerror=tx.onabort=()=>fail(Error('Le fichier a changé ou son stockage a échoué.'));
  });
}
export function localFile(home,doc){return transaction('readonly',(s,done)=>{const r=s.get([home,doc]);r.onsuccess=()=>done(r.result||null);});}
export function putLocalFile(home,doc,content,mime,version){return transaction('readwrite',(s,done,abort)=>{
  const r=s.get([home,doc]);r.onsuccess=()=>{if((r.result?.version||0)!==version)return abort();s.put({home,doc,content,mime,version:version+1});done(version+1);};
});}
export function pruneLocalFiles(home,keep){return transaction('readwrite',s=>{
  const r=s.index('home').openCursor(IDBKeyRange.only(home));r.onsuccess=()=>{const c=r.result;if(c){if(!keep.has(c.value.doc))c.delete();c.continue();}};
});}
export async function encodeFile(file){
  if(file.size>4194304)throw Error('Limite de 4 Mo par fichier.');
  const bytes=new Uint8Array(await file.arrayBuffer()),prefix=[...bytes.slice(0,8)].join(',');
  const mime=prefix.startsWith('37,80,68,70,45,')?'application/pdf':prefix==='137,80,78,71,13,10,26,10'?'image/png':prefix.startsWith('255,216,255,')?'image/jpeg':null;
  if(!mime)throw Error('Formats acceptés : PDF, PNG et JPEG.');
  let raw='';for(let i=0;i<bytes.length;i+=16000)raw+=String.fromCharCode(...bytes.subarray(i,i+16000));
  return {mime,content:btoa(raw)};
}
