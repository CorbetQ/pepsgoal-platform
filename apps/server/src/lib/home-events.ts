import {randomUUID} from 'node:crypto';
import type postgres from 'postgres';
import {POINTS} from '@pepsgoal/shared';
import {sql,type Tx} from '../db/client.js';

type Entry={id:string;kind:string;data:Record<string,string>};
type GoalData={goalId:string;date:string};
export async function reconcileHomeGoals(tx:Tx,owner:string,property:string,records:Entry[]){
  const links=await tx`select task_id,goal_id from home_goal_links where owner_id=${owner} and property_id=${property}`;
  const prior=await tx`select id,subject_id,version,desired from home_projections where owner_id=${owner} and property_id=${property}`;
  const updates=new Map<string,GoalData|null>(prior.map(r=>[r.subject_id,null]));
  for(const entry of records.filter(r=>r.kind==='completion')){
    const link=links.find(l=>l.task_id===entry.data.task);
    if(link && entry.data.done)updates.set(entry.id,{goalId:link.goal_id,date:entry.data.done});
  }
  const correlationId=randomUUID();
  for(const [subject,data] of updates){
    const old=prior.find(r=>r.subject_id===subject);
    if((!data&&!old?.desired)||(data?.goalId===old?.desired?.goalId&&data?.date===old?.desired?.date))continue;
    const version=(old?.version??0)+1;
    const [projection]=await tx`insert into home_projections(owner_id,property_id,subject_id,desired,version)
      values(${owner},${property},${subject},${data?tx.json(data):null},${version})
      on conflict(owner_id,property_id,subject_id) do update set desired=excluded.desired,version=excluded.version returning id`;
    const id=randomUUID();
    const event={eventId:id,type:!data?'home.maintenance.cancelled':old?.desired?'home.maintenance.corrected':'home.maintenance.completed',
      schemaVersion:1,sourceApp:'home',subjectId:subject,occurredAt:new Date().toISOString(),correlationId,payload:data};
    await tx`insert into home_outbox(id,projection_id,version,event) values(${id},${projection!.id},${version},${tx.json(event)})`;
  }
  const tasks=records.filter(r=>r.kind==='task').map(r=>r.id);
  await tx`delete from home_goal_links where owner_id=${owner} and property_id=${property} and task_id<>all(${tasks}::uuid[])`;
}

// La projection Goal et l’acquittement se valident dans la même transaction.
export async function consumeHomeEvents(){
  for(let i=0;i<50;i++){
    const advanced=await sql.begin(async tx=>{
      const [row]=await tx`select e.*,p.owner_id,p.desired,p.version as latest from home_outbox e
        join home_projections p on p.id=e.projection_id where e.status='pending' and e.next_at<=now()
        order by e.next_at,e.version limit 1 for update of e skip locked`;
      if(!row)return false;
      try{
        await tx.savepoint(async inner=>{
          // Verrou commun au client et aux consommateurs pour empêcher une ancienne projection tardive.
          const [current]=await inner`select desired,version from home_projections where id=${row.projection_id} for update`;
          if(!current || current.version!==row.version)return;
          const d=current.desired as GoalData|null;
          const [goal]=d?await inner`select 1 from goals where id=${d.goalId} and owner_id=${row.owner_id}
            and visibility='private' and type='routine' and not archived and deleted_at is null and not buddy_verify for share`:[];
          if(!d||!goal){
            await inner`update checkins set deleted_at=now(),updated_at=now(),rev=nextval('sync_rev_seq')
              where id=${row.projection_id} and user_id=${row.owner_id} and deleted_at is null`;
          }else{
            await inner`insert into checkins(id,goal_id,user_id,date,kind,value,points,pending,created_at,updated_at,rev)
              values(${row.projection_id},${d.goalId},${row.owner_id},${d.date},'done',1,${POINTS.routine},false,now(),now(),nextval('sync_rev_seq'))
              on conflict(id) do update set goal_id=excluded.goal_id,date=excluded.date,deleted_at=null,updated_at=now(),rev=nextval('sync_rev_seq')
              where checkins.user_id=excluded.user_id`;
          }
        });
        await tx`update home_outbox set status='done' where id=${row.id}`;
      }catch{
        const tries=row.attempts+1;
        await tx`update home_outbox set attempts=${tries},status=${tries>=5?'dead':'pending'},
          next_at=now()+make_interval(secs=>${Math.min(3600,2**tries*30)}) where id=${row.id}`;
      }return true;
    });
    if(!advanced)break;
  }
}
