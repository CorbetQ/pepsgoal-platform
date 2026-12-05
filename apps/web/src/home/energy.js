const key=r=>r.data.meter+'|'+r.data.day+'|'+r.data.time;

// Les UUID de compteurs sont stables, même si deux compteurs ont le même nom.
export function previewCsv(text,rows){
  const lines=text.replace(/^\ufeff/,'').trim().split(/\r?\n/);
  if(lines.shift()!=='compteur;date;heure;index;remplacement')throw Error('En-tête attendu : compteur;date;heure;index;remplacement');
  if(lines.length>1000)throw Error('Limite de 1 000 relevés par import.');
  const known=new Map(rows.filter(r=>r.kind==='reading').map(r=>[key(r),r])),added=[];let duplicates=0;
  for(const [i,line] of lines.entries()){
    if(!line.trim())continue;
    const cols=line.split(';').map(v=>v.trim());if(cols.length!==5||!['oui','non',''].includes(cols[4]))throw Error('Ligne incorrecte · '+(i+2));
    const [meter,day,time,value,change]=cols;
    const r={kind:'reading',id:crypto.randomUUID(),data:{meter,day,time,value:value.replace(',','.'),change:change==='oui'?'Remplacement du compteur':'Relevé courant'}};
    const existing=known.get(key(r));
    if(existing){if(Number(existing.data.value)!==Number(r.data.value)||(existing.data.change==='Remplacement du compteur')!==(change==='oui'))throw Error('Valeur contradictoire à la ligne '+(i+2));duplicates++;continue;}
    known.set(key(r),r);added.push(r);
  }return {added,duplicates};
}
export function consumptionSeries(rows,meter){
  const readings=rows.filter(r=>r.kind==='reading'&&r.data.meter===meter.id).map(r=>r.data).sort((a,b)=>(a.day+a.time).localeCompare(b.day+b.time));
  return readings.slice(1).map((r,i)=>({day:r.day,delta:r.change==='Remplacement du compteur'?null:Number(r.value)-Number(readings[i].value),start:readings[i].day}));
}
export function forecastUse(series){
  // Les intervalles qui traversent un remplacement ne portent aucune consommation exploitable.
  const intervals=series.filter(p=>p.delta!==null&&p.day>p.start);
  if(intervals.length<2)return null;
  const rates=intervals.map(p=>p.delta/((Date.parse(p.day)-Date.parse(p.start))/86400000));
  const days=intervals.reduce((sum,p)=>sum+(Date.parse(p.day)-Date.parse(p.start))/86400000,0);
  return {estimate:30*intervals.reduce((s,p)=>s+p.delta,0)/days,low:30*Math.min(...rates),high:30*Math.max(...rates)};
}
export function confirmedCost(rows,month){
  const bills=rows.filter(r=>r.kind==='bill'&&r.data.day.startsWith(month)&&r.data.status==='Confirmée'&&r.data.type!=='Mensualité');
  if(!bills.length)return null;
  return bills.reduce((c,r)=>{const [euros,frac='']=r.data.amount.split('.');
    return c+(r.data.type==='Régularisation remboursée'?-1:1)*(Number(euros)*100+Number(frac.padEnd(2,'0')));},0);
}

// Les fractions de consommation sont réparties au prorata du temps entre deux index.
// Prix et index à six décimales, calcul en entiers puis arrondi final au centime.
export function estimatedEnergyCost(rows,meter) {
  const tariffs=rows.filter(r=>r.kind==='tariff'&&r.data.meter===meter.id).map(r=>r.data).sort((a,b)=>a.day.localeCompare(b.day));
  const reads=rows.filter(r=>r.kind==='reading'&&r.data.meter===meter.id).map(r=>r.data).sort((a,b)=>(a.day+a.time).localeCompare(b.day+b.time));
  const micros=v=>{const [w,f='']=v.split('.');return BigInt(w)*1000000n+BigInt(f.padEnd(6,'0'));};
  let picoEuros=0n,segments=0;
  for(let i=1;i<reads.length;i++){
    const a=reads[i-1],b=reads[i];if(b.change==='Remplacement du compteur')continue;
    const start=Date.parse(a.day+'T'+a.time+'Z'),end=Date.parse(b.day+'T'+b.time+'Z');
    if(end<=start)return null;
    const active=tariffs.filter(t=>t.day<=a.day).at(-1);if(!active)return null;
    const changes=tariffs.map(t=>({at:Date.parse(t.day+'T00:00Z'),price:t.price})).filter(t=>t.at>start&&t.at<end);
    let at=start,price=active.price;const delta=micros(b.value)-micros(a.value);
    for(const to of [...changes,{at:end,price}]){picoEuros+=delta*micros(price)*BigInt(to.at-at)/BigInt(end-start);at=to.at;price=to.price;}segments++;
  }
  return segments?Number((picoEuros+5000000000n)/10000000000n):null;
}
