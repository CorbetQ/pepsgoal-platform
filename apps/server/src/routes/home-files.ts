import {resolveOwner} from './home-members.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql } from '../db/client.js';
import { me } from '../lib/guards.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';

const path='/v1/home/properties/:id/documents/:doc/file';
const keys=z.object({id:z.string().uuid(),doc:z.string().uuid()});
const maximum=4*1024*1024;
function mime(buffer:Buffer) {
  if(buffer.subarray(0,5).toString()==='%PDF-') return 'application/pdf';
  if(buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return 'image/png';
  if(buffer.subarray(0,3).equals(Buffer.from([255,216,255]))) return 'image/jpeg';
  throw badRequest('Formats acceptés : PDF, PNG et JPEG.');
}
export default async function fileRoutes(app:FastifyInstance) {
  app.get(path,async req=>{
    const {id,doc}=keys.parse(req.params);
    const [row]=await sql`select version,mime,content from home_files where owner_id=${await resolveOwner(req,id)} and property_id=${id} and document_id=${doc}`;
    if(!row) throw notFound();
    return row;
  });
  app.put(path,{bodyLimit:6*1024*1024},async req=>{
    const {id,doc}=keys.parse(req.params),owner=await resolveOwner(req,id,'write');
    const {version,content}=z.object({version:z.number().int().nonnegative(),content:z.string().min(8).max(4*Math.ceil(maximum/3)).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict().parse(req.body);
    const bytes=Buffer.from(content,'base64');
    if(bytes.length>maximum||bytes.toString('base64')!==content) throw badRequest('Fichier invalide ou trop volumineux.');
    const type=mime(bytes);
    return sql.begin(async tx=>{
      const [property]=await tx`select id from home_properties where owner_id=${owner} and id=${id} for update`;
      if(!property) throw notFound();
      const [book]=await tx`select 1 from home_books where owner_id=${owner} and property_id=${id}
        and records @> ${tx.json([{kind:'document',id:doc}])}::jsonb`;
      if(!book) throw notFound();
      const [prior]=await tx`select version from home_files where owner_id=${owner} and property_id=${id} and document_id=${doc}`;
      if((prior?.version??0)!==version) throw conflict('Le fichier a changé. Rechargez-le.');
      await tx`insert into home_files(owner_id,property_id,document_id,version,mime,content) values
        (${owner},${id},${doc},${version+1},${type},${content}) on conflict(owner_id,property_id,document_id)
        do update set version=excluded.version,mime=excluded.mime,content=excluded.content,updated_at=now()`;
      return {version:version+1,mime:type};
    });
  });
}
