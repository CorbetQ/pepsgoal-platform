import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {sql} from '../db/client.js';
import {registerAngersProfile} from '../lib/angers-profile.js';

const https = z.string().url().refine(value => {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password;
});
const config = z.object({issuer:https, audience:z.string().min(1), introspection:https,
  resourceId:z.string().min(1), resourceSecret:z.string().min(1)}).strict();

export default async function angersRoutes(app:FastifyInstance) {
  if (!process.env.ANGERS_PROFILE_CONFIG) return;
  const cfg = config.parse(JSON.parse(process.env.ANGERS_PROFILE_CONFIG));
  const encode = (value:string) => new URLSearchParams([['v',value]]).toString().slice(2);
  const credentials = Buffer.from(encode(cfg.resourceId)+':'+encode(cfg.resourceSecret)).toString('base64');
  registerAngersProfile(app, {issuer:cfg.issuer, audience:cfg.audience,
    async inspect(token) {
      const response = await fetch(cfg.introspection, {method:'POST', redirect:'error', signal:AbortSignal.timeout(6000),
        headers:{authorization:'Basic '+credentials}, body:new URLSearchParams({token,token_type_hint:'access_token'})});
      if (!response.ok) throw Error('Introspection indisponible');
      return await response.json() as Record<string,unknown>;
    },
    async member(issuer,subject) {
      const [row] = await sql`select u.id from peps_identities i join users u on u.id=i.user_id
        where i.issuer=${issuer} and i.subject=${subject} and u.deleted_at is null and u.role<>'official'`;
      return row?.id ?? null;
    }
  });
}
