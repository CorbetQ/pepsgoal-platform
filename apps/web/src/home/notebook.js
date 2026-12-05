const money=new Intl.NumberFormat('fr',{style:'currency',currency:'EUR'});
export const nameOf=r=>r.data.name||[r.data.day,r.data.time].filter(Boolean).join(' ');
export const civilToday=h=>new Intl.DateTimeFormat('sv-SE',{timeZone:h.zone}).format(new Date());
export function linked(rows,entry){
  const found=rows.filter(r=>Object.values(r.data).includes(entry.id)||Object.values(entry.data).includes(r.id));
  const assets=found.filter(r=>r.kind==='asset').map(r=>r.id);
  return [...new Set([...found,...rows.filter(r=>assets.includes(r.data.asset))])].filter(r=>r!==entry);
}
export function lookupAll(rows,query){
  if(!query.trim())return [];
  const found=rows.filter(r=>Object.values(r.data).some(v=>v.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr'))));
  return [...new Set([...found,...found.flatMap(r=>linked(rows,r))])];
}
export function deadlines(h,rows){
  const out=[];
  if(h.contractEnd)out.push({day:h.contractEnd,title:'Fin du contrat',home:h});
  for(const visit of h.inspections||[])out.push({day:new Intl.DateTimeFormat('sv-SE',{timeZone:h.zone}).format(new Date(visit.at)),title:'État des lieux de sortie',home:h,visit});
  for(const entry of rows){
    const d=entry.data;let day;
    if(entry.kind==='asset')day=d.warranty;
    if(entry.kind==='document')day=d.day;
    if(['handover','check'].includes(entry.kind)&&d.status!=='Terminée')day=d.day;
    if(entry.kind==='task'&&!rows.some(r=>r.kind==='completion'&&r.data.task===entry.id&&r.data.day===d.day))day=d.postponed||d.day;
    if(day)out.push({day,title:(entry.kind==='asset'?'Fin de garantie · ':'')+nameOf(entry),home:h,entry});
  }
  return out.sort((a,b)=>a.day.localeCompare(b.day));
}
export function gaps(r){return [['invoice','Preuve d’achat'],['photo','Photo'],['serial','Numéro de série']].filter(([k])=>!r.data[k]).map(([,s])=>s);}
export function models(asset){
  const key=(asset.data.name+' '+(asset.data.category||'')).toLowerCase();
  if(/chauff|radiateur|chaudi/.test(key))return ['Automne · Programmer la vérification du chauffage'];
  if(/clim|ventil|vmc/.test(key))return ['Printemps · Vérifier les consignes d’entretien des filtres'];
  if(/jardin|tondeuse|terrasse/.test(key))return ['Printemps · Préparer la remise en service','Automne · Préparer le rangement'];
  return ['Changement de saison · Vérifier l’état de l’équipement'];
}
export function budget(rows){
  const costs=rows.filter(r=>r.kind==='moveCost');
  return ['Prévu','Engagé','Payé'].map(stage=>{
    let fees=0,deposit=0;
    for(const {data:d} of costs.filter(r=>(r.data.stage||'Prévu')===stage)){
      const cents=Math.round(Number(d.amount||0)*100);
      if(d.category==='Dépôt de garantie')deposit+=cents;else fees+=cents;
    }
    return stage+' · '+money.format(fees/100)+' de frais · '+money.format(deposit/100)+' de dépôt récupérable';
  });
}
export function explainBill(current,rows){
  const b=current.data;
  const previous=rows.filter(r=>r.kind==='bill'&&r.data.meter===b.meter&&r.data.day<b.day&&r.data.type==='Facture'&&r.data.status==='Confirmée').sort((a,b)=>b.data.day.localeCompare(a.data.day))[0]?.data;
  if(!b.meter||!previous||b.type!=='Facture'||b.status!=='Confirmée')return ['Deux factures confirmées du même compteur sont nécessaires.'];
  const a=previous,change=Number(b.amount)-Number(a.amount);let unexplained=change;
  const result=['Écart avec '+a.name+' · '+money.format(change)];
  const days=d=>(Date.parse(d.end)-Date.parse(d.start))/86400000+1;
  if(days(a)>0&&days(b)>0)result.push('Périodes · '+days(a)+' puis '+days(b)+' jours');
  if([a,b].every(d=>d.quantity&&d.rate)){
    const volume=(Number(b.quantity)-Number(a.quantity))*Number(a.rate),price=Number(b.quantity)*(Number(b.rate)-Number(a.rate));
    if(days(a)>0&&days(b)>0){const duration=Number(a.quantity)*(days(b)-days(a))/days(a)*Number(a.rate);
      result.push('Durée au rythme antérieur (estimation) · '+money.format(duration),'Consommation hors durée · '+money.format(volume-duration));}
    else result.push('Consommation, durée comprise · '+money.format(volume));
    result.push('Tarif unitaire · '+money.format(price));unexplained-=volume+price;
  }else result.push('Volumes ou prix manquants pour isoler la consommation et le tarif.');
  if(a.fixed&&b.fixed){const fixed=Number(b.fixed)-Number(a.fixed);result.push('Part fixe · '+money.format(fixed));unexplained-=fixed;}
  result.push('Part non attribuée · '+money.format(unexplained));return result;
}
