import { apiOrigin } from './config.js';
const $ = id => document.getElementById(id);
const api = new URL(apiOrigin || location.origin);
$('account').hidden = !apiOrigin;
const localKey = 'pepshome.properties.v1';
let session, selected, editing, homes = [];
function node(tag, value) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  return element;
}
function action(text, fn) {
  const b = node('button', text);
  b.type = 'button';
  b.onclick = () => Promise.resolve().then(fn).catch(report);
  return b;
}
function report(error) { $('error').textContent = error.message; }
async function request(path, method = 'GET', body, retry = true) {
  const response = await fetch(new URL(path, api), { method, cache:'no-store',
    headers: { ...(session && {Authorization:'Bearer ' + session.accessToken}), ...(body && {'Content-Type':'application/json'}) },
    body: body && JSON.stringify(body) });
  if (response.status === 401 && retry && session && path.startsWith('/v1/home/')) {
    session = await request('/v1/auth/refresh','POST',{refreshToken:session.refreshToken},false);
    return request(path,method,body,false);
  }
  if (!response.ok) throw Error((await response.json().catch(() => ({}))).message || 'Service indisponible.');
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
    homes = rows;
  } else homes = JSON.parse(localStorage.getItem(localKey) || '[]');
  render();
}
async function save(item, remove = false) {
  if (session) {
    const {id, ...payload} = item;
    await request('/v1/home/properties/' + id + (remove ? '?version=' + item.version : ''), remove?'DELETE':'PUT',remove?undefined:payload);
  } else {
    await navigator.locks.request(localKey, () => {
      const rows = JSON.parse(localStorage.getItem(localKey) || '[]');
      const current = rows.find(row => row.id === item.id);
      if ((current?.version || 0) !== item.version) throw Error('Ce logement a changé. Rechargez la page.');
      const rest = rows.filter(row => row.id !== item.id);
      if (!remove) rest.push({...item, version:item.version+1});
      localStorage.setItem(localKey,JSON.stringify(rest));
    });
  }
  selected = item.id;
  await reload();
}
function render() {
  const h = homes.find(row => row.id === selected) || homes[0];
  const list = $('list'), pane = $('detail');
  list.replaceChildren(); pane.replaceChildren();
  $('mode').textContent = session ? 'Compte PepsGoal' : 'Sur cet appareil';
  $('account').textContent = session ? 'Déconnexion' : 'Connexion PepsGoal';
  homes.slice().sort((a,b)=>a.name.localeCompare(b.name,'fr')).forEach(row => {
    const b = action(row.name,()=>{selected=row.id; render();});
    if (row === h) b.setAttribute('aria-current','true');
    list.append(b);
  });
  if (!h) { pane.append(node('h2','Aucun logement enregistré'),node('p','Ajoutez votre premier logement pour planifier votre départ.')); return; }
  pane.append(node('h2',h.name));
  const card=node('article');
  const end=h.contractEnd ? new Intl.DateTimeFormat('fr',{dateStyle:'long',timeZone:'UTC'}).format(new Date(h.contractEnd+'T00:00:00Z')) : 'À définir';
  card.append(node('h3','Fin de contrat'),node('p',end),action('Modifier',()=>propertyForm(h)),
    action('Supprimer',async()=>{if(confirm('Supprimer ce logement et ses rendez-vous ?')) await save(h,true);}));
  pane.append(card,node('h2','États des lieux de sortie'),node('p','Horaires du logement · '+h.zone));
  if (!h.inspections.length) pane.append(node('p','Aucun rendez-vous prévu.'));
  for (const v of [...h.inspections].sort((a,b)=>a.at.localeCompare(b.at))) {
    const entry=node('article');
    entry.append(node('h3',new Intl.DateTimeFormat('fr',{dateStyle:'full',timeStyle:'short',timeZone:h.zone}).format(new Date(v.at))),
      node('p',v.note),action('Modifier',()=>visitForm(h,v)),action('Supprimer',async()=>{
        if(confirm('Supprimer ce rendez-vous ?')) await save({...h,inspections:h.inspections.filter(i=>i.id!==v.id)});
      })); pane.append(entry);
  }
  pane.append(action('Planifier un rendez-vous',()=>visitForm(h)));
}
function field(name,title,type,value='',required=false) {
  const label=node('label',title), input=node(type==='textarea'?'textarea':'input');
  if(type!=='textarea') input.type=type;
  input.name=name; input.value=value; input.required=required; label.append(input); return label;
}
function form(title,fields,onSubmit,button='Enregistrer') {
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
$('add').onclick=()=>propertyForm();
$('cancel').onclick=()=>$('editor').close();
$('account').onclick=async()=>{
  if (!session) return form('Compte PepsGoal',[field('username','Identifiant','text','',true),field('password','Mot de passe','password','',true)],async d=>{
    session=await request('/v1/auth/login','POST',Object.fromEntries(d));
    try { await reload(); } catch(error) {
      await request('/v1/auth/logout','POST',{refreshToken:session.refreshToken}).catch(()=>{});
      session=null; throw error;
    }
  },'Se connecter');
  try { await request('/v1/auth/logout','POST',{refreshToken:session.refreshToken}); session=null; selected=null; await reload(); } catch(e){report(e);}
};
$('form').onsubmit=async e=>{
  e.preventDefault(); const b=e.submitter; b.disabled=true;
  try { await editing(new FormData(e.target)); $('editor').close(); $('error').textContent=''; }
  catch(error){let message=$('formError'); if(!message){message=node('p');message.id='formError';message.setAttribute('role','alert');$('fields').append(message);}message.textContent=error.message;}
  finally { b.disabled=false; }
};
$('editor').onclose=()=>{$('fields').replaceChildren(); editing=null;};
window.addEventListener('storage',()=>{if(!session) reload().catch(report);});
reload().catch(report);
