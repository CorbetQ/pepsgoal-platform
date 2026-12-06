import { describe, it, expect } from 'vitest';
import {
  lookupLocal,
  createLocalRecipe,
  inventoryCategories,
} from '../../../apps/web/src/food/local-assistant.js';
const day = '2026-12-06';
const book = {
  products: [
    { id: 'a', name: 'Courgette' },
    { id: 'b', name: 'Œuf' },
    { id: 'c', name: 'Riz' },
  ],
  lots: [
    { product: 'a', unit: 'g', remaining: 90000, expiry: 'DDM', date: day },
    { product: 'a', unit: 'g', remaining: 30000, expiry: 'DDM', date: day },
    {
      product: 'b',
      unit: 'pièce',
      remaining: 2000,
      expiry: 'DLC',
      date: '2026-12-01',
    },
    { product: 'c', unit: 'g', remaining: 0, expiry: 'inconnue', date: null },
  ],
};
describe('assistant local', () => {
  it('rapproche les noms et préserve le produit du foyer', () => {
    expect(lookupLocal(book, 'courgete').matches[0]).toMatchObject({
      name: 'Courgette',
      category: 'Légumes',
      id: 'a',
    });
    expect(lookupLocal({}, 'oeufs').matches[0].name).toBe('Œuf');
    expect(lookupLocal({}, 'Xzqqry').category).toBe('Autre');
    expect(inventoryCategories(book).c).toBe('Féculents et légumineuses');
  });
  it('adapte les étapes à la demande sans écrire ni inventer de stock', () => {
    const old = JSON.stringify(book);
    const soup = createLocalRecipe(book, 'velouté chaud', 2, day).recipe;
    const pan = createLocalRecipe(book, 'poêlée', 2, day).recipe;
    expect(soup.name).toMatch(/^Soupe/);
    expect(pan.steps).not.toEqual(soup.steps);
    expect(soup.ingredients).toEqual([
      { product: 'a', unit: 'g', quantity: 120000 },
    ]);
    expect(JSON.stringify(book)).toBe(old);
  });
  it('s’abstient sans aliment compatible ou avec exclusion non vérifiable', () => {
    expect(
      createLocalRecipe({ products: [], lots: [] }, '', 2, day).recipe,
    ).toBeNull();
    expect(createLocalRecipe(book, 'sans gluten', 2, day).recipe).toBeNull();
    expect(
      createLocalRecipe(
        { ...book, lots: [{ ...book.lots[0], expiry: 'DLC', date: null }] },
        '',
        2,
        day,
      ).recipe,
    ).toBeNull();
  });
});

describe('achats facultatifs de la recette', () => {
  const options = (place, date = day) =>
    createLocalRecipe(book, 'soupe', 2, date, place);
  it('conserve le mode stock seul et écarte les produits déjà disponibles', () => {
    expect(options(null).additions).toEqual([]);
    const result = options('38000');
    expect(result.additions).toHaveLength(2);
    expect(result.additions.some((p) => p.name === 'Courgette')).toBe(false);
    expect(result.recipe.ingredients).toEqual(options(null).recipe.ingredients);
    expect(result.recipe.steps[0]).toContain('Variante facultative');
  });
  it('calcule le coût au poids avec les seuls relevés du code postal demandé', () => {
    const tomato = options('38000').additions.find((p) => p.name === 'Tomate');
    expect(tomato.grams).toBe(120);
    expect(tomato.price).toMatch(/0,49.*4,12.*38000.*4 relevés/);
    const city = options('GRENOBLE').additions.find((p) => p.name === 'Tomate');
    expect(city.price).toMatch(/0,55.*4,60.*Grenoble.*7 relevés/);
  });
  it('garde la suggestion utilisable sans prix connu ou récent', () => {
    for (const result of [options('ville absente'), options(''), options('Grenoble', '2029-01-01')])
      expect(result.additions.every((p) => p.price === 'Prix local indisponible')).toBe(true);
    expect(createLocalRecipe(book, 'sans gluten', 2, day, 'Grenoble').recipe).toBeNull();
  });
});
