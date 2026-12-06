import {validateBook} from './domain.js';
import {encodeFile,putLocalFile,pruneLocalFiles} from './documents.js';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export async function restoreLocal(raw,catalog,key,copy){
  if(!uuid.test(raw.id)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>100)throw Error('Logement invalide.');
  new Intl.DateTimeFormat('fr',{timeZone:raw.zone});
  if(raw.contractEnd&&!/^\d{4}-\d{2}-\d{2}$/.test(raw.contractEnd))throw Error('Fin de contrat invalide.');
  validateBook(raw.records,catalog);
  if(!Array.isArray(raw.inspections)||raw.inspections.length>250||!Array.isArray(raw.attachments))throw Error('Sauvegarde incomplète.');
  const dates=new Set();
  for(const v of raw.inspections){
    if(!uuid.test(v.id)||dates.has(v.id)||!Number.isFinite(Date.parse(v.at))||typeof v.note!=='string'||v.note.length>1000)throw Error('Rendez-vous invalide.');
    dates.add(v.id);
  }
  const docIds=new Set(raw.records.filter(r=>r.kind==='document').map(r=>r.id)),files=[],seen=new Set();
  for(const f of raw.attachments){
    if(!docIds.has(f.documentId)||seen.has(f.documentId)||typeof f.content!=='string'||f.content.length>5592408)throw Error('Pièce jointe invalide.');
    const bytes=Uint8Array.from(atob(f.content),c=>c.charCodeAt(0)),validated=await encodeFile(new Blob([bytes]));
    if(validated.mime!==f.mime)throw Error('Type de fichier incohérent.');
    seen.add(f.documentId);files.push(f);
  }
  const id=copy?crypto.randomUUID():raw.id;
  await navigator.locks.request(key,async()=>{
    const homes=JSON.parse(localStorage.getItem(key)||'[]');
    if(homes.some(h=>h.id===id))throw Error('Ce logement existe déjà. Rechargez l’aperçu.');
    try{
      for(const f of files)await putLocalFile(id,f.documentId,f.content,f.mime,0);
      homes.push({id,name:copy?raw.name.slice(0,90)+' · copie':raw.name,zone:raw.zone,contractEnd:raw.contractEnd||null,archived:raw.archived===true,inspections:raw.inspections.map(v=>({id:copy?crypto.randomUUID():v.id,at:new Date(v.at).toISOString(),note:v.note})),version:1,book:{version:1,records:raw.records}});
      localStorage.setItem(key,JSON.stringify(homes));
    }catch(e){await pruneLocalFiles(id,new Set());throw e;}
  });return id;
}
export function restorePanel(ui,pane){
  const l=ui.field('backup','Restaurer un logement depuis une sauvegarde JSON','file');l.lastChild.accept='.json,application/json';
  const preview=ui.node('div');
  l.lastChild.onchange=async()=>{
    preview.replaceChildren();
    try{const file=l.lastChild.files[0];if(!file)return;if(file.size>40*1024*1024)throw Error('Limite de 40 Mio.');
      const data=JSON.parse(await file.text());
      if(data.schemaVersion!==1||!Array.isArray(data.properties)||!data.properties.length||data.properties.length>250)throw Error('Format de sauvegarde inconnu.');
      preview.append(ui.node('h3','Choisir le logement à restaurer'));
      for(const h of data.properties){
        const duplicate=ui.homes().find(r=>r.id===h.id),overlap=duplicate?new Set((await ui.read(duplicate)).records.map(r=>r.id)):new Set();
        preview.append(ui.node('p',h.name+' · '+h.records.length+' fiches · '+h.attachments.length+' pièces jointes'+(duplicate?' · '+h.records.filter(r=>overlap.has(r.id)).length+' identifiants déjà présents':'')),
          ui.action((duplicate?'Restaurer une copie de ':'Restaurer ')+h.name,async()=>{
            if(await ui.confirm('Restaurer '+h.name+(duplicate?' dans un nouveau dossier distinct ?':' sur cet appareil ?')))await ui.restore(h,Boolean(duplicate));
          }));
      }
    }catch(e){ui.report(e);}
  };pane.append(l,preview);
}
