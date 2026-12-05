import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {sql} from '../db/client.js';
import {me} from '../lib/guards.js';
import {notFound} from '../lib/errors.js';
import {reconcileHomeGoals} from '../lib/home-events.js';

export default async function accountRoutes(app:FastifyInstance){
  app.get('/v1/suite/sessions',async req=>({items:await sql`select id,device,created_at as "createdAt",expires_at as "expiresAt"
    from refresh_tokens where user_id=${me(req).id} and revoked_at is null and expires_at>now() order by created_at desc limit 200`}));
  app.delete('/v1/suite/sessions/:id',async(req,reply)=>{
    const {id}=z.object({id:z.string().uuid()}).parse(req.params);
    const rows=await sql`update refresh_tokens set revoked_at=now() where id=${id} and user_id=${me(req).id} returning id`;
    if(!rows.length)throw notFound();return reply.code(204).send();
  });
  app.post('/v1/suite/sessions/revoke-all',async req=>{
    z.object({confirm:z.literal(true)}).strict().parse(req.body);
    await sql`update refresh_tokens set revoked_at=now() where user_id=${me(req).id} and revoked_at is null`;
    return {ok:true,accessTokenMaxAgeSeconds:900};
  });
  app.post('/v1/home/erase',async req=>{
    z.object({confirm:z.literal('SUPPRIMER PEPSHOME')}).strict().parse(req.body);
    const owner=me(req).id;
    await sql.begin(async tx=>{
      const homes=await tx`select id from home_properties where owner_id=${owner} order by id for update`;
      for(const h of homes)await reconcileHomeGoals(tx,owner,h.id,[]);
      await tx`delete from home_properties where owner_id=${owner}`;
      await tx`delete from home_members where user_id=${owner}`;
      await tx`delete from suite_preferences where owner_id=${owner}`;
    });return {ok:true};
  });
}
