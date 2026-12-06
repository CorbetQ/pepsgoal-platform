import { recipeArt, artImage } from './food-art.js';
import { catalogIngredients } from './catalog-ingredients.js';

const endpoint = '/v1/food/recipes';
const el = (tag, text) =>
  Object.assign(document.createElement(tag), { textContent: text ?? '' });
function button(label, action) {
  const b = el('button', label);
  b.type = 'button';
  b.addEventListener('click', action);
  return b;
}

export function mountCatalog(root, api, add, openCourses, writable) {
  const summary = el('summary', 'Catalogue de recettes');
  const body = el('div');
  root.append(summary, body);
  let page = 0,
    next = null,
    rows = [],
    search = '',
    category = '',
    initialized = false;
  let returnToList = null;
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && returnToList && !adding) {
      event.preventDefault();
      returnToList();
    }
  });
  let revision = 0,
    adding = false;
  const form = el('form');
  const label = el('label', 'Nom ou ingrédient'),
    query = el('input');
  query.type = 'search';
  query.maxLength = 120;
  label.append(query);
  const filter = el('label', 'Catégorie'),
    select = el('select');
  select.setAttribute('aria-label', 'Catégorie');
  select.append(new Option('Toutes les catégories', ''));
  filter.append(select);
  const go = el('button', 'Rechercher');
  form.append(label, filter, go);
  const status = el('p');
  status.setAttribute('role', 'status');
  const results = el('div');
  body.append(form, status, results);
  function failed(retry) {
    status.textContent =
      'Le catalogue est indisponible. Vérifiez votre connexion.';
    results.replaceChildren(button('Réessayer', retry));
    if (returnToList)
      results.append(button('Retour aux résultats', returnToList));
  }
  async function list(offset, withCategories = false, focus = false) {
    const current = ++revision;
    form.hidden = false;
    results.replaceChildren();
    status.textContent = 'Chargement des recettes…';
    try {
      const params = new URLSearchParams({
        limit: '10',
        offset: String(offset),
      });
      if (search) params.set('q', search);
      if (category) params.set('category', category);
      const [data, facets] = await Promise.all([
        api(endpoint + '?' + params),
        withCategories ? api(endpoint + '/categories') : null,
      ]);
      if (current !== revision || !root.isConnected) return;
      if (facets) {
        const options = facets.items
          .slice()
          .sort((a, b) => a.category.localeCompare(b.category, 'fr'));
        select.replaceChildren(
          new Option('Toutes les catégories', ''),
          ...options.map((r) => new Option(r.category, r.category)),
        );
        select.value = category;
        initialized = true;
      }
      rows = data.items;
      page = offset;
      next = data.nextOffset;
      renderList(focus);
    } catch {
      if (current === revision)
        failed(() => list(offset, withCategories, focus));
    }
  }
  function renderList(focus = false, previousId) {
    returnToList = null;
    form.hidden = false;
    status.textContent = rows.length
      ? 'Recettes ' + (page + 1) + ' à ' + (page + rows.length)
      : 'Aucune recette trouvée. Essayez un autre mot ou une autre catégorie.';
    results.replaceChildren();
    for (const r of rows) {
      const b = button(r.title, () => detail(r.id));
      b.className = 'catalog-title';
      b.prepend(artImage(recipeArt(r.title,r.categories),'catalog-art'));
      const meta = el(
        'small',
        [r.categories[0], r.minutes && r.minutes + ' min']
          .filter(Boolean)
          .join(' · '),
      );
      results.append(b, meta);
      if (previousId === r.id) b.focus();
    }
    if (page)
      results.append(
        button('Page précédente', () =>
          list(Math.max(0, page - 10), false, true),
        ),
      );
    if (next != null)
      results.append(button('Page suivante', () => list(next, false, true)));
    if (focus) (results.querySelector('button') ?? query).focus();
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    event.stopPropagation();
    search = query.value.trim();
    category = select.value;
    list(0, !initialized, true);
  });
  async function detail(id) {
    const current = ++revision;
    form.hidden = true;
    returnToList = () => {
      revision++;
      renderList(false, id);
    };
    results.replaceChildren(button('Retour aux résultats', returnToList));
    status.textContent = 'Chargement de la recette…';
    try {
      const r = await api(endpoint + '/' + encodeURIComponent(id));
      if (current !== revision || !root.isConnected) return;
      status.textContent = '';
      results.replaceChildren();
      const back = button('Retour aux résultats', returnToList);
      const another = button('Choisir une autre recette', returnToList);
      const title = el('h3', r.title);
      title.tabIndex = -1;
      const source = el(
        'a',
        [r.author, r.source, r.license].filter(Boolean).join(' · '),
      );
      if (/^https?:\/\//i.test(r.url)) source.href = r.url;
      const choices = catalogIngredients(r.ingredients);
      const selected = new Set(choices),
        completed = new Set(),
        ids = new Map(choices.map((c) => [c, crypto.randomUUID()]));
      const addButton = button('Ajouter à ma liste de courses', save);
      const all = button('Tout désélectionner', () => {
        const enable = selected.size === 0;
        for (const c of choices)
          if (!completed.has(c)) {
            if (enable) selected.add(c);
            else selected.delete(c);
          }
        update();
      });
      const entries = new Map();
      function update() {
        for (const [c, input] of entries) {
          input.checked = selected.has(c);
          input.disabled = adding || completed.has(c);
        }
        all.textContent = selected.size
          ? 'Tout désélectionner'
          : 'Tout sélectionner';
        all.disabled = adding || completed.size === choices.length;
        back.disabled = adding;
        another.disabled = adding;
        addButton.disabled = !writable || adding || !selected.size;
        addButton.textContent = adding
          ? 'Ajout en cours…'
          : 'Ajouter à ma liste de courses';
      }
      async function save() {
        if (adding) return;
        adding = true;
        update();
        try {
          for (const c of [...selected]) {
            if (!root.isConnected) break;
            await add(c.item, ids.get(c));
            completed.add(c);
            selected.delete(c);
          }
          status.textContent =
            completed.size + ' ingrédient(s) ajouté(s) aux courses.';
          if (!results.contains(view)) addButton.after(view);
          view.focus();
        } catch {
          status.textContent =
            completed.size +
            ' ingrédient(s) ajouté(s). Réessayez pour les ingrédients restants.';
        } finally {
          adding = false;
          update();
        }
      }
      const view = button('Voir ma liste de courses', openCourses);
      results.append(
        back,
        title,
        artImage(recipeArt(r.title,r.categories),'recipe-spot'),
        el(
          'p',
          [
            ...r.categories,
            r.servings && r.servings + ' portions',
            r.minutes && r.minutes + ' min',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
        el('h4', 'Ingrédients'),
        el(
          'p',
          writable
            ? 'Décochez ce que vous avez déjà.'
            : 'Ce foyer est en lecture seule.',
        ),
        all,
      );
      let section = '';
      for (const c of choices) {
        if (c.section && c.section !== section)
          results.append(el('strong', c.section));
        section = c.section;
        const lab = el('label');
        lab.className = 'catalog-check';
        const input = el('input');
        input.type = 'checkbox';
        entries.set(c, input);
        input.onchange = () => {
          if (input.checked) selected.add(c);
          else selected.delete(c);
          update();
        };
        lab.append(input, document.createTextNode(c.raw));
        results.append(lab);
      }
      const steps = el('ol');
      for (const line of r.steps) steps.append(el('li', line));
      results.append(
        addButton,
        another,
        el('h4', 'Préparation'),
        steps,
        source,
      );
      update();
      title.focus();
    } catch {
      if (current === revision) failed(() => detail(id));
    }
  }
  root.addEventListener('toggle', () => {
    if (root.open && !initialized) list(0, true);
  });
}
