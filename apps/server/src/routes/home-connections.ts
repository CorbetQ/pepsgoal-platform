import type { FastifyInstance } from 'fastify';
import {z} from 'zod';
import {sql} from '../db/client.js';
import {me} from '../lib/guards.js';
import {badRequest,notFound,HttpError} from '../lib/errors.js';
import {forecast} from '../lib/weather.js';

const path='/v1/home/properties/:id/connections';
const key=z.object({id:z.string().uuid()});
const options=z.object({
  sensors:z.boolean(),vacation:z.boolean(),
  weather:z.object({lat:z.number().min(-90).max(90),lon:z.number().min(-180).max(180)}).nullable()
}).strict();
const defaults={sensors:false,vacation:false,weather:null};
const configs=z.array(z.object({
  owner:z.string().uuid(),property:z.string().uuid(),origin:z.string().url().refine(v=>{const u=new URL(v);return u.protocol==='https:' && u.origin===v;}),
  token:z.string().min(1),entities:z.array(z.object({id:z.string().regex(/^(sensor|binary_sensor|switch)\.[a-z0-9_]+$/),
    label:z.string().max(80),unit:z.enum(['°C','%','W','kWh','état'])})).max(12)
})).max(1000);
function configured(owner:string,id:string){
  const value=process.env.HOME_ASSISTANT_CONFIG;
  return value?configs.parse(JSON.parse(value)).find(c=>c.owner===owner&&c.property===id):undefined;
}
async function state(owner:string,id:string){
  const [row]=await sql`select c.options,c.history from home_properties p left join home_connections c
    on(c.owner_id,c.property_id)=(p.owner_id,p.id) where p.owner_id=${owner} and p.id=${id}`;
  if(!row)throw notFound();return {prefs:options.parse(row.options??defaults),history:row.history??[]};
}
export default async function connectionRoutes(app:FastifyInstance){
  app.get(path,async req=>{
    const {id}=key.parse(req.params),owner=me(req).id,{prefs,history}=await state(owner,id);
    return {options:prefs,available:Boolean(configured(owner,id)),history};
  });
  app.put(path,async req=>{
    const {id}=key.parse(req.params),owner=me(req).id,prefs=options.parse(req.body);
    await state(owner,id);
    if(prefs.sensors && !configured(owner,id))throw badRequest('Home Assistant indisponible pour ce logement.');
    if(prefs.weather)prefs.weather={lat:Math.round(prefs.weather.lat*10)/10,lon:Math.round(prefs.weather.lon*10)/10};
    await sql`insert into home_connections(owner_id,property_id,options) values(${owner},${id},${sql.json(prefs)})
      on conflict(owner_id,property_id) do update set options=excluded.options,
      history=case when ${prefs.sensors} then home_connections.history else '[]'::jsonb end,updated_at=now()`;
    return prefs;
  });
  app.post(path+'/read',{config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async req=>{
    const {id}=key.parse(req.params),owner=me(req).id,{prefs}=await state(owner,id);
    const config=prefs.sensors?configured(owner,id):undefined;
    try{
      const readings=config?await Promise.all(config.entities.map(async e=>{
        const resp=await fetch(config.origin+'/api/states/'+e.id,{redirect:'error',headers:{Authorization:'Bearer '+config.token},
          signal:AbortSignal.timeout(4500)});
        if(!resp.ok)throw Error();const reader=resp.body?.getReader();if(!reader)throw Error();
        const chunks:Buffer[]=[];let total=0;
        try{for(;;){const part=await reader.read();if(part.done)break;total+=part.value.length;if(total>65536)throw Error();chunks.push(Buffer.from(part.value));}}
        finally{await reader.cancel();}
        const data=z.object({state:z.string().max(40),attributes:z.object({unit_of_measurement:z.string().optional()})}).parse(JSON.parse(Buffer.concat(chunks).toString()));
        const valid=e.unit==='état'?['on','off'].includes(data.state):data.attributes.unit_of_measurement===e.unit && /^-?\d+(\.\d+)?$/.test(data.state);
        return {name:e.label,unit:e.unit,value:valid?data.state:null};
      })):null;
      const weather=prefs.weather?(await forecast(prefs.weather.lat,prefs.weather.lon)).current:null;
      const sample={at:new Date().toISOString(),readings};
      if(readings)await sql`update home_connections set history=(select coalesce(jsonb_agg(x.val order by x.idx),'[]') from
        jsonb_array_elements(history || ${sql.json([sample])}::jsonb) with ordinality as x(val,idx)
        where x.idx>greatest(0,jsonb_array_length(history)+1-100))
        where owner_id=${owner} and property_id=${id} and (options->>'sensors')::boolean`;
      return {sample,weather};
    }catch{throw new HttpError(503,'unavailable','Lecture du service indisponible.');}
  });
}
