import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {consumeHomeEvents} from '../dist/lib/home-events.js';
import {sql} from '../dist/db/client.js';
const api=new URL(process.env.API_URL||'http://127.0.0.1:8080');
assert.ok(['localhost','127.0.0.1'].includes(api.hostname)&&['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname));
const username='goal'+randomUUID().replaceAll('-','').slice(0,8);
const call=async(method,path,body,token)=>{
 const r=await fetch(new URL(path,api),{method,headers:{'content-type':'application/json',...(token&&{authorization:'Bearer '+token})},body:JSON.stringify(body)});
 assert.ok(r.ok,r.status+' '+path);return r.json();
};
try{
 const {accessToken:t,user}=await call('POST','/v1/auth/register',{username,displayName:'Test',password:'temporary-local-pass',acceptTerms:true});
 const goal=randomUUID(),home=randomUUID(),task=randomUUID(),subject=randomUUID(),today='2026-03-01';
 await sql`insert into goals(id,owner_id,type,title,icon,visibility,data,created_at,updated_at,rev)
   values(${goal},${user.id},'routine','Routine test','house','private','{}',now(),now(),nextval('sync_rev_seq'))`;
 const p='/v1/home/properties/'+home;await call('PUT',p,{version:0,name:'Test',inspections:[],zone:'Europe/Paris',contractEnd:null},t);
 const rows=[{id:task,kind:'task',data:{name:'Entretien',day:today,cadence:'Une fois',type:'Professionnel'}}];
 await call('PUT',p+'/book',{version:0,records:rows},t);
 await call('PUT',p+'/task-links/'+task,{goalId:goal},t);
 rows.push({id:subject,kind:'completion',data:{task,name:'Entretien',day:today,done:today}});
 await call('PUT',p+'/book',{version:1,records:rows},t);
 await consumeHomeEvents();await consumeHomeEvents();
 const results=()=>sql`select id,date::text,deleted_at from checkins where goal_id=${goal}`;
 let checks=await results();assert.equal(checks.length,1);assert.equal(checks[0].date,today);
 rows[1].data.done='2026-03-02';await call('PUT',p+'/book',{version:2,records:rows},t);await consumeHomeEvents();
 assert.equal((await results())[0].date,'2026-03-02');
 await call('PUT',p+'/task-links/'+task,{goalId:null},t);await consumeHomeEvents();
 checks=await results();assert.equal(checks.length,1);assert.ok(checks[0].deleted_at);
 console.log('Outbox Goal : création, consommation idempotente, correction et révocation validées.');
}finally{await sql.end();}
