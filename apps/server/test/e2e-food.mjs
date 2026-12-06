import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base = new URL(process.env.API_URL ?? 'http://127.0.0.1:3211');
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
async function call(method, path, token, body, status = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(
    response.status,
    status,
    method + ' ' + path + ' ' + response.status,
  );
  return response.json();
}
const register = async () => {
  const username = 'food' + randomUUID().slice(0, 8),
    password = randomUUID();
  const s = await call(
    'POST',
    '/v1/auth/register',
    null,
    { username, password, displayName: 'Test Food', acceptTerms: true },
    201,
  );
  return { ...s, username, password };
};
const a = await register(),
  b = await register(),
  A = a.accessToken,
  B = b.accessToken;
const device = (
  await call('POST', '/v1/auth/login', null, {
    username: a.username,
    password: a.password,
  })
).accessToken;
const catalog = '/v1/food/recipes';
await call('GET', catalog, null, null, 401);
const facets = await call('GET', catalog + '/categories', A);
assert.ok(facets.total >= 1400);
assert.ok(facets.items.some((x) => x.category === 'Desserts' && x.count > 50));
const search = (params) => call('GET', catalog + '?' + new URLSearchParams(params), A);
const firstPage = await search({ q: 'chocolat', category: 'Desserts', maxMinutes: 60, limit: 1 });
assert.equal(firstPage.nextOffset, 1);
const [hit] = firstPage.items;
assert.ok(hit.minutes > 0 && hit.minutes <= 60);
assert.ok(hit.categories.includes('Desserts'));
const secondPage = await search({ q: 'chocolat', category: 'Desserts', maxMinutes: 60, limit: 1, offset: 1 });
assert.notEqual(secondPage.items[0].id, hit.id);
const recipeCard = await call('GET', catalog + '/' + hit.id, A);
assert.ok(recipeCard.ingredients.length && recipeCard.steps.length && recipeCard.license && recipeCard.url);
assert.deepEqual(await search({ q: 'zzzzzzzzzzzz' }), { items: [], nextOffset: null });
await call('GET', catalog + '/inconnue', A, null, 404);
await call('GET', catalog + '?limit=0', A, null, 400);
const basePath = '/v1/food/households',
  id = (await call('GET', basePath, A)).items[0].id,
  path = basePath + '/' + id;
const read = () => call('GET', path, device);
const mutate = async (action) =>
  call('POST', path + '/mutations', A, {
    version: (await read()).version,
    opId: randomUUID(),
    action,
  });
assert.equal((await read()).book.lots.length, 0);
await call('GET', path, B, null, 404);
await call('GET', path + '/prices?list=Courses', B, null, 404);
await call('GET', path + '/batch?day=2026-12-06', B, null, 404);
const line = {
  name: 'Carotte',
  quantity: 1000,
  unit: 'pièce',
  gtin: null,
  expiry: 'inconnue',
  date: null,
  price: 52,
  location: 'Frigo',
};
const req = {
  opId: randomUUID(),
  version: 0,
  action: { type: 'purchase', line },
};
await call('POST', path + '/mutations', B, req, 404);
await Promise.all([
  call('POST', path + '/mutations', A, req),
  call('POST', path + '/mutations', device, req),
]);
assert.equal((await read()).book.lots.length, 1);
await call(
  'POST',
  path + '/mutations',
  device,
  { ...req, opId: randomUUID() },
  409,
);
const ingredient = {
  product: (await read()).book.products[0].id,
  quantity: 1500,
  unit: 'pièce',
};
let state = await mutate({
  type: 'recipe',
  recipe: {
    name: 'Carottes vapeur',
    servings: 1,
    ingredients: [ingredient],
    steps: ['Cuire'],
    minutes: 15,
  },
});
const day = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris',
}).format(new Date());
state = await mutate({
  type: 'plan',
  entry: { recipe: state.book.recipes[0].id, day, slot: 'soir', servings: 1, takeaway:true, prepDay:day },
});
assert.equal((await call('GET', path+'/batch?day='+day,device)).ingredients[0].quantity,1500);
const entry = state.book.entries[0].id;
state = await mutate({ type: 'generate', list: 'Courses' });
assert.equal(state.book.items[0].quantity, 500);
state = await mutate({
  type: 'check',
  id: state.book.items[0].id,
  checked: true,
});
assert.equal(state.book.spending.length, 1);
state = await mutate({
  type: 'complete',
  entry,
  used: [{ ...ingredient, quantity: 750 }],
});
assert.equal((await read()).book.lots[0].remaining, 250);
assert.equal((await call('GET', '/v1/suite/summary', A)).food, null);
await mutate({ type: 'preferences', zone: 'Europe/Paris', summary: true });
assert.equal(
  (await call('GET', '/v1/suite/summary', device)).food.confirmedCents,
  52,
);
assert.equal((await call('GET', '/v1/suite/summary', B)).food, null);
await mutate({ type: 'reverse', meal: state.book.meals[0].id });
assert.equal((await read()).book.lots[0].remaining, 1000);
await call('PUT', path + '/member', A, { member: b.user.id, role: 'lecture' });
await call('GET', path, B, null, 404);
await call('POST', path + '/accept', B, {});
await call('GET', path, B);
await call('POST', path + '/mutations', B, req, 403);
await call('POST', path + '/erase', B, { confirm: 'SUPPRIMER PEPSFOOD' }, 404);
await call('DELETE', path + '/member/' + b.user.id, A);
await call('GET', path, B, null, 404);
const unchanged = await call(
  'GET',
  path + '/sync?version=' + (await read()).version,
  device,
);
assert.equal(unchanged.book, null);
const page = await call('GET', path + '/resources/lots?limit=1', A);
assert.equal(page.items.length, 1);
await call('GET', path + '/resources/lots', B, null, 404);
await call('GET', path + '/resources/lots?offset=1&version=0', A, null, 409);
if (process.env.HOME_ENABLED === 'true') {
  const home = randomUUID();
  await call('PUT', '/v1/home/properties/' + home, A, {
    version: 0,
    name: 'Maison test',
    zone: 'Europe/Paris',
    contractEnd: null,
    inspections: [],
  },201);
  const op = {
    opId: randomUUID(),
    version: (await read()).version,
    action: {
      type: 'householdPurchase',
      name: 'Éponge',
      count: 2,
      price: 200,
      home,
    },
  };
  await call('POST', path + '/mutations', A, op);
  await call('POST', path + '/mutations', A, op);
  const records = (
    await call('GET', '/v1/home/properties/' + home + '/book', A)
  ).records;
  assert.equal(records.length, 1);
  assert.equal(records[0].kind, 'supply');
  assert.equal(records[0].data.stock, '2');
}
console.log(
  'Food PostgreSQL · compte Goal, deux sessions, écriture concurrente, dédoublonnage, conflit, recette, courses, repas, annulation, résumé, rôles et révocation validés.',
);
