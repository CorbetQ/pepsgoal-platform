import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { ssoAvailable } from './pepsid.js';
import { corsOrigins } from '../env.js';
import { forbidden,unauthorized } from '../lib/errors.js';
import { LoginBody } from '@pepsgoal/shared';
import { requireUser } from '../lib/guards.js';

const accessName='ph_access',refreshName='ph_refresh';
function cookies(req:FastifyRequest) {
  return Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim().split(/=(.*)/s).slice(0,2)));
}
function browser(req:FastifyRequest) {
  if(req.headers['x-pepshome-client']!=='web' || !req.headers.origin || !corsOrigins.includes(req.headers.origin)) throw forbidden('Origine non autorisée.');
}
function deliver(name:string,value:string,age:number,path:string){
  return name+'='+value+'; Path='+path+'; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
}
export function homeCookies(access:string,refresh:string,ttl:number){
  return [deliver(accessName,access,ttl,'/v1'),deliver(refreshName,refresh,refresh?30*86400:0,'/v1/home/session')];
}
export async function requireHomeUser(req:FastifyRequest) {
  if(!req.headers.authorization){
    const access=cookies(req)[accessName];
    if(!access)throw unauthorized();
    if(req.method!=='GET' || req.headers.origin)browser(req);
    req.headers.authorization='Bearer '+access;
  }
  await requireUser(req);
}
export default async function sessionRoutes(app:FastifyInstance) {
  const base='/v1/home/session';
  app.get("/v1/home/status",async()=>({schemaVersion:1,app:"home",sso:ssoAvailable}));
  for(const operation of ['login','refresh','logout'] as const){
    app.post(base+'/'+operation,{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},async(req,reply)=>{
      browser(req);
      const data=operation==='login'?LoginBody.parse(req.body):{refreshToken:cookies(req)[refreshName]||''};
      const response=await app.inject({method:'POST',url:'/v1/auth/'+operation,payload:data,
        remoteAddress:req.ip,headers:{'user-agent':'PepsHome Web'}});
      reply.header('Cache-Control','no-store');
      if(operation==='logout'){
        reply.header('Set-Cookie',homeCookies('','',0));
        return {ok:true};
      }
      if(response.statusCode!==200)return reply.code(response.statusCode).send(response.json());
      const session=response.json();
      reply.header('Set-Cookie',homeCookies(session.accessToken,session.refreshToken,session.expiresIn));
      return {ok:true};
    });
  }
}
