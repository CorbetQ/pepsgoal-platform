import { z } from 'zod';

const id = z.string().uuid();
const label = z.string().trim().min(1).max(140);
const day = z.string().date();
const amount = z.number().int().min(1).max(1_000_000_000);
const cents = z.number().int().min(0).max(100_000_000);
export const foodUnit = z.enum(['g', 'ml', 'pièce']);
const inputUnit = z.enum(['g', 'kg', 'ml', 'cl', 'l', 'pièce']);
function canonical<
  T extends { unit: z.infer<typeof inputUnit>; quantity: number },
>(
  line: T,
  ctx: z.RefinementCtx,
): Omit<T, 'unit'> & { unit: z.infer<typeof foodUnit> } {
  const factor =
    line.unit === 'kg' || line.unit === 'l'
      ? 1000
      : line.unit === 'cl'
        ? 10
        : 1;
  const quantity = line.quantity * factor;
  if (quantity > 1_000_000_000)
    ctx.addIssue({
      code: 'custom',
      message: 'Quantité trop grande après conversion.',
    });
  const unit =
    line.unit === 'kg'
      ? 'g'
      : line.unit === 'l' || line.unit === 'cl'
        ? 'ml'
        : line.unit;
  return { ...line, quantity, unit };
}
const ingredient = z
  .object({ product: id, quantity: amount, unit: inputUnit })
  .strict()
  .transform(canonical);
const expiry = z.enum(['DLC', 'DDM', 'inconnue']);
const gtin = z
  .string()
  .regex(/^(?:\d{8}|\d{12,14})$/)
  .refine((code) => {
    const digits = [...code].reverse().map(Number);
    return (
      digits.reduce((sum, n, i) => sum + n * (i % 2 ? 3 : 1), 0) % 10 === 0
    );
  }, 'GTIN invalide');
const purchaseFields = z
  .object({
    name: label,
    gtin: gtin.nullable(),
    brand: label.optional(),
    location: label,
    unit: inputUnit,
    quantity: amount,
    expiry,
    date: day.nullable(),
    price: cents.nullable(),
    store: label.optional(),
    promo: z.boolean().optional(),
    category: label.optional(),
    bought: day.optional(),
    image: z
      .string()
      .url()
      .max(512)
      .refine((v) => {
        let u: URL;
        try {
          u = new URL(v);
        } catch {
          return false;
        }
        return (
          u.protocol === 'https:' &&
          u.hostname === 'images.openfoodfacts.org' &&
          !u.username &&
          !u.password &&
          !u.port
        );
      })
      .optional(),
  })
  .strict();
const purchase = purchaseFields.transform(canonical);
const recipe = z
  .object({
    name: label,
    servings: z.number().int().min(1).max(100),
    ingredients: z.array(ingredient).min(1).max(80),
    steps: z.array(z.string().trim().min(1).max(1000)).min(1).max(100),
    minutes: z.number().int().min(1).max(1440),
    tags: z.array(label).max(12).optional(),
    equipment: z.array(label).max(12).optional(),
    favorite: z.boolean().default(false),
    source: z
      .object({
        author: label,
        title: label,
        license: z.enum([
          'Création personnelle',
          'CC0',
          'CC BY 4.0',
          'CC BY-SA 4.0',
        ]),
        url: z
          .string()
          .url()
          .max(512)
          .regex(/^https:\/\//i)
          .nullable(),
      })
      .strict()
      .optional(),
  })
  .strict();
const menu = z
  .object({
    recipe: id,
    day,
    slot: z.enum(['matin', 'midi', 'soir']),
    takeaway: z.boolean().optional(),
    prepDay: day.optional(),
    servings: z.number().int().min(1).max(100),
  })
  .strict();
const item = z
  .object({ name: label, quantity: amount, unit: inputUnit, list: label })
  .strict()
  .transform(canonical);
const currency = z.enum(['EUR', 'CHF', 'CAD', 'USD']);
export const FoodAllergen = z.enum([
  'gluten',
  'crustacés',
  'œufs',
  'poissons',
  'arachides',
  'soja',
  'lait',
  'fruits à coque',
  'céleri',
  'moutarde',
  'sésame',
  'sulfites',
  'lupin',
  'mollusques',
]);
const productFacts = z
  .object({
    allergens: z.array(FoodAllergen).max(14).nullable(),
    kcalPer100: z.number().min(0).max(1000).nullable(),
    basis: z.enum(['g', 'ml']),
  })
  .strict();
export const FoodAction = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('label'), product: id, facts: productFacts })
    .strict(),
  z.object({ type: z.literal('purchase'), line: purchase }).strict(),
  z
    .object({
      type: z.literal('import'),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      lines: z
        .array(
          purchaseFields.extend({
            unit: foodUnit,
            remaining: z.number().int().nonnegative().max(1_000_000_000),
          }),
        )
        .min(1)
        .max(500),
    })
    .strict(),
  z
    .object({
      type: z.literal('receipt'),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      transaction: label,
      day,
      total: cents,
      discount: cents,
      vat: cents.optional(),
      other: cents,
      lines: z
        .array(purchaseFields.extend({ price: cents }).transform(canonical))
        .min(1)
        .max(120),
    })
    .strict(),
  z
    .object({
      type: z.literal('householdPurchase'),
      name: label,
      count: z.number().int().min(1).max(999999),
      price: cents.nullable(),
      store: label.optional(),
      home: id.nullable(),
    })
    .strict(),
  z
    .object({
      type: z.literal('threshold'),
      product: id,
      unit: foodUnit,
      quantity: z.number().int().min(0).max(1_000_000_000),
    })
    .strict(),
  z
    .object({
      type: z.literal('move'),
      lot: id,
      kind: z.enum([
        'consommation',
        'perte',
        'transfert',
        'congélation',
        'ouverture',
        'décongélation',
        'correction',
      ]),
      quantity: amount,
      location: label.optional(),
      reason: label.optional(),
    })
    .strict(),
  z.object({ type: z.literal('recipe'), id: id.optional(), recipe }).strict(),
  z.object({ type: z.literal('removeRecipe'), id }).strict(),
  z.object({ type: z.literal('plan'), entry: menu }).strict(),
  z.object({ type: z.literal('unplan'), id }).strict(),
  z
    .object({
      type: z.literal('complete'),
      entry: id,
      used: z.array(ingredient).min(1).max(80),
      leftover: purchase.optional(),
    })
    .strict(),
  z.object({ type: z.literal('reverse'), meal: id }).strict(),
  z.object({ type: z.literal('generate'), list: label }).strict(),
  z.object({ type: z.literal('item'), item }).strict(),
  z.object({ type: z.literal('check'), id, checked: z.boolean() }).strict(),
  z
    .object({
      type: z.literal('preferences'),
      currency: currency.optional(),
      summary: z.boolean(),
      zone: z.string().refine((v) => {
        try {
          new Intl.DateTimeFormat('fr', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }),
    })
    .strict(),
]);
export const FoodMutation = z
  .object({
    opId: id,
    version: z.number().int().nonnegative(),
    allocated: z.array(id).max(2048).optional(),
    action: FoodAction,
  })
  .strict();
export type FoodCommand = z.infer<typeof FoodAction>;
type Line = z.infer<typeof purchase>;
type Ingredient = z.infer<typeof ingredient>;
type Lot = Line & {
  id: string;
  product: string;
  remaining: number;
  bought: string;
  status: string;
  opened?: string;
  frozen?: string;
  thawed?: string;
};
type Entry = z.infer<typeof menu> & { id: string; done: boolean };
type Shopping = z.infer<typeof item> & {
  id: string;
  checked: boolean;
  auto: boolean;
};
type Movement = {
  lot: string;
  quantity: number;
  kind: string;
  at: string;
  reason?: string;
  cost: number | null;
};
export interface FoodBook {
  products: {
    id: string;
    name: string;
    gtin: string | null;
    brand?: string;
    facts?: z.infer<typeof productFacts>;
  }[];
  lots: Lot[];
  movements: Movement[];
  recipes: (z.infer<typeof recipe> & { id: string })[];
  entries: Entry[];
  items: Shopping[];
  meals: {
    id: string;
    entry: string;
    day?: string;
    used: { lot: string; quantity: number }[];
    leftover: string | null;
    reversed: boolean;
  }[];
  receipts: {
    fingerprint: string;
    transaction: string;
    total: number;
    day: string;
    discount?: number;
    vat?: number;
    other?: number;
    lines?: Line[];
  }[];
  domestic?: {
    id: string;
    name: string;
    count: number;
    day: string;
    forwarded: boolean;
  }[];
  imports?: string[];
  thresholds?: Ingredient[];
  spending: { day: string; cents: number | null; store: string | null }[];
  summary: boolean;
  zone: string;
  currency?: z.infer<typeof currency>;
}
export function emptyFood(): FoodBook {
  return {
    products: [],
    lots: [],
    movements: [],
    recipes: [],
    entries: [],
    items: [],
    meals: [],
    receipts: [],
    spending: [],
    summary: false,
    zone: 'Europe/Paris',
    currency: 'EUR',
  };
}
export function foodDay(zone: string, instant: Date) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}
function need<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw Error(message);
  return value;
}
function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
function eligible(book: FoodBook, ingredient: Ingredient, day: string) {
  return book.lots
    .filter(
      (l) =>
        l.product === ingredient.product &&
        l.unit === ingredient.unit &&
        l.remaining > 0 &&
        !(l.expiry === 'DLC' && l.date && l.date < day),
    )
    .sort(
      (a, b) =>
        (a.date ?? '9999').localeCompare(b.date ?? '9999') ||
        a.bought.localeCompare(b.bought) ||
        a.id.localeCompare(b.id),
    );
}
// Les quantités sont des millièmes de l'unité de base, y compris pour les portions.
function allocate(
  book: FoodBook,
  ing: Ingredient,
  day: string,
  remaining: Map<string, number>,
) {
  let missing = ing.quantity;
  const used: { lot: string; quantity: number }[] = [];
  for (const lot of eligible(book, ing, day)) {
    const available = remaining.get(lot.id) ?? lot.remaining;
    const quantity = Math.min(available, missing);
    if (quantity) {
      used.push({ lot: lot.id, quantity });
      remaining.set(lot.id, available - quantity);
      missing -= quantity;
    }
    if (!missing) break;
  }
  return { used, missing };
}
export function matchFood(
  book: FoodBook,
  recipe: FoodBook['recipes'][number],
  servings: number,
  day: string,
  remaining = new Map<string, number>(),
) {
  const ingredients = recipe.ingredients.map((i) => {
    const quantity = Math.ceil((i.quantity * servings) / recipe.servings);
    return {
      ...i,
      quantity,
      ...allocate(book, { ...i, quantity }, day, remaining),
    };
  });
  return {
    ingredients,
    covered: ingredients.filter((i) => !i.missing).length,
    total: ingredients.length,
  };
}
export function applyFood(
  previous: FoodBook,
  action: FoodCommand,
  instant: Date,
  uuid: () => string,
  localDay?: string,
) {
  const b: FoodBook = JSON.parse(JSON.stringify(previous)),
    today = localDay ?? foodDay(b.zone, instant),
    at = instant.toISOString();
  function stock(line: Line, bought: string, status = 'acheté') {
    ensure(
      line.expiry !== 'inconnue' || line.date === null,
      'Précisez le type de date.',
    );
    const product = b.products.find((p) =>
      line.gtin
        ? p.gtin === line.gtin
        : !p.gtin &&
          p.name.toLocaleLowerCase('fr') ===
            line.name.toLocaleLowerCase('fr') &&
          p.brand === line.brand,
    );
    const p = product ?? {
      id: uuid(),
      name: line.name,
      gtin: line.gtin,
      brand: line.brand,
    };
    if (!product) b.products.push(p);
    const lot = {
      ...line,
      id: uuid(),
      product: p.id,
      remaining: line.quantity,
      bought,
      status,
    };
    b.lots.push(lot);
    b.movements.push({
      lot: lot.id,
      quantity: lot.remaining,
      kind: status,
      at,
      cost: line.price,
    });
    return lot.id;
  }
  function productExists(i: Ingredient) {
    ensure(
      b.products.some((p) => p.id === i.product),
      'Produit inconnu.',
    );
  }
  switch (action.type) {
    case 'label':
      Object.assign(
        need(
          b.products.find((p) => p.id === action.product),
          'Produit inconnu.',
        ),
        { facts: action.facts },
      );
      break;
    case 'purchase':
      ensure(
        !action.line.bought || action.line.bought <= today,
        'La date d’achat est future.',
      );
      stock(action.line, action.line.bought ?? today);
      b.spending.push({
        day: action.line.bought ?? today,
        cents: action.line.price,
        store: action.line.store ?? null,
      });
      break;
    case 'import': {
      b.imports ??= [];
      ensure(
        !b.imports.includes(action.fingerprint),
        'Ce fichier a déjà été importé.',
      );
      for (const { remaining, ...line } of action.lines) {
        ensure(
          remaining <= line.quantity,
          'Le restant dépasse la quantité initiale.',
        );
        const imported = stock(line, today, 'inventaire');
        b.lots.find((l) => l.id === imported)!.remaining = remaining;
      }
      b.imports.push(action.fingerprint);
      break;
    }
    case 'receipt': {
      ensure(action.day <= today, 'La date du ticket est future.');
      ensure(
        action.vat === undefined || action.vat <= action.total,
        'La TVA dépasse le TTC.',
      );
      ensure(
        !b.receipts.some(
          (r) =>
            r.fingerprint === action.fingerprint ||
            r.transaction === action.transaction,
        ),
        'Ticket déjà importé.',
      );
      ensure(
        action.lines.reduce((sum, l) => sum + l.price, action.other) -
          action.discount ===
          action.total,
        'Le total du ticket diffère des lignes.',
      );
      // Répartir la remise globale selon les montants bruts, non-alimentaire inclus.
      const gross = action.total + action.discount;
      let previous = 0,
        cumulative = 0;
      action.lines.forEach((l) => {
        cumulative += l.price;
        const reduction = gross
          ? prorate(action.discount, cumulative, gross)
          : 0;
        stock({ ...l, price: l.price - (reduction - previous) }, action.day);
        previous = reduction;
      });
      b.receipts.push({
        fingerprint: action.fingerprint,
        transaction: action.transaction,
        total: action.total,
        day: action.day,
        discount: action.discount,
        ...(action.vat === undefined ? {} : { vat: action.vat }),
        other: action.other,
        lines: action.lines,
      });
      b.spending.push({
        day: action.day,
        cents: action.total,
        store: action.lines[0]?.store ?? null,
      });
      break;
    }
    case 'householdPurchase': {
      b.domestic ??= [];
      b.domestic.push({
        id: uuid(),
        name: action.name,
        count: action.count,
        day: today,
        forwarded: Boolean(action.home),
      });
      b.spending.push({
        day: today,
        cents: action.price,
        store: action.store ?? null,
      });
      break;
    }
    case 'threshold': {
      productExists({
        product: action.product,
        unit: action.unit,
        quantity: action.quantity,
      });
      b.thresholds = (b.thresholds ?? []).filter(
        (i) => i.product !== action.product || i.unit !== action.unit,
      );
      if (action.quantity)
        b.thresholds.push({
          product: action.product,
          unit: action.unit,
          quantity: action.quantity,
        });
      break;
    }
    case 'move': {
      const l = need(
        b.lots.find((x) => x.id === action.lot),
        'Lot introuvable.',
      );
      if (action.kind === 'correction') {
        ensure(action.reason, 'Indiquez le motif de correction.');
        l.remaining = action.quantity;
      } else if (action.kind === 'consommation' || action.kind === 'perte') {
        ensure(l.remaining >= action.quantity, 'Quantité insuffisante.');
        ensure(
          action.kind !== 'perte' || action.reason,
          'Indiquez la cause de la perte.',
        );
        l.remaining -= action.quantity;
      } else {
        ensure(
          action.quantity === l.remaining,
          'Cette opération porte sur le lot entier.',
        );
        if (action.kind === 'transfert')
          l.location = need(action.location, 'Choisissez un espace.');
        else {
          l.status = action.kind;
          if (action.kind === 'ouverture') l.opened = today;
          if (action.kind === 'congélation') l.frozen = today;
          if (action.kind === 'décongélation') l.thawed = today;
        }
      }
      b.movements.push({
        lot: l.id,
        quantity: action.quantity,
        kind: action.kind,
        at,
        reason: action.reason,
        cost:
          l.price === null
            ? null
            : prorate(l.price, action.quantity, l.quantity),
      });
      break;
    }
    case 'recipe': {
      action.recipe.ingredients.forEach(productExists);
      if (action.id)
        Object.assign(
          need(
            b.recipes.find((r) => r.id === action.id),
            'Recette introuvable.',
          ),
          action.recipe,
        );
      else b.recipes.push({ ...action.recipe, id: uuid() });
      break;
    }
    case 'removeRecipe':
      ensure(
        !b.entries.some((e) => e.recipe === action.id),
        'Recette utilisée au calendrier.',
      );
      b.recipes = b.recipes.filter((r) => r.id !== action.id);
      break;
    case 'plan':
      ensure(
        !action.entry.prepDay || action.entry.prepDay <= action.entry.day,
        'La préparation doit précéder le repas.',
      );
      ensure(
        b.recipes.some((r) => r.id === action.entry.recipe),
        'Recette introuvable.',
      );
      b.entries.push({ ...action.entry, id: uuid(), done: false });
      break;
    case 'unplan':
      ensure(
        !b.meals.some((m) => m.entry === action.id),
        'Ce repas figure dans le journal.',
      );
      b.entries = b.entries.filter((e) => e.id !== action.id);
      break;
    case 'complete': {
      const e = need(
        b.entries.find((x) => x.id === action.entry && !x.done),
        'Repas indisponible.',
      );
      const used = action.used.flatMap((i) => {
        const a = allocate(b, i, today, new Map());
        ensure(!a.missing, 'Quantité utilisable insuffisante.');
        for (const u of a.used) {
          b.lots.find((l) => l.id === u.lot)!.remaining -= u.quantity;
          b.movements.push({ ...u, kind: 'repas', at, cost: null });
        }
        return a.used;
      });
      const leftover = action.leftover
        ? stock({ ...action.leftover, price: null }, today, 'reste')
        : null;
      b.meals.push({
        id: uuid(),
        entry: e.id,
        day: today,
        used,
        leftover,
        reversed: false,
      });
      e.done = true;
      break;
    }
    case 'reverse': {
      const m = need(
        b.meals.find((x) => x.id === action.meal && !x.reversed),
        'Repas déjà annulé ou inconnu.',
      );
      if (m.leftover) {
        const l = b.lots.find((l) => l.id === m.leftover)!;
        ensure(l.remaining === l.quantity, 'Le reste a déjà été utilisé.');
        l.remaining = 0;
      }
      m.used.forEach((u) => {
        b.lots.find((l) => l.id === u.lot)!.remaining += u.quantity;
        b.movements.push({ ...u, kind: 'annulation repas', at, cost: null });
      });
      m.reversed = true;
      b.entries.find((e) => e.id === m.entry)!.done = false;
      break;
    }
    case 'generate': {
      const reserve = new Map<string, number>(),
        net = new Map<string, Shopping>();
      for (const entry of b.entries
        .filter((e) => !e.done && e.day >= today)
        .sort((a, b) => a.day.localeCompare(b.day))) {
        const r = b.recipes.find((r) => r.id === entry.recipe)!;
        for (const i of matchFood(
          b,
          r,
          entry.servings,
          entry.day,
          reserve,
        ).ingredients.filter((i) => i.missing)) {
          const key = i.product + i.unit,
            name = b.products.find((p) => p.id === i.product)!.name;
          const existing = net.get(key);
          if (existing) existing.quantity += i.missing;
          else
            net.set(key, {
              name,
              unit: i.unit,
              quantity: i.missing,
              id: uuid(),
              list: action.list,
              auto: true,
              checked: false,
            });
        }
      }
      for (const threshold of b.thresholds ?? []) {
        const left = eligible(b, threshold, today).reduce(
          (s, l) => s + (reserve.get(l.id) ?? l.remaining),
          0,
        );
        const missing = threshold.quantity - left;
        if (missing <= 0) continue;
        const key = threshold.product + threshold.unit,
          existing = net.get(key);
        if (existing) existing.quantity += missing;
        else
          net.set(key, {
            name: b.products.find((p) => p.id === threshold.product)!.name,
            quantity: missing,
            unit: threshold.unit,
            list: action.list,
            auto: true,
            checked: false,
            id: uuid(),
          });
      }
      for (const i of net.values()) {
        const manual = b.items.filter(
          (m) =>
            m.list === action.list &&
            !m.auto &&
            m.name === i.name &&
            m.unit === i.unit,
        );
        i.quantity = Math.max(
          0,
          i.quantity - manual.reduce((s, m) => s + m.quantity, 0),
        );
      }
      const old = b.items.filter((i) => i.auto && i.list === action.list);
      b.items = b.items.filter((i) => !i.auto || i.list !== action.list);
      for (const i of net.values()) {
        if (!i.quantity) continue;
        const prev = old.find((o) => o.name === i.name && o.unit === i.unit);
        b.items.push({
          ...i,
          id: prev?.id ?? i.id,
          checked: prev?.quantity === i.quantity && prev.checked,
        });
      }
      break;
    }
    case 'item':
      b.items.push({ ...action.item, id: uuid(), checked: false, auto: false });
      break;
    case 'check':
      need(
        b.items.find((i) => i.id === action.id),
        'Article introuvable.',
      ).checked = action.checked;
      break;
    case 'preferences':
      if (action.currency && action.currency !== (b.currency ?? 'EUR')) {
        ensure(
          !b.spending.some((s) => s.cents !== null) &&
            !b.lots.some((l) => l.price !== null),
          'Choisissez la devise avant de saisir le premier prix.',
        );
        b.currency = action.currency;
      }
      b.summary = action.summary;
      b.zone = action.zone;
      break;
  }
  return b;
}

/** Estimation par article à partir de la dernière observation de même produit et unité.
 * Le stock en magasin, les promotions actuelles et les quantités de conditionnement restent inconnus. */
export function compareFood(book: FoodBook, list: string) {
  const stores = [
    ...new Set(
      book.lots.map((l) => l.store).filter((s): s is string => Boolean(s)),
    ),
  ];
  const items = book.items.filter((i) => i.list === list && !i.checked);
  return stores.map((store) => {
    const rows = items.map((i) => {
      const products = book.products.filter(
        (p) =>
          p.name.toLocaleLowerCase('fr') === i.name.toLocaleLowerCase('fr'),
      );
      const observations =
        products.length === 1
          ? book.lots
              .filter(
                (l) =>
                  l.store === store &&
                  l.product === products[0]!.id &&
                  l.unit === i.unit &&
                  l.price !== null,
              )
              .reverse()
              .sort((a, b) => b.bought.localeCompare(a.bought))
          : [];
      const obs = observations[0];
      return {
        name: i.name,
        date: obs?.bought ?? null,
        cents: obs ? prorate(obs.price!, i.quantity, obs.quantity) : null,
      };
    });
    const known = rows.filter((r) => r.cents !== null);
    return {
      store,
      rows,
      covered: known.length,
      total: items.length,
      subtotal: known.length ? known.reduce((s, r) => s + r.cents!, 0) : null,
    };
  });
}
export function prorate(cents: number, used: number, total: number) {
  return Number(
    (BigInt(cents) * BigInt(used) * 2n + BigInt(total)) / (2n * BigInt(total)),
  );
}
export function planFood(
  book: FoodBook,
  days: string[],
  minutes: number,
  servings: number,
  budget: number | null,
  avoid: string[] = [],
  ranking: string[] = [],
  slot: Entry['slot'] = 'soir',
) {
  const remaining = new Map<string, number>();
  const rank = new Map(ranking.map((id, i) => [id, i]));
  const planned: Entry[] = [];
  for (const e of book.entries
    .filter((e) => !e.done)
    .sort((a, b) => a.day.localeCompare(b.day))) {
    const r = book.recipes.find((r) => r.id === e.recipe);
    if (r) matchFood(book, r, e.servings, e.day, remaining);
  }
  for (const day of [...new Set(days)].sort()) {
    if (book.entries.some((e) => e.day === day && e.slot === slot)) continue;
    const options = book.recipes
      .filter((r) => r.minutes <= minutes && foodEligible(book, r, avoid))
      .map((recipe) => {
        const reserves = new Map(remaining),
          match = matchFood(book, recipe, servings, day, reserves);
        const costs = match.ingredients
          .flatMap((i) => i.used)
          .map((u) => {
            const l = book.lots.find((l) => l.id === u.lot)!;
            return l.price === null
              ? null
              : prorate(l.price, u.quantity, l.quantity);
          });
        const cost =
          costs.some((c) => c === null) || match.covered !== match.total
            ? null
            : costs.reduce<number>((s, c) => s + (c ?? 0), 0);
        const dates = match.ingredients
          .flatMap((i) =>
            i.used.map(
              (u) => book.lots.find((l) => l.id === u.lot)?.date ?? '9999',
            ),
          )
          .sort();
        return {
          recipe,
          reserves,
          coverage: match.covered / match.total,
          date: dates[0] ?? '9999',
          cost,
        };
      })
      .filter((o) => budget === null || (o.cost !== null && o.cost <= budget))
      .sort(
        (a, b) =>
          b.coverage - a.coverage ||
          a.date.localeCompare(b.date) ||
          (rank.get(a.recipe.id) ?? Infinity) -
            (rank.get(b.recipe.id) ?? Infinity) ||
          a.recipe.minutes - b.recipe.minutes ||
          a.recipe.id.localeCompare(b.recipe.id),
      );
    const pick = options[0];
    if (!pick) continue;
    if (budget !== null) budget -= pick.cost!;
    pick.reserves.forEach((v, k) => remaining.set(k, v));
    planned.push({
      recipe: pick.recipe.id,
      day,
      slot,
      servings,
      id: day,
      done: false,
    });
  }
  return planned;
}

/** Quantités brutes à préparer pour une séance, sans modifier ni réserver de stock supplémentaire. */
export function batchFood(book: FoodBook, day: string) {
  const quantities = new Map<
    string,
    { product: string; unit: string; quantity: number }
  >();
  const entries = book.entries.filter((e) => !e.done && e.prepDay === day);
  for (const entry of entries) {
    const recipe = book.recipes.find((r) => r.id === entry.recipe);
    if (!recipe) continue;
    for (const ingredient of recipe.ingredients) {
      const key = ingredient.product + ingredient.unit;
      const previous = quantities.get(key)?.quantity ?? 0;
      quantities.set(key, {
        ...ingredient,
        quantity:
          previous +
          Math.ceil((ingredient.quantity * entry.servings) / recipe.servings),
      });
    }
  }
  return { entries, ingredients: [...quantities.values()] };
}
export function foodReport(book: FoodBook, period: string) {
  const expense = book.spending.filter((s) => s.day.startsWith(period));
  const waste = book.movements.filter(
    (m) =>
      m.kind === 'perte' &&
      foodDay(book.zone, new Date(m.at)).startsWith(period),
  );
  const stores = new Map<string, number>(),
    units = new Map<string, number>();
  for (const s of expense)
    if (s.cents !== null) {
      const store = s.store ?? 'Magasin inconnu';
      stores.set(store, (stores.get(store) ?? 0) + s.cents);
    }
  for (const m of waste) {
    const unit = book.lots.find((l) => l.id === m.lot)?.unit;
    if (unit) units.set(unit, (units.get(unit) ?? 0) + m.quantity);
  }
  const meals = book.meals.filter(
    (m) =>
      !m.reversed &&
      (m.day ?? book.entries.find((e) => e.id === m.entry)?.day)?.startsWith(
        period,
      ),
  );
  const purchased = expense.reduce((s, r) => s + (r.cents ?? 0), 0),
    lost = waste.reduce((s, r) => s + (r.cost ?? 0), 0);
  return {
    period,
    currency: book.currency ?? 'EUR',
    confirmedKnownCents: purchased,
    unknownPurchasePrices: expense.filter((r) => r.cents === null).length,
    stores: Object.fromEntries(stores),
    cooked: meals.length,
    wasteKnownCents: lost,
    unknownWasteCosts: waste.filter((r) => r.cost === null).length,
    wasteByUnit: Object.fromEntries(units),
  };
}

// Contrat de sortie vers un gestionnaire de budget. Le transport dépend du consentement et de la disponibilité du service.
export const FoodBudgetEvent = z
  .object({
    eventId: id,
    type: z.literal('food.purchase.confirmed'),
    schemaVersion: z.literal(1),
    sourceApp: z.literal('food'),
    subjectId: id,
    occurredAt: z.string().datetime(),
    correlationId: id,
    payload: z.object({ amountCents: cents, currency }).strict(),
  })
  .strict();

export function applyAllocatedFood(
  previous: FoodBook,
  action: FoodCommand,
  instant: Date,
  ids: string[] | undefined,
  fallback: () => string,
) {
  if (!ids) return applyFood(previous, action, instant, fallback);
  const known = new Set(
    [
      previous.products,
      previous.lots,
      previous.recipes,
      previous.entries,
      previous.items,
      previous.meals,
      previous.domestic ?? [],
    ].flatMap((rows) => rows.map((r) => r.id)),
  );
  ensure(
    new Set(ids).size === ids.length && !ids.some((id) => known.has(id)),
    'Identifiants locaux déjà présents.',
  );
  let next = 0;
  const result = applyFood(previous, action, instant, () =>
    need(ids[next++], 'Le calcul local a changé. Vérifiez la modification.'),
  );
  ensure(
    next === ids.length,
    'Le calcul local a changé. Vérifiez la modification.',
  );
  return result;
}

export function foodEligible(
  b: FoodBook,
  r: FoodBook['recipes'][number],
  avoid: string[],
) {
  if (!avoid.length) return true;
  return r.ingredients.every((i) => {
    const facts = b.products.find((p) => p.id === i.product)?.facts;
    return (
      facts?.allergens != null &&
      !facts.allergens.some((a) => avoid.includes(a))
    );
  });
}
export function foodNutrition(b: FoodBook, r: FoodBook['recipes'][number]) {
  let kcal = 0;
  for (const i of r.ingredients) {
    const facts = b.products.find((p) => p.id === i.product)?.facts;
    if (facts?.kcalPer100 == null || facts.basis !== i.unit) return null;
    kcal += (facts.kcalPer100 * i.quantity) / 100000;
  }
  return Math.round(kcal / r.servings);
}
