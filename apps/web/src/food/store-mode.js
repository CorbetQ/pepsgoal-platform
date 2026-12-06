const key='pepsfood.store.v1';
export const readStore=()=>JSON.parse(localStorage.getItem(key)||'null');
export const forgetStore=()=>localStorage.removeItem(key);
export async function locked(job){
 if(!navigator.locks)throw Error('Le mode magasin requiert un navigateur compatible avec les verrous de stockage.');
 return navigator.locks.request('pepsfood-store',job);
}
export function saveStore(s){localStorage.setItem(key,JSON.stringify(s))}
export async function prepareStore(snapshot){
 if(!('serviceWorker' in navigator))throw Error('Utilisez une connexion sécurisée pour enregistrer la liste.');
 await navigator.serviceWorker.register('./sw.js',{scope:'./'});await navigator.serviceWorker.ready;
 await locked(()=>{
  const old=readStore();
  if(old?.id===snapshot.id&&old.queue.length)return;
  saveStore({id:snapshot.id,version:snapshot.version,items:snapshot.book.items,queue:[],fresh:new Date().toISOString()});
 });
}
