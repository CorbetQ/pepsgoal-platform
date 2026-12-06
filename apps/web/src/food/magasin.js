import {apiOrigin} from '../home/config.js';
import {readStore,saveStore,forgetStore,locked} from './store-mode.js';
const status=document.querySelector('#status'),items=document.querySelector('#items'),resolve=document.querySelector('#resolve');
async function api(path,body,retry=true){
 const res=await fetch(new URL(path,apiOrigin||location.origin),{method:body?'POST':'GET',credentials:'include',cache:'no-store',headers:{'x-pepshome-client':'web',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 if(res.status===401&&retry){await api('/v1/home/session/refresh',{},false);return api(path,body,false)}
 if(!res.ok)throw Object.assign(Error(res.status===409?'La liste a changé sur un autre appareil.':'Reconnectez-vous au compte du foyer.'),{status:res.status});
 return res.json();
}
function render(note){
 const s=readStore();items.replaceChildren();resolve.hidden=!s?.conflict;
 document.querySelector('#sync').disabled=!s;
 document.querySelector('#forget').disabled=!s;
 status.textContent=note||(s?'Copie du '+new Date(s.fresh).toLocaleString('fr')+' · '+s.queue.length+' modification(s) en attente.':'Aucune liste enregistrée sur cet appareil.');
 if(!s)return;
 for(const i of s.items){
  const row=document.createElement('label');row.className='row';
  const text=document.createElement('span');text.textContent=i.list+' · '+i.name+' · '+(i.quantity/1000).toLocaleString('fr')+' '+i.unit;
  const check=document.createElement('input');check.type='checkbox';check.checked=i.checked;check.disabled=Boolean(s.conflict);
  check.onchange=()=>locked(()=>{
   const current=readStore();if(!current||current.id!==s.id||current.conflict)return;
   const it=current.items.find(r=>r.id===i.id);if(!it)return;it.checked=check.checked;
   current.queue.push({opId:crypto.randomUUID(),version:current.version+current.queue.length,action:{type:'check',id:i.id,checked:check.checked}});
   saveStore(current);render();
  }).catch(e=>render(e.message));
  row.append(text,check);items.append(row);
 }
}
async function sync(review=false){
 await locked(async()=>{
  const s=readStore();if(!s)return;
  const base='/v1/food/households',homes=(await api(base)).items;
  if(!homes.some(h=>h.personal&&h.id===s.id)){forgetStore();render('Le compte actif a changé.');return}
  const path=base+'/'+s.id;
  if(s.conflict){
   if(!review)return render('La liste du foyer a changé. Vérifiez le conflit.');
   const latest=await api(path);
   if(!confirm('Recharger les articles du foyer et abandonner les coches locales en conflit ?'))return;
   saveStore({id:s.id,version:latest.version,items:latest.book.items,queue:[],fresh:new Date().toISOString()});render();return;
  }
  while(s.queue.length){
   try{const res=await api(path+'/mutations',s.queue[0]);s.queue.shift();s.version=res.version;saveStore(s)}
   catch(e){if(e.status===409){s.conflict=true;saveStore(s)}throw e}
  }
  const latest=await api(path);s.version=latest.version;s.items=latest.book.items;s.fresh=new Date().toISOString();saveStore(s);render();
 });
}
const reconcile=review=>sync(review).catch(e=>render(e instanceof TypeError?'Hors ligne · les coches sont conservées sur cet appareil.':e.message));
document.querySelector('#sync').onclick=()=>reconcile(false);
resolve.onclick=()=>reconcile(true);
document.querySelector('#forget').onclick=()=>locked(()=>{if(confirm('Effacer la liste locale et ses modifications en attente ?')){forgetStore();render()}});
window.addEventListener('online',()=>reconcile(false));window.addEventListener('storage',()=>render());
new BroadcastChannel('pepsfood-session').onmessage=()=>render();
if(navigator.onLine)reconcile(false);else render();
