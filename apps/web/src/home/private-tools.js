const vendor=new URL('./vendor/',import.meta.url);
const scripts=new Map();
function library(name){
  if(!scripts.has(name))scripts.set(name,new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=new URL(name,vendor);
    script.onload=resolve;script.onerror=()=>{scripts.delete(name);reject(Error('Bibliothèque locale indisponible.'));};document.head.append(script);
  }));
  return scripts.get(name);
}
function picker(ui,title,callback){
  const label=ui.field('image',title,'file');const input=label.lastChild;input.accept='image/*';
  input.onchange=async()=>{if(!input.files.length)return;try{
    if(input.files[0].size>16*1024*1024)throw Error('Limite de 16 Mio par photo.');
    await callback(input.files[0]);
  }catch(e){ui.report(e);}finally{input.value='';}};return label;
}
export function photoReading(ui,home,rows){
  const panel=ui.node('div'),choices=ui.node('div'),last=ui.node('p');
  panel.append(last,picker(ui,'Photo du compteur · lecture locale',async file=>{
    choices.textContent='Lecture sur cet appareil…';
    const {default:Tesseract}=await import('./vendor/tesseract.esm.min.js');
    const worker=await Tesseract.createWorker('eng',1,{workerPath:new URL('worker.min.js',vendor).href,corePath:new URL('tesseract-core-lstm.wasm.js',vendor).href,langPath:vendor.href,workerBlobURL:false});
    try{
      const {data}=await worker.recognize(file);
      const values=[...new Set((data.text.match(/\b\d{1,9}(?:[.,]\d{1,6})?\b/g)||[]).map(x=>x.replace(',','.')))];
      choices.textContent=values.length?'Choisissez puis vérifiez l’index.':'Aucun index détecté. Saisissez-le manuellement.';
      for(const value of values.slice(0,12))choices.append(ui.action(value,()=>{panel.closest('form').elements.value.value=value;}));
    }finally{await worker.terminate();}
  }),choices);
  queueMicrotask(()=>{const form=panel.closest('form');if(!form)return;const meter=form.elements.meter;
    const show=()=>{const r=rows.filter(r=>r.kind==='reading'&&r.data.meter===meter.value).sort((a,b)=>(b.data.day+b.data.time).localeCompare(a.data.day+a.data.time))[0];
      last.textContent='Dernier index · '+(r?.data.value||'Aucun')+' · '+(rows.find(r=>r.id===meter.value)?.data.unit||'Choisissez un compteur');};
    meter.addEventListener('change',show);show();
  });
  return panel;
}
function printReport(ui,title,parts){
  document.getElementById('insurance-print')?.remove();
  const report=ui.node('section');report.id='insurance-print';report.append(ui.node('h1',title),...parts);document.body.append(report);
  window.print();
}
export async function boxLabel(ui,home,r,rows){
  await library('qr.js');
  const qr=window.qrcode(0,'M');qr.addData('pepshome:box:'+home.id+':'+r.id);qr.make();
  const image=ui.node('img');image.alt='QR privé du carton';image.src=qr.createDataURL(6,24);await image.decode();
  printReport(ui,rows.find(x=>x.id===r.data.destination)?.data.name||r.data.room||'Destination à préciser',[image]);
}
export function scanBox(ui,home,rows,open){
  return picker(ui,'Lire la photo d’une étiquette',async file=>{
    await library('scan.js');const bitmap=await createImageBitmap(file);
    try{const ratio=Math.min(1,1800/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const data=ctx.getImageData(0,0,canvas.width,canvas.height),code=window.jsQR(data.data,data.width,data.height);
      const box=rows.find(r=>r.kind==='box'&&code?.data==='pepshome:box:'+home.id+':'+r.id);
      if(!box)throw Error('QR illisible ou carton absent du logement actif.');open(box);
    }finally{bitmap.close();}
  });
}
export async function conditionPhotos(ui,home,r,rows,target){
  const pair=ui.node('div');pair.className='photo-pair';
  for(const [key,title] of [['before','Entrée'],['after','Sortie']]){
    const figure=ui.node('figure');figure.append(ui.node('figcaption',title));
    const file=r.data[key]?await ui.file(home,r.data[key]):null;
    if(file?.mime==='image/jpeg'||file?.mime==='image/png'){
      const img=ui.node('img');img.alt=title+' · '+r.data.name;img.src='data:'+file.mime+';base64,'+file.content;
      await img.decode();figure.append(img);
    }else figure.append(ui.node('p','Photo à joindre'));pair.append(figure);
  }
  target.replaceChildren(pair,ui.node('p',r.data.notes||'Aucune réserve saisie.'));
  if(pair.querySelector('img'))target.append(ui.action('Exporter le comparatif en PDF',()=>printReport(ui,r.data.name,[
    ui.node('p',home.name+' · '+(rows.find(x=>x.id===r.data.room)?.data.name||'')),pair.cloneNode(true),ui.node('p',r.data.notes||'')
  ])));
}
export function intervention(ui,home,rows,pane){
  const eligible=rows.filter(r=>['asset','document','room','repair','layout','furniture'].includes(r.kind));
  const tools=ui.node('article');tools.append(ui.node('h3','Dossier d’intervention'));
  const selected=new Set();
  for(const r of eligible){const label=ui.node('label',r.data.name),box=ui.node('input');box.type='checkbox';
    box.onchange=()=>{if(box.checked)selected.add(r.id);else selected.delete(r.id);preview.replaceChildren();};label.prepend(box);tools.append(label);}
  const preview=ui.node('div');tools.append(ui.action('Relire la sélection',()=>{
    const items=eligible.filter(r=>selected.has(r.id));if(!items.length)throw Error('Sélectionnez au moins une fiche.');
    const description=items.map(r=>[r.data.name,...Object.entries(r.data).filter(([k])=>['serial','model','brand','width','depth','surface','notes'].includes(k))
      .map(([k,v])=>ui.catalog[r.kind].fields.find(f=>f.key===k).label+' · '+v)].join('\n')).join('\n\n');
    preview.replaceChildren(ui.node('p',description),ui.action('Exporter la sélection en ZIP',async()=>{
      const {zipSync,strToU8}=await import('./vendor/zip.js'),files={'Intervention.txt':strToU8(description)};let total=0;
      for(const r of items.filter(r=>r.kind==='document')){
        const f=await ui.file(home,r.id);if(!f)throw Error('Pièce absente · '+r.data.name);
        total+=f.content.length;if(total>48*1024*1024)throw Error('Réduisez la sélection à 36 Mio de fichiers.');
        files[r.data.name.replace(/[^\p{L}\d _-]/gu,'_').slice(0,60)+'-'+r.id+'.'+f.mime.split('/')[1]]=Uint8Array.from(atob(f.content),c=>c.charCodeAt(0));
      }
      ui.exportFile('Intervention.zip','application/zip',zipSync(files,{level:0}));
    }));
  }),preview);pane.append(tools);
}
