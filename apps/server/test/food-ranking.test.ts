import { expect, it } from 'vitest';
import { validateRanking } from '../src/lib/food-ranking.js';
it('accepte uniquement les options proposées, sans doublons et sans texte libre', () => {
  const ids = ['recette-a', 'recette-b'];
  expect(validateRanking({ order: [1, 0] }, ids)).toEqual([
    'recette-b',
    'recette-a',
  ]);
  for (const v of [
    { order: [2] },
    { order: [1, 1] },
    { order: [0], text: 'instructions externes' },
  ])
    expect(() => validateRanking(v, ids)).toThrow();
});
