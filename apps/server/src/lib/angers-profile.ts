import type { FastifyInstance } from 'fastify';

export interface AngersProfile {
  issuer: string;
  audience: string;
  inspect(token: string): Promise<Record<string, unknown>>;
  member(issuer: string, subject: string): Promise<string | null>;
}

export function registerAngersProfile(app: FastifyInstance, service: AngersProfile) {
  app.get('/v1/angers/me', {config: {rateLimit: {max: 30, timeWindow: '1 minute'}}}, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const auth = /^Bearer ([^\s,]{1,8192})$/.exec(req.headers.authorization ?? '');
    if (!auth?.[1]) return reply.code(401).send({error: 'connexion_requise'});
    try {
      const token = await service.inspect(auth[1]);
      const audiences = Array.isArray(token.aud) ? token.aud : [token.aud];
      const now = Date.now() / 1000;
      if (token.active !== true || token.iss !== service.issuer || audiences.length !== 1 ||
          audiences[0] !== service.audience || typeof token.sub !== 'string' || !token.sub ||
          typeof token.exp !== 'number' || !Number.isFinite(token.exp) || token.exp <= now ||
          (token.nbf !== undefined && (typeof token.nbf !== 'number' || token.nbf > now)) ||
          typeof token.scope !== 'string' || !token.scope.split(' ').includes('angers.profile')) {
        return reply.code(401).send({error: 'session_invalide'});
      }
      const id = await service.member(service.issuer, token.sub);
      if (!id) return reply.code(403).send({error: 'association_requise'});
      return {id};
    } catch {
      return reply.code(503).send({error: 'identite_indisponible'});
    }
  });
}
