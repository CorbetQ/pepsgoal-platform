import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  applyFood,
  emptyFood,
  FoodMutation,
  matchFood,
  compareFood,
  planFood,
  batchFood,
  foodDay,
  prorate,
  type FoodBook,
  type FoodCommand,
} from '../src/food.js';
const now = new Date('2026-12-06T12:00Z'),
  run = (b: FoodBook, c: FoodCommand) => applyFood(b, c, now, randomUUID);
const line = {
  name: 'Riz',
  unit: 'g' as const,
  quantity: 125500,
  gtin: '4006381333931',
  price: 249,
  store: 'Magasin',
  location: 'Placard',
  expiry: 'DDM' as const,
  date: '2027-01-01',
};
function stocked() {
  let b = run(emptyFood(), { type: 'purchase', line });
  b = run(b, { type: 'purchase', line: { ...line, date: '2026-12-07' } });
  const recipe = {
    name: 'Riz vapeur',
    servings: 2,
    minutes: 20,
    favorite: false,
    steps: ['Cuire'],
    ingredients: [
      { product: b.products[0]!.id, unit: 'g' as const, quantity: 160000 },
    ],
  };
  return run(b, { type: 'recipe', recipe });
}
describe('PepsFood', () => {
  it('même GTIN, FEFO exact et consultation sans mouvement', () => {
    const b = stocked(),
      r = b.recipes[0]!,
      match = matchFood(b, r, 2, '2026-12-06');
    expect(b.products).toHaveLength(1);
    expect(b.lots).toHaveLength(2);
    expect(match.ingredients[0]!.used).toEqual([
      { lot: b.lots[1]!.id, quantity: 125500 },
      { lot: b.lots[0]!.id, quantity: 34500 },
    ]);
    expect(b.lots[1]!.remaining).toBe(125500);
  });
  it('unité incompatible et DLC dépassée exclues, DDM inconnue visible', () => {
    const b = stocked();
    Object.assign(b.lots[0]!, { expiry: 'DLC', date: '2026-12-05' });
    b.lots[1]!.unit = 'ml';
    expect(matchFood(b, b.recipes[0]!, 2, '2026-12-06').covered).toBe(0);
    Object.assign(b.lots[0]!, { expiry: 'DDM', date: null });
    expect(matchFood(b, b.recipes[0]!, 1, '2026-12-06').covered).toBe(1);
  });
  it('validation atomique, reste et annulation', () => {
    let b = stocked();
    const r = b.recipes[0]!;
    b = run(b, {
      type: 'plan',
      entry: { recipe: r.id, day: '2026-12-06', slot: 'midi', servings: 2 },
    });
    const action = {
      type: 'complete' as const,
      entry: b.entries[0]!.id,
      used: r.ingredients,
      leftover: {
        ...line,
        name: 'Riz cuit',
        gtin: null,
        unit: 'pièce' as const,
        quantity: 1000,
      },
    };
    expect(() =>
      run(b, { ...action, used: [...r.ingredients, ...r.ingredients] }),
    ).toThrow();
    expect(b.lots[1]!.remaining).toBe(125500);
    b = run(b, action);
    expect(b.lots[1]!.remaining).toBe(0);
    expect(b.lots[2]!.status).toBe('reste');
    b = run(b, { type: 'reverse', meal: b.meals[0]!.id });
    expect(b.lots.map((l) => l.remaining)).toEqual([125500, 125500, 0]);
    expect(() => run(b, { type: 'reverse', meal: b.meals[0]!.id })).toThrow();
  });
  it('ticket dupliqué, remise et arrondi au centime', () => {
    const c = {
      type: 'receipt' as const,
      day: '2026-12-06',
      lines: [line],
      other: 100,
      discount: 50,
      total: 299,
      fingerprint: 'a'.repeat(64),
      transaction: '001',
      vat: 27,
    };
    const b = run(emptyFood(), c);
    expect(b.spending[0]!.cents).toBe(299);
    expect(b.receipts[0]!.vat).toBe(27);
    expect(() => run(emptyFood(), { ...c, vat: 300 })).toThrow(/TVA/);
    expect(() => run(b, { ...c, fingerprint: 'b'.repeat(64) })).toThrow(/déjà/);
    expect(() => run(emptyFood(), { ...c, total: 298 })).toThrow(/total/);
    expect(prorate(5, 1, 2)).toBe(3);
  });
  it('réservation cumulée, liste stable et case cochée sans dépense', () => {
    let b = stocked();
    for (const slot of ['midi', 'soir'] as const)
      b = run(b, {
        type: 'plan',
        entry: {
          recipe: b.recipes[0]!.id,
          servings: 2,
          day: '2026-12-06',
          slot,
        },
      });
    b = run(b, { type: 'generate', list: 'Maison' });
    expect(b.items[0]!.quantity).toBe(69000);
    const id = b.items[0]!.id;
    b = run(b, { type: 'check', id, checked: true });
    b = run(b, { type: 'generate', list: 'Maison' });
    expect(b.items[0]).toMatchObject({ id, checked: true });
    expect(b.spending).toHaveLength(2);
  });
  it('prix manquants exclus du sous-total et couverture explicite', () => {
    let b = stocked();
    b = run(b, {
      type: 'item',
      item: { name: 'Sel', unit: 'g', quantity: 1000, list: 'Courses' },
    });
    expect(compareFood(b, 'Courses')[0]).toMatchObject({
      subtotal: null,
      covered: 0,
      total: 1,
    });
  });
  it('aperçu de menu déterministe, budget et durée', () => {
    const b = stocked();
    const args = ['2026-12-08', '2026-12-07'];
    expect(planFood(b, args, 20, 1, 0)).toEqual([]);
    expect(planFood(b, args, 10, 1, null)).toEqual([]);
    expect(planFood(b, args, 20, 1, null).map((e) => e.day)).toEqual(
      args.reverse(),
    );
    expect(b.entries).toEqual([]);
  });
  it('validation des montants et dates civiles autour du changement d’heure', () => {
    expect(
      FoodMutation.safeParse({
        opId: randomUUID(),
        version: 0,
        action: { type: 'purchase', line: { ...line, quantity: 0.1 } },
      }).success,
    ).toBe(false);
    expect(foodDay('Europe/Paris', new Date('2026-03-29T22:30Z'))).toBe(
      '2026-03-30',
    );
  });
});
it('convertit kg et cl en entiers exacts et refuse les conversions de dimension implicites', () => {
  const make = (unit: string) =>
    FoodMutation.parse({
      opId: randomUUID(),
      version: 0,
      action: { type: 'purchase', line: { ...line, quantity: 1234, unit } },
    }).action;
  expect(make('kg')).toMatchObject({ line: { unit: 'g', quantity: 1234000 } });
  expect(make('cl')).toMatchObject({ line: { unit: 'ml', quantity: 12340 } });
  expect(() => make('cuillère')).toThrow();
});
it('importe un inventaire une fois et garde les dépenses indépendantes', () => {
  const action = {
    type: 'import' as const,
    fingerprint: '0'.repeat(64),
    lines: [{ ...line, remaining: 100 }],
  };
  const b = run(emptyFood(), action);
  expect(b.lots[0]!.remaining).toBe(100);
  expect(b.spending).toEqual([]);
  expect(() => run(b, action)).toThrow(/déjà/);
});
it('répartit la remise du ticket entre lots sans perdre de centimes', () => {
  const action = {
    type: 'receipt' as const,
    day: '2026-12-06',
    transaction: 'demo',
    total: 199,
    other: 0,
    discount: 1,
    fingerprint: '1'.repeat(64),
    lines: [
      { ...line, price: 100 },
      { ...line, price: 100 },
    ],
  };
  expect(run(emptyFood(), action).lots.map((l) => l.price)).toEqual([99, 100]);
});
it('tient compte du seuil et des courses déjà saisies lors de la génération', () => {
  let b = stocked();
  const p = b.products[0]!;
  b = run(b, { type: 'threshold', quantity: 300000, product: p.id, unit: 'g' });
  b = run(b, {
    type: 'item',
    item: { name: p.name, quantity: 10000, unit: 'g', list: 'Maison' },
  });
  b = run(b, { type: 'generate', list: 'Maison' });
  expect(b.items.find((i) => i.auto)?.quantity).toBe(39000);
});
it('conserve les achats ménagers hors du stock alimentaire', () => {
  const b = run(emptyFood(), {
    type: 'householdPurchase',
    name: 'Éponge',
    count: 2,
    price: 195,
    home: null,
  });
  expect(b.lots).toEqual([]);
  expect(b.spending[0]?.cents).toBe(195);
  expect(b.domestic?.[0]?.forwarded).toBe(false);
});
it('conserve les identifiants créés hors ligne et refuse les collisions', async () => {
  const { applyAllocatedFood } = await import('../src/food.js'),
    ids = [randomUUID(), randomUUID()];
  const a = { type: 'purchase' as const, line };
  const b = applyAllocatedFood(emptyFood(), a, now, ids, randomUUID);
  expect(b.products[0]?.id).toBe(ids[0]);
  expect(b.lots[0]?.id).toBe(ids[1]);
  expect(() => applyAllocatedFood(b, a, now, [ids[1]!], randomUUID)).toThrow(
    /présents/,
  );
});
it('traite les allergènes inconnus et additionne seulement la nutrition documentée', async () => {
  const { foodEligible, foodNutrition } = await import('../src/food.js');
  let b = stocked();
  const r = b.recipes[0]!,
    product = b.products[0]!.id;
  expect(foodEligible(b, r, ['lait'])).toBe(false);
  expect(foodNutrition(b, r)).toBeNull();
  b = run(b, {
    type: 'label',
    product,
    facts: { allergens: ['lait'], basis: 'g', kcalPer100: 120 },
  });
  expect(foodEligible(b, r, ['lait'])).toBe(false);
  expect(foodEligible(b, r, ['soja'])).toBe(true);
  expect(foodNutrition(b, r)).toBe(96);
});
it('conserve la devise des prix historiques', () => {
  let b = run(emptyFood(), {
    type: 'preferences',
    zone: 'Europe/Paris',
    summary: false,
    currency: 'CHF',
  });
  expect(b.currency).toBe('CHF');
  b = run(b, { type: 'purchase', line });
  expect(() =>
    run(b, {
      type: 'preferences',
      zone: 'Europe/Paris',
      summary: false,
      currency: 'EUR',
    }),
  ).toThrow(/devise/);
});

it('regroupe les préparations des services choisis sans changer les lots', () => {
  let b = stocked();
  const day = '2026-12-07',
    prepDay = '2026-12-06',
    recipe = b.recipes[0]!.id;
  const proposal = planFood(b, [day], 40, 2, null, [], [], 'midi')[0]!;
  expect(proposal.slot).toBe('midi');
  for (const slot of ['midi', 'soir'] as const)
    b = run(b, {
      type: 'plan',
      entry: { day, prepDay, recipe, slot, servings: 1, takeaway: true },
    });
  expect(batchFood(b, prepDay).ingredients[0]!.quantity).toBe(160000);
  expect(batchFood(b, day).entries).toHaveLength(0);
  expect(b.lots[0]!.remaining).toBe(125500);
  expect(planFood(b, [day], 40, 1, null, [], [], 'midi')).toEqual([]);
  expect(() =>
    run(b, {
      type: 'plan',
      entry: { recipe, day, prepDay: '2026-12-08', slot: 'midi', servings: 1 },
    }),
  ).toThrow(/préparation/);
});
