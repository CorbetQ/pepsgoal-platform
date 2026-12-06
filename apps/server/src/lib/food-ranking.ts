import { z } from 'zod';
import { foodEligible, type FoodBook } from '@pepsgoal/shared';

const url = process.env.FOOD_AI_ENDPOINT,
  model = process.env.FOOD_AI_MODEL,
  token = process.env.FOOD_AI_TOKEN;
export const foodAiAvailable = Boolean(url && model && token);
if (url && new URL(url).protocol !== 'https:')
  throw Error('FOOD_AI_ENDPOINT requiert HTTPS.');
export function validateRanking(value: unknown, ids: string[]) {
  const indices = z
    .object({
      order: z
        .array(
          z
            .number()
            .int()
            .min(0)
            .max(ids.length - 1),
        )
        .max(ids.length),
    })
    .strict()
    .parse(value).order;
  if (new Set(indices).size !== indices.length)
    throw Error('Recommandations dupliquées.');
  return indices.map((i) => ids[i]!);
}
export async function rankFood(
  book: FoodBook,
  avoid: string[],
  minutes: number,
  preference: 'rapide' | 'favoris' | 'variété',
) {
  if (!foodAiAvailable) return [];
  const recipes = book.recipes
    .filter((r) => r.minutes <= minutes && foodEligible(book, r, avoid))
    .slice(0, 40);
  if (!recipes.length) return [];
  // Seuls des indices temporaires et des caractéristiques de recettes franchissent la frontière.
  const options = recipes.map((r, index) => ({
    index,
    minutes: r.minutes,
    favorite: r.favorite,
    ingredientCount: r.ingredients.length,
  }));
  const response = await fetch(url!, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + token,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 250,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Rank only the supplied option indices for the selected preference. Return a JSON object with an order array of unique indices.',
        },
        { role: 'user', content: JSON.stringify({ preference, options }) },
      ],
    }),
  });
  if (!response.ok) throw Error('Fournisseur indisponible.');
  const data = z
    .object({
      choices: z
        .array(
          z.object({ message: z.object({ content: z.string().max(4096) }) }),
        )
        .min(1),
    })
    .parse(await response.json());
  return validateRanking(
    JSON.parse(data.choices[0]!.message.content),
    recipes.map((r) => r.id),
  );
}
