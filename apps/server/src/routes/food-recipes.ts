import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql } from '../db/client.js';
import { notFound } from '../lib/errors.js';

const query = z.object({
  q: z.string().trim().max(120).default(''),
  category: z.string().trim().min(1).max(160).optional(),
  maxMinutes: z.coerce.number().int().min(1).max(10080).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}).strict();

export default async function foodRecipeRoutes(app: FastifyInstance) {
  const base = '/v1/food/recipes';
  app.get(base, async (req) => {
    const { q, category, maxMinutes, offset, limit } = query.parse(req.query);
    const terms = sql`plainto_tsquery('french', food_search_text(${q}))`;
    const rows = await sql`
      select id, title, minutes, recipe->'categories' as categories,
             recipe->>'source' as source, recipe->>'license' as license, recipe->>'url' as url
        from food_recipe_catalog where true
        ${q ? sql`and search @@ ${terms}` : sql``}
        ${category ? sql`and (recipe->'categories') ? ${category}` : sql``}
        ${maxMinutes ? sql`and minutes <= ${maxMinutes}` : sql``}
      order by ${q ? sql`ts_rank(search, ${terms}) desc,` : sql``} title, id
      limit ${limit + 1} offset ${offset}`;
    return { items: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
  });
  app.get(base + '/categories', async () => {
    const items = await sql`
      select category, count(*)::int as count from food_recipe_catalog
      cross join lateral jsonb_array_elements_text(recipe->'categories') as c(category)
      group by category order by count(*) desc, category`;
    const [stats] = await sql`select count(*)::int as total from food_recipe_catalog`;
    return { total: stats!.total, items };
  });
  app.get(base + '/:id', async (req) => {
    const { id } = z.object({ id: z.string().min(1).max(80) }).parse(req.params);
    const [row] = await sql`select recipe from food_recipe_catalog where id=${id}`;
    if (!row) throw notFound('Recette introuvable.');
    return row.recipe;
  });
}
