import { catalogIngredients } from "../../../apps/web/src/food/catalog-ingredients.js";
import {
  lookupLocal,
  createLocalRecipe,
  categories,
  inventoryCategories,
} from '../../../apps/web/src/food/local-assistant.js';
import { applyFood, emptyFood, FoodAction } from '../src/food';
export function apply(
  rawBook: string,
  action: string,
  instant: string,
  day: string,
) {
  // Android fournit la date civile dans le fuseau choisi et les UUID natifs du WebView.
  const previous = JSON.parse(rawBook);
  const allocated: string[] = [];
  const allocate = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 15) | 64;
    bytes[8] = (bytes[8]! & 63) | 128;
    const hex = Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join(
      '',
    );
    const id = [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-');
    allocated.push(id);
    return id;
  };
  const book = applyFood(
    previous,
    FoodAction.parse(JSON.parse(action)),
    new Date(instant),
    allocate,
    day,
  );
  return { book, allocated };
}
export const empty = emptyFood;
import {
  matchFood,
  compareFood,
  batchFood,
  planFood,
  foodReport,
  type FoodBook,
} from '../src/food';
export function query(raw: string, request: string) {
  const b: FoodBook = JSON.parse(raw),
    v = JSON.parse(request);
  switch (v.type) {
    case 'catalogIngredients':
      return { rows: catalogIngredients(v.lines) };
    case 'inventoryCategories':
      return inventoryCategories(b);
    case 'localSearch':
      return { ...lookupLocal(b, v.text), categories };
    case 'localRecipe':
      return createLocalRecipe(b, v.text, v.servings, v.day, v.place);
    case 'match':
      return matchFood(
        b,
        b.recipes.find((r) => r.id === v.recipe)!,
        v.servings,
        v.day,
      );
    case 'batch':
      return batchFood(b, v.day);
    case 'prices':
      return { stores: compareFood(b, v.list) };
    case 'preview':
      return {
        entries: planFood(
          b,
          v.days,
          v.minutes,
          v.servings,
          v.budget,
          v.avoid ?? [],
          [],
          v.slot ?? 'soir',
        ),
      };
    case 'report':
      return foodReport(b, v.period);
    default:
      throw Error('Lecture inconnue.');
  }
}
