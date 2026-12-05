import {reconcileHomeGoals} from '../lib/home-events.js';
import {resolveOwner} from './home-members.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HomeBook,homeChanges } from '@pepsgoal/shared';
import { sql } from '../db/client.js';
import { me } from '../lib/guards.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';

const key=z.object({id:z.string().uuid()});
const path='/v1/home/properties/:id/book';
const empty={version:0,records:[]};
export default async function bookRoutes(app:FastifyInstance) {
  app.get(path,async req=>{
    const {id}=key.parse(req.params);
    const [row]=await sql`select b.version,b.records from home_properties p left join home_books b
      on b.owner_id=p.owner_id and b.property_id=p.id where p.owner_id=${await resolveOwner(req,id)} and p.id=${id}`;
    if(!row) throw notFound();
    return row.version ? row : empty;
  });
  app.get(path+'/history',async req=>{
    const {id}=key.parse(req.params),owner=await resolveOwner(req,id);
    const [row]=await sql`select b.activity from home_properties p left join home_books b
      on (p.owner_id,p.id)=(b.owner_id,b.property_id) where p.owner_id=${owner} and p.id=${id}`;
    if(!row)throw notFound();return {items:row.activity??[]};
  });
  app.put(path,{bodyLimit:1024*1024},async req=>{
    const {id}=key.parse(req.params), owner=await resolveOwner(req,id,'write');
    const {version,records}=z.object({version:z.number().int().nonnegative(),records:HomeBook}).strict().parse(req.body);
    return sql.begin(async tx=>{
      const [property]=await tx`select id from home_properties where owner_id=${owner} and id=${id} for update`;
      if(!property) throw notFound();
      const [current]=await tx`select version,records,activity, records=${tx.json(records)}::jsonb as identical
        from home_books where owner_id=${owner} and property_id=${id}`;
      if((current?.version ?? 0)!==version) {
        if(current?.identical && current.version===version+1) return {version:current.version,records};
        throw conflict('Le dossier a changé sur un autre appareil. Actualisez-le avant de réessayer.');
      }
      for(const row of records.filter(row=>row.kind==='completion')){
        const prior=current?.records?.find((r:{id:string})=>r.id===row.id);
        const actor=row.data.actor;
        if(prior ? actor!==prior.data.actor : actor && actor!==me(req).id)
          throw forbidden('L’auteur de la réalisation doit correspondre au compte connecté.');
      }
      const events=homeChanges(current?.records??[],records);
      const activity=[...(current?.activity??[]),...events].slice(-256);
      const [result]=await tx`insert into home_books (owner_id,property_id,version,records,activity)
        values (${owner},${id},${version+1},${tx.json(records)},${tx.json(activity)})
        on conflict (owner_id,property_id) do update set version=excluded.version,records=excluded.records,activity=excluded.activity,updated_at=now()
        returning version,records`;
      await reconcileHomeGoals(tx,owner,id,records);
      const documents=records.filter(r=>r.kind==='document').map(r=>r.id);
      await tx`delete from home_files where owner_id=${owner} and property_id=${id} and document_id <> all(${documents}::uuid[])`;
      return result;
    });
  });
}
