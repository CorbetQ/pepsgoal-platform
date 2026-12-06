const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const decimal = /^\d{1,9}(\.\d{1,6})?$/;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

export function validateBook(rows, catalog) {
  function check(ok, message) { if (!ok) throw Error(message); }
  check(Array.isArray(rows) && rows.length <= 1200, 'Un logement accepte jusqu’à 1 200 fiches.');
  const ids = new Map(), meters = new Map(), occurrences = new Set();
  for (const row of rows) {
    check(row && uuid.test(row.id) && !ids.has(row.id), 'Identifiant de fiche invalide ou dupliqué.');
    ids.set(row.id,row.kind);
  }
  check(rows.filter(r=>r.kind==='profile').length<=1,'Une seule fiche descriptive par logement.');
  for (const {kind,data} of rows) {
    const section = Object.hasOwn(catalog,kind) && catalog[kind];
    check(section && data && typeof data==='object' && !Array.isArray(data),'Fiche inconnue.');
    check(Object.keys(data).every(key=>section.fields.some(f=>f.key===key)), 'Champ inconnu.');
    for (const f of section.fields) {
      const v=data[f.key] ?? '';
      const bad='Valeur incorrecte pour « '+f.label+' ».';
      check(typeof v==='string' && v.length <= (f.type==='long'?2000:160),bad);
      if (!v.trim()) { check(!f.required,'Renseignez « '+f.label+' ».'); continue; }
      if (f.type==='date') check(datePattern.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v,bad);
      if (f.type==='time') check(/^([01]\d|2[0-3]):[0-5]\d$/.test(v),bad);
      if (f.type==='decimal') check(decimal.test(v),bad);
      if (f.type==='money') check(/^\d{1,9}(\.\d{1,2})?$/.test(v),bad);
      if (f.type==='integer') check(/^\d{1,9}$/.test(v),bad);
      if (f.type==='choice') check(f.options.includes(v),bad);
      if (f.type.startsWith('ref:')) check(ids.get(v)===f.type.slice(4),'Une fiche liée est absente ou utilisée ailleurs.');
    }
    if(kind==='handover'&&data.status==='Terminée')check(['keys','badges','reading','notes'].every(k=>data[k]?.trim())&&rows.some(r=>r.id===data.reading&&r.kind==='reading'&&r.data.move==='Sortie'),'Complétez la remise et sélectionnez un relevé de sortie.');
    if(kind==='bill'&&data.start&&data.end)check(data.start<=data.end,'Période de facture inversée.');
    if(kind==='asset' && data.depreciation)check(Number(data.depreciation)<=100 && data.valuation?.trim(),'Précisez une estimation entre 0 et 100 % et sa justification.');
    if (kind==='meter' && data.factor) check(+data.factor>0 && data.source?.trim(),'Précisez la source et un coefficient gaz positif.');
    if (kind==='profile' && data.arrival && data.departure) check(data.departure>=data.arrival,'La sortie précède l’entrée.');
    if (kind==='reading') { const list=meters.get(data.meter)||[]; list.push(data); meters.set(data.meter,list); }
    if (kind==='completion' || kind==='tariff') {
      const key=kind+'|'+(data.task||data.meter)+'|'+data.day;
      check(!occurrences.has(key),'Cette échéance existe déjà.'); occurrences.add(key);
    }
    if (kind==='layout'||kind==='furniture') check(+data.width>0 && +data.depth>0,'Les dimensions doivent être positives.');
  }
  for (const list of meters.values()) {
    list.sort((a,b)=>(a.day+a.time).localeCompare(b.day+b.time));
    for(let i=1;i<list.length;i++) {
      const a=list[i-1], b=list[i];
      check(a.day+a.time!==b.day+b.time,'Un relevé existe déjà à cet instant.');
      check(b.change==='Remplacement du compteur'||Number(b.value)>=Number(a.value),'Index en baisse. Vérifiez la saisie ou indiquez le remplacement.');
    }
  }
}

export function nextDue(day, cadence) {
  const d=new Date(day+'T12:00:00Z'), anchor=d.getUTCDate();
  if (cadence==='Chaque semaine') d.setUTCDate(anchor+7);
  else if (cadence==='Chaque mois'||cadence==='Chaque année') {
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()+(cadence==='Chaque mois'?1:12));
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
    d.setUTCDate(Math.min(anchor,last));
  } else return null;
  return d.toISOString().slice(0,10);
}

export function completeTask(rows, task, day, actor) {
  if(rows.some(r=>r.kind==='completion' && r.data.task===task.id && r.data.day===task.data.day)) return rows;
  const next=nextDue(task.data.day,task.data.cadence);const updated={...task.data,day:next};delete updated.postponed;
  return [...rows.map(r=>r.id===task.id && next?{...r,data:updated}:r),
    {kind:'completion',id:crypto.randomUUID(),data:{name:task.data.name,task:task.id,day:task.data.day,done:day,...(actor?{actor}:{})}}];
}

export function meterTotals(rows,meter) {
  const list=rows.filter(r=>r.kind==='reading'&&r.data.meter===meter.id).map(r=>r.data)
    .sort((a,b)=>(a.day+a.time).localeCompare(b.day+b.time));
  let total=0n;
  const micro=v=>BigInt(v.split('.')[0])*1000000n+BigInt((v.split('.')[1]||'').padEnd(6,'0'));
  for(let i=1;i<list.length;i++) if(list[i].change!=='Remplacement du compteur') total+=micro(list[i].value)-micro(list[i-1].value);
  return list.length<2?null:Number(total)/1000000;
}

export function changes(before,after,at=new Date().toISOString()){
  const old=new Map(before.map(r=>[r.id,r])),fresh=new Map(after.map(r=>[r.id,r]));
  const label=(index,v)=>index.get(v)?.data.name||v||'—';
  const events=[];
  for(const id of new Set([...old.keys(),...fresh.keys()])){
    const a=old.get(id),b=fresh.get(id),r=b||a;
    const differences=[];
    if(a&&b){for(const k of new Set([...Object.keys(a.data),...Object.keys(b.data)]))if(a.data[k]!==b.data[k]){
      if(['room','state','status','day','postponed','amount','stock'].includes(k))
        differences.push(k+' · '+label(old,a.data[k])+' → '+label(fresh,b.data[k]));
      else differences.push(k);
    }if(!differences.length)continue;}
    events.push({at,id,kind:r.kind,name:r.data.name||r.data.day||'',action:!a?'Création':!b?'Suppression':'Modification',differences});
  }return events;
}
