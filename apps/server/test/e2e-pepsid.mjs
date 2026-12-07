// Fournisseur OIDC de test local, jetons signés et transport TLS. Voir docs/PEPSHOME.md.
import assert from 'node:assert/strict';
import https from 'node:https';
import {readFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {sql} from '../dist/db/client.js';
const api=new URL(process.env.API_URL),cfg=JSON.parse(process.env.PEPSID_OIDC_CONFIG);
assert.ok(['localhost','127.0.0.1'].includes(api.hostname)&&new URL(cfg.issuer).hostname==='localhost'&&new URL(process.env.DATABASE_URL).hostname==='127.0.0.1');
const issuer=cfg.issuer,subject=randomUUID(),{publicKey,privateKey}=await generateKeyPair('RS256'),jwk=await exportJWK(publicKey);
const sign=(aud,nonce)=>new SignJWT({nonce}).setProtectedHeader({alg:'RS256',kid:'local'}).setIssuer(issuer)
 .setSubject(subject).setAudience(aud).setIssuedAt().setExpirationTime('5m').sign(privateKey);
let auth;
const mock=https.createServer({key:await readFile(process.env.TEST_TLS_KEY),cert:await readFile(process.env.TEST_TLS_CERT)},async(req,res)=>{
 res.setHeader('content-type','application/json');const u=new URL(req.url,issuer);
 if(u.pathname==='/.well-known/openid-configuration')res.end(JSON.stringify({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',
   jwks_uri:issuer+'/jwks',response_types_supported:['code'],id_token_signing_alg_values_supported:['RS256'],subject_types_supported:['public'],code_challenge_methods_supported:['S256']}));
 else if(u.pathname==='/jwks')res.end(JSON.stringify({keys:[{...jwk,kid:'local',alg:'RS256',use:'sig'}]}));
 else if(u.pathname==='/introspect' && process.env.ANGERS_PROFILE_CONFIG) {
   const atlas=JSON.parse(process.env.ANGERS_PROFILE_CONFIG);
   const basic='Basic '+Buffer.from(atlas.resourceId+':'+atlas.resourceSecret).toString('base64');
   if(req.headers.authorization!==basic){res.statusCode=401;res.end('{}');return;}
   let body=''; for await(const part of req) body+=part;
   const token=new URLSearchParams(body).get('token');
   res.end(JSON.stringify({active:token==='atlas-local',iss:issuer,aud:atlas.audience,sub:subject,
     exp:Math.floor(Date.now()/1000)+120,scope:'angers.profile'}));
 }
 else if(u.pathname==='/token'){
   let body='';for await(const p of req)body+=p;
   const v=new URLSearchParams(body);
   assert.equal(createHash('sha256').update(v.get('code_verifier')).digest('base64url'),auth.searchParams.get('code_challenge'));
   res.end(JSON.stringify({token_type:'Bearer',access_token:'local',id_token:await sign(cfg.webId,auth.searchParams.get('nonce'))}));
 }else{res.statusCode=404;res.end('{}');}
});
await new Promise(ok=>mock.listen(Number(new URL(issuer).port),'127.0.0.1',ok));
const post=(path,body)=>fetch(new URL(path,api),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
try{
 const u=await (await post('/v1/auth/register',{username:'oidc'+subject.slice(0,8),password:'local-testing-pass',displayName:'Test OIDC',acceptTerms:true})).json();
 await sql`insert into peps_identities(issuer,subject,user_id) values(${issuer},${subject},${u.user.id})`;
 const start=await fetch(new URL('/v1/pepsid/authorize',api),{redirect:'manual'});assert.equal(start.status,302);
 auth=new URL(start.headers.get('location'));assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
 const cb=new URL('/v1/pepsid/callback',api);cb.searchParams.set('state',auth.searchParams.get('state'));cb.searchParams.set('code','one-use-test');
 const cookie=start.headers.get('set-cookie').split(';')[0];
 assert.equal((await fetch(cb,{redirect:'manual'})).status,401);
 const response=await fetch(cb,{redirect:'manual',headers:{cookie}});assert.equal(response.status,302);
 assert.ok(response.headers.get('set-cookie').includes('HttpOnly'));assert.equal((await fetch(cb,{redirect:'manual',headers:{cookie}})).status,401);
 const f=await (await post('/v1/pepsid/mobile/start',{})).json();
 const exchange={flow:f.flow,idToken:await sign(cfg.androidId,f.nonce)};
 const mobile=await post('/v1/pepsid/mobile/exchange',exchange);assert.equal(mobile.status,200);assert.equal((await mobile.json()).user.id,u.user.id);
 assert.equal((await post('/v1/pepsid/mobile/exchange',exchange)).status,401);
 if(cfg.foodAndroidId && cfg.foodReturnUrl){
  const first=await fetch(new URL('/v1/pepsid/authorize?app=food',api),{redirect:'manual'});
  assert.equal(first.status,302);auth=new URL(first.headers.get('location'));
  cb.searchParams.set('state',auth.searchParams.get('state'));
  const back=await fetch(cb,{redirect:'manual',headers:{cookie:first.headers.get('set-cookie').split(';')[0]}});
  assert.equal(new URL(back.headers.get('location')).pathname,new URL(cfg.foodReturnUrl).pathname);
  const mobileFlow=async()=>(await (await post('/v1/pepsid/mobile/start',{app:'food'})).json());
  const wrong=await mobileFlow();assert.equal((await post('/v1/pepsid/mobile/exchange',{flow:wrong.flow,idToken:await sign(cfg.androidId,wrong.nonce)})).status,401);
  const food=await mobileFlow();assert.equal(food.clientId,cfg.foodAndroidId);
  const accepted=await post('/v1/pepsid/mobile/exchange',{flow:food.flow,idToken:await sign(food.clientId,food.nonce)});
  assert.equal(accepted.status,200);assert.equal((await accepted.json()).user.id,u.user.id);
 }
 if(process.env.ANGERS_PROFILE_CONFIG){
  const me=token=>fetch(new URL('/v1/angers/me',api),{headers:{authorization:'Bearer '+token}});
  const profile=await me('atlas-local');assert.equal(profile.status,200);assert.deepEqual(await profile.json(),{id:u.user.id});
  assert.equal((await me('revoked')).status,401);
  console.log('Angers Demain : identité partagée via introspection TLS, réponse minimale et révocation validées.');
 }
 console.log('OIDC local TLS : PKCE S256, state, nonce, signature, compte existant, session navigateur et échange Android à usage unique validés.');
}finally{mock.close();await sql.end();}
