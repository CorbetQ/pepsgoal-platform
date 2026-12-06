import type {FastifyInstance} from 'fastify';
import * as oidc from 'openid-client';
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {z} from 'zod';
import {sql} from '../db/client.js';
import {env} from '../env.js';
import {forbidden,notFound,unauthorized} from '../lib/errors.js';
import {createSession} from '../lib/auth.js';
import {homeCookies} from './home-session.js';

const https=z.string().url().refine(x=>new URL(x).protocol==='https:');
const config=z.object({issuer:https,webId:z.string().min(1),secret:z.string().min(1),androidId:z.string().min(1),returnUrl:https,foodReturnUrl:https.optional(),foodAndroidId:z.string().min(1).optional()});
const configured=process.env.PEPSID_OIDC_CONFIG?config.parse(JSON.parse(process.env.PEPSID_OIDC_CONFIG)):null;
export const ssoAvailable=Boolean(configured);
export const foodSso={web:Boolean(configured?.foodReturnUrl),android:Boolean(configured?.foodAndroidId)};
let discovery:Promise<oidc.Configuration>|undefined;
let jwks:ReturnType<typeof createRemoteJWKSet>|undefined;
async function provider(){
  if(!configured)throw notFound();
  discovery??=oidc.discovery(new URL(configured.issuer),configured.webId,configured.secret).then(c=>{
    oidc.enableNonRepudiationChecks(c);return c;
  }).catch(e=>{discovery=undefined;throw e;});
  return discovery;
}
async function mapped(subject:string,device:string){
  const [u]=await sql`select u.id,u.role,u.username from peps_identities i join users u on u.id=i.user_id
    where i.issuer=${configured!.issuer} and i.subject=${subject} and u.deleted_at is null and u.role<>'official'`;
  if(!u)throw forbidden('Cette identité externe doit être associée à votre compte PepsGoal existant.');
  return {user:{id:u.id,username:u.username},...await createSession({id:u.id,role:u.role},device)};
}
async function flow(channel:string,verifier:string|null){
  await sql`delete from peps_auth_flows where expires_at<=now()`;
  const id=oidc.randomState(),nonce=oidc.randomNonce();
  await sql`insert into peps_auth_flows(id,channel,nonce,verifier,expires_at) values(${id},${channel},${nonce},${verifier},now()+interval '5 minutes')`;
  return {id,nonce};
}
async function take(id:string,channel:string){
  const [row]=await sql`delete from peps_auth_flows where id=${id} and channel in (${channel},${channel+'-food'}) and expires_at>now() returning nonce,verifier,channel`;
  if(!row)throw unauthorized('Connexion expirée ou déjà utilisée.');return row;
}
export default async function pepsidRoutes(app:FastifyInstance){
  if(!configured)return;
  const cfg=configured,redirect=new URL('/v1/pepsid/callback',env.PUBLIC_URL).href;
  if(!redirect.startsWith('https://'))throw Error('PepsID requiert une URL publique HTTPS.');
  app.addHook('onSend',async(_,r)=>{r.header('Cache-Control','no-store');r.header('Referrer-Policy','no-referrer');});
  const strict={config:{rateLimit:{max:15,timeWindow:'1 minute'}}};
  app.get('/v1/pepsid/authorize',strict,async(req,reply)=>{
    const {app:target}=z.object({app:z.literal('food').optional()}).strict().parse(req.query);
    if(target&&(!env.FOOD_ENABLED||!cfg.foodReturnUrl))throw notFound();
    const client=await provider(),verifier=oidc.randomPKCECodeVerifier(),f=await flow(target?'web-food':'web',verifier);
    reply.header('Set-Cookie','ph_flow='+f.id+'; Path=/v1/pepsid/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=300');
    return reply.redirect(oidc.buildAuthorizationUrl(client,{redirect_uri:redirect,response_type:'code',scope:'openid',
      state:f.id,nonce:f.nonce,code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256'}).href);
  });
  app.get('/v1/pepsid/callback',strict,async(req,reply)=>{
    const {state}=z.object({state:z.string().min(16).max(256)}).parse(req.query);
    const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('ph_flow='))?.slice(8);
    if(cookie!==state)throw unauthorized();
    const f=await take(state,'web');
    const url=new URL(redirect);url.search=new URL(req.url,'http://localhost').search;
    let subject;
    try{const tokens=await oidc.authorizationCodeGrant(await provider(),url,{expectedState:state,expectedNonce:f.nonce,
      pkceCodeVerifier:f.verifier,idTokenExpected:true});subject=tokens.claims()?.sub;}catch{throw unauthorized('Réponse OIDC invalide.');}
    if(!subject)throw unauthorized();
    const session=await mapped(subject,f.channel==='web-food'?'PepsFood Web OIDC':'PepsHome Web OIDC');
    reply.header('Set-Cookie',[...homeCookies(session.accessToken,session.refreshToken,session.expiresIn),
      'ph_flow=; Path=/v1/pepsid/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0']);
    const ret=new URL(f.channel==='web-food'?cfg.foodReturnUrl!:cfg.returnUrl);ret.searchParams.set('sso','1');return reply.redirect(ret.href);
  });
  app.post('/v1/pepsid/mobile/start',strict,async req=>{
    const {app:target}=z.object({app:z.literal('food').optional()}).strict().parse(req.body??{});
    if(target&&(!env.FOOD_ENABLED||!cfg.foodAndroidId))throw notFound();
    const f=await flow(target?'android-food':'android',null);
    return {flow:f.id,nonce:f.nonce,issuer:cfg.issuer,clientId:target?cfg.foodAndroidId:cfg.androidId};
  });
  app.post('/v1/pepsid/mobile/exchange',strict,async req=>{
    const v=z.object({flow:z.string().min(16).max(256),idToken:z.string().min(20).max(24000)}).strict().parse(req.body);
    const f=await take(v.flow,'android'),metadata=(await provider()).serverMetadata();
    const audience=f.channel==='android-food'?cfg.foodAndroidId:cfg.androidId;
    if(!audience)throw unauthorized();
    if(!metadata.jwks_uri)throw unauthorized();
    jwks??=createRemoteJWKSet(new URL(metadata.jwks_uri));
    let subject;
    try{
      const {payload}=await jwtVerify(v.idToken,jwks,{issuer:cfg.issuer,audience,algorithms:['RS256','ES256','PS256'],
        requiredClaims:['sub','nonce','iat','exp'],maxTokenAge:'6m'});
      if(payload.nonce!==f.nonce || (payload.azp!==undefined && payload.azp!==audience)
        || (Array.isArray(payload.aud)&&payload.aud.length>1&&payload.azp!==audience))throw Error();
      subject=payload.sub;
    }catch{throw unauthorized('Identité OIDC invalide.');}
    if(!subject)throw unauthorized();return mapped(subject,f.channel==='android-food'?'PepsFood Android OIDC':'PepsHome Android OIDC');
  });
}
