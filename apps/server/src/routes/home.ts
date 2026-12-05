import accountRoutes from './suite-account.js';
import homeGoalRoutes from './home-goals.js';
import {reconcileHomeGoals} from '../lib/home-events.js';
import connectionRoutes from './home-connections.js';
import fileRoutes from './home-files.js';
import suiteRoutes from './suite.js';
import memberRoutes,{resolveOwner} from './home-members.js';
import bookRoutes from './home-book.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HomeProperty } from '@pepsgoal/shared';
import { sql } from '../db/client.js';
import { requireHomeUser } from './home-session.js';
import { me } from '../lib/guards.js';
import { conflict, notFound } from '../lib/errors.js';

const key = z.object({ id: z.string().uuid() });
const version = z.number().int().min(1);
const fields = sql`id, name, zone, archived, contract_end::text as "contractEnd", inspections, version`;
export default async function homeRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireHomeUser);
  app.addHook('onSend', async (_, reply) => { reply.header('Cache-Control', 'no-store'); });
  await app.register(homeGoalRoutes);
  await app.register(memberRoutes);
  await app.register(connectionRoutes);
  await app.register(bookRoutes);
  await app.register(fileRoutes);
  await app.register(suiteRoutes);
  await app.register(accountRoutes);
  const path = '/v1/home/properties';
  app.get("/v1/home/me",async req=>({id:me(req).id}));
  app.get(path+'/:id', async req=>{
    const {id}=key.parse(req.params);
    const [row]=await sql`select ${fields} from home_properties where owner_id=${await resolveOwner(req,id)} and id=${id}`;
    if(!row)throw notFound();
    return row;
  });
  app.get(path, async req => {
    const { after } = z.object({ after: z.string().uuid().optional() }).parse(req.query);
    const rows = await sql`select ${fields} from home_properties where owner_id = ${me(req).id}
      ${after ? sql`and id > ${after}` : sql``} order by id limit 51`;
    const items = rows.slice(0, 50);
    return { items, next: rows.length > 50 ? items[49]!.id : null };
  });
  app.put(path + '/:id', async (req, reply) => {
    const { id } = key.parse(req.params);
    const body = HomeProperty.extend({ version: version.or(z.literal(0)) }).parse(req.body);
    const owner = await resolveOwner(req,id,'write');
    if(owner!==me(req).id && body.version===0) throw notFound();
    const inspections = sql.json(body.inspections);
    const rows = body.version === 0
      ? await sql`insert into home_properties (owner_id,id,name,zone,archived,contract_end,inspections)
          values (${owner},${id},${body.name},${body.zone},${body.archived??false},${body.contractEnd},${inspections})
          on conflict do nothing returning ${fields}`
      : await sql`update home_properties set name=${body.name},zone=${body.zone},archived=coalesce(${body.archived??null}::boolean,archived),contract_end=${body.contractEnd},
          inspections=${inspections},updated_at=now(),version=version+1 where owner_id=${owner} and id=${id}
          and version=${body.version} returning ${fields}`;
    if (!rows.length) {
      const [same]=await sql`select ${fields} from home_properties where owner_id=${owner} and id=${id} and version=${body.version+1}
        and archived=coalesce(${body.archived??null}::boolean,archived) and name=${body.name} and zone=${body.zone} and contract_end is not distinct from ${body.contractEnd}::date and inspections=${inspections}::jsonb`;
      if(same)return same;
      throw conflict('Le logement a changé. Rechargez la liste avant de réessayer.');
    }
    return reply.code(body.version === 0 ? 201 : 200).send(rows[0]);
  });
  app.delete(path + '/:id', async (req, reply) => {
    const { id } = key.parse(req.params);
    const { version: expected } = z.object({ version: z.coerce.number().int().min(1) }).parse(req.query);
    const rows=await sql.begin(async tx=>{
      const owner=me(req).id;
      const [current]=await tx`select version from home_properties where owner_id=${owner} and id=${id} for update`;
      if(!current||current.version!==expected)return [];
      await reconcileHomeGoals(tx,owner,id,[]);
      return tx`delete from home_properties where owner_id=${owner} and id=${id} returning id`;
    });
    if (!rows.length) {
      const current = await sql`select 1 from home_properties where owner_id=${me(req).id} and id=${id}`;
      if (current.length) throw conflict('Le logement a changé. Rechargez la liste.');
      throw notFound();
    }
    return reply.code(204).send();
  });
}
