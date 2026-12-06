import {civilToday,deadlines,lookupAll,nameOf} from './notebook.js';
import {confirmedCost} from './energy.js';
const iso=d=>d.toISOString().slice(0,10);
export function desk(ui,home,rows,pane){
  const {node,action,field}=ui;
  const today=civilToday(home);
  const agenda=node('section');agenda.className='agenda';
  const next=deadlines(home,rows).find(e=>e.day>=today||['task','handover','check'].includes(e.entry?.kind));
  const content=node('div');content.className='agenda-copy';
  content.append(node('h2','Prochaine échéance'));
  if(next){
    const stamp=node('time'),date=new Date(next.day+'T12:00Z');
    stamp.dateTime=next.day;stamp.className='date-stamp';
    stamp.append(node('span',date.toLocaleDateString('fr',{month:'short',timeZone:'UTC'})),node('strong',date.getUTCDate()));
    const timing=next.day<today?'En retard':next.day===today?'Aujourd’hui':date.toLocaleDateString('fr',{weekday:'long',timeZone:'UTC'});
    const open=action(next.title,()=>ui.route(next));open.className='agenda-open';
    content.append(open,node('p',timing));
    agenda.append(stamp,content);
  }else{
    content.append(node('strong','Aucune échéance prévue'));
    agenda.append(content);
  }
  pane.append(agenda);
  const controls=node('div'),detail=node('section');
  controls.className='agenda-tools';detail.className='desk-view';pane.append(controls,detail);
  let generation=0,activeTool;
  for(const [mode,path] of [
    ['Calendrier du logement','M4 6h16v15H4z M8 3v6m8-6v6M4 11h16'],
    ['Recherche transversale','M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0'],
    ['Comparer les logements','M5 4v16m14-16v16M2 7h6m8 10h6M10 12h4'],
  ]){
    const trigger=action(mode,async()=>{
    if(activeTool===trigger){++generation;activeTool=null;trigger.setAttribute('aria-expanded','false');detail.replaceChildren();return;}
    activeTool?.setAttribute('aria-expanded','false');activeTool=trigger;trigger.setAttribute('aria-expanded','true');
    const version=++generation;let period=0;
    const tools=node('article'),items=node('div'),sources=ui.homes().filter(h=>!h.archived||h===home);
    tools.append(node('h3',mode));
    const [label,which]=ui.select(mode==='Comparer les logements'?'Comparer avec':'Logements',
      mode==='Comparer les logements'?sources.filter(h=>h!==home).map((h,i)=>[String(sources.indexOf(h)),h.name]):
      [['active',home.name],['all','Tous mes logements']],mode==='Comparer les logements'?String(sources.findIndex(h=>h!==home)):'active');
    tools.append(label);
    let grouping,query;
    if(mode==='Calendrier du logement'){
      const [l,s]=ui.select('Période',[['week','Semaine'],['month','Mois']],'week');grouping=s;
      tools.append(l,action('Précédent',()=>{period--;return paint();}),action('Suivant',()=>{period++;return paint();}));s.onchange=()=>{period=0;void paint();};
    }
    if(mode==='Recherche transversale'){const l=field('whole','Rechercher un équipement, une pièce, un document','search');query=l.lastChild;tools.append(l);}
    tools.append(items);detail.replaceChildren(tools);
    let requestId=0;
    const books=new Map([[home,rows]]);
    async function paint(){
      const id=++requestId;
      const selection=mode==='Comparer les logements'?[home,sources[Number(which.value)]].filter((h,i,a)=>h&&a.indexOf(h)===i):which.value==='all'?sources:[home];
      const result=node('div'),events=[];
      for(const h of selection){
        try{
          if(!books.has(h))books.set(h,(await ui.read(h)).records);
          const data=books.get(h);
          if(mode==='Calendrier du logement')events.push(...deadlines(h,data));
          else if(mode==='Recherche transversale'){
            for(const r of lookupAll(data,query.value))result.append(action(h.name+' · '+ui.catalog[r.kind].singular+' · '+nameOf(r),()=>ui.route({home:h,entry:r})));
          }else{
            const p=data.find(r=>r.kind==='profile')?.data||{};
            const card=node('article');card.append(node('h3',h.name));
            for(const [key,title] of [['rent','Loyer déclaré (€)'],['charges','Charges déclarées (€)'],['surface','Surface déclarée (m²)'],['energyEstimate','Énergie mensuelle estimée (€)']])card.append(node('p',title+' · '+(p[key]||'Non renseigné')));
            const cost=confirmedCost(data,civilToday(h).slice(0,7));card.append(node('p','Énergie confirmée ce mois · '+(cost===null?'Indisponible':(cost/100).toLocaleString('fr')+' €')));result.append(card);
          }
        }catch(e){result.append(node('p',h.name+' · Dossier indisponible.'));}
      }
      if(mode==='Calendrier du logement'){
        const start=new Date(today+'T12:00Z');
        if(grouping.value==='week')start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7+7*period);
        else{start.setUTCDate(1);start.setUTCMonth(start.getUTCMonth()+period);}
        const end=new Date(start);if(grouping.value==='week')end.setUTCDate(end.getUTCDate()+7);else end.setUTCMonth(end.getUTCMonth()+1);
        result.prepend(node('strong','À partir du '+iso(start)));
        const found=events.filter(e=>e.day>=iso(start)&&e.day<iso(end)).sort((a,b)=>a.day.localeCompare(b.day));
        if(!found.length) result.append(node('p','Aucune échéance sur cette période.'));
        for(const e of found)result.append(action(e.day+' · '+e.home.name+' · '+e.title,()=>ui.route(e)));
      }
      if(generation===version&&id===requestId)items.replaceChildren(result);
    }
    if(query)query.oninput=()=>void paint();which.onchange=()=>void paint();await paint();
    });
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const icon=document.createElementNS(svg.namespaceURI,'path');icon.setAttribute('d',path);svg.append(icon);
    trigger.prepend(svg);trigger.setAttribute('aria-expanded','false');controls.append(trigger);
  }
}
