import angersRoutes from './routes/angers.js';
import {foodAiAvailable} from './lib/food-ranking.js';
import foodRoutes from './routes/food.js';
import suiteRoutes from './routes/suite.js';
import {requireHomeUser} from './routes/home-session.js';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import Fastify, { type FastifyError } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { corsOrigins, env } from './env.js';
import { HttpError } from './lib/errors.js';
import pepsidRoutes,{foodSso} from './routes/pepsid.js';
import homeSession from './routes/home-session.js';
import homeRoutes from './routes/home.js';
import authRoutes from './routes/auth.js';
import meRoutes from './routes/me.js';
import syncRoutes from './routes/sync.js';
import friendRoutes from './routes/friends.js';
import feedRoutes from './routes/feed.js';
import storyRoutes from './routes/stories.js';
import messageRoutes from './routes/messages.js';
import miscRoutes from './routes/account-misc.js';
import adminRoutes from './routes/admin.js';
import e2eRoutes from './routes/e2e.js';
import groupRoutes from './routes/groups.js';
import pushRoutes from './routes/push.js';
import weatherRoutes from './routes/weather.js';
import challengeRoutes from './routes/challenges.js';
import leagueRoutes from './routes/leagues.js';
import contentRoutes from './routes/content.js';
import creatorRoutes from './routes/creator.js';
import { ATT_SUBDIR } from './lib/files.js';
import { recordResponse } from './lib/metrics.js';

export async function buildApp() {
  const app = Fastify({ logger: { serializers:{req:(req)=>({method:req.method,url:req.url?.split('?')[0],hostname:req.hostname,remoteAddress:req.ip})}, level: env.NODE_ENV === 'production' ? 'info' : 'debug', redact: ['req.headers.authorization','req.headers.cookie','res.headers.set-cookie'] }, trustProxy: true });

  await app.register(helmet, { crossOriginResourcePolicy: { policy: 'cross-origin' } });
  // Les applications mobiles n'envoient pas d'en-tête Origin : seules les origines web sont filtrées
  await app.register(cors, { origin: (origin, cb) => cb(null, !origin || corsOrigins.includes(origin)), credentials: env.HOME_ENABLED || env.FOOD_ENABLED });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
  const mediaDir = path.resolve(env.MEDIA_DIR);
  mkdirSync(mediaDir, { recursive: true });
  // Images publiques (photos de profil, publications, stories). Les pièces jointes chiffrées (att/) passent par /v1/attachments.
  await app.register(fastifyStatic, { root: mediaDir, prefix: '/media/', decorateReply: false, maxAge: '30d', immutable: true, allowedPath: p => { try { return !decodeURIComponent(p).toLowerCase().split(/[\/]+/).includes(ATT_SUBDIR); } catch { return false; } } });

  // Compteurs de trafic (onglet Serveur de la modération)
  app.addHook('onResponse', async (_req, reply) => { recordResponse(reply.statusCode, reply.elapsedTime); });

  app.setErrorHandler((err: FastifyError | Error, req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: 'invalid', message: 'Données invalides.', issues: err.issues.map(i => ({ path: i.path.join('.'), message: i.message })) });
    }
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.code, message: err.message });
    const status = (err as FastifyError).statusCode;
    if (status === 429) return reply.status(429).send({ error: 'rate_limited', message: 'Trop de requêtes, réessaie dans un instant.' });
    if (status && status < 500) return reply.status(status).send({ error: 'invalid', message: err.message });
    req.log.error(err);
    return reply.status(500).send({ error: 'server', message: 'Erreur interne, réessaie plus tard.' });
  });

  await app.register(angersRoutes);
  if (env.HOME_ENABLED || env.FOOD_ENABLED) {
    await app.register(pepsidRoutes);
    await app.register(homeSession);
    await app.register(async suite => {
      suite.addHook('preHandler', requireHomeUser);
      suite.addHook('onSend',async(_,r)=>{r.header('Cache-Control','no-store')});
      await suite.register(suiteRoutes);
    });
  }
  if (env.HOME_ENABLED) await app.register(homeRoutes);
  app.get('/v1/food/status',async()=>({
    schemaVersion:1, enabled:env.FOOD_ENABLED,
    sso:env.FOOD_ENABLED ? foodSso : {web:false,android:false},
    ai:env.FOOD_ENABLED && foodAiAvailable,
  }));
  if (env.FOOD_ENABLED) {
    await app.register(foodRoutes);
  } else {
    app.get('/v1/food/households',async (_,reply)=>reply.code(503).send({
      error:'food_unavailable', message:'Le service PepsFood est désactivé sur ce serveur.',
    }));
  }
  for (const routes of [authRoutes, meRoutes, syncRoutes, friendRoutes, feedRoutes, storyRoutes, messageRoutes, groupRoutes, pushRoutes, weatherRoutes, challengeRoutes, leagueRoutes, contentRoutes, creatorRoutes, e2eRoutes, miscRoutes, adminRoutes]) {
    await app.register(routes);
  }
  return app;
}
