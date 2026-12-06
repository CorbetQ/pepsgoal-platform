import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from '../dist/db/client.js';
import { consumeFoodEvents } from '../dist/lib/food-events.js';
const base = new URL(process.env.API_URL);
assert.ok(
  ['localhost', '127.0.0.1'].includes(base.hostname) &&
    new URL(process.env.DATABASE_URL).hostname === '127.0.0.1',
);
async function call(method, path, body, token) {
  const r = await fetch(new URL(path, base), {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.ok(r.ok, r.status + ' ' + path);
  return r.json();
}
try {
  const { accessToken: t, user } = await call('POST', '/v1/auth/register', {
    username: 'food' + randomUUID().slice(0, 8),
    password: randomUUID(),
    displayName: 'Test',
    acceptTerms: true,
  });
  const goal = randomUUID();
  await sql`insert into goals(id,owner_id,type,title,icon,visibility,data,created_at,updated_at,rev)
   values(${goal},${user.id},'routine','Cuisiner','food','private','{}',now(),now(),nextval('sync_rev_seq'))`;
  const id = (await call('GET', '/v1/food/households', null, t)).items[0].id,
    path = '/v1/food/households/' + id;
  await call('PUT', path + '/cooking-goal', { goal }, t);
  let version = 0;
  const mutate = async (action) =>
    (
      await call(
        'POST',
        path + '/mutations',
        { opId: randomUUID(), version: version++, action },
        t,
      )
    ).book;
  let b = await mutate({
    type: 'purchase',
    line: {
      name: 'Riz',
      gtin: null,
      expiry: 'inconnue',
      date: null,
      price: 200,
      quantity: 400000,
      unit: 'g',
      location: 'Placard',
    },
  });
  const used = [{ product: b.products[0].id, unit: 'g', quantity: 75000 }];
  b = await mutate({
    type: 'recipe',
    recipe: {
      name: 'Vapeur',
      steps: ['Cuire'],
      servings: 1,
      minutes: 12,
      ingredients: used,
    },
  });
  b = await mutate({
    type: 'plan',
    entry: {
      recipe: b.recipes[0].id,
      day: '2026-12-06',
      slot: 'midi',
      servings: 1,
    },
  });
  b = await mutate({ type: 'complete', entry: b.entries[0].id, used });
  await consumeFoodEvents();
  await consumeFoodEvents();
  const count = () =>
    sql`select id from checkins where goal_id=${goal} and deleted_at is null`;
  assert.equal((await count()).length, 1);
  await mutate({ type: 'reverse', meal: b.meals[0].id });
  await consumeFoodEvents();
  assert.equal((await count()).length, 0);
  await mutate({ type: 'complete', entry: b.entries[0].id, used });
  await consumeFoodEvents();
  await call('PUT', path + '/cooking-goal', { goal: null }, t);
  assert.equal((await count()).length, 0);
  console.log(
    'Lien privé Goal, projection idempotente, annulation et retrait du consentement validés.',
  );
} finally {
  await sql.end();
}
