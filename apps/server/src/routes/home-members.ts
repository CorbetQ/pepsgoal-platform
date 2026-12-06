import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {sql} from '../db/client.js';
import {me} from '../lib/guards.js';
import {badRequest,conflict,forbidden,notFound} from '../lib/errors.js';

const uuid=z.string().uuid();
const property=z.object({id:uuid});
export async function resolveOwner(req:FastifyRequest,id:string,mode:'read'|'write'='read'){
  const {share}=z.object({share:uuid.optional()}).parse(req.query);
  if(!share)return me(req).id;
  const [member]=await sql`select owner_id,role from home_members where id=${share} and user_id=${me(req).id}
    and property_id=${id} and accepted`;
  if(!member)throw notFound();
  if(mode==='write' && member.role!=='editor')throw forbidden();
  return member.owner_id as string;
}
export default async function memberRoutes(app:FastifyInstance){
  app.get('/v1/home/shares',async req=>({items:await sql`select m.id as share,p.id,p.name,p.zone,p.archived,p.version,
    p.contract_end::text as "contractEnd",case when m.accepted then p.inspections else '[]'::jsonb end as inspections,
    m.accepted,m.role from home_members m join home_properties p on (p.owner_id,p.id)=(m.owner_id,m.property_id)
    where m.user_id=${me(req).id} order by m.created_at`}));
  app.post('/v1/home/shares/:share/accept',async req=>{
    const {share}=z.object({share:uuid}).parse(req.params);
    const rows=await sql`update home_members set accepted=true where id=${share} and user_id=${me(req).id} returning id`;
    if(!rows.length)throw notFound();return {accepted:true};
  });
  const path='/v1/home/properties/:id/members';
  app.get(path,async req=>{
    const {id}=property.parse(req.params);
    return {items:await sql`select m.id,u.username,m.role,m.accepted from home_members m join users u on u.id=m.user_id
      where owner_id=${me(req).id} and property_id=${id} order by m.created_at`};
  });
  app.post(path,async(req,reply)=>{
    const {id}=property.parse(req.params),owner=me(req).id;
    const body=z.object({username:z.string().trim().min(1).max(64),role:z.enum(['reader','editor'])}).strict().parse(req.body);
    const [home]=await sql`select 1 from home_properties where owner_id=${owner} and id=${id}`;
    if(!home)throw notFound();
    const [user]=await sql`select id from users where username=${body.username.toLowerCase()} and deleted_at is null and role<>'official'`;
    if(!user)throw notFound();if(user.id===owner)throw badRequest('Vous êtes déjà propriétaire.');
    const [row]=await sql`insert into home_members(owner_id,property_id,user_id,role) values(${owner},${id},${user.id},${body.role})
      on conflict do nothing returning id`;if(!row)throw conflict('Une invitation existe déjà.');
    return reply.code(201).send(row);
  });
  app.delete('/v1/home/shares/:share',async(req,reply)=>{
    const {share}=z.object({share:uuid}).parse(req.params),user=me(req).id;
    const rows=await sql`delete from home_members where id=${share} and (owner_id=${user} or user_id=${user}) returning id`;
    if(!rows.length)throw notFound();return reply.code(204).send();
  });
}
