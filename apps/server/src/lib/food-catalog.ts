import { z } from 'zod';
import { HttpError } from './errors.js';

const fields = z.object({
  product_name_fr: z.string().optional(),
  product_name: z.string().optional(),
  brands: z.string().optional(),
  image_front_small_url: z.string().optional(),
});
type Result = {
  gtin: string;
  name: string | null;
  brand: string | null;
  source: string;
  image: string | null;
};
const cache = new Map<string, { until: number; value: Result }>();
let start = 0,
  count = 0;
export async function lookupFood(gtin: string): Promise<Result> {
  const now = Date.now(),
    cached = cache.get(gtin);
  if (cached && cached.until > now) return cached.value;
  if (now - start >= 60000) {
    start = now;
    count = 0;
  }
  if (count >= 45)
    throw new HttpError(
      429,
      'catalog_limit',
      'Catalogue occupé. La saisie manuelle reste disponible.',
    );
  count++;
  const url =
    'https://world.openfoodfacts.org/api/v2/product/' + gtin + '.json';
  let response: Response;
  try {
    response = await fetch(
      url + '?fields=product_name_fr,product_name,brands,image_front_small_url',
      {
        headers: {
          'User-Agent':
            'PepsFood/0.1 (https://github.com/CorbetQ/pepsgoal-platform)',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(4500),
      },
    );
  } catch {
    throw new HttpError(
      503,
      'catalog_offline',
      'Catalogue indisponible. Saisissez le produit manuellement.',
    );
  }
  if (!response.ok && response.status !== 404)
    throw new HttpError(
      503,
      'catalog_offline',
      'Catalogue momentanément indisponible.',
    );
  const p = response.ok
    ? fields.parse((await response.json()).product ?? {})
    : {};
  const value = {
    gtin,
    name: p.product_name_fr || p.product_name || null,
    brand: p.brands || null,
    image: p.image_front_small_url?.startsWith(
      'https://images.openfoodfacts.org/',
    )
      ? p.image_front_small_url
      : null,
    source: 'Open Food Facts · ODbL · photos CC BY-SA 3.0',
  };
  if (cache.size >= 2048) cache.delete(cache.keys().next().value!);
  cache.set(gtin, { until: now + 86400000, value });
  return value;
}
