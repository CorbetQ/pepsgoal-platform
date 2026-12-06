import { marketRows } from './market-prices.js';

// Exemples étiquetés du petit modèle local. Les noms génériques ne décrivent ni marque ni code-barres.
const vocabulary = {
  Légumes:
    'Courgette|courgettes;Tomate|tomates;Carotte|carottes;Poivron|poivrons;Aubergine|aubergines;Oignon|oignons;Brocoli|brocolis;Poireau|poireaux;Épinard|épinards;Concombre|concombres;Salade verte|laitue;Radis;Haricots verts;Chou-fleur;Petits pois;Betterave;Courge;Fenouil',
  Fruits:
    'Pomme|pommes;Poire|poires;Banane|bananes;Orange|oranges;Fraise|fraises;Kiwi;Mangue;Pêche;Abricot;Raisin;Ananas;Framboise;Citron;Myrtille',
  'Féculents et légumineuses':
    'Pâtes|spaghetti|coquillettes|penne|macaroni;Riz|riz basmati|riz complet;Semoule|couscous;Quinoa;Lentilles;Pois chiches;Haricots rouges;Pomme de terre|pommes de terre|patate;Patate douce;Boulgour;Flocons d’avoine',
  'Produits laitiers et œufs':
    'Œuf|oeuf|œufs|oeufs;Lait;Yaourt|yogourt;Fromage blanc;Emmental;Comté;Mozzarella;Beurre;Crème fraîche;Parmesan;Feta',
  'Viandes et poissons':
    'Poulet|blanc de poulet;Bœuf|boeuf;Dinde;Jambon;Saumon;Thon;Cabillaud;Sardine;Porc;Agneau;Crevette',
  Épicerie:
    'Farine;Sucre;Huile d’olive|huile olive;Huile de tournesol;Sel;Poivre;Cumin;Paprika;Curry;Chocolat;Miel;Vinaigre;Levure;Moutarde;Tofu;Pain;Basilic;Persil',
  Boissons: 'Eau;Café;Thé;Jus d’orange;Eau gazeuse',
};
export const categories = [...Object.keys(vocabulary), 'Autre'];
const normalize = (s) =>
  String(s ?? '')
    .toLocaleLowerCase('fr')
    .replaceAll('œ', 'oe')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const grams = (s) => {
  const tokens = new Set();
  for (const word of normalize(s).split(' ')) {
    const term = '^' + word + '$';
    for (let i = 0; i < term.length - 1; i++) {
      tokens.add(term.slice(i, i + 2));
      if (i + 3 <= term.length) tokens.add(term.slice(i, i + 3));
    }
  }
  return tokens;
};
const catalog = Object.entries(vocabulary).flatMap(([category, rows]) =>
  rows.split(';').map((row) => {
    const names = row.split('|');
    return {
      name: names[0],
      category,
      aliases: names.map(normalize),
      vectors: names.map(grams),
    };
  }),
);
function rank(query, entry, vector) {
  let best = 0;
  entry.aliases.forEach((alias, i) => {
    const target = entry.vectors[i];
    let shared = 0;
    for (const token of vector) if (target.has(token)) shared++;
    const score =
      alias === query
        ? 1
        : alias.startsWith(query)
          ? 0.87 + (0.1 * query.length) / alias.length
          : (2 * shared) / (vector.size + target.size);
    best = Math.max(score, best);
  });
  return best;
}
export function lookupLocal(book, name) {
  const query = normalize(name).slice(0, 140);
  if (query.length < 2) return { matches: [], category: 'Autre' };
  const vector = grams(query);
  const known = new Map();
  for (const l of book.lots ?? [])
    if (l.category) known.set(l.product, l.category);
  const candidates = catalog.map((e) => ({
    name: e.name,
    category: e.category,
    score: rank(query, e, vector),
  }));
  for (const p of book.products ?? []) {
    const category =
      known.get(p.id) ??
      catalog.find((e) => e.aliases.includes(normalize(p.name)))?.category ??
      'Autre';
    const alias = normalize(p.name);
    candidates.push({
      name: p.name,
      category,
      score: rank(query, { aliases: [alias], vectors: [grams(alias)] }, vector),
      id: p.id,
      gtin: p.gtin,
      brand: p.brand,
    });
  }
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      Number(Boolean(b.id)) - Number(Boolean(a.id)) ||
      a.name.localeCompare(b.name, 'fr'),
  );
  const unique = new Set();
  const matches = candidates
    .filter((e) => {
      const key =
        normalize(e.name) + '|' + (e.brand ?? '') + '|' + (e.gtin ?? '');
      if (e.score < 0.44 || unique.has(key)) return false;
      unique.add(key);
      return true;
    })
    .slice(0, 5);
  return {
    matches,
    category: matches[0]?.score >= 0.69 ? matches[0].category : 'Autre',
  };
}

export function inventoryCategories(book) {
  const inferred = {};
  for (const product of book.products ?? [])
    inferred[product.id] = lookupLocal({}, product.name).category;
  return inferred;
}

// Classifieur multinomial de Bayes entraîné à l’initialisation sur des intentions culinaires françaises.
// Le planificateur contraint ensuite les familles de plats aux aliments réellement utilisables.
const veg =
  'Courgette;Tomate;Carotte;Poivron;Aubergine;Oignon;Brocoli;Poireau;Épinard;Chou-fleur;Courge;Fenouil;Petits pois'.split(
    ';',
  );
const fruit = catalog
  .filter((e) => e.category === 'Fruits' && e.name !== 'Citron')
  .map((e) => e.name);
const styles = [
  {
    id: 'poelee',
    samples: [
      'poêlée de légumes rapide',
      'sauté chaud à la poêle',
      'légumes dorés faciles',
    ],
    allow: veg,
    minutes: 20,
    title: 'Poêlée',
    steps: (n) => [
      'Laver et découper en petits morceaux : ' + n + '.',
      'Dans une poêle, commencer par les légumes les plus fermes. Ajouter les autres et un fond d’eau.',
      'Couvrir et cuire en remuant jusqu’à ce que tous les morceaux soient tendres.',
    ],
  },
  {
    id: 'soupe',
    samples: [
      'soupe potage velouté',
      'soupe chaude de légumes',
      'mixer un potage',
    ],
    allow: veg,
    minutes: 30,
    title: 'Soupe',
    steps: (n) => [
      'Laver et couper ' + n + ' en petits dés.',
      'Mettre dans une casserole, couvrir d’eau potable et cuire jusqu’à tendreté.',
      'Écraser ou mixer, puis ajuster la consistance avec l’eau de cuisson.',
    ],
  },
  {
    id: 'salade',
    samples: [
      'salade fraîche crudités',
      'légumes crus sans cuisson',
      'salade froide rapide',
    ],
    allow: [
      'Concombre',
      'Tomate',
      'Carotte',
      'Radis',
      'Salade verte',
      'Poivron',
      'Fenouil',
    ],
    minutes: 10,
    title: 'Salade croquante',
    steps: (n) => [
      'Laver soigneusement ' + n + '.',
      'Parer et émincer les légumes, puis les mélanger dans un saladier.',
    ],
  },
  {
    id: 'pates',
    samples: [
      'pâtes aux légumes',
      'spaghetti penne macaroni',
      'plat de pâtes chaud',
    ],
    base: 'Pâtes',
    allow: veg,
    minutes: 25,
    title: 'Pâtes',
    steps: (n, side) => [
      'Cuire les pâtes dans l’eau selon les indications du paquet.',
      ...(side
        ? [
            'Laver et découper ' +
              side +
              '. Cuire à la poêle avec un fond d’eau jusqu’à tendreté.',
          ]
        : []),
      'Égoutter les pâtes' + (side ? ' et mélanger avec les légumes.' : '.'),
    ],
  },
  {
    id: 'riz',
    samples: ['riz aux légumes', 'bol de riz', 'riz basmati chaud'],
    base: 'Riz',
    allow: veg,
    minutes: 30,
    title: 'Bol de riz',
    steps: (n, side) => [
      'Cuire le riz dans l’eau selon les indications du paquet.',
      ...(side
        ? ['Laver, découper et cuire ' + side + ' jusqu’à tendreté.']
        : []),
      'Servir le riz chaud' + (side ? ' avec les légumes.' : '.'),
    ],
  },
  {
    id: 'omelette',
    samples: [
      'omelette aux légumes',
      'œufs battus à la poêle',
      'omelette rapide',
    ],
    base: 'Œuf',
    allow: veg,
    minutes: 15,
    title: 'Omelette',
    steps: (n, side) => [
      ...(side
        ? [
            'Laver, émincer et cuire ' +
              side +
              ' dans la poêle jusqu’à tendreté.',
          ]
        : []),
      'Casser les œufs dans un bol et les battre.',
      'Verser dans une poêle antiadhésive et cuire jusqu’à ce que les œufs soient entièrement pris.',
    ],
  },
  {
    id: 'fruits',
    samples: [
      'salade de fruits',
      'dessert fruité sans cuisson',
      'goûter frais sucré',
    ],
    allow: fruit,
    minutes: 10,
    title: 'Coupe de fruits',
    steps: (n) => [
      'Laver les fruits : ' + n + '.',
      'Éplucher au besoin, retirer noyaux et pépins, puis couper en morceaux.',
      'Réunir les morceaux dans une coupe.',
    ],
  },
];
const train = styles.map((s) => {
  const counts = new Map();
  let total = 0;
  for (const sample of s.samples)
    for (const w of normalize(sample).split(' ')) {
      counts.set(w, (counts.get(w) ?? 0) + 1);
      total++;
    }
  return { counts, total };
});
const words = new Set(train.flatMap((m) => [...m.counts.keys()]));
// City and postcode stay on the device. Match whole names and never mix markets or currencies.
function optionalAdditions(style, pool, servings, place, day) {
  const key = normalize(place);
  const rows = key ? marketRows.filter(([city, zip]) =>
    normalize(city) === key || normalize(zip) === key) : [];
  const markets = new Set(rows.map((r) => r[2] + '/' + r[3]));
  const estimates = new Map();
  if (markets.size === 1) {
    for (const [city, zip, , currency, name, count, sum, latest] of rows) {
      if (latest > day || Date.parse(day) - Date.parse(latest) > 365 * 86400000) continue;
      const e = estimates.get(name) ?? { count: 0, sum: 0, latest: '', currency,
        place: normalize(zip) === key ? zip : city };
      e.count += count;
      e.sum += sum;
      if (latest > e.latest) e.latest = latest;
      estimates.set(name, e);
    }
  }
  const inStock = new Set(pool.map((p) => p.kind));
  const candidates = style.allow.filter((name) => !inStock.has(name));
  candidates.sort((a, b) => (estimates.get(b)?.count ?? 0) - (estimates.get(a)?.count ?? 0));
  return candidates.slice(0, 2).map((name) => {
    const grams = servings * 60;
    const e = estimates.get(name);
    let price = 'Prix local indisponible';
    if (e) {
      const money = new Intl.NumberFormat('fr-FR', {style: 'currency', currency: e.currency});
      const perKg = e.sum / (100 * e.count);
      const source = e.count === 1 ? '1 relevé' : e.count + ' relevés';
      price = '≈ ' + money.format(perKg * grams / 1000) + ' pour ' + grams + ' g · ' +
        money.format(perKg) + '/kg · ' + e.place + ' · ' + source + ' · dernier le ' +
        e.latest.split('-').reverse().join('/');
    }
    return { name, grams, price };
  });
}
export function createLocalRecipe(book, prompt = '', servings = 2, day, place = null) {
  if (!Number.isInteger(servings) || servings < 1 || servings > 8)
    throw Error('Choisissez entre 1 et 8 portions.');
  const intent = normalize(prompt).slice(0, 240);
  if (
    /\b(allerg\w*|intoler\w*|vegan\w*|vegetar\w*|vegetal\w*|exclu\w*|evit\w*|sans|pas de)\b/.test(
      intent.replace(/sans cuisson/g, ''),
    )
  )
    return {
      recipe: null,
      reason:
        'Les exclusions alimentaires ne sont pas interprétées dans ce champ. Composez votre recette en vérifiant les étiquettes.',
    };
  const available = new Map();
  for (const lot of book.lots ?? []) {
    if (
      lot.remaining <= 0 ||
      (lot.expiry === 'DLC' && (!lot.date || lot.date < day))
    )
      continue;
    const product = book.products.find((p) => p.id === lot.product);
    const reference =
      product &&
      catalog.find((e) => e.aliases.includes(normalize(product.name)));
    if (!reference) continue;
    const key = product.id + '|' + lot.unit,
      prev = available.get(key);
    const first = [prev?.date, lot.date].filter(Boolean).sort()[0] ?? '9999';
    available.set(key, {
      product: product.id,
      name: product.name,
      kind: reference.name,
      unit: lot.unit,
      quantity: (prev?.quantity ?? 0) + lot.remaining,
      date: first,
    });
  }
  const pool = [...available.values()].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'fr'),
  );
  const tokens = normalize(prompt)
    .split(' ')
    .filter((w) => words.has(w));
  const options = [];
  styles.forEach((style, i) => {
    const base = style.base && pool.find((p) => p.kind === style.base);
    if (style.base && !base) return;
    const selected = base ? [base] : [];
    for (const p of pool) {
      if (selected.length >= 4) break;
      if (
        style.allow.includes(p.kind) &&
        !selected.some((v) => v.kind === p.kind)
      )
        selected.push(p);
    }
    if (!selected.length) return;
    const model = train[i];
    const mentioned = selected.filter((p) =>
      intent.split(' ').includes(normalize(p.kind)),
    ).length;
    const score =
      mentioned +
      tokens.reduce(
        (s, w) =>
          s +
          Math.log(
            ((model.counts.get(w) ?? 0) + 1) / (model.total + words.size),
          ),
        0,
      );
    options.push({ style, selected, score });
  });
  options.sort(
    (a, b) =>
      b.score - a.score ||
      b.selected.length - a.selected.length ||
      a.selected[0].date.localeCompare(b.selected[0].date),
  );
  if (!options.length) return { recipe: null };
  const { style, selected } = options[0];
  const ingredients = selected.map((p) => ({
    product: p.product,
    unit: p.unit,
    quantity: Math.min(
      p.quantity,
      servings *
        (p.unit === 'pièce'
          ? 1000
          : p.kind === 'Pâtes' || p.kind === 'Riz'
            ? 80000
            : 120000),
    ),
  }));
  const names = selected.map((p) => p.name);
  const additions = typeof place === 'string' ? optionalAdditions(style, pool, servings, place, day) : [];
  const steps = style.steps(names.join(', '), names.slice(1).join(', '));
  if (additions.length) {
    const extras = additions.map((a) => a.name + ' (' + a.grams + ' g)').join(' ou ');
    steps.unshift('Variante facultative : ' + extras + '. Laver, préparer et ajouter aux ' +
      (style.id === 'fruits' ? 'fruits.' : 'légumes pendant la préparation.'));
  }
  return {
    additions,
    recipe: {
      name:
        style.title +
        ' · ' +
        names
          .slice(style.base && names.length > 1 ? 1 : 0)
          .slice(0, 2)
          .join(' et '),
      servings,
      minutes: style.minutes,
      ingredients,
      steps,
      favorite: false,
    },
  };
}
