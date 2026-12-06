import foodRecipeRoutes from './food-recipes.js';
import { rankFood, foodAiAvailable } from '../lib/food-ranking.js';
import { FoodAllergen, foodNutrition, foodEligible } from '@pepsgoal/shared';
import { detachFoodGoal, recordFoodEvent } from '../lib/food-events.js';
import { HomeBook, homeChanges } from '@pepsgoal/shared';
import { env } from '../env.js';
import { lookupFood } from '../lib/food-catalog.js';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  applyAllocatedFood,
  foodReport,
  compareFood,
  batchFood,
  planFood,
  emptyFood,
  FoodMutation,
  foodDay,
  matchFood,
  type FoodBook,
} from '@pepsgoal/shared';
import { sql, type Tx } from '../db/client.js';
import { requireHomeUser } from './home-session.js';
import { me } from '../lib/guards.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';

const key = z.object({ id: z.string().uuid() });
async function permitted(tx: Tx, id: string, user: string, write: boolean) {
  const [h] =
    await tx`select id,owner_id,cooking_goal,book,version,updated_at from food_households where id=${id} for update`;
  if (!h) throw notFound();
  if (h.owner_id !== user) {
    const [m] =
      await tx`select role from food_members where household=${id} and member=${user} and accepted`;
    if (!m) throw notFound();
    if (write && m.role !== 'édition') throw forbidden();
  }
  return h;
}
export async function foodSummary(owner: string) {
  const [row] =
    await sql`select book,updated_at from food_households where owner_id=${owner} and book->>'summary'='true'`;
  if (!row) return null;
  const b = row.book as FoodBook,
    day = foodDay(b.zone, new Date());
  const cutoff = new Date(day + 'T12:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate() + 3);
  const expenses = b.spending.filter(
    (s) => s.day.slice(0, 7) === day.slice(0, 7),
  );
  return {
    priority: b.lots.filter(
      (l) =>
        l.remaining > 0 &&
        l.date &&
        l.date <= cutoff.toISOString().slice(0, 10),
    ).length,
    remaining: b.items.filter((i) => !i.checked).length,
    currency: b.currency ?? 'EUR',
    confirmedCents: expenses.some((s) => s.cents === null)
      ? null
      : expenses.reduce((s, r) => s + (r.cents ?? 0), 0),
    updatedAt: row.updated_at,
  };
}
export default async function foodRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireHomeUser);
  app.addHook('onSend', async (_, r) => {
    r.header('Cache-Control', 'no-store');
  });
  await app.register(foodRecipeRoutes);
  const base = '/v1/food/households';
  app.get(
    '/v1/food/lookup/:gtin',
    { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
    async (req) => {
      const { gtin } = z
        .object({ gtin: z.string().regex(/^(?:\d{8}|\d{12,14})$/) })
        .parse(req.params);
      return lookupFood(gtin);
    },
  );
  app.get(base, async (req) => {
    const u = me(req).id;
    await sql`insert into food_households(owner_id,book) values(${u},${sql.json(JSON.parse(JSON.stringify(emptyFood())))}) on conflict(owner_id) do nothing`;
    const items =
      await sql`select h.id,h.owner_id=${u} as personal,coalesce(m.role,'propriétaire') as role,coalesce(m.accepted,true) as accepted
   from food_households h left join food_members m on m.household=h.id and m.member=${u} where h.owner_id=${u} or m.member=${u} order by personal desc,h.id`;
    return { items };
  });
  app.put(base + '/:id/member', async (req) => {
    const { id } = key.parse(req.params),
      v = z
        .object({
          member: z.string().uuid(),
          role: z.enum(['lecture', 'édition']),
        })
        .strict()
        .parse(req.body),
      u = me(req).id;
    const rows =
      await sql`insert into food_members(household,member,role) select h.id,a.id,${v.role} from food_households h join users a on a.id=${v.member} and a.deleted_at is null
   where h.id=${id} and h.owner_id=${u} and a.id<>${u} on conflict(household,member) do update set role=excluded.role returning household`;
    if (!rows.length) throw notFound();
    return { ok: true };
  });
  app.post(base + '/:id/accept', async (req) => {
    const { id } = key.parse(req.params);
    const rows =
      await sql`update food_members set accepted=true where household=${id} and member=${me(req).id} returning household`;
    if (!rows.length) throw notFound();
    return { ok: true };
  });
  app.delete(base + '/:id/member/:member', async (req) => {
    const { id, member } = key
        .extend({ member: z.string().uuid() })
        .parse(req.params),
      u = me(req).id;
    const rows =
      await sql`delete from food_members m using food_households h where m.household=h.id and h.id=${id} and m.member=${member} and (h.owner_id=${u} or m.member=${u}) returning m.member`;
    if (!rows.length) throw notFound();
    return { ok: true };
  });
  app.get(base + '/:id', async (req) =>
    sql.begin(async (tx) => {
      const { id } = key.parse(req.params),
        h = await permitted(tx, id, me(req).id, false);
      return { id, version: h.version, book: h.book, updatedAt: h.updated_at };
    }),
  );
  app.get(base + '/:id/resources/:kind', async (req) =>
    sql.begin(async (tx) => {
      const { id, kind } = key
        .extend({
          kind: z.enum([
            'products',
            'lots',
            'movements',
            'recipes',
            'entries',
            'items',
            'meals',
            'receipts',
            'spending',
          ]),
        })
        .parse(req.params);
      const { offset, limit, version } = z
        .object({
          offset: z.coerce.number().int().nonnegative().default(0),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          version: z.coerce.number().int().nonnegative().optional(),
        })
        .strict()
        .parse(req.query);
      const h = await permitted(tx, id, me(req).id, false);
      if ((offset > 0 || version !== undefined) && version !== h.version)
        throw conflict('La collection a changé. Reprenez la première page.');
      const rows = (h.book as FoodBook)[kind];
      return {
        version: h.version,
        items: rows.slice(offset, offset + limit),
        next: offset + limit < rows.length ? offset + limit : null,
      };
    }),
  );
  app.get(base + '/:id/sync', async (req) =>
    sql.begin(async (tx) => {
      const { id } = key.parse(req.params),
        { version } = z
          .object({ version: z.coerce.number().int().nonnegative() })
          .strict()
          .parse(req.query);
      const h = await permitted(tx, id, me(req).id, false);
      return {
        id,
        version: h.version,
        updatedAt: h.updated_at,
        book: h.version === version ? null : h.book,
      };
    }),
  );
  app.post(base + '/:id/mutations', async (req) => {
    const { id } = key.parse(req.params),
      u = me(req).id,
      v = FoodMutation.parse(req.body);
    return sql.begin(async (tx) => {
      const h = await permitted(tx, id, u, true);
      const request = tx.json(JSON.parse(JSON.stringify(v)));
      const [old] =
        await tx`select actor=${u} and request=${request}::jsonb as same from food_operations where household=${id} and op_id=${v.opId}`;
      if (old) {
        if (!old.same) throw conflict('Identifiant de mutation réutilisé.');
        return { id, version: h.version, book: h.book };
      }
      if (v.version !== h.version)
        throw conflict(
          'Le foyer a changé. Rechargez et vérifiez les quantités.',
        );
      if (v.action.type === 'preferences' && h.owner_id !== u)
        throw forbidden();
      let book: FoodBook;
      try {
        book = applyAllocatedFood(
          h.book,
          v.action,
          new Date(),
          v.allocated,
          randomUUID,
        );
      } catch (e) {
        throw badRequest(
          e instanceof Error ? e.message : 'Opération invalide.',
        );
      }
      if (v.action.type === 'householdPurchase' && v.action.home) {
        if (!env.HOME_ENABLED || h.owner_id !== u) throw forbidden();
        const property = v.action.home;
        const [target] =
          await tx`select id from home_properties where id=${property} and owner_id=${u} and not archived for update`;
        if (!target) throw notFound();
        const [prior] =
          await tx`select records,activity,version from home_books where owner_id=${u} and property_id=${property}`;
        const before = prior?.records ?? [],
          domestic = book.domestic!.at(-1)!;
        const records = HomeBook.parse([
          ...before,
          {
            id: domestic.id,
            kind: 'supply',
            data: {
              name: domestic.name,
              stock: String(domestic.count),
              unit: 'pièce',
              threshold: '0',
            },
          },
        ]);
        const activity = [
          ...(prior?.activity ?? []),
          ...homeChanges(before, records),
        ].slice(-256);
        await tx`insert into home_books(owner_id,property_id,version,records,activity) values(${u},${property},${(prior?.version ?? 0) + 1},${tx.json(records)},${tx.json(activity)})
      on conflict(owner_id,property_id) do update set version=excluded.version,records=excluded.records,activity=excluded.activity,updated_at=now()`;
      }
      const version = h.version + 1;
      await tx`update food_households set book=${tx.json(JSON.parse(JSON.stringify(book)))},version=${version},updated_at=now() where id=${id}`;
      await tx`insert into food_operations(household,op_id,actor,request,version) values(${id},${v.opId},${u},${request},${version})`;
      await recordFoodEvent(
        tx,
        id,
        u,
        h.owner_id,
        h.cooking_goal,
        book,
        v.action,
        v.opId,
      );
      return { id, version, book };
    });
  });
  app.post(base + '/:id/menu-preview', async (req) => {
    const v = z
      .object({
        days: z.array(z.string().date()).min(1).max(31),
        slot: z.enum(['matin', 'midi', 'soir']).default('soir'),
        minutes: z.number().int().min(1).max(1440),
        servings: z.number().int().min(1).max(100),
        budget: z.number().int().nonnegative().nullable(),
        avoid: z.array(FoodAllergen).max(14).default([]),
        ai: z
          .object({
            consent: z.literal(true),
            preference: z.enum(['rapide', 'favoris', 'variété']),
          })
          .strict()
          .optional(),
      })
      .strict()
      .parse(req.body);
    const id = key.parse(req.params).id,
      u = me(req).id;
    const h = await sql.begin((tx) => permitted(tx, id, u, false));
    let ranking: string[] = [],
      source = 'déterministe';
    if (v.ai && foodAiAvailable) {
      try {
        ranking = await rankFood(h.book, v.avoid, v.minutes, v.ai.preference);
        source = ranking.length ? 'IA + règles de stock' : 'déterministe';
      } catch {
        source = 'déterministe (IA indisponible)';
      }
    }
    // Vérifier de nouveau les droits et la révision après un appel externe.
    return sql.begin(async (tx) => {
      const current = await permitted(tx, id, u, false);
      if (current.version !== h.version)
        throw conflict('Le stock a changé pendant le calcul.');
      return {
        source,
        eligibleIds: (current.book as FoodBook).recipes
          .filter(
            (r) =>
              r.minutes <= v.minutes && foodEligible(current.book, r, v.avoid),
          )
          .map((r) => r.id),
        entries: planFood(
          current.book,
          v.days,
          v.minutes,
          v.servings,
          v.budget,
          v.avoid,
          ranking,
          v.slot,
        ),
      };
    });
  });
  app.get(base + '/:id/batch', async (req) => {
    const { day } = z
      .object({ day: z.string().date() })
      .strict()
      .parse(req.query);
    return sql.begin(async (tx) => {
      const h = await permitted(
        tx,
        key.parse(req.params).id,
        me(req).id,
        false,
      );
      return batchFood(h.book, day);
    });
  });
  app.get(base + '/:id/report', async (req) =>
    sql.begin(async (tx) => {
      const h = await permitted(
        tx,
        key.parse(req.params).id,
        me(req).id,
        false,
      );
      const { period } = z
        .object({ period: z.string().regex(/^\d{4}(-(?:0[1-9]|1[0-2]))?$/) })
        .parse(req.query);
      return foodReport(h.book, period);
    }),
  );
  app.get(base + '/:id/prices', async (req) =>
    sql.begin(async (tx) => {
      const h = await permitted(
        tx,
        key.parse(req.params).id,
        me(req).id,
        false,
      );
      const { list } = z
        .object({ list: z.string().trim().min(1).max(140) })
        .parse(req.query);
      return { stores: compareFood(h.book, list) };
    }),
  );
  app.post(base + '/:id/match', async (req) =>
    sql.begin(async (tx) => {
      const h = await permitted(
          tx,
          key.parse(req.params).id,
          me(req).id,
          false,
        ),
        b = h.book as FoodBook;
      const { recipe, servings } = z
        .object({
          recipe: z.string().uuid(),
          servings: z.number().int().min(1).max(100),
        })
        .strict()
        .parse(req.body);
      const r = b.recipes.find((x) => x.id === recipe);
      if (!r) throw notFound();
      return {
        ...matchFood(b, r, servings, foodDay(b.zone, new Date())),
        kcalPerServing: foodNutrition(b, r),
      };
    }),
  );
  app.get('/v1/food/goals', async (req) => ({
    items:
      await sql`select id,title from goals where owner_id=${me(req).id} and visibility='private' and type='routine' and not archived and not buddy_verify and deleted_at is null order by title`,
  }));
  app.put(base + '/:id/cooking-goal', async (req) => {
    const { id } = key.parse(req.params),
      u = me(req).id;
    const { goal } = z
      .object({ goal: z.string().uuid().nullable() })
      .strict()
      .parse(req.body);
    return sql.begin(async (tx) => {
      const h = await permitted(tx, id, u, true);
      if (h.owner_id !== u) throw forbidden();
      if (goal) {
        const [g] =
          await tx`select id from goals where owner_id=${u} and id=${goal} and visibility='private' and type='routine' and not archived and not buddy_verify and deleted_at is null for share`;
        if (!g) throw notFound();
      }
      if (h.cooking_goal !== goal) {
        await detachFoodGoal(tx, id, u);
        await tx`update food_households set cooking_goal=${goal} where id=${id}`;
      }
      return { goal };
    });
  });
  app.post(base + '/:id/erase', async (req) => {
    z.object({ confirm: z.literal('SUPPRIMER PEPSFOOD') })
      .strict()
      .parse(req.body);
    const { id } = key.parse(req.params),
      u = me(req).id;
    return sql.begin(async (tx) => {
      const [h] =
        await tx`select id from food_households where id=${id} and owner_id=${u} for update`;
      if (!h) throw notFound();
      await detachFoodGoal(tx, id, u);
      await tx`delete from food_households where id=${id}`;
      return { ok: true };
    });
  });
}
