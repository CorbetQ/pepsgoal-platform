import Fastify from 'fastify';
import {expect, test} from 'vitest';
import {registerAngersProfile} from '../src/lib/angers-profile.js';

test('profil Angers limité au membre actif de la seule audience autorisée', async () => {
  const app = Fastify();
  const claims = {iss:'https://example.test',aud:'atlas',sub:'alice',exp:Date.now()/1000+120,scope:'openid angers.profile',active:true};
  const variants = new Map<string,Record<string,unknown>>([
    ['alice',claims], ['bob',{...claims,sub:'bob'}], ['unlinked',{...claims,sub:'other'}],
    ['revoked',{...claims,active:false}], ['foreign',{...claims,aud:['atlas','food']}],
    ['expired',{...claims,exp:1}], ['scope',{...claims,scope:'openid'}], ['issuer',{...claims,iss:'other'}]
  ]);
  registerAngersProfile(app, {issuer:claims.iss,audience:'atlas',inspect:async token=>variants.get(token)??{},
    member:async (_issuer,sub)=>({alice:'a',bob:'b'}[sub]??null)});
  try {
    for (const [token,id] of [['alice','a'],['bob','b']]) {
      const r=await app.inject({url:'/v1/angers/me',headers:{authorization:'Bearer '+token}});
      expect(r.json()).toEqual({id});expect(r.headers['cache-control']).toBe('no-store');
    }
    for (const token of ['revoked','foreign','expired','scope','issuer','unlinked']) {
      const r=await app.inject({url:'/v1/angers/me',headers:{authorization:'Bearer '+token}});
      expect(r.statusCode).toBe(token==='unlinked'?403:401);
    }
    expect((await app.inject('/v1/angers/me')).statusCode).toBe(401);
  } finally { await app.close(); }
});
