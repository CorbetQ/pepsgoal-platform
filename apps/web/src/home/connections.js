export function connections(pane,h,ui){
  const {node,action,form,field,request}=ui;
  const path='/v1/home/properties/'+h.id+'/connections';
  pane.append(action('Météo et capteurs',async()=>{
    const {options,available,history}=await request(path);const tools=node('article');
    tools.append(node('h3','Météo et capteurs'),node('p',available?'Home Assistant disponible.':'Home Assistant indisponible pour ce logement.'));
    const check=(name,title,selected,disabled=false)=>{const label=node('label',title),c=node('input');c.type='checkbox';c.name=name;c.checked=selected;c.disabled=disabled;label.append(c);return label;};
    tools.append(action('Configurer',()=>form('Météo et capteurs',[
      check('sensors','Autoriser la lecture des capteurs Home Assistant',options.sensors,!available),check('vacation','Mode vacances',options.vacation),
      check('weather','Autoriser la météo Open-Meteo avec une position arrondie',Boolean(options.weather)),
      field('lat','Latitude approximative','text',options.weather?.lat??''),field('lon','Longitude approximative','text',options.weather?.lon??'')
    ],async d=>{
      const coordinate=k=>{const s=d.get(k).trim().replace(',','.');if(!s||!Number.isFinite(Number(s)))throw Error('Coordonnées requises.');return Number(s);};
      await request(path,'PUT',{sensors:d.has('sensors'),vacation:d.has('vacation'),weather:d.has('weather')?{lat:coordinate('lat'),lon:coordinate('lon')}:null});ui.render();
    })));
    if(options.sensors||options.weather)tools.append(action('Lire les conditions actuelles',async()=>{
      const v=await request(path+'/read','POST',{});const p=node('div');
      if(v.weather)p.append(node('p','Open-Meteo · '+v.weather.temp+' °C · '+v.weather.humidity+' %'));
      for(const r of v.sample.readings||[])p.append(node('p',r.name+' · '+(r.value??'Indisponible')+' '+r.unit));
      tools.append(p);
    }));
    if(history.length){const d=node('details');d.append(node('summary','Historique des capteurs'));for(const s of [...history].reverse())d.append(node('p',new Date(s.at).toLocaleString('fr')+' · '+s.readings.map(r=>r.name+' '+(r.value??'—')+' '+r.unit).join(', ')));tools.append(d);}
    pane.append(tools);
  }));
}
