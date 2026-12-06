CREATE FUNCTION food_search_text(text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT translate(replace(replace(lower($1), 'œ', 'oe'), 'æ', 'ae'),
                  'àâäçéèêëîïôöùûüÿ', 'aaaceeeeiioouuuy')
$$;
--> statement-breakpoint
CREATE TABLE food_recipe_catalog (
 id text PRIMARY KEY,
 recipe jsonb NOT NULL,
 title text GENERATED ALWAYS AS (recipe->>'title') STORED,
 minutes integer GENERATED ALWAYS AS ((recipe->>'minutes')::integer) STORED,
 search tsvector GENERATED ALWAYS AS (
   setweight(to_tsvector('french', food_search_text(recipe->>'title')), 'A') ||
   setweight(to_tsvector('french', food_search_text((recipe->'ingredients')::text)), 'B') ||
   setweight(to_tsvector('french', food_search_text((recipe->'categories')::text)), 'C')
 ) STORED,
 CHECK (recipe->>'id'=id AND jsonb_typeof(recipe->'ingredients')='array'
        AND jsonb_array_length(recipe->'ingredients')>0 AND jsonb_array_length(recipe->'steps')>0)
);
--> statement-breakpoint
CREATE INDEX food_recipe_search_idx ON food_recipe_catalog USING gin(search);
--> statement-breakpoint
CREATE INDEX food_recipe_title_idx ON food_recipe_catalog(title,id);
--> statement-breakpoint
CREATE INDEX food_recipe_categories_idx ON food_recipe_catalog USING gin((recipe->'categories'));
