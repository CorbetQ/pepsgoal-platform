import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {me} from '../lib/guards.js';
import {sql} from '../db/client.js';

const registry=[
  {id:'goal',status:'available',scopes:[]},
  {id:'home',status:'available',scopes:['home.summary']},
  {id:'food',status:'unavailable',scopes:[]},
  {id:'budget',status:'unavailable',scopes:[]},
  {id:'mobility',status:'unavailable',scopes:[]}
];
export default async function suiteRoutes(app:FastifyInstance) {
  app.get('/v1/suite/apps',async()=>({apps:registry}));
  app.get('/v1/suite/preferences',async req=>{
    const [p]=await sql`select home_summary as "homeSummary" from suite_preferences where owner_id=${me(req).id}`;
    return p??{homeSummary:false};
  });
  app.put('/v1/suite/preferences',async req=>{
    const v=z.object({homeSummary:z.boolean()}).strict().parse(req.body);
    await sql`insert into suite_preferences(owner_id,home_summary) values(${me(req).id},${v.homeSummary})
      on conflict(owner_id) do update set home_summary=excluded.home_summary,updated_at=now()`;
    return v;
  });
  app.get('/v1/suite/summary',async req=>{
    const owner=me(req).id;
    const [prefs]=await sql`select home_summary from suite_preferences where owner_id=${owner}`;
    if(!prefs?.home_summary) return {home:null,food:null};
    const [result]=await sql`with entries as(select r,p.id as property,timezone(p.zone,now())::date as today from home_books b
      join home_properties p on (p.owner_id,p.id)=(b.owner_id,b.property_id)
      cross join lateral jsonb_array_elements(b.records) r where b.owner_id=${owner}), active as (
      select * from entries e where not exists(select 1 from entries c where c.property=e.property and c.r->>'kind'='completion' and
        c.r->'data'->>'task'=e.r->>'id' and c.r->'data'->>'day'=e.r->'data'->>'day'))
      select count(*) filter(where r->>'kind'='task' and coalesce(nullif(r->'data'->>'postponed',''),r->'data'->>'day')<=today::text)::integer as "tasksDue",
      count(*) filter(where r->>'kind'='asset' and r->'data'->>'warranty' between today::text and (today+30)::text)::integer as "warrantiesNear",
      sum((case when r->'data'->>'type'='Régularisation remboursée' then -1 else 1 end)*
        (r->'data'->>'amount')::numeric*100) filter(where r->>'kind'='bill' and r->'data'->>'status'='Confirmée'
        and r->'data'->>'type'<>'Mensualité' and left(r->'data'->>'day',7)=left(today::text,7))::bigint as "confirmedMonthlyCents",
      (select max(updated_at) from home_books where owner_id=${owner}) as "updatedAt" from active`;
    return {home:result?.updatedAt?result:null,food:null};
  });
}
