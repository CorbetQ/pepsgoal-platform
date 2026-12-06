"""Build the seed SQL from a French Wikibooks XML dump and the METRO recipe JSON."""
import argparse
import bz2
from collections import Counter
import html
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET


def wiki_text(line):
    """Expand only known inline templates. Skip a recipe if it needs a richer renderer."""
    def template(match):
        key, *args = match[1].split('|')
        args = [v.strip() for v in args if '=' not in v]
        key = key.strip().lower()
        if key in ('i', "i'", 'ingrédient', 'ustensile', 'techniquecuisine', 'w', 'lang') and args:
            return args[-1]
        if key in ('unité', 'quantité', 'température'):
            return ' '.join(args)
        if key in ('clr', '-', 'saut'):
            return ''
        if key in ('e', 'er'):
            return key
        raise ValueError('unsupported template')
    line = re.sub(r'\{\{([^{}]*)\}\}', template, line)
    line = re.sub(r'\[\[([^\[\]]+)\]\]', lambda m: m[1].split('|')[-1].split('/')[-1], line)
    line = re.sub(r"<(?:/?(?:small|sup|sub|span|b|i)|br\s*/?)>", ' ', line, flags=re.I)
    line = re.sub(r"'{2,}", '', line)
    if any(token in line for token in ('{{', '}}', '[[', ']]', '<', 'http:', 'https:', '{|', '||', '__')):
        raise ValueError('unsupported markup')
    return ' '.join(html.unescape(line).split())


def wiki_recipe(page):
    title = page.findtext('{*}title')
    if not title.startswith('Livre de cuisine/') or page.find('{*}redirect') is not None:
        return
    revision = page.find('{*}revision')
    raw = revision.findtext('.//{*}text') or ''
    text = re.sub(r'<!--.*?-->|<ref\b[^>]*?/>|<ref\b[^>]*>.*?</ref>', '', raw, flags=re.S | re.I)
    ingredients, steps = [], []
    section = None
    depth = 0
    seen = set()
    for line in text.splitlines():
        line = line.strip()
        header = re.fullmatch(r'(={2,6})\s*(.*?)\s*\1', line)
        if header:
            level, label = len(header[1]), header[2].strip().lower()
            if section is not None and level > depth:
                section.append(wiki_text(header[2]) + ' :')
                continue
            section = None
            if re.match(r'^ingrédients?\b', label):
                section = ingredients
            elif re.match(r'^(préparation|réalisation)\b', label):
                section = steps
            elif steps and label in ('cuisson', 'montage', 'dressage', 'finition', 'service'):
                section = steps
            if section is not None:
                if label in seen:
                    return
                seen.add(label)
                depth = level
            continue
        if section is None or not line or re.match(r'^\[\[(catégorie|fichier|image|file|category|[a-z]{2}):', line, re.I):
            continue
        clean = wiki_text(line.lstrip('*#:; '))
        if clean:
            section.append(clean)
    if len(ingredients) < 2 or not steps or sum(map(len, steps)) < 45:
        return
    categories = re.findall(r'\[\[Catégorie:([^|\]]+)', raw, re.I)
    revision_id = revision.findtext('{*}id')
    return dict(id='wiki-' + page.findtext('{*}id'), title=title.split('/')[-1],
                categories=list(dict.fromkeys(categories)) or ['Cuisine familiale'],
                ingredients=ingredients, steps=steps, source='Contributeurs de Wikilivres',
                url='https://fr.wikibooks.org/w/index.php?oldid=' + revision_id,
                license='CC BY-SA 4.0')


def metro_recipe(recipe):
    def grouped(rows, key):
        previous = None
        result = []
        for row in rows:
            if row.get('section') and row['section'] != previous:
                result.append(row['section'] + ' :')
            previous = row.get('section')
            result.append(row[key])
        return result
    return dict(id=recipe['recipe_id'].lower(), title=recipe['title'], categories=[recipe['category']['fr']],
                ingredients=grouped(recipe['ingredients'], 'raw'), steps=grouped(recipe['steps'], 'text'),
                minutes=recipe['duration']['minutes'], servings=recipe['servings'],
                difficulty=recipe['difficulty']['fr'], author=recipe['chef'],
                source='METRO France', url=recipe['url'], license='CC BY 4.0')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('wikibooks', 'metro', 'output'):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    rows = []
    with bz2.open(args.wikibooks) as src:
        for _, page in ET.iterparse(src):
            if page.tag.endswith('}page'):
                try:
                    row = wiki_recipe(page)
                    if row:
                        rows.append(row)
                except ValueError:
                    pass
                page.clear()
    rows.extend(metro_recipe(r) for r in json.loads(args.metro.read_text()))
    rows.sort(key=lambda r: r['id'])
    assert len({r['id'] for r in rows}) == len(rows)
    with args.output.open('w') as out:
        for start in range(0, len(rows), 80):
            if start:
                out.write('--> statement-breakpoint\n')
            batch = ',\n'.join(json.dumps(r, ensure_ascii=False) for r in rows[start:start+80])
            assert '$catalog$' not in batch and '--> statement-breakpoint' not in batch
            out.write('INSERT INTO food_recipe_catalog (id, recipe)\nSELECT r->>\'id\', r FROM jsonb_array_elements($catalog$[\n' +
                      batch + '\n]$catalog$::jsonb) AS r;\n')
    print(Counter(r['source'] for r in rows))


if __name__ == '__main__':
    main()
