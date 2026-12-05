import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const base=new URL(process.env.API_URL||'http://127.0.0.1:8080');
assert.ok(['localhost','127.0.0.1'].includes(base.hostname));
async function call(method,path,status,token,body){
  const res=await fetch(new URL(path,base),{method,headers:{...(token&&{authorization:'Bearer '+token}),...(body&&{'content-type':'application/json'})},body:body&&JSON.stringify(body)});
  const data=res.status===204?null:await res.json();assert.equal(res.status,status,method+' '+path+' '+JSON.stringify(data).slice(0,200));return data;
}
async function account(){
  const user={username:'test'+randomUUID().replaceAll('-','').slice(0,9),password:'local-testing-123'};
  const data=await call('POST','/v1/auth/register',201,null,{...user,displayName:'Test Home',acceptTerms:true});
  return {...user,token:data.accessToken};
}
const a=await account(),b=await account(),id=randomUUID(),path='/v1/home/properties/'+id,book=path+'/book';
const h={name:'Logement test',version:0,zone:'Europe/Paris',contractEnd:null,inspections:[]};
await call('PUT',path,201,a.token,h);
const row=(kind,data)=>({id:randomUUID(),kind,data});
const meter=row('meter',{name:'Gaz',unit:'Gaz · m³'}),room=row('room',{name:'Salon'});
const doc=row('document',{name:'Bail',category:'Bail'}),file=path+'/documents/'+doc.id+'/file';
const records=[room,meter,doc,row('asset',{name:'Fauteuil',room:room.id}),row('reading',{meter:meter.id,day:'2026-03-10',time:'09:00',value:'60'}),
  row('task',{name:'Inspection',day:'2026-03-01',cadence:'Chaque mois',type:'Professionnel'})];
const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
const water=row('meter',{name:'Eau',unit:'Eau · m³'});
records.push(water,...['10','12.5'].map((value,index)=>row('reading',{meter:water.id,day:localDay,time:'0'+index+':00',value})));
await call('PUT',book,200,a.token,{version:0,records});await call('PUT',book,200,a.token,{version:0,records});
const second=await call('POST','/v1/auth/login',200,null,{username:a.username,password:a.password});
assert.deepEqual((await call('GET',book,200,second.accessToken)).records,records);
await call('PUT',book,409,a.token,{version:0,records:[]});
await call('PUT',book,400,a.token,{version:1,records:[...records,row('reading',{meter:meter.id,day:'2026-03-11',time:'09:00',value:'2'})]});
await call('GET',book,404,b.token);await call('PUT',file,404,b.token,{version:0,content:Buffer.from('%PDF-1.7').toString('base64')});
const data=Buffer.from('%PDF-1.7').toString('base64');
await call('PUT',file,200,a.token,{version:0,content:data});await call('PUT',file,409,a.token,{version:0,content:data});
await call('PUT',file,400,a.token,{version:1,content:Buffer.from('not a document').toString('base64')});
assert.equal((await call('GET',file,200,a.token)).content,data);await call('GET',file,404,b.token);
for(const role of ['reader','editor']){
  const {id:share}=await call('POST',path+'/members',201,a.token,{username:b.username,role});const q='?share='+share;
  await call('GET',book+q,404,b.token);
  await call('POST','/v1/home/shares/'+share+'/accept',200,b.token);
  await call('GET',file+q,200,b.token);await call('PUT',book+q,role==='reader'?403:200,b.token,{version:1,records});
  await call('DELETE','/v1/home/shares/'+share,204,a.token);await call('GET',file+q,404,b.token);
}
assert.equal((await call('GET','/v1/suite/summary',200,a.token)).home,null);
await call('PUT','/v1/suite/preferences',200,a.token,{homeSummary:true});
const summary=(await call('GET','/v1/suite/summary',200,a.token)).home;
assert.equal(summary.tasksDue,1);
assert.ok(summary.consumption.some(r=>r.unit==='Eau · m³' && Number(r.quantity)===2.5));
await call('PUT','/v1/suite/preferences',200,a.token,{homeSummary:false});
assert.equal((await call('GET','/v1/suite/summary',200,a.token)).home,null);
await call('PUT',path+'/connections',400,a.token,{sensors:true,vacation:false,weather:null});
await call('GET',path+'/connections',404,b.token);
await call('PUT',book,200,a.token,{version:2,records:records.filter(r=>r.id!==doc.id)});await call('GET',file,404,a.token);
await call('DELETE',path+'?version=1',204,a.token);await call('GET',book,404,a.token);
console.log('Dossier multi-appareil, rejeu, versions, documents privés, partage, révocation, consentements et capteurs désactivés : OK.');
