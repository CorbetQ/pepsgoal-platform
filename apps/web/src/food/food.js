import { productArt, recipeArt, artImage } from './food-art.js';
import { mountCatalog } from './recipe-catalog.js';
import {
  categories,
  lookupLocal,
  createLocalRecipe,
} from './local-assistant.js';
import { prepareStore, readStore, forgetStore } from './store-mode.js';
import { readLotsCSV } from './csv.js';
import { apiOrigin } from '../home/config.js';
const screen = document.querySelector('#screen'),
  nav = document.querySelector('nav'),
  message = document.querySelector('#message');
const sessions = new BroadcastChannel('pepsfood-session');
sessions.onmessage = () => {
  login();
  message.textContent = 'La session a changé dans un autre onglet.';
};
const appearance = localStorage.getItem('pepsfood-accent');
if (appearance === 'sauge')
  document.documentElement.dataset.accent = appearance;
const tabs = ['Accueil', 'Stocks', 'Recettes', 'Courses', 'Plus'];
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const money = (v) =>
  v == null
    ? 'Prix inconnu'
    : new Intl.NumberFormat('fr', {
        style: 'currency',
        currency: snapshot?.book.currency ?? 'EUR',
      }).format(v / 100);
const q = (v) =>
  new Intl.NumberFormat('fr', { maximumFractionDigits: 3 }).format(v / 1000);
function scaled(v, scale) {
  const s = String(v).replace(',', '.');
  if (!new RegExp('^\\d+(?:\\.\\d{1,' + scale + '})?$').test(s))
    throw Error('Quantité ou montant invalide.');
  const [whole, fraction = ''] = s.split('.');
  return Number(whole + fraction.padEnd(scale, '0'));
}
const allergens = [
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
];
const allergyInput = (name, title) =>
  '<label>' +
  title +
  '<select multiple size="4" name="' +
  name +
  '">' +
  opts(allergens.map((v) => [v, v])) +
  '</select></label>';
let aiAvailable = false;
let webSso = false,
  importPreview = null,
  editing = null;
let snapshot,
  households = [],
  tab = tabs[0],
  busy = false,
  refreshing;
const path = '/v1/food/households';
async function api(url, body, method = body ? 'POST' : 'GET', retry = true) {
  const r = await fetch(new URL(url, apiOrigin || location.origin), {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'x-pepshome-client': 'web',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && retry && (url.startsWith(path) || url.startsWith('/v1/food/recipes'))) {
    refreshing ??= api('/v1/home/session/refresh', {}, 'POST', false)
      .catch((e) => {
        if (e.status === 400) e.status = 401;
        throw e;
      })
      .finally(() => {
        refreshing = null;
      });
    await refreshing;
    return api(url, body, method, false);
  }
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(
      Error(
        (r.status === 404 && url === path) || data.error === 'food_unavailable'
          ? 'Le foyer PepsFood est indisponible sur ce serveur.'
          : data.message || 'Service indisponible.',
      ),
      {
        status: r.status,
      },
    );
  return data;
}
async function load(id) {
  households = (await api(path)).items;
  const saved = readStore();
  if (saved && !households.some((h) => h.personal && h.id === saved.id))
    forgetStore();
  snapshot = await api(
    path + '/' + (id ?? households.find((h) => h.personal).id),
  );
  draw();
}
async function mutate(action, redraw = true, opId = crypto.randomUUID()) {
  const household = snapshot.id;
  const request = {
    opId,
    version: snapshot.version,
    action,
  };
  const url = path + '/' + snapshot.id + '/mutations';
  try {
    const result = await api(url, request);
    if (snapshot?.id === household) snapshot = result;
  } catch (e) {
    if (e instanceof TypeError) {
      const result = await api(url, request);
      if (snapshot?.id === household) snapshot = result;
    }
    else {
      if (e.status === 409 && snapshot?.id === household) {
        if (redraw) await load(household);
        else {
          const latest = await api(path + '/' + household);
          if (snapshot?.id === household) snapshot = latest;
        }
      }
      throw e;
    }
  }
  if (redraw && snapshot?.id === household) {
    draw();
    message.textContent = 'Modification enregistrée.';
  }
}
function login() {
  snapshot = null;
  importPreview = null;
  editing = null;
  nav.hidden = true;
  screen.innerHTML =
    '<section class="card login"><div class="identity" aria-hidden="true"></div><form id="login"><h1>Ma cuisine</h1><p>Retrouvez votre stock, vos menus et vos courses avec votre compte PepsID.</p>' +
    input(
      'username',
      'Identifiant PepsGoal',
      '',
      'text',
      'autocomplete="username"',
    ) +
    input(
      'password',
      'Mot de passe',
      '',
      'password',
      'autocomplete="current-password"',
    ) +
    '<button>Se connecter</button>' +
    (webSso
      ? '<a href="' +
        esc(
          new URL(
            '/v1/pepsid/authorize?app=food',
            apiOrigin || location.origin,
          ),
        ) +
        '">Continuer avec PepsID</a>'
      : '') +
    '</form></section>';
}
const input = (n, l, v = '', type = 'text', attrs = 'required') =>
  '<label>' +
  esc(l) +
  '<input type="' +
  type +
  '" name="' +
  n +
  '" value="' +
  esc(v) +
  '" ' +
  attrs +
  '></label>';
const opts = (rows) =>
  rows
    .map(([v, l]) => '<option value="' + esc(v) + '">' + esc(l) + '</option>')
    .join('');
const select = (n, l, rows) =>
  '<label>' +
  esc(l) +
  '<select name="' +
  n +
  '">' +
  opts(rows) +
  '</select></label>';
const units = () =>
  select(
    'unit',
    'Unité',
    ['pièce', 'g', 'kg', 'ml', 'cl', 'l'].map((u) => [u, u]),
  );
const form = (id, title, content, button) =>
  '<details><summary>' +
  title +
  '</summary><form id="' +
  id +
  '">' +
  content +
  '<button>' +
  button +
  '</button></form></details>';
const row = (name, detail, extra = '', art = '') =>
  '<div class="row">' + (art ? '<img class="product-art" alt="" loading="lazy" src="illustrations/'+art+'.webp">' : '') + '<div><strong>' +
  esc(name) +
  '</strong><small>' +
  esc(detail) +
  '</small></div>' +
  extra +
  '</div>';
const actionButton = (a, id, label) =>
  '<button class="quiet" data-action="' +
  a +
  '" data-id="' +
  esc(id) +
  '">' +
  esc(label) +
  '</button>';
const card = (title, body) =>
  '<section class="card"><h2>' + esc(title) + '</h2>' + body + '</section>';
const empty = (s) => '<p>' + esc(s) + '</p>';
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: snapshot.book.zone }).format(
    new Date(),
  );
function draw() {
  editing = null;
  const b = snapshot.book,
    lots = b.lots
      .filter((l) => l.remaining > 0)
      .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
  const limit = new Date(today() + 'T12:00Z');
  limit.setUTCDate(limit.getUTCDate() + 3);
  const priority = lots.filter(
    (l) => l.date && l.date <= limit.toISOString().slice(0, 10),
  );
  const describe = (l) =>
    q(l.remaining) +
    ' ' +
    l.unit +
    ' · ' +
    l.location +
    ' · ' +
    (l.date ? l.expiry + ' ' + l.date : 'Date inconnue');
  nav.hidden = false;
  nav.innerHTML = tabs
    .map(
      (t) =>
        '<button data-tab="' +
        t +
        '" ' +
        (tab === t ? 'aria-current="page"' : '') +
        '>' +
        t +
        '</button>',
    )
    .join('');
  let html =
    '<h1>' +
    {
      Accueil: 'Ma cuisine',
      Stocks: 'Mes stocks',
      Recettes: 'Recettes & menus',
      Courses: 'Mes courses',
      Plus: 'Mon foyer',
    }[tab] +
    '</h1>';
  if (tab === 'Accueil') {
    const date = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: b.zone,
    }).format(new Date());
    const items = b.items.filter((i) => !i.checked).length;
    html =
      '<section class="kitchen-hero"><div><p>' +
      esc(date) +
      '</p><h1>Ma cuisine</h1></div></section>';
    html +=
      '<div class="kitchen-actions">' +
      kitchenLink(
        'Stocks',
        'Mon garde-manger',
        lots.length
          ? lots.length + ' lots en stock'
          : 'Ajouter mon premier lot',
      ) +
      kitchenLink(
        'Courses',
        'Mes courses',
        items ? items + ' articles à prendre' : 'Préparer ma liste',
      ) +
      '</div>' +
      card(
        'Dates à surveiller',
        priority.map((l) => row(l.name, describe(l))).join('') ||
          empty('Aucun lot à échéance dans les trois jours.'),
      ) +
      card(
        'Au menu',
        b.entries
          .filter((e) => !e.done && e.day >= today())
          .sort((a, c) => a.day.localeCompare(c.day))
          .slice(0, 4)
          .map((e) =>
            row(
              b.recipes.find((r) => r.id === e.recipe)?.name,
              e.day + ' · ' + e.slot,
            ),
          )
          .join('') || empty('Aucun repas planifié.'),
      );
  }
  if (tab === 'Stocks') {
    html += form(
      'purchase',
      'Ajouter un produit',
      input('name', 'Produit', '', 'text', 'required autocomplete="off"') +
        '<div class="suggestions" id="local-matches"></div>' +
        '<div class="bar">' +
        input('quantity', 'Quantité', '1') +
        units() +
        '</div>' +
        select('category', 'Catégorie', [
          ['', 'Automatique'],
          ...categories.map((c) => [c, c]),
        ]) +
        '<details><summary>Détails facultatifs</summary>' +
        input('location', 'Espace', 'Frigo') +
        select(
          'expiry',
          'Type de date',
          ['inconnue', 'DLC', 'DDM'].map((x) => [x, x]),
        ) +
        input('date', 'Date indiquée', '', 'date', '') +
        input('price', 'Prix payé (€)', '', 'text', '') +
        input('store', 'Magasin', '', 'text', '') +
        input('gtin', 'Code-barres', '', 'text', 'inputmode="numeric"') +
        '<button type="button" class="quiet" data-action="lookup">Rechercher dans Open Food Facts</button><input type="hidden" name="image"><div id="photo"></div>' +
        input('brand', 'Marque', '', 'text', '') +
        input('bought', 'Date d’achat', today(), 'date') +
        '<label><span><input name="promo" type="checkbox"> Prix promotionnel</span></label><small>Catalogue externe · Open Food Facts, ODbL.</small></details>',
      'Ajouter au stock',
    );
    html += card(
      'Mon stock',
      lots.length
        ? input('stockFilter', 'Chercher dans mon stock', '', 'search', '') +
            select('stockCategory', 'Filtrer par catégorie', [
              ['', 'Toutes les catégories'],
              ...[
                ...new Set(
                  lots.map(
                    (l) => l.category || lookupLocal({}, l.name).category,
                  ),
                ),
              ]
                .sort()
                .map((c) => [c, c]),
            ]) +
            '<div id="stock-rows">' +
            stockRows(lots, describe) +
            '</div>'
        : empty('Votre stock est vide.'),
    );
    if (b.products.length)
      html += form(
        'threshold',
        'Seuil de réapprovisionnement',
        select(
          'product',
          'Produit',
          b.products.map((p) => [p.id, p.name]),
        ) +
          select(
            'unit',
            'Unité de référence',
            ['pièce', 'g', 'ml'].map((u) => [u, u]),
          ) +
          input('quantity', 'Quantité minimale, zéro pour désactiver', '1'),
        'Enregistrer le seuil',
      );
    if (b.products.length)
      html += form(
        'label',
        'Renseigner une étiquette',
        select(
          'product',
          'Produit',
          b.products.map((p) => [p.id, p.name]),
        ) +
          allergyInput('allergens', 'Allergènes et traces mentionnés') +
          '<label><span><input name="reviewed" type="checkbox"> J’ai relu la liste et les mentions de traces de cette étiquette</span></label>' +
          input(
            'kcal',
            'Énergie indiquée pour 100 g ou 100 ml (kcal)',
            '',
            'number',
            'min="0" max="1000" step="any"',
          ) +
          select('basis', 'Base indiquée', [
            ['g', '100 g'],
            ['ml', '100 ml'],
          ]),
        'Enregistrer la lecture',
      );
    if (lots.length)
      html += form(
        'move',
        'Enregistrer un mouvement',
        select(
          'lot',
          'Lot',
          lots.map((l) => [l.id, l.name + ' · ' + describe(l)]),
        ) +
          select(
            'kind',
            'Mouvement',
            [
              'consommation',
              'perte',
              'transfert',
              'congélation',
              'décongélation',
              'ouverture',
              'correction',
            ].map((v) => [v, v]),
          ) +
          input('quantity', 'Quantité') +
          input('location', 'Espace de destination', '', 'text', '') +
          input('reason', 'Motif de la perte ou correction', '', 'text', ''),
        'Enregistrer',
      );
  }
  if (tab === 'Courses') {
    if (households.find((h) => h.id === snapshot.id)?.personal)
      html += card(
        'Mode magasin',
        empty(
          'Enregistrer uniquement la liste sur cet appareil pour la cocher hors connexion.',
        ) + actionButton('storemode', '', 'Enregistrer et ouvrir'),
      );
    html += form(
      'item',
      'Ajouter un article',
      input('name', 'Article') +
        input('quantity', 'Quantité', '1') +
        units() +
        input('list', 'Liste', 'Courses'),
      'Ajouter',
    );
    html += form(
      'domestic',
      'Confirmer un achat ménager',
      input('name', 'Article ménager') +
        input('count', 'Nombre de pièces', '1', 'number', 'required min="1"') +
        input('price', 'Prix payé (€)', '', 'text', '') +
        input('store', 'Magasin', '', 'text', '') +
        '<button type="button" class="quiet" data-action="homes">Choisir un logement PepsHome</button>' +
        select('home', 'Destination', [['', 'Catégorie locale PepsFood']]),
      'Confirmer cet achat et sa destination',
    );
    if (b.domestic?.length)
      html += card(
        'Achats ménagers',
        b.domestic
          .map((d) =>
            row(
              d.name,
              d.count +
                ' pièce(s) · ' +
                (d.forwarded ? 'transmis à Home' : 'catégorie locale'),
            ),
          )
          .join(''),
      );
    html +=
      form(
        'compare',
        'Comparer les magasins',
        input('list', 'Liste à comparer', 'Courses') +
          [...new Set(b.lots.map((l) => l.store).filter(Boolean))]
            .map((store, i) =>
              input(
                'travel' + i,
                'Déplacement vers ' + store + ' (€), facultatif',
                '',
                'text',
                '',
              ),
            )
            .join(''),
        'Afficher les prix observés',
      ) + '<section id="prices"></section>';
    html += form(
      'generate',
      'Besoins du menu',
      input('list', 'Liste de destination', 'Courses'),
      'Calculer les besoins nets',
    );
    for (const name of new Set(b.items.map((i) => i.list)))
      html += card(
        name,
        b.items
          .filter((i) => i.list === name)
          .map((i) =>
            row(
              i.name,
              i.quantity === 1000 && i.unit === 'pièce' ? '' : q(i.quantity) + ' ' + i.unit,
              '<input aria-label="Dans le panier · ' +
                esc(i.name) +
                '" type="checkbox" data-item="' +
                i.id +
                '" ' +
                (i.checked ? 'checked' : '') +
                '>',
            ),
          )
          .join(''),
      );
    if (!b.items.length)
      html += card('Ma liste', empty('Aucun article à prendre.'));
  }
  if (tab === 'Recettes') {
    html += '<details class="card" id="recipe-catalog"></details>';
    html += b.products.length
      ? '<section class="card"><h2>Cuisiner mon stock</h2>' +
        input(
          'wish',
          'Envie ou plat (facultatif)',
          '',
          'text',
          'placeholder="Soupe, salade, pâtes…"',
        ) +
        '<label><input type="checkbox" name="withExtras"> Proposer des ingrédients à acheter</label>' +
        '<div id="market-area" hidden>' + input('marketplace', 'Ville ou code postal pour les prix', '', 'text', 'autocomplete="off"') + '</div>' +
        '<button type="button" data-action="draftrecipe">Proposer une recette</button><small>Suggestion calculée sur cet appareil.</small><p id="draft-note" role="status"></p></section>'
      : '<section class="card"><h2>Cuisiner mon stock</h2><p>Ajoutez un produit pour obtenir une proposition.</p><button data-tab="Stocks">Ouvrir les stocks</button></section>';
    const ingredient = () =>
      '<div class="bar ingredient">' +
      select(
        'product',
        'Produit',
        b.products.map((p) => [p.id, p.name]),
      ) +
      input('quantity', 'Quantité', '1') +
      units() +
      '</div>';
    if (b.products.length)
      html += form(
        'recipe',
        'Créer une recette',
        input('name', 'Nom de la recette') +
          input('servings', 'Portions', '2', 'number', 'required min="1"') +
          input(
            'minutes',
            'Durée en minutes',
            '20',
            'number',
            'required min="1"',
          ) +
          '<details><summary>Tags et matériel</summary>' +
          input('tags', 'Tags séparés par des virgules', '', 'text', '') +
          input(
            'equipment',
            'Matériel, séparé par des virgules',
            '',
            'text',
            '',
          ) +
          '</details>' +
          ingredient() +
          '<button type="button" class="quiet" data-action="ingredient">Ajouter un ingrédient</button><label>Étapes, une par ligne<textarea name="steps" required></textarea></label>',
        'Enregistrer la recette',
      );
    html += form(
      'importrecipe',
      'Importer une recette autorisée',
      input(
        'file',
        'Fichier JSON PepsFood',
        '',
        'file',
        'accept=".json,application/json" required',
      ) +
        '<p>Le fichier contient le nom, les étapes, les portions, la durée et les identifiants des produits du catalogue. Renseignez la source de l’original.</p>' +
        input('author', 'Auteur') +
        input('sourceTitle', 'Titre de la source') +
        input('url', 'Adresse HTTPS de la source, facultative', '', 'url', '') +
        select(
          'license',
          'Droits de réutilisation',
          ['Création personnelle', 'CC0', 'CC BY 4.0', 'CC BY-SA 4.0'].map(
            (x) => [x, x],
          ),
        ) +
        '<label><span><input type="checkbox" required> J’ai vérifié ces droits.</span></label>',
      'Importer avec attribution',
    );
    if (!b.recipes.length)
      html += card(
        'Carnet de recettes',
        empty(
          'Les recettes utilisent les produits de votre catalogue. Ajoutez un lot pour commencer.',
        ),
      );
    for (const r of b.recipes)
      html += card(
        r.name,
        artImage(recipeArt(r.name), 'recipe-spot').outerHTML + '<p>' +
          r.servings +
          ' portions · ' +
          r.minutes +
          ' min</p><ol>' +
          r.steps.map((s) => '<li>' + esc(s) + '</li>').join('') +
          '</ol>' +
          actionButton(
            'favorite',
            r.id,
            r.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris',
          ) +
          actionButton('editrecipe', r.id, 'Modifier') +
          actionButton('remove', r.id, 'Supprimer') +
          (r.source
            ? empty(
                r.source.author +
                  ' · ' +
                  r.source.title +
                  ' · ' +
                  r.source.license,
              )
            : '') +
          actionButton('recipefile', r.id, 'Exporter la recette') +
          actionButton('match', r.id, 'Vérifier le stock') +
          '<p id="match-' +
          r.id +
          '"></p>',
      );
    if (b.recipes.length)
      html +=
        form(
          'preview',
          'Préparer plusieurs repas',
          input('day', 'Premier jour', today(), 'date') +
            input(
              'days',
              'Nombre de jours',
              '3',
              'number',
              'required min="1" max="31"',
            ) +
            select(
              'slot',
              'Service',
              ['soir', 'midi', 'matin'].map((x) => [x, x]),
            ) +
            '<fieldset><legend>Jours à planifier</legend>' +
            [
              'dimanche',
              'lundi',
              'mardi',
              'mercredi',
              'jeudi',
              'vendredi',
              'samedi',
            ]
              .map(
                (x, i) =>
                  '<label><input type="checkbox" name="weekdays" value="' +
                  i +
                  '" checked> ' +
                  x +
                  '</label>',
              )
              .join('') +
            '</fieldset>' +
            input('minutes', 'Temps maximum par repas (min)', '30') +
            input('servings', 'Portions par repas', '2') +
            input('budget', 'Budget total (€), facultatif', '', 'text', '') +
            allergyInput('avoid', 'Allergènes à éviter pour cet aperçu') +
            '<small>En cas de filtre, les étiquettes inconnues excluent la recette. Vérifiez les emballages et les contaminations croisées.</small>' +
            (aiAvailable
              ? select('ai', 'Classement facultatif', [
                  ['', 'Déterministe'],
                  ['rapide', 'IA · rapidité'],
                  ['favoris', 'IA · favoris'],
                  ['variété', 'IA · variété'],
                ]) +
                '<label><span><input type="checkbox" name="aiConsent"> Autoriser cet envoi au fournisseur IA configuré : durées, favoris, nombres d’ingrédients et indices anonymes</span></label>'
              : ''),
          'Proposer un menu',
        ) + '<section id="proposals"></section>';
    if (b.recipes.length)
      html += form(
        'plan',
        'Planifier un repas',
        select(
          'recipe',
          'Recette',
          b.recipes.map((r) => [r.id, r.name]),
        ) +
          input('day', 'Jour', today(), 'date') +
          select(
            'slot',
            'Service',
            ['matin', 'midi', 'soir'].map((s) => [s, s]),
          ) +
          input('servings', 'Portions', '1', 'number', 'required min="1"') +
          prepFields(),
        'Planifier',
      );
    if (b.entries.some((e) => e.prepDay && !e.done))
      html +=
        form(
          'batch',
          'Préparation groupée',
          input('day', 'Jour de préparation', today(), 'date'),
          'Voir les ingrédients',
        ) + '<section id="batchResult"></section>';
    for (const e of b.entries.filter((x) => !x.done)) {
      const r = b.recipes.find((x) => x.id === e.recipe);
      html += form(
        'meal-' + e.id,
        esc(r.name) +
          ' · ' +
          esc(e.day) +
          ' · ' +
          esc(e.slot) +
          (e.takeaway ? ' · à emporter' : '') +
          (e.prepDay ? ' · préparation ' + esc(e.prepDay) : ''),
        r.ingredients
          .map((i, n) =>
            input(
              'q' + n,
              (b.products.find((p) => p.id === i.product)?.name ?? 'Produit') +
                ' utilisé (' +
                i.unit +
                ')',
              Math.ceil((i.quantity * e.servings) / r.servings) / 1000,
            ),
          )
          .join('') +
          input('leftover', 'Nom du reste (facultatif)', '', 'text', '') +
          input('portions', 'Portions restantes', '', 'text', ''),
        'Confirmer le repas',
      );
    }
    for (const m of b.meals.filter((m) => !m.reversed))
      html += actionButton(
        'reverse',
        m.id,
        'Annuler le repas · ' + b.entries.find((e) => e.id === m.entry)?.day,
      );
  }
  if (tab === 'Plus') {
    const spending = b.spending.filter(
      (s) => s.day.slice(0, 7) === today().slice(0, 7),
    );
    html += card(
      'Ce mois-ci',
      row(
        'Achats confirmés',
        money(spending.reduce((s, r) => s + (r.cents ?? 0), 0)) +
          ' renseignés · ' +
          spending.filter((s) => s.cents === null).length +
          ' prix inconnus',
      ) +
        row(
          'Pertes enregistrées',
          money(
            b.movements
              .filter(
                (m) =>
                  m.kind === 'perte' &&
                  new Intl.DateTimeFormat('sv-SE', { timeZone: b.zone })
                    .format(new Date(m.at))
                    .startsWith(today().slice(0, 7)),
              )
              .reduce((s, m) => s + (m.cost ?? 0), 0),
          ) + ' de coûts renseignés',
        ),
    );
    html += card(
      'Accès au foyer',
      households
        .map((h) =>
          row(
            h.personal ? 'Mon foyer personnel' : 'Foyer partagé',
            h.role,
            actionButton(
              h.accepted ? 'switch' : 'accept',
              h.id,
              h.id === snapshot.id
                ? 'Ouvert'
                : h.accepted
                  ? 'Ouvrir'
                  : 'Accepter',
            ),
          ),
        )
        .join(''),
    );
    if (households.find((h) => h.id === snapshot.id)?.personal)
      html +=
        form(
          'invite',
          'Inviter une personne',
          input('member', 'Identifiant UUID du compte PepsID') +
            select('role', 'Droit', [
              ['lecture', 'Lecture'],
              ['édition', 'Édition'],
            ]),
          'Inviter',
        ) +
        form(
          'revoke',
          'Retirer un accès',
          input('member', 'Identifiant UUID du membre'),
          'Retirer',
        );
    html += form(
      'importcsv',
      'Importer un inventaire CSV',
      input(
        'csv',
        'Fichier de lots PepsFood',
        '',
        'file',
        'accept=".csv,text/csv" required',
      ) +
        '<p id="csv-preview">Les lignes seront ajoutées au stock après vérification. Les dépenses sont comptées uniquement à la confirmation d’un achat.</p>',
      'Confirmer les lots affichés',
    );
    if (households.find((h) => h.id === snapshot.id)?.personal)
      html += form(
        'goal',
        'Lier les repas à Goal',
        '<button type="button" class="quiet" data-action="goals">Charger mes objectifs privés</button>' +
          select('goal', 'Objectif de cuisine', [['', 'Désactiver le lien']]) +
          '<p>Les futurs repas validés depuis votre compte alimentent cet objectif. Goal reçoit la progression et la date.</p>',
        'Appliquer mon choix',
      );
    html +=
      form(
        'report',
        'Bilan mensuel ou annuel',
        input('period', 'Période (AAAA ou AAAA-MM)', today().slice(0, 7)),
        'Calculer mon bilan',
      ) + '<section id="report-result"></section>';
    html += form(
      'settings',
      'Affichage et fuseau',
      select('accent', 'Couleur', [
        ['terracotta', 'Terracotta'],
        ['sauge', 'Sauge'],
      ]) +
        select(
          'currency',
          'Devise du foyer',
          Array.from(
            new Set([b.currency ?? 'EUR', 'EUR', 'CHF', 'CAD', 'USD']),
          ).map((c) => [c, c]),
        ) +
        input('zone', 'Fuseau du foyer', b.zone),
      'Enregistrer les préférences',
    );
    html +=
      ticketForm() +
      card(
        'Confidentialité',
        '<label><span><input type="checkbox" id="share" ' +
          (b.summary ? 'checked' : '') +
          '> Partager mon résumé dans Peps Suite</span></label><p>Le résumé contient les dépenses confirmées, les lots prioritaires, les courses restantes et leur fraîcheur.</p><a href="../suite/">Ouvrir Peps Suite</a>',
      );
    if (households.find((h) => h.id === snapshot.id)?.personal)
      html += form(
        'erase',
        'Supprimer mes données PepsFood',
        input('confirm', 'Saisissez SUPPRIMER PEPSFOOD'),
        'Supprimer définitivement les données du foyer',
      );
    html += card(
      'Données du foyer',
      actionButton('json', '', 'Exporter en JSON') +
        actionButton('csv', '', 'Exporter les lots en CSV') +
        actionButton('refresh', '', 'Actualiser') +
        actionButton('logout', '', 'Se déconnecter'),
    );
  }
  screen.innerHTML = html;
  const catalog = screen.querySelector('#recipe-catalog');
  if (catalog) mountCatalog(catalog, api, (item, opId)=>mutate({type:'item',item},false,opId),
    ()=>{tab='Courses'; draw(); screen.querySelector('h1')?.scrollIntoView();},
    households.find(h=>h.id===snapshot.id)?.role !== 'lecture');

  const code = b.currency ?? 'EUR';
  if (code !== 'EUR') {
    for (const lab of screen.querySelectorAll('label'))
      for (const node of lab.childNodes) {
        if (node.nodeType === Node.TEXT_NODE)
          node.textContent = node.textContent.replaceAll(
            '(€)',
            '(' + code + ')',
          );
      }
  }
}
function ticketForm() {
  return form(
    'receipt',
    'Ticket de caisse',
    input(
      'photo',
      'Lire une photo sur cet appareil',
      '',
      'file',
      'accept="image/png,image/jpeg,image/webp"',
    ) +
      input('transaction', 'Référence de transaction') +
      input('day', 'Date de l’achat', today(), 'date') +
      input('store', 'Enseigne') +
      '<label>Lignes alimentaires · produit | quantité (pièces) | montant (€)<textarea name="lines" required></textarea></label>' +
      input('other', 'Total non alimentaire (€)', '0') +
      input('discount', 'Remise globale (€)', '0') +
      input('vat', 'Dont TVA (€), si indiquée', '', 'text', '') +
      input('total', 'Total payé (€)') +
      '<p>Vérifiez les lignes, les remises et le total avant de confirmer.</p>',
    'Confirmer le ticket corrigé',
  );
}
const pick = (v, k) => String(v.get(k) ?? '').trim();
async function submit(element) {
  const v = new FormData(element),
    s = (k) => pick(v, k),
    num = (k) => Number(s(k)),
    qty = (k) => scaled(s(k), 3),
    cent = (k) => scaled(s(k), 2);
  switch (element.id) {
    case 'login':
      await api('/v1/home/session/login', {
        username: s('username'),
        password: s('password'),
      });
      sessions.postMessage('login');
      await load();
      return;
    case 'purchase':
      return mutate({
        type: 'purchase',
        line: {
          name: s('name'),
          ...(s('brand') ? { brand: s('brand') } : {}),
          ...(s('image') && element.elements.image.dataset.code === s('gtin')
            ? { image: s('image') }
            : {}),
          category:
            s('category') || lookupLocal(snapshot.book, s('name')).category,
          bought: s('bought'),
          promo: v.has('promo'),
          quantity: qty('quantity'),
          gtin: s('gtin') || null,
          location: s('location'),
          unit: s('unit'),
          expiry: s('expiry'),
          date: s('date') || null,
          price: s('price') ? cent('price') : null,
          ...(s('store') ? { store: s('store') } : {}),
        },
      });
    case 'label':
      return mutate({
        type: 'label',
        product: s('product'),
        facts: {
          allergens: v.has('reviewed') ? v.getAll('allergens') : null,
          kcalPer100: s('kcal') ? Number(s('kcal')) : null,
          basis: s('basis'),
        },
      });
    case 'threshold':
      return mutate({
        type: 'threshold',
        product: s('product'),
        unit: s('unit'),
        quantity: qty('quantity'),
      });
    case 'move':
      return mutate({
        type: 'move',
        lot: s('lot'),
        kind: s('kind'),
        quantity: qty('quantity'),
        ...(s('location') ? { location: s('location') } : {}),
        ...(s('reason') ? { reason: s('reason') } : {}),
      });
    case 'domestic':
      return mutate({
        type: 'householdPurchase',
        name: s('name'),
        count: num('count'),
        price: s('price') ? cent('price') : null,
        ...(s('store') ? { store: s('store') } : {}),
        home: s('home') || null,
      });
    case 'item':
      return mutate({
        type: 'item',
        item: {
          name: s('name'),
          quantity: qty('quantity'),
          unit: s('unit'),
          list: s('list'),
        },
      });
    case 'generate':
      return mutate({ type: 'generate', list: s('list') });
    case 'importcsv': {
      if (!importPreview || importPreview.household !== snapshot.id)
        throw Error('Relisez le fichier avant de confirmer.');
      const { fingerprint, lines } = importPreview;
      await mutate({ type: 'import', fingerprint, lines });
      importPreview = null;
      return;
    }
    case 'erase':
      await api(path + '/' + snapshot.id + '/erase', { confirm: s('confirm') });
      await load();
      message.textContent = 'Les données de ce foyer ont été supprimées.';
      return;
    case 'settings':
      await mutate({
        type: 'preferences',
        zone: s('zone'),
        currency: s('currency'),
        summary: snapshot.book.summary,
      });
      localStorage.setItem('pepsfood-accent', s('accent'));
      document.documentElement.dataset.accent = s('accent');
      return;
    case 'goal':
      await api(
        path + '/' + snapshot.id + '/cooking-goal',
        { goal: s('goal') || null },
        'PUT',
      );
      message.textContent = 'Préférence Goal enregistrée.';
      return;
    case 'report': {
      const r = await api(
        path +
          '/' +
          snapshot.id +
          '/report?period=' +
          encodeURIComponent(s('period')),
      );
      document.querySelector('#report-result').innerHTML = card(
        'Mon bilan · ' + r.period,
        row(
          'Dépenses confirmées',
          money(r.confirmedKnownCents) +
            ' renseignés · ' +
            r.unknownPurchasePrices +
            ' montant(s) inconnu(s)',
        ) +
          row('Repas maison', r.cooked) +
          row(
            'Pertes',
            money(r.wasteKnownCents) +
              ' estimés · ' +
              r.unknownWasteCosts +
              ' coût(s) inconnu(s)',
          ) +
          Object.entries(r.wasteByUnit)
            .map(([u, n]) => row('Quantité perdue', q(n) + ' ' + u))
            .join('') +
          Object.entries(r.stores)
            .map(([shop, n]) => row(shop, money(n)))
            .join(''),
      );
      return;
    }
    case 'invite':
      await api(
        path + '/' + snapshot.id + '/member',
        { member: s('member'), role: s('role') },
        'PUT',
      );
      message.textContent = 'Invitation enregistrée.';
      return;
    case 'revoke':
      await api(
        path + '/' + snapshot.id + '/member/' + encodeURIComponent(s('member')),
        null,
        'DELETE',
      );
      message.textContent = 'Accès retiré.';
      return;
    case 'compare': {
      const { stores } = await api(
        path +
          '/' +
          snapshot.id +
          '/prices?list=' +
          encodeURIComponent(s('list')),
      );
      document.querySelector('#prices').innerHTML =
        stores
          .map((store) => {
            const index = [
              ...new Set(
                snapshot.book.lots.map((l) => l.store).filter(Boolean),
              ),
            ].indexOf(store.store);
            const travel = s('travel' + index) ? cent('travel' + index) : null;
            return card(
              store.store,
              empty(
                store.covered +
                  ' / ' +
                  store.total +
                  ' articles chiffrés · sous-total ' +
                  money(store.subtotal) +
                  (travel === null
                    ? ''
                    : store.subtotal === null || store.covered !== store.total
                      ? ' · déplacement ' +
                        money(travel) +
                        ' · panier incomplet'
                      : ' · avec déplacement ' +
                        money(store.subtotal + travel)),
              ) +
                store.rows
                  .map((r) =>
                    row(
                      r.name,
                      money(r.cents) +
                        (r.date ? ' · observé le ' + r.date : ''),
                    ),
                  )
                  .join(''),
            );
          })
          .join('') || empty('Aucun prix observé pour le moment.');
      return;
    }
    case 'batch': {
      const result = await api(
        path + '/' + snapshot.id + '/batch?day=' + encodeURIComponent(s('day')),
      );
      document.querySelector('#batchResult').innerHTML =
        result.ingredients
          .map((i) =>
            row(
              snapshot.book.products.find((p) => p.id === i.product).name,
              i.quantity / 1000 + ' ' + i.unit,
            ),
          )
          .join('') || empty('Aucun repas à préparer ce jour.');
      return;
    }
    case 'preview': {
      const date = new Date(s('day') + 'T12:00Z'),
        days = Array.from({ length: Math.min(31, num('days')) }, () => {
          const v = date.toISOString().slice(0, 10);
          date.setUTCDate(date.getUTCDate() + 1);
          return v;
        });
      if (s('ai') && !v.has('aiConsent'))
        throw Error(
          'Autorisez l’envoi ou choisissez le classement déterministe.',
        );
      const result = await api(path + '/' + snapshot.id + '/menu-preview', {
        avoid: v.getAll('avoid'),
        ...(s('ai') ? { ai: { consent: true, preference: s('ai') } } : {}),
        days: days.filter((d) =>
          v
            .getAll('weekdays')
            .includes(String(new Date(d + 'T12:00Z').getUTCDay())),
        ),
        slot: s('slot'),
        minutes: num('minutes'),
        servings: num('servings'),
        budget: s('budget') ? cent('budget') : null,
      });
      message.textContent = 'Classement ' + result.source;
      document.querySelector('#proposals').innerHTML =
        result.entries
          .map((e) =>
            form(
              'proposal-' + e.day,
              esc(e.day) +
                ' · ' +
                esc(snapshot.book.recipes.find((r) => r.id === e.recipe)?.name),
              select('recipe', 'Recette proposée', [
                [
                  e.recipe,
                  snapshot.book.recipes.find((r) => r.id === e.recipe).name,
                ],
                ...snapshot.book.recipes
                  .filter(
                    (r) =>
                      r.id !== e.recipe && result.eligibleIds.includes(r.id),
                  )
                  .map((r) => [r.id, r.name]),
              ]) +
                input('day', 'Jour', e.day, 'date') +
                input('servings', 'Portions', e.servings) +
                select(
                  'slot',
                  'Service',
                  [
                    e.slot,
                    ...['matin', 'midi', 'soir'].filter((x) => x !== e.slot),
                  ].map((x) => [x, x]),
                ) +
                prepFields(),
              'Confirmer ce repas',
            ),
          )
          .join('') || empty('Aucune proposition pour ces contraintes.');
      return;
    }
    case 'importrecipe': {
      const file = v.get('file');
      if (!file || file.size > 150000)
        throw Error('Fichier JSON limité à 150 Ko.');
      const recipe = JSON.parse(await file.text());
      if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe))
        throw Error('Recette JSON invalide.');
      return mutate({
        type: 'recipe',
        recipe: {
          ...recipe,
          source: {
            author: s('author'),
            title: s('sourceTitle'),
            license: s('license'),
            url: s('url') || null,
          },
        },
      });
    }
    case 'recipe': {
      const original = editing;
      await mutate({
        type: 'recipe',
        ...(original ? { id: original } : {}),
        recipe: {
          name: s('name'),
          servings: num('servings'),
          minutes: num('minutes'),
          ...(original &&
          snapshot.book.recipes.find((r) => r.id === original)?.source
            ? {
                source: snapshot.book.recipes.find((r) => r.id === original)
                  .source,
              }
            : {}),
          favorite:
            snapshot.book.recipes.find((r) => r.id === original)?.favorite ??
            false,
          tags: s('tags')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
          equipment: s('equipment')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
          steps: s('steps').split('\n').filter(Boolean),
          ingredients: v.getAll('product').map((p, i) => ({
            product: p,
            quantity: scaled(v.getAll('quantity')[i], 3),
            unit: v.getAll('unit')[i],
          })),
        },
      });
      editing = null;
      return;
    }
    case 'plan':
      return mutate({
        type: 'plan',
        entry: {
          recipe: s('recipe'),
          day: s('day'),
          slot: s('slot'),
          takeaway: v.has('takeaway'),
          ...(s('prepDay') ? { prepDay: s('prepDay') } : {}),
          servings: num('servings'),
        },
      });
    case 'receipt': {
      const lines = s('lines')
        .split('\n')
        .filter(Boolean)
        .map((row) => {
          const parts = row.split('|').map((v) => v.trim());
          if (parts.length !== 3)
            throw Error('Chaque ligne doit contenir trois colonnes.');
          return {
            name: parts[0],
            quantity: scaled(parts[1], 3),
            price: scaled(parts[2], 2),
            unit: 'pièce',
            gtin: null,
            expiry: 'inconnue',
            date: null,
            location: 'Placard',
            store: s('store'),
          };
        });
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(
          JSON.stringify([
            s('day'),
            s('store').toLowerCase(),
            s('transaction'),
            cent('total'),
          ]),
        ),
      );
      return mutate({
        type: 'receipt',
        lines,
        fingerprint: [...new Uint8Array(digest)]
          .map((n) => n.toString(16).padStart(2, '0'))
          .join(''),
        transaction: s('store') + ' / ' + s('transaction'),
        day: s('day'),
        total: cent('total'),
        other: cent('other'),
        discount: cent('discount'),
        ...(s('vat') ? { vat: cent('vat') } : {}),
      });
    }
  }
  if (element.id.startsWith('proposal-'))
    return mutate({
      type: 'plan',
      entry: {
        recipe: s('recipe'),
        day: s('day'),
        slot: s('slot'),
        takeaway: v.has('takeaway'),
        ...(s('prepDay') ? { prepDay: s('prepDay') } : {}),
        servings: num('servings'),
      },
    });
  if (element.id.startsWith('meal-')) {
    const entry = snapshot.book.entries.find(
        (e) => e.id === element.id.slice(5),
      ),
      recipe = snapshot.book.recipes.find((r) => r.id === entry.recipe);
    return mutate({
      type: 'complete',
      entry: entry.id,
      used: recipe.ingredients.map((i, n) => ({
        ...i,
        quantity: qty('q' + n),
      })),
      ...(s('leftover')
        ? {
            leftover: {
              name: s('leftover'),
              quantity: qty('portions'),
              unit: 'pièce',
              location: 'Frigo',
              expiry: 'inconnue',
              date: null,
              price: null,
              gtin: null,
            },
          }
        : {}),
    });
  }
}
async function perform(fn) {
  if (busy) return;
  busy = true;
  message.textContent = '';
  try {
    await fn();
  } catch (e) {
    message.textContent = e.message || 'Service indisponible.';
    if (e.status === 401) login();
  } finally {
    busy = false;
  }
}
document.addEventListener('change', (e) => {
  if (e.target.name === 'withExtras') {
    document.getElementById('market-area').hidden = !e.target.checked;
  }
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  perform(() => submit(e.target));
});
document.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  if (button.dataset.tab) {
    tab = button.dataset.tab;
    draw();
    if (e.detail === 0 && tab === 'Recettes')
      screen.querySelector('#recipe-catalog summary')?.focus();
    return;
  }
  const a = button.dataset.action,
    id = button.dataset.id;
  if (!a) return;
  perform(async () => {
    if (a === 'recipefile') {
      const { id: ignore, ...recipe } = snapshot.book.recipes.find(
        (r) => r.id === id,
      );
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(recipe, null, 2)], {
          type: 'application/json',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'recette-pepsfood.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    if (a === 'favorite') {
      const { id: recipeId, ...recipe } = snapshot.book.recipes.find(
        (r) => r.id === id,
      );
      await mutate({
        type: 'recipe',
        id: recipeId,
        recipe: { ...recipe, favorite: !recipe.favorite },
      });
    }
    if (a === 'remove' && window.confirm('Supprimer cette recette du carnet ?'))
      await mutate({ type: 'removeRecipe', id });
    if (a === 'pickproduct') {
      const field = button.form.elements.name;
      field.value = button.dataset.name;
      field.dataset.selected = field.value;
      button.form.elements.brand.value = button.dataset.brand || '';
      button.form.elements.gtin.value = button.dataset.gtin || '';
      button.form.elements.category.value = button.dataset.category;
      document.querySelector('#local-matches').replaceChildren();
      return;
    }
    if (a === 'canceldraft') {
      draw();
      const propose = screen.querySelector('[data-action=draftrecipe]');
      if (propose) {
        const browse = document.createElement('button');
        browse.type = 'button';
        browse.className = 'quiet';
        browse.textContent = 'Parcourir le catalogue';
        browse.onclick = () => {
          const catalog = screen.querySelector('#recipe-catalog');
          catalog.open = true;
          catalog.querySelector('input[type=search]').focus();
        };
        propose.after(browse);
        propose.focus();
      }
      return;
    }
    if (a === 'editrecipe' || a === 'draftrecipe') {
      const drafting = a === 'draftrecipe';
      const proposal = drafting
        ? createLocalRecipe(
            snapshot.book,
            document.querySelector('[name=wish]').value,
            2,
            today(),
            document.querySelector('[name=withExtras]').checked
              ? document.querySelector('[name=marketplace]').value : null,
          )
        : null;
      const r = drafting
          ? proposal.recipe
          : snapshot.book.recipes.find((r) => r.id === id),
        f = document.getElementById('recipe');
      document.getElementById('market-results')?.remove();
      if (!r) {
        document.querySelector('#draft-note').textContent =
          proposal?.reason ||
          'Aucune idée compatible avec les quantités et dates de ce stock. Vous pouvez écrire votre recette.';
        return;
      }
      editing = drafting ? null : id;
      if (drafting) {
        document.querySelector('#draft-note').textContent =
          'Brouillon à relire avant enregistrement.';
        if (!f.querySelector('[data-action=canceldraft]')) {
          const actions = document.createElement('div');
          actions.className = 'bar';
          const cancel = document.createElement('button');
          cancel.type = 'button';
          cancel.className = 'quiet';
          cancel.dataset.action = 'canceldraft';
          cancel.textContent = 'Annuler le brouillon';
          actions.append(
            cancel,
            f.querySelector('button:not([type]),button[type=submit]'),
          );
          f.elements.name.closest('label').after(actions);
        }
      }
      f.closest('details').open = true;
      f.querySelector('.recipe-spot')?.remove();
      f.elements.name.closest('label').before(artImage(recipeArt(r.name), 'recipe-spot'));
      for (const key of ['name', 'servings', 'minutes'])
        f.elements[key].value = r[key];
      f.elements.tags.value = (r.tags || []).join(', ');
      f.elements.equipment.value = (r.equipment || []).join(', ');
      f.elements.steps.value = r.steps.join('\n');
      const template = f.querySelector('.ingredient').cloneNode(true);
      f.querySelectorAll('.ingredient').forEach((el) => el.remove());
      for (const i of r.ingredients) {
        const el = template.cloneNode(true);
        el.querySelector('[name=product]').value = i.product;
        el.querySelector('[name=quantity]').value = i.quantity / 1000;
        el.querySelector('[name=unit]').value = i.unit;
        f.querySelector('[data-action=ingredient]').before(el);
      }
      if (proposal?.additions?.length) {
        const panel = document.createElement('section');
        panel.id = 'market-results';
        panel.innerHTML = '<h3>Achats facultatifs · au choix</h3>' +
          proposal.additions.map((p) => '<p><strong>' + esc(p.name) + ' · ' + p.grams +
            ' g</strong><br>' + esc(p.price) + '</p>').join('') +
          '<small>Source : Open Prices / Open Food Facts · ODbL 1.0. Estimation pour la quantité utilisée.</small>';
        f.elements.name.closest('label').before(panel);
      }
      f.elements.name.focus();
    }
    if (a === 'homes') {
      const homes = await api('/v1/home/properties');
      button.form.elements.home.innerHTML = opts([
        ['', 'Catégorie locale PepsFood'],
        ...homes.items.filter((h) => !h.archived).map((h) => [h.id, h.name]),
      ]);
    }
    if (a === 'goals') {
      const data = await api('/v1/food/goals');
      button.form.elements.goal.innerHTML = opts([
        ['', 'Désactiver le lien'],
        ...data.items.map((g) => [g.id, g.title]),
      ]);
    }
    if (a === 'ingredient') {
      const el = button.previousElementSibling;
      button.before(el.cloneNode(true));
    }
    if (a === 'switch') await load(id);
    if (a === 'accept') {
      await api(path + '/' + id + '/accept', {});
      await load(id);
    }
    if (a === 'refresh') await load(snapshot.id);
    if (a === 'storemode') {
      await prepareStore(snapshot);
      location.assign('./magasin.html');
    }
    if (a === 'logout') {
      forgetStore();
      await api('/v1/home/session/logout', {});
      sessions.postMessage('logout');
      login();
    }
    if (a === 'reverse') await mutate({ type: 'reverse', meal: id });
    if (a === 'match') {
      const r = snapshot.book.recipes.find((r) => r.id === id),
        v = await api(path + '/' + snapshot.id + '/match', {
          recipe: id,
          servings: r.servings,
        });
      document.getElementById('match-' + id).textContent =
        (v.kcalPerServing == null
          ? 'Nutrition inconnue. '
          : v.kcalPerServing + ' kcal estimées par portion. ') +
        v.covered +
        ' / ' +
        v.total +
        ' ingrédients couverts. ' +
        v.ingredients
          .filter((i) => i.missing)
          .map(
            (i) =>
              'Manque ' +
              q(i.missing) +
              ' ' +
              i.unit +
              ' de ' +
              snapshot.book.products.find((p) => p.id === i.product).name,
          )
          .join(' · ');
    }
    if (a === 'lookup') {
      const f = button.form,
        code = f.elements.gtin.value.trim();
      const result = await api('/v1/food/lookup/' + encodeURIComponent(code));
      if (result.name) f.elements.name.value = result.name;
      if (result.brand) f.elements.brand.value = result.brand;
      f.elements.image.value = result.image ?? '';
      f.elements.image.dataset.code = code;
      const preview = document.getElementById('photo');
      preview.replaceChildren();
      if (result.image) {
        const img = document.createElement('img');
        img.src = result.image;
        img.alt = result.name || 'Produit scanné';
        img.width = 100;
        img.referrerPolicy = 'no-referrer';
        preview.append(
          img,
          document.createTextNode('Open Food Facts · photo CC BY-SA 3.0'),
        );
      }
      message.textContent = result.name
        ? 'Produit trouvé dans Open Food Facts.'
        : 'Produit inconnu. Saisissez son nom.';
    }
    if (a === 'json' || a === 'csv') {
      const csvCell = (v) =>
        '"' +
        String(v ?? '')
          .replace(/^[=+@\-\t\r]/, "'$&")
          .replaceAll('"', '""') +
        '"';
      const keys = [
        'name',
        'gtin',
        'location',
        'unit',
        'quantity',
        'remaining',
        'expiry',
        'date',
        'price',
      ];
      const text =
        a === 'json'
          ? JSON.stringify(snapshot, null, 2)
          : [keys, ...snapshot.book.lots.map((l) => keys.map((k) => l[k]))]
              .map((r) => r.map(csvCell).join(','))
              .join('\r\n');
      const url = URL.createObjectURL(
        new Blob([text], {
          type: a === 'json' ? 'application/json' : 'text/csv;charset=utf-8',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'pepsfood.' + a;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
  });
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.item)
    perform(() =>
      mutate({ type: 'check', id: el.dataset.item, checked: el.checked }).catch(
        (err) => {
          draw();
          throw err;
        },
      ),
    );
  if (el.id === 'share')
    perform(() =>
      mutate({
        type: 'preferences',
        zone: snapshot.book.zone,
        summary: el.checked,
      }).catch((err) => {
        draw();
        throw err;
      }),
    );
  if (el.name === 'csv' && el.files[0])
    perform(async () => {
      importPreview = null;
      const file = el.files[0];
      if (file.size > 500000) throw Error('Limite de 500 Ko.');
      const lines = readLotsCSV(await file.text()),
        bytes = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(JSON.stringify(lines)),
        );
      importPreview = {
        lines,
        household: snapshot.id,
        fingerprint: Array.from(new Uint8Array(bytes), (n) =>
          n.toString(16).padStart(2, '0'),
        ).join(''),
      };
      document.getElementById('csv-preview').textContent =
        lines.length +
        ' lots à vérifier · ' +
        lines
          .map((l) => l.name + ' (' + q(l.remaining) + ' ' + l.unit + ')')
          .join(', ');
    });
  if (el.name === 'photo' && el.files[0])
    perform(async () => {
      const file = el.files[0];
      if (file.size > 8e6) throw Error('Limite de 8 Mo par photo.');
      const { default: Tesseract } = await import(
        '../home/vendor/tesseract.esm.min.js'
      );
      const base = new URL('../home/vendor/', import.meta.url);
      message.textContent = 'Lecture locale en cours…';
      const worker = await Tesseract.createWorker('eng', 1, {
        workerPath: new URL('worker.min.js', base).href,
        corePath: new URL('tesseract-core-lstm.wasm.js', base).href,
        langPath: base.href,
        workerBlobURL: false,
      });
      try {
        const { data } = await worker.recognize(file);
        const lines = data.text.trim().split('\n');
        el.form.elements.store.value = lines[0] || '';
        el.form.elements.lines.value = lines
          .slice(1)
          .map((l) => l.match(/^(.+?)\s+(\d+[.,]\d{2})\s*$/))
          .filter(Boolean)
          .filter((m) => !/total|tva|cb|remise/i.test(m[1]))
          .map((m) => m[1] + ' | 1 | ' + m[2])
          .join('\n');
        message.textContent =
          'Proposition OCR à vérifier. Relisez les quantités, remises et totaux.';
      } finally {
        await worker.terminate();
      }
    });
});
login();
api('/v1/food/status')
  .then((v) => {
    aiAvailable = Boolean(v.ai);
    webSso = v.sso.web;
    if (webSso && !snapshot && !document.querySelector('#login a')) {
      const link = document.createElement('a');
      link.href = new URL(
        '/v1/pepsid/authorize?app=food',
        apiOrigin || location.origin,
      );
      link.textContent = 'Continuer avec PepsID';
      document.querySelector('#login')?.append(link);
    }
  })
  .catch(() => {});
load().catch((e) => {
  if (e.status !== 401)
    message.textContent = 'Connexion au service indisponible.';
});

function prepFields() {
  return (
    '<label><span><input type="checkbox" name="takeaway"> Repas à emporter</span></label>' +
    input('prepDay', 'Préparation groupée le (facultatif)', '', 'date', '')
  );
}

function kitchenLink(tab, title, detail) {
  return (
    '<button class="kitchen-link" data-tab="' +
    esc(tab) +
    '"><span><strong>' +
    esc(title) +
    '</strong><small>' +
    esc(detail) +
    '</small></span><span aria-hidden="true">→</span></button>'
  );
}

function stockRows(lots, describe) {
  return lots
    .map((l) =>
      row(
        l.name,
        describe(l) +
          ' · ' +
          (l.category ||
            lookupLocal({ products: [], lots: [] }, l.name).category),
        '', productArt(l.name),
      ),
    )
    .join('');
}
document.addEventListener('input', (event) => {
  const field = event.target;
  if (field.name === 'name' && field.form?.id === 'purchase') {
    if (field.dataset.selected && field.dataset.selected !== field.value) {
      delete field.dataset.selected;
      field.form.elements.brand.value = '';
      field.form.elements.gtin.value = '';
      field.form.elements.category.value = '';
    }
    const { matches, category } = lookupLocal(snapshot.book, field.value);
    field.form.elements.category.options[0].textContent =
      'Automatique · ' + category;
    document.querySelector('#local-matches').innerHTML = matches
      .map(
        (p) =>
          '<button type="button" class="quiet" data-action="pickproduct" data-name="' +
          esc(p.name) +
          '" data-gtin="' +
          esc(p.gtin ?? '') +
          '" data-brand="' +
          esc(p.brand ?? '') +
          '" data-category="' +
          esc(p.category) +
          '"><img alt="" class="suggestion-art" src="illustrations/' + productArt(p.name) + '.webp">' +
          esc(p.name) +
          (p.brand ? ' · ' + esc(p.brand) : '') +
          '</button>',
      )
      .join('');
  }
  if (field.name === 'stockFilter' || field.name === 'stockCategory') {
    const lots = snapshot.book.lots.filter((l) => l.remaining > 0);
    const term = document.querySelector('[name=stockFilter]').value;
    const category = document.querySelector('[name=stockCategory]').value;
    const hits = new Set(
      lookupLocal(snapshot.book, term)
        .matches.filter((p) => p.id)
        .map((p) => p.id),
    );
    const query = term.trim().toLocaleLowerCase('fr');
    const filtered = lots.filter(
      (l) =>
        (!category ||
          (l.category || lookupLocal({}, l.name).category) === category) &&
        (!query ||
          hits.has(l.product) ||
          l.name.toLocaleLowerCase('fr').includes(query) ||
          (l.category ?? '').toLocaleLowerCase('fr').includes(query)),
    );
    document.querySelector('#stock-rows').innerHTML =
      stockRows(
        filtered.sort((a, b) =>
          (a.date ?? '9999').localeCompare(b.date ?? '9999'),
        ),
        (l) =>
          q(l.remaining) +
          ' ' +
          l.unit +
          ' · ' +
          l.location +
          ' · ' +
          (l.date ? l.expiry + ' ' + l.date : 'Date inconnue'),
      ) || empty('Aucun produit trouvé.');
  }
});
