import { expect, it } from 'vitest';
import { catalogIngredients } from '../../../apps/web/src/food/catalog-ingredients.js';
it('conserve les mesures sources et prépare les quantités de courses sans les intertitres', () => {
  const rows = catalogIngredients([
    'Pour 4 personnes.',
    'PÂTE :',
    '0,5 kg de farine',
    '20 cl de lait',
    '1 cuillère à café de cannelle',
    '1L Crème',
    '(facultatif)',
  ]);
  expect(rows.map((r) => [r.item.name, r.item.quantity, r.item.unit])).toEqual([
    ['farine', 500000, 'g'],
    ['lait', 200000, 'ml'],
    ['1 cuillère à café de cannelle', 1000, 'pièce'],
    ['Crème', 1000000, 'ml'],
  ]);
  expect(
    rows.every((r) => r.section === 'PÂTE :' && r.item.list === 'Courses'),
  ).toBe(true);
});
