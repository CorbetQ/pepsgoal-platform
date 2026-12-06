import {restoreLocal} from './restore.js';
import {scheduleControl} from './schedule.js';
import {confirmAction} from './confirmation.js';
import {changes} from './domain.js';
import {BookQueue} from './offline.js';
import {localFile,putLocalFile,pruneLocalFiles} from './documents.js';
import {install} from './workspace.js';
import { apiOrigin } from './config.js';
const $ = id => document.getElementById(id);
const api = new URL(apiOrigin || location.origin);
const accountButton = document.createElement('button');
accountButton.id='account'; accountButton.hidden = !apiOrigin;
document.querySelector('.tools').prepend(accountButton);
const localKey = 'pepshome.properties.v1';
let session, selected, editing, homes = [], invitations=[], showArchived=false;
const queue=new BookQueue(request);
const homeKey=h=>h.share||h.id;
const selectionKey=()=> 'pepshome.active.'+(queue.user||'local');
function selectHousing(id){selected=id;localStorage.setItem(selectionKey(),id);}
function homePath(h,suffix=''){return '/v1/home/properties/'+h.id+suffix+(h.share?'?share='+encodeURIComponent(h.share):'');}
function node(tag, value) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  return element;
}
function action(text, fn) {
  const b = node('button', text);
  b.type = 'button';
  if (/^(Supprimer|Effacer|Révoquer)\b/u.test(text)) b.classList.add('danger');
  b.onclick = () => Promise.resolve().then(fn).catch(report);
  return b;
}
function report(error) { $('error').textContent = error.message; }
async function request(path, method = 'GET', body, retry = true) {
  const response = await fetch(new URL(path, api), { method, cache:'no-store', credentials:'include',
    headers: { 'X-PepsHome-Client':'web', ...(body && {'Content-Type':'application/json'}) },
    body: body && JSON.stringify(body) });
  if (response.status === 401 && retry && session && (path.startsWith('/v1/home/')||path.startsWith('/v1/suite/'))) {
    await request('/v1/home/session/refresh','POST',{},false);
    return request(path,method,body,false);
  }
  if (!response.ok) {const error=Error((await response.json().catch(()=>({}))).message||'Service indisponible.');error.status=response.status;throw error;}
  return response.status === 204 ? null : response.json();
}
async function reload() {
  if (session) {
    const rows = [];
    let next;
    do {
      const page = await request('/v1/home/properties' + (next ? '?after=' + next : ''));
      rows.push(...page.items); next = page.next;
    } while (next);
    const shares=await request('/v1/home/shares');invitations=shares.items.filter(h=>!h.accepted);
    homes = [...rows,...shares.items.filter(h=>h.accepted)];
    if(queue.user)localStorage.setItem(queue.prefix()+'properties',JSON.stringify(rows));
  } else {homes = JSON.parse(localStorage.getItem(localKey) || '[]');invitations=[];}
  render();
}
async function save(item, remove = false) {
  if (session) {
    const {id, book, history, share, accepted, role, ...payload} = item;
    await request(homePath(item) + (remove ? '?version=' + item.version : ''), remove?'DELETE':'PUT',remove?undefined:payload);
  } else {
    await navigator.locks.request(localKey, async () => {
      const rows = JSON.parse(localStorage.getItem(localKey) || '[]');
      const current = rows.find(row => row.id === item.id);
      if ((current?.version || 0) !== item.version) throw Error('Ce logement a changé. Rechargez la page.');
      const rest = rows.filter(row => row.id !== item.id);
      if (!remove) rest.push({...item, book:current?.book,history:current?.history, version:item.version+1});
      localStorage.setItem(localKey,JSON.stringify(rest));
      if(remove)await pruneLocalFiles(item.id,new Set());
    });
  }
  selectHousing(homeKey(item));
  await reload();
}
function render() {
  const visible=homes.filter(h=>showArchived||!h.archived);
  const h=visible.find(row=>homeKey(row)===(selected||localStorage.getItem(selectionKey())))||visible[0];
  const list = $('list'), pane = $('detail');
  list.replaceChildren(); pane.replaceChildren();
  $('current-home').textContent = h?.name || 'Mes logements';
  $('switcher').hidden=!h && !homes.length && !invitations.length;
  $('switcher').firstElementChild.setAttribute('aria-label','Changer de logement · '+(h?.name||'Mes logements'));
  accountButton.textContent = session ? 'Déconnexion' : 'Connexion PepsGoal';
  visible.slice().sort((a,b)=>a.name.localeCompare(b.name,'fr')).forEach(row => {
    const b = action(row.name+(row.share?' · partagé':''),()=>{selectHousing(homeKey(row)); $('switcher').open=false; render(); $('switcher').firstElementChild.focus();});
    if (row === h) b.setAttribute('aria-current','true');
    list.append(b);
  });
  if(homes.some(r=>r.archived))list.append(action(showArchived?'Masquer les logements archivés':'Afficher les logements archivés',()=>{showArchived=!showArchived;render();}));
  if(session){for(const invite of invitations)list.append(action('Accepter · '+invite.name,async()=>{
    await request('/v1/home/shares/'+invite.share+'/accept','POST');await reload();
  }));}
  return drawWorkspace(pane,h,target=>visits(target,h)).catch(report);
}
function visits(pane,h){
  if (!h) { pane.append(node('h2','Aucun logement enregistré'),node('p','Ajoutez votre premier logement pour planifier votre départ.')); return; }

  const card=node('article');
  const end=h.contractEnd ? new Intl.DateTimeFormat('fr',{dateStyle:'long',timeZone:'UTC'}).format(new Date(h.contractEnd+'T00:00:00Z')) : 'À définir';
  card.append(node('h3','Fin de contrat'),node('p',end));
  if(h.role!=='reader')card.append(action('Modifier',()=>propertyForm(h)));
  const management=node('details');management.className='minor-disclosure';management.append(node('summary','Gérer ce logement'));
  if(!h.share)management.append(action(h.archived?'Désarchiver':'Archiver',async()=>{if(await confirmAction(h.archived?'Désarchiver ce logement ?':'Archiver ce logement et conserver son dossier ?'))await save({...h,archived:!h.archived});}));
  if(!h.share)management.append(
    action('Supprimer',async()=>{if(await confirmAction('Supprimer ce logement et ses rendez-vous ?')) await save(h,true);}));
  if(!h.share)card.append(management);
  pane.append(card,node('h3','États des lieux de sortie'),node('p','Horaires du logement · '+h.zone));
  if (!h.inspections.length) pane.append(node('p','Aucun rendez-vous prévu.'));
  for (const v of [...h.inspections].sort((a,b)=>a.at.localeCompare(b.at))) {
    const entry=node('article');
    entry.append(node('h3',new Intl.DateTimeFormat('fr',{dateStyle:'full',timeStyle:'short',timeZone:h.zone}).format(new Date(v.at))),
      node('p',v.note));if(h.role!=='reader')entry.append(action('Modifier',()=>visitForm(h,v)),action('Supprimer',async()=>{
        if(await confirmAction('Supprimer ce rendez-vous ?')) await save({...h,inspections:h.inspections.filter(i=>i.id!==v.id)});
      })); pane.append(entry);
  }
  if(h.role!=='reader')pane.append(action('Planifier un rendez-vous',()=>visitForm(h)));
  if(session && !h.share)pane.append(action('Gérer le partage du foyer',async()=>{
    const members=await request(homePath(h,'/members'));const box=node('article');box.append(node('h3','Partage du foyer'));
    for(const m of members.items)box.append(node('p',m.username+' · '+(m.role==='reader'?'Lecture':'Édition')+' · '+(m.accepted?'Acceptée':'En attente')),action('Révoquer '+m.username,async()=>{
      if(await confirmAction('Révoquer cet accès ?')){await request('/v1/home/shares/'+m.id,'DELETE');render();}
    }));
    box.append(action('Inviter une personne',()=>{
      const l=node('label','Rôle'),select=node('select');select.name='role';for(const [v,t] of [['reader','Lecture'],['editor','Édition']]){const o=node('option',t);o.value=v;select.append(o);}l.append(select);
      form('Inviter dans le foyer',[field('username','Identifiant PepsGoal','text','',true),l],async d=>{await request(homePath(h,'/members'),'POST',Object.fromEntries(d));render();},'Envoyer l’invitation');
    }));pane.append(box);
  }));
  if(h.share)pane.append(action('Quitter ce partage',async()=>{if(await confirmAction('Quitter le foyer partagé ?')){await request('/v1/home/shares/'+h.share,'DELETE');await reload();}}));
}
function field(name,title,type,value='',required=false) {
  const label=node('label',title), input=node(type==='textarea'?'textarea':'input');
  if(type!=='textarea') input.type=type;
  input.name=name; input.value=value; input.required=required; label.append(input);
  return ['date','time','datetime-local'].includes(type) ? scheduleControl(label,input,type) : label;
}
let editorOrigin;
function form(title,fields,onSubmit,button='Enregistrer') {
  const trigger=document.activeElement,record=trigger?.closest('[data-record-id]');
  editorOrigin={trigger,recordId:record?.dataset.recordId,title:trigger?.textContent};
  $('error').textContent=''; $('title').textContent=title; $('fields').replaceChildren(...fields);
  $('form').querySelector('[type=submit]').textContent=button; editing=onSubmit; $('editor').showModal();
}
function propertyForm(h={id:crypto.randomUUID(),zone:'Europe/Paris',name:'',version:0,inspections:[]}) {
  form(h.version?'Modifier le logement':'Nouveau logement',[
    field('name','Nom du logement','text',h.name,true),field('end','Fin de contrat','date',h.contractEnd||''),
    field('zone','Fuseau horaire','text',h.zone,true)],async d=>{
      const name=d.get('name').trim(), zone=d.get('zone').trim();
      if (!name || name.length>100) throw Error('Saisissez un nom de 1 à 100 caractères.');
      new Intl.DateTimeFormat('fr',{timeZone:zone});
      await save({...h,name,zone,contractEnd:d.get('end')||null});
  });
}
function localMinute(at,zone) {
  const fields = Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:zone}).formatToParts(at).map(p=>[p.type,p.value]));
  return fields.year+'-'+fields.month+'-'+fields.day+'T'+fields.hour+':'+fields.minute;
}
function toInstant(value,zone) {
  const ms=Date.parse(value+'Z');
  const offsets=new Set([-86400000,0,86400000].map(delta=>Date.parse(localMinute(ms+delta,zone)+'Z')-(ms+delta)));
  const matches=[...offsets].map(offset=>ms-offset).filter(t=>localMinute(t,zone)===value);
  if (!matches.length) throw Error('Cette heure n’existe pas dans le fuseau du logement.');
  return new Date(Math.min(...matches)).toISOString();
}
function visitForm(h,v) {
  form('État des lieux de sortie',[field('time','Date et heure · '+h.zone,'datetime-local',v?localMinute(new Date(v.at),h.zone):'',true),
    field('note','Notes du rendez-vous','textarea',v?.note)],async d=>{
      const note=d.get('note').trim(); if(note.length>1000) throw Error('Limitez les notes à 1 000 caractères.');
      await save({...h,inspections:[...h.inspections.filter(i=>i.id!==v?.id),{id:v?.id||crypto.randomUUID(),at:toInstant(d.get('time'),h.zone),note}]});
  });
}
$('add').onclick=()=>{ $('switcher').open=false; propertyForm(); };
document.addEventListener('pointerdown', e=>{if(!$('switcher').contains(e.target)) $('switcher').open=false;});
document.addEventListener('keydown', e=>{if(e.key==='Escape' && $('switcher').open){$('switcher').open=false;$('switcher').firstElementChild.focus();}});
$('cancel').onclick=()=>$('editor').close();
accountButton.onclick=async()=>{
  if (!session) {
    let caps;try{caps=await request('/v1/home/status');}catch(e){report(e);return;}
    const sso=caps.sso?[action('Continuer avec PepsID',()=>location.assign(new URL('/v1/pepsid/authorize',api)))]:[];
    return form('Compte PepsGoal',[...sso,field('username','Identifiant','text','',true),field('password','Mot de passe','password','',true)],async d=>{
    await request('/v1/home/session/login','POST',Object.fromEntries(d),false); session=true;
    queue.user=(await request('/v1/home/me')).id;sessionStorage.setItem('pepshome.identity',queue.user);
    try { await reload(); sessionStorage.setItem('pepshome.connected','yes'); } catch(error) {
      await request('/v1/home/session/logout','POST',{},false).catch(()=>{});
      session=null; throw error;
    }
  },'Se connecter');
  }
  try { await request('/v1/home/session/logout','POST',{},false); session=null;queue.user=null;sessionStorage.removeItem('pepshome.identity'); sessionStorage.removeItem('pepshome.connected');selected=null; await reload(); } catch(e){report(e);}
};
$('form').onsubmit=async e=>{
  e.preventDefault(); const b=e.submitter; b.disabled=true;
  try { await editing(new FormData(e.target)); $('editor').close(); $('error').textContent=''; }
  catch(error){let message=$('formError'); if(!message){message=node('p');message.id='formError';message.setAttribute('role','alert');$('fields').append(message);}message.textContent=error.message;}
  finally { b.disabled=false; }
};
$('editor').onclose=()=>{
  $('fields').replaceChildren();editing=null;
  if(editorOrigin?.trigger?.isConnected){editorOrigin.trigger.focus();return;}
  const record=editorOrigin?.recordId && document.querySelector('[data-record-id="'+CSS.escape(editorOrigin.recordId)+'"]');
  const fallback=record?.querySelector('summary')||[...document.querySelectorAll('main button')].find(b=>b.textContent===editorOrigin?.title && b.checkVisibility())||$('detail');
  fallback.focus({preventScroll:true});
};
window.addEventListener('storage',()=>{if(!session) reload().catch(report);});
const drawWorkspace=install({node,action,field,form,render,report,
  loggedIn:()=>Boolean(session),
  chooseHome:h=>{selectHousing(homeKey(h));if(h.archived)showArchived=true;},
  addHome:()=>propertyForm(),
  openDate:(h,v)=>{
    if(h.role!=='reader'){if(v)visitForm(h,v);else propertyForm(h);return;}
    const dialog=node('dialog'),body=node('div'),title=node('h2',v?'État des lieux de sortie':'Fin du contrat');
    dialog.className='reading-dialog';title.id='deadline-title';dialog.setAttribute('aria-labelledby',title.id);
    body.append(title,node('p',h.name));
    if(v){body.append(node('p',new Intl.DateTimeFormat('fr',{dateStyle:'full',timeStyle:'short',timeZone:h.zone}).format(new Date(v.at))),node('p',v.note));}
    else body.append(node('p',new Intl.DateTimeFormat('fr',{dateStyle:'full',timeZone:'UTC'}).format(new Date(h.contractEnd+'T12:00Z'))));
    const close=action('Fermer',()=>dialog.close());body.append(close);dialog.append(body);document.body.append(dialog);
    dialog.onclose=()=>{dialog.remove();document.querySelector('.agenda-open')?.focus();};dialog.showModal();
  },
  async restore(raw,copy,catalog){if(session)throw Error('Restauration réservée au mode local.');selectHousing(await restoreLocal(raw,catalog,localKey,copy));showArchived=true;await reload();},
  request,queue,homes:()=>homes,
  history:async h=>session?(await request(homePath(h,'/book/history'))).items:h.history||[],
  logout:async()=>{accountButton.click();},
  async erase(){
    if(session){
      await request('/v1/home/erase','POST',{confirm:'SUPPRIMER PEPSHOME'});
      const prefix=queue.prefix();Object.keys(localStorage).filter(k=>k.startsWith(prefix)).forEach(k=>localStorage.removeItem(k));
    }else await navigator.locks.request(localKey,async()=>{
      const rows=JSON.parse(localStorage.getItem(localKey)||'[]');
      for(const r of rows)await pruneLocalFiles(r.id,new Set());localStorage.removeItem(localKey);
    });
    selected=null;await reload();
  },
  async file(h,doc){
    if(!session)return localFile(h.id,doc);
    try{return await request(homePath(h,'/documents/'+doc+'/file'));}
    catch(e){if(e.status===404)return null;throw e;}
  },
  async attach(h,doc,version,file){
    if(session)return request(homePath(h,'/documents/'+doc+'/file'),'PUT',{version,content:file.content});
    return navigator.locks.request(localKey,async()=>{
      const current=JSON.parse(localStorage.getItem(localKey)||'[]').find(r=>r.id===h.id);
      if(!current?.book?.records.some(r=>r.id===doc&&r.kind==='document'))throw Error('Document supprimé.');
      return putLocalFile(h.id,doc,file.content,file.mime,version);
    });
  },
  async read(h){
    if(session)return !h.share&&queue.user?queue.read(h.id):request(homePath(h,'/book'));
    return h.book||{version:0,records:[]};
  },
  async write(h,version,records){
    if(session){if(!h.share && queue.user)await queue.stage(h.id,version,records);else await request(homePath(h,'/book'),'PUT',{version,records});return;}
    await navigator.locks.request(localKey,async()=>{
      const rows=JSON.parse(localStorage.getItem(localKey)||'[]'),row=rows.find(r=>r.id===h.id);
      if(!row || (row.book?.version||0)!==version)throw Error('Le dossier a changé. Rechargez la page.');
      row.history=[...(row.history||[]),...changes(row.book?.records||[],records)].slice(-256);row.book={version:version+1,records};localStorage.setItem(localKey,JSON.stringify(rows));homes=rows;await pruneLocalFiles(h.id,new Set(records.filter(r=>r.kind==='document').map(r=>r.id)));
    });
  }
});
async function start(){
  const url=new URL(location.href);
  if(apiOrigin && url.searchParams.get('sso')==='1'){
    session=true;url.searchParams.delete('sso');history.replaceState(null,'',url);
    queue.user=(await request('/v1/home/me')).id;sessionStorage.setItem('pepshome.identity',queue.user);
    sessionStorage.setItem('pepshome.connected','yes');
  }
  if(apiOrigin && sessionStorage.getItem('pepshome.connected')==='yes'){
    session=true;queue.user=sessionStorage.getItem('pepshome.identity');
    try{await queue.identify();await queue.reconnect();}
    catch(e){if(!e.status && queue.user && !navigator.onLine){
      homes=JSON.parse(localStorage.getItem(queue.prefix()+'properties')||'[]');render();return;
    }if(e.status===401){session=null;queue.user=null;sessionStorage.removeItem('pepshome.connected');}else throw e;}
  }
  await reload();
}
window.addEventListener('online',()=>{if(session&&queue.user)queue.reconnect().then(reload).catch(report);});
start().catch(report);
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
