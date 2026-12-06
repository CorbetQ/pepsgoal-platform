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
