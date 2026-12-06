import {desk} from './desk.js';
import {budget,explainBill,linked,gaps,models,nameOf,civilToday} from './notebook.js';
import {restorePanel} from './restore.js';
import {photoReading,boxLabel,scanBox,conditionPhotos,intervention} from './private-tools.js';
import {confirmAction} from './confirmation.js';
import {privacy} from './privacy.js';
import {overlaps} from './layout.js';
import {connections} from './connections.js';
import {previewCsv,consumptionSeries,forecastUse,confirmedCost,estimatedEnergyCost} from './energy.js';
import {encodeFile} from './documents.js';
import {completeTask, meterTotals, validateBook} from './domain.js';
const svgNS='http://www.w3.org/2000/svg';
const labels=['Accueil','Énergie','Inventaire','Entretien','Plus'];
const paths=['M3 10l9-7 9 7M5 9v12h5v-6h4v6h5V9','M13 2L5 14h6l-1 8 10-13h-7z','M3 7l9-4 9 4v11l-9 4-9-4zM3 7l9 4 9-4m-9 4v11','M5 5h14v16H5zM9 5V3h6v2m-7 8 3 3 6-6','M5 6h14M5 12h14M5 18h14'];
let area='Accueil', active={'Entretien':'task'}, search='', generation=0, settings=false;
const catalog=await fetch(new URL('./catalog/sections.json',import.meta.url)).then(r=>r.json());
export function install({node,action,field,form,render,read,write,report,file,attach,request,loggedIn,queue,homes,erase,logout,history:activity,chooseHome,addHome,openDate,restore}) {
  let pinned=null,coverage=false;
  const expanded=new Set();
  function disclosure(key,title,defaultOpen=false){
    const details=node('details'),head=node('summary',title);
    details.className='disclosure';details.open=defaultOpen||expanded.has(key);
    details.append(head);
    details.addEventListener('toggle',()=>{if(!details.isConnected)return;if(details.open)expanded.add(key);else expanded.delete(key);});
    return details;
  }
  function focusMain(){
    document.getElementById('detail').focus({preventScroll:true});window.scrollTo(0,0);
  }
  const ui={node,action,field,form,render,read,write,file,report,homes,catalog,select,exportFile,confirm:confirmAction,restore:(raw,copy)=>restore(raw,copy,catalog),route};
  function route({home:h,entry,visit}){
    chooseHome(h);settings=false;search='';
    if(!entry){area='Accueil';pinned=null;render();openDate(h,visit);return;}
    area=catalog[entry.kind].area;if(area==='Accueil')expanded.add('home-records');active[area]=entry.kind;pinned={home:h.id,id:entry.id};coverage=false;
    render();document.getElementById('detail').focus({preventScroll:true});window.scrollTo(0,0);
  }
  const root=document.documentElement;
  const theme=()=>{const t=localStorage.getItem('pepshome.theme')||'Système';
    root.dataset.dark=String(t==='Sombre'||(t==='Système'&&matchMedia('(prefers-color-scheme:dark)').matches));
    root.dataset.comfort=String(localStorage.getItem('pepshome.comfort')==='true');
    root.dataset.accent=localStorage.getItem('pepshome.accent')||'Lagune';};
  theme();matchMedia('(prefers-color-scheme:dark)').addEventListener('change',theme);
  function select(label,values,value) {
    const l=node('label',label),s=node('select');
    for(const [id,title] of values){const o=node('option',title);o.value=id;s.append(o);} s.value=value;l.append(s);return [l,s];
  }
  const nav=document.getElementById('areas');
  function symbol(index) {
    const svg=document.createElementNS(svgNS,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS(svgNS,'path');
    path.setAttribute('d',paths[index]);
    svg.append(path);
    return svg;
  }
  function navigate(index, section) {
    settings=false;pinned=null;coverage=false;
    area=labels[index];
    if(section) active[area]=section;
    search='';
    render();
    document.getElementById('detail').focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  for(const [i,t] of labels.entries()){
    const btn=action(t==='Plus'?'Dossiers':t,()=>navigate(i));
    btn.prepend(symbol(i));
    nav.append(btn);
  }
  document.getElementById('settings').onclick=()=>{settings=!settings;document.getElementById('switcher').open=false;render();focusMain();};
  function exportFile(name,type,content){const a=node('a'),url=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
  function planGraphic(entry,rows){
    const svg=document.createElementNS(svgNS,'svg'),d=entry.data;svg.setAttribute('viewBox','0 0 '+d.width+' '+d.depth);svg.setAttribute('class','plan');
    svg.setAttribute('role','img');svg.setAttribute('aria-label','Plan '+d.name+', '+d.width+' par '+d.depth+' mètres');
    for(const o of rows.filter(r=>r.kind==='furniture'&&r.data.layout===entry.id)){
      const rect=document.createElementNS(svgNS,'rect'),f=o.data,rot=['90°','270°'].includes(f.angle);
      for(const [k,v] of Object.entries({x:f.x,y:f.y,width:rot?f.depth:f.width,height:rot?f.width:f.depth,fill:'var(--accent)'}))rect.setAttribute(k,v);
      const title=document.createElementNS(svgNS,'title');title.textContent=f.name;rect.append(title);svg.append(rect);
    }return svg;
  }
  function editor(type,entry,book,home){
    const sec=catalog[type],inputs=sec.fields.map(f=>{
      const v=entry.data[f.key]||'';let el;
      if(f.type==='choice'||f.type.startsWith('ref:')){
        const options=f.options?.map(o=>[o,o])||book.records.filter(r=>r.kind===f.type.slice(4)).map(r=>[r.id,r.data.name]);
        const [l,s]=select(f.label,[['','Choisir'],...options],v);s.name=f.key;s.required=f.required;el=l;
      }else{
        el=field(f.key,f.label,f.type==='long'?'textarea':['date','time'].includes(f.type)?f.type:'text',v,f.required);
        if(['decimal','integer','money'].includes(f.type)) el.lastChild.inputMode=f.type==='integer'?'numeric':'decimal';
      }return el;
    });
    if(sec.fields.length>7){
      const extra=node('details');extra.className='minor-disclosure';
      extra.append(node('summary','Informations complémentaires'));
      const essential=new Set(['name','room','category','day','meter','type','status']);
      for(let i=sec.fields.length-1;i>=0;i--){
        const f=sec.fields[i];if(f.required||entry.data[f.key]||essential.has(f.key))continue;
        extra.insertBefore(inputs.splice(i,1)[0],extra.children[1]||null);
      }
      if(extra.children.length>1)inputs.push(extra);
    }
    if(type==='reading')inputs.unshift(photoReading(ui,home,book.records));
    form(sec.singular,inputs,async values=>{
      const data={};for(const f of sec.fields){let v=values.get(f.key).trim();if(['decimal','money'].includes(f.type))v=v.replace(',','.');if(v)data[f.key]=v;}
      const rows=[...book.records.filter(r=>r.id!==entry.id),{kind:type,id:entry.id,data}];validateBook(rows,catalog);
      await write(home,book.version,rows);await render();
    });
  }
  function list(pane,home,book){
    const rows=book.records,secKeys=Object.keys(catalog).filter(k=>catalog[k].area===area);
    const kind=active[area]||secKeys[0],sec=catalog[kind];
    const controls=node('div');controls.className='sectionbar';
    const [chooser,sel]=select('Rubrique',secKeys.map(k=>[k,catalog[k].label]),kind);sel.id='section-picker';controls.append(chooser);
    sel.onchange=async()=>{pinned=null;coverage=false;active[area]=sel.value;search='';await render();document.getElementById('section-picker')?.focus();};
    const items=rows.filter(r=>r.kind===kind);
    const tools=disclosure('tools-'+area+'-'+kind,'Outils de la rubrique');
    tools.classList.add('minor-disclosure');
    if(area==='Plus'){
      const directory=node('section');directory.className='directory';
      for(const [title,keys] of [['Documents et état des lieux',['document','condition','handover']],['Déménagement',['check','box','moveCost']],['Plans du logement',['layout','furniture']]]){
        const group=node('div');group.append(node('h2',title));
        for(const key of keys){
          const button=action(catalog[key].label,async()=>{active[area]=key;search='';pinned=null;await render();document.getElementById('section-picker')?.focus();});
          if(kind===key)button.setAttribute('aria-current','true');group.append(button);
        }
        directory.append(group);
      }
      pane.append(directory);
    }
    controls.id='record-tools';controls.tabIndex=-1;
    if(home.role!=='reader' && kind!=='completion' && (kind!=='profile'||!items.length))controls.append(action('Ajouter · '+sec.singular,()=>editor(kind,{id:crypto.randomUUID(),data:{}},book,home)));
    if(pinned?.home===home.id)controls.append(action('Afficher toute la rubrique',()=>{pinned=null;render();}));
    if(kind==='asset')tools.append(action(coverage?'Afficher tous les équipements':'Équipements à couverture incomplète',()=>{coverage=!coverage;render();}));
    if(kind==='box')tools.append(scanBox(ui,home,rows,r=>route({home,entry:r})));
    if(kind==='moveCost')for(const line of budget(rows))pane.append(node('p',line));
    if(area==='Plus'){const pack=node('div');tools.append(action('Préparer un dossier d’intervention',()=>{pack.replaceChildren();intervention(ui,home,rows,pack);}),pack);}
    pane.append(controls);const results=node('div');results.className='records';
    const lookup=v=>rows.find(r=>r.id===v)?.data.name||v;
    if(home.role!=='reader' && kind==='reading'){
      tools.append(action('Importer un CSV',()=>{
        const input=field('csv','Fichier CSV (1 Mo maximum)','file','',true);input.lastChild.accept='.csv,text/csv';
        const preview=node('div');preview.setAttribute('role','status');let batch=null;
        input.lastChild.onchange=async()=>{batch=null;try{
          const picked=input.lastChild.files[0];if(!picked||picked.size>1048576)throw Error('Limite de 1 Mo.');
          const candidate=previewCsv(await picked.text(),rows);validateBook([...rows,...candidate.added],catalog);
          batch=candidate;preview.replaceChildren(node('p',batch.added.length+' nouveaux relevés · '+batch.duplicates+' doublons.'));
          batch.added.slice(0,8).forEach(r=>preview.append(node('p',lookup(r.data.meter)+' · '+r.data.day+' · '+r.data.value)));
        }catch(e){preview.textContent=e.message;}};
        form('Importer des relevés',[node('p','Colonnes séparées par un point-virgule : compteur;date;heure;index;remplacement. Utilisez l’identifiant du compteur, une date AAAA-MM-JJ et oui ou non.'),input,preview],async()=>{
          if(!batch)throw Error('Vérifiez l’aperçu avant de confirmer.');
          if(batch.added.length)await write(home,book.version,[...rows,...batch.added]);render();},'Confirmer l’import');
      }));
    }
    if(kind==='asset' && items.length)tools.append(action('Exporter pour l’assurance (PDF)',()=>{
      const report=node('section');report.id='insurance-print';report.append(node('h1','Inventaire assurance'),node('p',home.name+' · '+new Date().toLocaleDateString('fr')));
      for(const r of matching()){const a=node('article');a.append(node('h2',r.data.name));for(const f of sec.fields)if(f.key!=='name'&&r.data[f.key])a.append(node('p',f.label+' · '+(f.type.startsWith('ref:')?lookup(r.data[f.key]):r.data[f.key])));report.append(a);}
      document.getElementById('insurance-print')?.remove();document.body.append(report);window.print();
    }));
    if(items.length){
      const label=field('query','Rechercher dans '+sec.label.toLowerCase(),'search',search);controls.append(label);
      label.lastChild.oninput=e=>{search=e.target.value;cards();};
      tools.append(action('Exporter en CSV',()=>{
        const esc=v=>'"'+(/^[=+@-]/.test(String(v).trimStart())?"'":'')+String(v).replaceAll('"','""')+'"';
        const cells=r=>sec.fields.map(f=>f.type.startsWith('ref:')?lookup(r.data[f.key]||''):r.data[f.key]||'');
        const lines=[sec.fields.map(f=>f.label),...matching().map(cells)];exportFile('PepsHome-'+kind+'.csv','text/csv;charset=utf-8','\ufeff'+lines.map(l=>l.map(esc).join(';')).join('\r\n'));
      }));
    }
    function matching(){return items.filter(r=>(pinned?.home!==home.id||pinned.id===r.id)&&(!coverage||kind!=='asset'||gaps(r).length)).filter(r=>Object.values(r.data).some(v=>lookup(v).toLocaleLowerCase('fr').includes(search.toLocaleLowerCase('fr'))));}
    function cards(){results.replaceChildren();if(!matching().length){
      const empty=node('div');empty.className='empty-records';
      empty.append(node('h3',items.length?'Aucun résultat':sec.label),node('p',items.length?'Modifiez votre recherche ou vos filtres.':'Aucune fiche dans cette rubrique pour '+home.name+'.'));
      results.append(empty);
    }
      for(const r of matching()){
        const d=r.data,record=node('article');record.className='record';record.dataset.recordId=r.id;
        const title=d.name||lookup(d.meter)+' · '+d.day;
        const body=disclosure('record-'+home.id+'-'+r.id,title,pinned?.home===home.id && pinned.id===r.id);
        const heading=node('h3');heading.textContent=title;
        const summary=body.firstElementChild;summary.replaceChildren(heading);
        const metadata=[d.room&&lookup(d.room),d.status,d.day,d.unit,d.category,d.type].filter(Boolean).slice(0,2).join(' · ');
        if(metadata)summary.append(node('span',metadata));
        body.className='record-detail';record.append(body);
        const card=node('div');card.className='record-content';body.append(card);const dl=node('dl');
        for(const f of sec.fields){if(d[f.key]&&f.key!=='name')dl.append(node('dt',f.label),node('dd',f.type.startsWith('ref:')?lookup(d[f.key]):d[f.key]));} card.append(dl);
        if(kind==='meter'){
          card.append(node('small','Identifiant CSV · '+r.id));
          const series=consumptionSeries(rows,r);
          if(series.length){const details=node('details');details.append(node('summary','Historique de consommation'));
            const period=select('Regrouper par',[['10','Jour'],['7','Mois'],['4','Année']],'7');
            const plot=node('div');details.append(period[0],plot);card.append(details);
            const draw=()=>{const groups=new Map();for(const p of series)if(p.delta!==null){const k=p.day.slice(0,+period[1].value);groups.set(k,(groups.get(k)||0)+p.delta);}
              const max=Math.max(1,...groups.values());plot.replaceChildren(node('small','Écarts affectés à la date du relevé de fin.'));
              for(const [when,sum] of groups){const line=node('p',when+' · '+sum.toLocaleString('fr')+' '+d.unit.split(' · ')[1]+' ');const bar=node('meter');bar.max=max;bar.value=sum;bar.setAttribute('aria-label',when);line.append(bar);plot.append(line);}
            };period[1].onchange=draw;draw();
          }
          const priced=estimatedEnergyCost(rows,r);
          if(priced!==null)card.append(node('p','Coût variable estimé · '+(priced/100).toLocaleString('fr',{style:'currency',currency:'EUR'})+' TTC, hors abonnement. Répartition uniforme entre relevés lors d’un changement de tarif.'));
          const recent=series.at(-1),days=recent?(Date.parse(recent.day)-Date.parse(recent.start))/86400000:0;
          if(d.alertRate&&recent?.delta!==null&&days>0&&recent.delta/days>Number(d.alertRate))card.append(node('p','Seuil journalier dépassé sur le dernier intervalle.'));
          const surface=Number(rows.find(e=>e.kind==='profile')?.data.surface);
          if(qtyForArea()!==null && surface>0)card.append(node('p','Par mètre carré · '+(qtyForArea()/surface).toLocaleString('fr')+' '+d.unit.split(' · ')[1]+'/m² sur la période relevée.'));
          function qtyForArea(){return meterTotals(rows,r);}
          const projection=forecastUse(series);
          if(projection)card.append(node('p','Projection sur 30 jours · '+projection.estimate.toFixed(1)+' '+d.unit.split(' · ')[1]+' si le rythme reste stable. Plage des rythmes observés : '+projection.low.toFixed(1)+' à '+projection.high.toFixed(1)+'.'));
          const qty=meterTotals(rows,r);if(qty!==null){
          card.append(node('p','Consommation relevée · '+qty.toLocaleString('fr')+' '+d.unit.split(' · ')[1]));
          if(d.unit==='Gaz · m³'&&d.factor)card.append(node('p','Équivalent · '+(qty*Number(d.factor)).toLocaleString('fr')+' kWh'));
        }}
        const editable=home.role!=='reader';
        const newEntry=(type,data)=>editor(type,{kind:type,id:crypto.randomUUID(),data},book,home);
        if(kind==='room'){
          card.append(node('h3','Carnet de la pièce'));
          for(const row of linked(rows,r))card.append(action(catalog[row.kind].singular+' · '+nameOf(row),()=>route({home,entry:row})));
          if(editable)card.append(action('Ajouter un équipement ici',()=>newEntry('asset',{room:r.id})));
        }
        if(kind==='asset'){
          if(gaps(r).length)card.append(node('p','Couverture à compléter · '+gaps(r).join(', ')));
          card.append(node('h3','Historique de l’équipement'));
          if(d.purchase)card.append(node('p',d.purchase+' · Achat · '+(d.amount||'Non renseigné')+' €'));
          const repairs=rows.filter(x=>x.kind==='repair'&&x.data.asset===r.id).sort((a,b)=>(a.data.day||'').localeCompare(b.data.day||''));
          for(const x of repairs)card.append(action([x.data.day,x.data.name,x.data.status,x.data.cost&&x.data.cost+' €'].filter(Boolean).join(' · '),()=>route({home,entry:x})));
          card.append(node('p','Frais de réparation renseignés · '+(repairs.reduce((sum,x)=>sum+Math.round(Number(x.data.cost||0)*100),0)/100).toLocaleString('fr')+' €'));
          if(editable){
            card.append(action('Ajouter une réparation',()=>newEntry('repair',{asset:r.id,day:civilToday(home)})));
            for(const model of models(r))card.append(action(model,()=>newEntry('task',{name:model,asset:r.id,cadence:'Chaque année',day:civilToday(home),type:'Entretien courant',notes:'Adapter à la notice du fabricant.'})));
          }
        }
        if(kind==='handover'){
          const missing=['keys','badges','reading','notes'].filter(k=>!d[k]).map(k=>catalog.handover.fields.find(f=>f.key===k).label);
          card.append(node('p',missing.length?'À compléter · '+missing.join(', '):'Informations de remise renseignées.'));
        }
        if(kind==='bill')for(const line of explainBill(r,rows))card.append(node('p',line));
        if(kind==='box')card.append(action('Étiquette QR privée',()=>boxLabel(ui,home,r,rows)));
        if(kind==='condition'){const view=node('div');card.append(action('Comparer les photos',()=>conditionPhotos(ui,home,r,rows,view)),view);}
        if(kind==='meter'&&editable){
          const day=civilToday(home),time=new Intl.DateTimeFormat('fr',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:home.zone}).format(new Date());
          card.append(action('Saisir un relevé de ce compteur',()=>newEntry('reading',{day,time,meter:r.id})));
          const last=consumptionSeries(rows,r).filter(x=>x.delta!==null&&x.day>x.start).at(-1);
          if(last&&d.alertRate){
            const over=last.delta/((Date.parse(last.day)-Date.parse(last.start))/86400000)>Number(d.alertRate);
            if(over)card.append(action('Programmer un relevé de contrôle',()=>newEntry('task',{day:new Date(Date.parse(day)+86400000).toISOString().slice(0,10),meter:r.id,name:'Contrôler '+d.name,cadence:'Une fois',type:'Entretien courant'})));
            if(rows.some(x=>x.kind==='task'&&x.data.meter===r.id&&x.data.day<=last.day))card.append(node('p',over?'Contrôle · seuil toujours dépassé':'Contrôle · retour sous le seuil'));
          }
        }
        if(kind==='supply'&&Number(d.stock)<=Number(d.threshold))card.append(node('p','À réapprovisionner'));
        const today=new Intl.DateTimeFormat('sv-SE',{timeZone:home.zone}).format(new Date());
        if(kind==='asset'&&d.warranty&&d.warranty<today)card.append(node('p','Garantie expirée'));
        if(kind==='document'){
          const tools=node('div');
          tools.append(action('Consulter la pièce jointe',async()=>{
            const current=await file(home,r.id);tools.replaceChildren();
            if(current){tools.append(action('Exporter la version '+current.version,()=>{
              const binary=Uint8Array.from(atob(current.content),c=>c.charCodeAt(0));
              exportFile('PepsHome-'+r.id+'.'+current.mime.split('/')[1],current.mime,binary);
            }));}
            if(home.role==='reader')return;
            const l=field('attachment',current?'Remplacer le fichier':'Joindre un fichier (4 Mo maximum)','file');const input=l.lastChild;
            input.accept='application/pdf,image/jpeg,image/png';input.onchange=async()=>{
              if(!input.files.length)return;
              try{const data=await encodeFile(input.files[0]);await attach(home,r.id,current?.version||0,data);render();}catch(e){report(e);}
            };tools.append(l);
          }));card.append(tools);
        }
        if(kind==='layout'){
          const graphic=planGraphic(r,rows);card.append(graphic);
          const parts=rows.filter(o=>o.kind==='furniture'&&o.data.layout===r.id);
          for(const [index,rect] of [...graphic.querySelectorAll('rect')].entries()){
            const room=rows.find(x=>x.kind==='room'&&x.id===parts[index]?.data.room);if(!room)continue;
            rect.style.cursor='pointer';rect.onclick=()=>route({home,entry:room});
          }
          for(const room of rows.filter(x=>x.kind==='room'&&parts.some(o=>o.data.room===x.id)))card.append(action('Carnet · '+room.data.name,()=>route({home,entry:room})));
          const objects=rows.filter(o=>o.kind==='furniture'&&o.data.layout===r.id);
          for(const message of overlaps(r,objects))card.append(node('p','Collision indicative · '+message));
          if(home.role!=='reader'){
            if(objects.length){const [label,which]=select('Élément du plan',objects.map(o=>[o.id,o.data.name]),objects[0].id);card.append(label);
              for(const [name,dx,dy,rotate] of [['Gauche',-.1,0,false],['Droite',.1,0,false],['Haut',0,-.1,false],['Bas',0,.1,false],['Pivoter de 90°',0,0,true]]){
                card.append(action(name,async()=>{const item=objects.find(o=>o.id===which.value);const data={...item.data};
                  data.x=Math.max(0,Number(data.x)+dx).toFixed(2);data.y=Math.max(0,Number(data.y)+dy).toFixed(2);
                  if(rotate)data.angle=((parseInt(data.angle,10)+90)%360)+'°';
                  const next=rows.map(o=>o.id===item.id?{...o,data}:o);validateBook(next,catalog);await write(home,book.version,next);render();
                }));
              }
            }
            card.append(action('Dupliquer la variante',()=>form('Nouvelle variante',[field('name','Nom de la variante','text','',true)],async d=>{
              const id=crypto.randomUUID();const copy={...r,id,data:{...r.data,name:d.get('name').trim()}};
              const next=[...rows,copy,...objects.map(o=>({...o,id:crypto.randomUUID(),data:{...o.data,layout:id}}))];validateBook(next,catalog);await write(home,book.version,next);render();
            })));
          }
        }
        if(kind==='task' && loggedIn() && !home.share){
          card.append(action('Lien avec un objectif Goal',async()=>{
            const path='/v1/home/properties/'+home.id+'/task-links/'+r.id;
            const [goals,link]=await Promise.all([request('/v1/home/goals'),request(path)]);
            const [l,s]=select('Routine privée',[['','Aucun partage'],...goals.items.map(g=>[g.id,g.title])],link.goalId||'');s.name='goalId';
            form('Lien avec Goal',[node('p','Autorisez le partage des dates de réalisation avec une routine privée. Les corrections et annulations sont propagées.'),l],async d=>{
              await request(path,'PUT',{goalId:d.get('goalId')||null});render();
            },'Confirmer');
          }));
        }
        if(kind==='task'&&editable)card.append(action('Prendre en charge',async()=>{const actor=loggedIn()?queue.user:'Sur cet appareil';
          await write(home,book.version,rows.map(x=>x.id===r.id?{...x,data:{...x.data,assignee:actor}}:x));render();}));
        if(kind==='task'){if(rows.some(e=>e.kind==='completion'&&e.data.task===r.id&&e.data.day===d.day))card.append(node('p','Tâche validée'));
          else if(home.role!=='reader')card.append(action('Valider la réalisation',async()=>{await write(home,book.version,completeTask(rows,r,today,loggedIn()?queue.user:'Sur cet appareil'));render();}));}
        if(home.role!=='reader' && kind!=='completion')card.append(action('Modifier',()=>editor(kind,r,book,home)));
        if(home.role!=='reader')card.append(action('Supprimer',async()=>{if(await confirmAction('Supprimer cette fiche ?')){const next=rows.filter(e=>e.id!==r.id);validateBook(next,catalog);await write(home,book.version,next);render();}}));results.append(record);
      }
    }
    if(tools.children.length>1)pane.append(tools);cards();pane.append(results);
  }
  return async function draw(pane,h,showVisits){
    const seq=++generation;
    pane.dataset.area=String(labels.indexOf(area));
    pane.classList.toggle('preferences',settings);
    for(const [i,b] of [...nav.children].entries()) {if(!settings&&area===labels[i])b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
    document.getElementById('settings').setAttribute('aria-pressed',String(settings));
    if(settings){
      pane.append(node('h1','Paramètres'));
      const housing=node('article');housing.append(node('h2','Logement actif'));
      const all=homes();if(all.length){
        const [l,s]=select('Changer de logement',all.map((x,i)=>[String(i),x.name+(x.archived?' · archivé':'')]),String(all.indexOf(h)));
        s.id='housing-picker';s.onchange=async()=>{chooseHome(all[Number(s.value)]);pinned=null;await render();document.getElementById('housing-picker')?.focus();};housing.append(l);
      }
      housing.append(action('Créer un logement',addHome));pane.append(housing);
      const appearance=node('article');appearance.append(node('h2','Apparence et lecture'));pane.append(appearance);
      const comfort=node('label','Lecture confort'),toggle=node('input');toggle.type='checkbox';toggle.checked=root.dataset.comfort==='true';
      toggle.onchange=()=>{localStorage.setItem('pepshome.comfort',String(toggle.checked));theme();};comfort.prepend(toggle);appearance.append(comfort);

      for(const [k,title,choices] of [['theme','Apparence',['Système','Clair','Sombre']],['accent','Couleur d’accent',['Lagune','Terre cuite','Encre']]]){
        const [l,s]=select(title,choices.map(v=>[v,v]),localStorage.getItem('pepshome.'+k)||choices[0]);
        s.onchange=()=>{localStorage.setItem('pepshome.'+k,s.value);theme();};appearance.append(l);
      }
      const storage=disclosure('backup','Sauvegarde et données');pane.append(storage);
      if(!loggedIn())restorePanel(ui,storage);
      privacy(storage,{node,action,form,field,request,loggedIn,homes,read,file,erase,logout,render});
      if(loggedIn()){
        const privacy=node('article');privacy.append(node('h2','Compte PepsID · Peps Suite'));pane.append(privacy);
        const dashboard=node('a','Ouvrir mon tableau Peps Suite');dashboard.href='../suite/';privacy.append(dashboard);
        const prefs=await request('/v1/suite/preferences');if(seq!==generation)return;
        privacy.append(node('p',prefs.homeSummary?'Le résumé du logement est partagé avec votre tableau Peps Suite.':'Le partage du résumé est désactivé.'));
        privacy.append(action(prefs.homeSummary?'Révoquer le partage':'Autoriser le résumé dans Peps Suite',async()=>{
          await request('/v1/suite/preferences','PUT',{homeSummary:!prefs.homeSummary});render();
        }));
        if(prefs.homeSummary){const summary=await request('/v1/suite/summary');
          privacy.append(node('p',summary.home?summary.home.tasksDue+' tâches dues · '+summary.home.warrantiesNear+' garanties à échéance sous 30 jours':'Résumé indisponible.'));}
      }
      const c=node('article');c.append(node('h2','Mises à jour'),node('p','Version web · 0.6.0'));
      const a=node('a','Consulter les versions de PepsHome');a.href='https://github.com/CorbetQ/PepsHome/releases';c.append(a);pane.append(c);return;
    }
    const hero=node('div');hero.className='hero';
    const intro=node('div');const index=labels.indexOf(area);
    const currentArea=area==='Plus'?'Dossiers':area;
    if(area==='Accueil' && h){
      intro.append(node('p',new Intl.DateTimeFormat('fr',{weekday:'long',day:'numeric',month:'long',timeZone:h.zone}).format(new Date())),node('h1',h.name));
    }else if(h){intro.append(node('p',h.name),node('h1',currentArea));}
    else intro.append(node('h1','Mon logement'));
    hero.append(intro);
    if(area==='Accueil'){
      const illustration=node('img');illustration.src='maison.svg';illustration.alt='';hero.append(illustration);
    }else hero.append(symbol(index));
    pane.append(hero);
    if(!h){
      const empty=node('article');empty.className='welcome';
      empty.append(node('h2','Aucun logement enregistré'),node('p','Créez un logement pour retrouver ses échéances, son inventaire et ses documents.'));
      const start=action('Ajouter un logement',addHome);
      start.className='primary';empty.append(start);pane.append(empty);return;
    }
    try {const book=await read(h);if(seq!==generation)return;
      if(area==='Accueil'){
        desk(ui,h,book.records,pane);
        pane.append(node('h2','Accès rapides'));
        const shortcuts=node('div');shortcuts.className='shortcuts';
        for(const [i,title,section,unit] of [[1,'Mes compteurs','meter','compteur'],[2,'Mes équipements','asset','équipement'],[3,'Mon entretien','task','tâche']]){
          const count=book.records.filter(r=>r.kind===section).length;
          const button=action(title,()=>navigate(i,section));
          button.setAttribute('aria-label',title);
          button.replaceChildren(symbol(i),node('strong',title),node('span',count+' '+unit+(count>1?'s':'')));shortcuts.append(button);
        }
        pane.append(shortcuts);
        const month=civilToday(h).slice(0,7),cost=confirmedCost(book.records,month);
        if(cost!==null)pane.append(node('p','Énergie facturée ce mois · '+new Intl.NumberFormat('fr',{style:'currency',currency:'EUR'}).format(cost/100)));
      }
      if(book.status){
        pane.append(node('p',book.status));
        if(book.status.startsWith('Conflit'))pane.append(action('Exporter les modifications locales',()=>exportFile('PepsHome-conflit.json','application/json',JSON.stringify(book.records,null,2))),
          action('Reprendre la version serveur',async()=>{if(await confirmAction('Abandonner les modifications locales de ce dossier ?')){await queue.discard(h.id);render();}}));
        else if(loggedIn())pane.append(action('Synchroniser maintenant',async()=>{await queue.reconnect();render();}));
      }
      const recordsPane=area==='Accueil'?disclosure('home-records','Pièces et fiche du logement'):pane;
      if(area==='Accueil'){
        pane.append(recordsPane);
        const move=disclosure('home-move','Déménagement et rendez-vous');pane.append(move);showVisits(move);
        const history=disclosure('home-history','Historique du logement');pane.append(history);
        const loadHistory=async()=>{
        const entries=await activity(h),panel=node('article');panel.append(node('h3','Historique du logement'));
        if(!entries.length)panel.append(node('p','Aucune modification enregistrée.'));
        for(const e of [...entries].reverse())panel.append(node('p',new Date(e.at).toLocaleString('fr')+' · '+e.action+' · '+e.name+' · '+e.differences.map(s=>{const [key,detail]=s.split(' · ');return (catalog[e.kind]?.fields.find(f=>f.key===key)?.label||key)+(detail?' · '+detail:'');}).join(', ')));history.append(panel);
        };
        const fetchHistory=()=>{if(history.open && !history.querySelector('article'))loadHistory().catch(report);};
        history.addEventListener('toggle',fetchHistory);
      }
      list(recordsPane,h,book);
      if(area==="Plus" && loggedIn() && !h.share)connections(pane,h,{node,action,form,field,request,render});
    }catch(e){if(seq===generation){report(e);pane.append(action('Réessayer',()=>render()));}}

  };
}
