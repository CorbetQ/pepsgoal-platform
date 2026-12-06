import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {sql} from '../db/client.js';
import {me} from '../lib/guards.js';
import {notFound} from '../lib/errors.js';
import {reconcileHomeGoals} from '../lib/home-events.js';

export default async function homeGoalRoutes(app:FastifyInstance){
  app.get('/v1/home/goals',async req=>({items:await sql`select id,title from goals where owner_id=${me(req).id}
    and visibility='private' and type='routine' and not buddy_verify and not archived and deleted_at is null order by title`}));
  const path='/v1/home/properties/:id/task-links/:task';
  const params=z.object({id:z.string().uuid(),task:z.string().uuid()});
  app.get(path,async req=>{
    const {id,task}=params.parse(req.params);
    const [row]=await sql`select goal_id as "goalId" from home_goal_links where owner_id=${me(req).id} and property_id=${id} and task_id=${task}`;
    return row??{goalId:null};
  });
  app.put(path,async req=>{
    const {id,task}=params.parse(req.params),owner=me(req).id;
    const {goalId}=z.object({goalId:z.string().uuid().nullable()}).strict().parse(req.body);
    return sql.begin(async tx=>{
      const [p]=await tx`select id from home_properties where owner_id=${owner} and id=${id} for update`;
      if(!p)throw notFound();
      const [b]=await tx`select records from home_books where owner_id=${owner} and property_id=${id} and records @> ${tx.json([{id:task,kind:'task'}])}::jsonb`;
      if(!b)throw notFound();
      if(goalId){
        const [g]=await tx`select 1 from goals where owner_id=${owner} and id=${goalId} and visibility='private'
          and type='routine' and not buddy_verify and not archived and deleted_at is null`;
        if(!g)throw notFound();
        await tx`insert into home_goal_links(owner_id,property_id,task_id,goal_id) values(${owner},${id},${task},${goalId})
          on conflict(owner_id,property_id,task_id) do update set goal_id=excluded.goal_id`;
      }else await tx`delete from home_goal_links where owner_id=${owner} and property_id=${id} and task_id=${task}`;
      await reconcileHomeGoals(tx,owner,id,b.records);return {goalId};
    });
  });
}
