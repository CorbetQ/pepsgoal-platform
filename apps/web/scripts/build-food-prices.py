"""Generate the offline ODbL price extract from an Open Prices Parquet dump.
Usage: python build-food-prices.py prices.parquet YYYY-MM-DD (requires duckdb).
"""
import datetime
import json
from pathlib import Path
import sys
import duckdb

names = {
    'Courgette': 'zucchini', 'Tomate': 'tomatoes cherry-tomatoes',
    'Carotte': 'carrots', 'Poivron': 'red-bell-peppers green-sweet-peppers mixed-bell-peppers',
    'Aubergine': 'aubergines', 'Oignon': 'onions yellow-onions red-onions',
    'Brocoli': 'broccoli', 'Poireau': 'leeks', 'Épinard': 'spinachs',
    'Concombre': 'cucumbers', 'Radis': 'radishes', 'Fenouil': 'fennel-bulbs',
    'Pomme': 'apples gala-apples golden-delicious-apples granny-smith-apples',
    'Poire': 'pears conference-pears', 'Banane': 'bananas', 'Orange': 'oranges',
    'Fraise': 'strawberries', 'Kiwi': 'kiwis', 'Pêche': 'peaches', 'Abricot': 'apricots',
    'Raisin': 'grapes', 'Ananas': 'pineapples', 'Mangue': 'mangoes',
}
end = datetime.date.fromisoformat(sys.argv[2])
start = end - datetime.timedelta(days=180)
db = duckdb.connect()
db.execute("create table tags(tag varchar, name varchar)")
db.executemany("insert into tags values (?,?)", [
    ('en:' + tag, name) for name, tags in names.items() for tag in tags.split()
])
records = db.execute("""
    select trim(location_osm_address_city), trim(location_osm_address_postcode),
           upper(location_osm_address_country_code), currency, name,
           count(*), round(sum(price)*100)::bigint, max(date)
    from read_parquet(?) join tags on category_tag=tag
    where date between ? and ? and price_per='KILOGRAM' and price > 0
      and duplicate_of is null and not coalesce(price_is_discounted,false)
      and location_osm_address_city is not null and length(location_osm_address_country_code)=2
      and regexp_full_match(currency,'[A-Z]{3}')
    group by all order by 1,2,3,4,5
""", [sys.argv[1], start, end]).fetchall()
data = [[city, postcode or '', country, currency, name, count, cents, str(latest)]
        for city, postcode, country, currency, name, count, cents, latest in records if city]
out = Path(__file__).resolve().parents[1] / 'src/food/market-prices.js'
out.write_text('// © Open Prices / Open Food Facts contributors, ODbL 1.0.\n'
               '// https://huggingface.co/datasets/openfoodfacts/open-prices\n'
               + 'export const marketRows = [\n'
               + ',\n'.join(json.dumps(row, ensure_ascii=False) for row in data) + '\n];\n')
