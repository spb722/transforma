"""Food database: foods/*.json (what we know) + USDA FoodData Central (nutrients) -> transforma-foods.xlsx

  python3 -I foods.py find coconut raw      search USDA foods (every word must match)
  python3 -I foods.py show 170169           nutrients per 100 g and portions of one USDA food
  python3 -I foods.py check foods/x.json    calculate and check one file
  python3 -I foods.py build                 write the spreadsheet

USDA files (public domain, CC0): unpack SR Legacy 2018-04 and Survey (FNDDS) 2024-10-31 CSV downloads from
https://fdc.nal.usda.gov/download-datasets into ~/.transforma-agents/usda/sr and /survey, or set USDA_DIR.
"""
import csv, glob, json, os, pickle, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
USDA = Path(os.environ.get('USDA_DIR', Path.home() / '.transforma-agents/usda'))
# column, unit, USDA nutrient numbers in order of preference
NUTRIENTS = [('calories', 'kcal', ['208', '957', '958']), ('protein', 'g', ['203']), ('carbs', 'g', ['205']),
    ('sugar', 'g', ['269']), ('fibre', 'g', ['291']), ('fat', 'g', ['204']), ('saturated_fat', 'g', ['606']),
    ('cholesterol', 'mg', ['601']), ('sodium', 'mg', ['307']), ('potassium', 'mg', ['306']), ('calcium', 'mg', ['301']),
    ('iron', 'mg', ['303']), ('magnesium', 'mg', ['304']), ('zinc', 'mg', ['309']), ('phosphorus', 'mg', ['305']),
    ('vitamin_a', 'µg', ['320']), ('vitamin_c', 'mg', ['401']), ('vitamin_d', 'µg', ['328']), ('vitamin_e', 'mg', ['323']),
    ('vitamin_k', 'µg', ['430']), ('vitamin_b1', 'mg', ['404']), ('vitamin_b2', 'mg', ['405']), ('vitamin_b3', 'mg', ['406']),
    ('vitamin_b6', 'mg', ['415']), ('vitamin_b9', 'µg', ['435', '417']), ('vitamin_b12', 'µg', ['418'])]
KEYS = [n[0] for n in NUTRIENTS]
# Spices, fruit, vegetables, nuts, pulses, grains: USDA often leaves out what plants do not have.
PLANTS, NOT_IN_PLANTS = {'2', '9', '11', '12', '16', '20'}, ('cholesterol', 'vitamin_b12')


def usda():
    cache = USDA / 'foods.pickle'
    if cache.exists(): return pickle.loads(cache.read_bytes())
    foods, rows = {}, lambda d, f: csv.DictReader(open(USDA / d / f'{f}.csv', encoding='utf-8'))
    for d, label in (('sr', 'USDA SR Legacy'), ('survey', 'USDA FNDDS')):
        number = {r['id']: r['nutrient_nbr'].removesuffix('.0') for r in rows(d, 'nutrient')}
        units = {r['id']: r['name'] for r in rows(d, 'measure_unit')}
        found = {}
        for r in rows(d, 'food_nutrient'):
            # The survey file gives nutrient numbers where the other one gives IDs.
            nbr = r['nutrient_id'] if d == 'survey' else number.get(r['nutrient_id'])
            if r['amount']: found.setdefault(r['fdc_id'], {})[nbr] = float(r['amount'])
        portions = {}
        for r in rows(d, 'food_portion'):
            unit = '' if r['measure_unit_id'] == '9999' else units.get(r['measure_unit_id'], '')
            text = r['portion_description'] or ' '.join(x for x in (r['amount'], unit, r['modifier']) if x)
            if r['gram_weight'] and 'not specified' not in text: portions.setdefault(r['fdc_id'], []).append((text, float(r['gram_weight'])))
        for r in rows(d, 'food'):
            have = found.get(r['fdc_id'], {})
            foods[r['fdc_id']] = {'name': r['description'], 'from': label, 'portions': portions.get(r['fdc_id'], []),
                'per100': {k: next((have[n] for n in ns if n in have), None) for k, _, ns in NUTRIENTS}}
            if d == 'sr' and r['food_category_id'] in PLANTS:
                for k in NOT_IN_PLANTS: foods[r['fdc_id']]['per100'][k] = foods[r['fdc_id']]['per100'][k] or 0.0
    cache.write_bytes(pickle.dumps(foods))
    return foods


def calculate(food, db):
    """Per 100 g, and the nutrients that are a little off because a small ingredient has no value."""
    if food.get('fdc'): return dict(db[str(food['fdc'])]['per100']), []
    parts = [(i['grams'], db[str(i['fdc'])]['per100']) for i in food['ingredients'] if i['fdc'] != 'water']
    solid, out, gaps = sum(g for g, _ in parts), {}, []
    for k in KEYS:
        missing = sum(g for g, v in parts if v[k] is None)
        if missing: gaps.append(k)
        out[k] = None if missing > .05 * solid else sum(g * v[k] for g, v in parts if v[k] is not None) / food['cooked_weight_g']
    return out, [k for k in gaps if out[k] is not None]


GROUPS = 'breakfast rice bread curry vegetable meat fish egg dairy pulse fruit nut snack sweet drink fat condiment grain'.split()
ALLERGENS = 'gluten milk egg fish shellfish peanut tree-nut soy sesame mustard coconut'.split()
def problems(food, db):
    bad, need = [], lambda ok, text: ok or bad.append(text)
    for k in ('id', 'name', 'malayalam', 'other_names', 'region', 'group', 'diet', 'allergens', 'portions', 'web', 'confidence', 'notes'): need(k in food, f'missing {k}')
    if bad: return bad, None, []
    need(re.fullmatch(r'[a-z0-9-]+', food['id']), 'id: small letters, digits, -')
    need(food['region'] in ('kerala', 'india', 'general'), 'region'); need(food['group'] in GROUPS, 'group'); need(food['diet'] in ('veg', 'egg', 'non-veg'), 'diet')
    need(set(food['allergens']) <= set(ALLERGENS), 'allergens'); need(food['confidence'] in ('high', 'medium', 'low'), 'confidence')
    need(bool(food.get('fdc')) != bool(food.get('ingredients')), 'needs either fdc or ingredients')
    ids = [food['fdc']] if food.get('fdc') else [i['fdc'] for i in food.get('ingredients', [])]
    for i in ids: need(i == 'water' or str(i) in db, f'no USDA food {i}')
    if food.get('ingredients'):
        need(food.get('cooked_weight_g', 0) > 0, 'cooked_weight_g'); need(food.get('cooked_weight_basis'), 'cooked_weight_basis'); need(food.get('recipe_sources'), 'recipe_sources')
        need(food.get('cooked_weight_g', 0) <= sum(i['grams'] for i in food['ingredients']) * 1.001, 'heavier cooked than all ingredients: water is missing')
    need(food['portions'], 'no portions')
    for p in food['portions']:
        need(p.get('name') and p.get('grams', 0) > 0 and p.get('basis') in ('usda', 'web', 'estimate'), f'portion {p}')
        need(p.get('basis') != 'web' or str(p.get('source', '')).startswith('https://'), f'portion {p.get("name")}: web needs a source')
    for w in food['web']: need(str(w.get('url', '')).startswith('http') and w.get('kcal_per_100g', 0) > 0, f'web check {w}')
    if bad: return bad, None, []
    per, gaps = calculate(food, db)
    need(per['calories'] is not None, 'no calories')
    need(all(v is None or v >= 0 for v in per.values()), 'less than nothing of a nutrient')
    if None not in (per['protein'], per['carbs'], per['fat'], per['calories']):
        macro = 4 * per['protein'] + 4 * per['carbs'] + 9 * per['fat']
        if abs(macro - per['calories']) > max(12, .15 * per['calories']): bad.append(f"note: {per['calories']:.0f} kcal, but its protein, carbs and fat give {macro:.0f}")
        if per['protein'] + per['carbs'] + per['fat'] > 100.5: bad.append('more than 100 g of nutrients in 100 g: cooked weight is too low')
    checks = sorted(w['kcal_per_100g'] for w in food['web'])
    if checks and not checks[0] * .75 <= per['calories'] <= checks[-1] * 1.25: bad.append(f"note: {per['calories']:.0f} kcal, web says {checks}")
    return bad, per, gaps


def load(files): return [(f, food) for f in files for food in json.loads(Path(f).read_text())]


def check(files, db):
    seen, stop = set(), 0
    for f, food in load(files):
        bad, per, gaps = problems(food, db)
        if food.get('id') in seen: bad.append('id is there twice')
        seen.add(food.get('id')); stop += any(not b.startswith('note:') for b in bad)
        line = ' '.join(f"{k}={'?' if per[k] is None else round(per[k], 1)}" for k in ('calories', 'protein', 'carbs', 'fat', 'fibre', 'sodium')) if per else ''
        print(f"{food.get('id')}: {line}" + ''.join(f'\n    {b}' for b in bad))
    print(f'{len(seen)} foods, {stop} with faults'); return stop


def build(db):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter as L
    files = sorted(glob.glob(str(HERE / 'foods/*.json')))
    if check(files, db): sys.exit('repair the faults first')
    foods = sorted((x for _, x in load(files)), key=lambda x: (['kerala', 'india', 'general'].index(x['region']), x['group'], x['name']))
    book = Workbook(); book.remove(book.active)
    def sheet(title, head, widths):
        s = book.create_sheet(title); s.append(head); s.freeze_panes = 'C2'
        for i, w in enumerate(widths + [11] * (len(head) - len(widths)), 1): s.column_dimensions[L(i)].width = w
        for c in s[1]: c.font, c.fill, c.alignment = Font(name='Arial', bold=True, color='FFFFFF'), PatternFill('solid', start_color='0B6B43'), Alignment(wrap_text=True, vertical='center')
        return s
    about = sheet('Read me', ['About this file', ''], [28, 110])
    names = [f'{k} ({u})' for k, u, _ in NUTRIENTS]
    F = sheet('Foods', ['id', 'name', 'malayalam', 'other names', 'region', 'group', 'diet', 'allergens', 'method', 'confidence', *names, 'not exact', 'checked by', 'notes'], [20, 30, 20, 30, 9, 11, 9, 20, 11, 11])
    P = sheet('Portions', ['food id', 'food', 'portion', 'grams', 'basis', *names, 'source'], [20, 30, 34, 9, 10])
    R = sheet('Recipes', ['food id', 'food', 'ingredient', 'grams', 'USDA id', 'USDA food', 'note', 'cooked weight (g)', 'basis of cooked weight'], [20, 30, 28, 9, 10, 55, 30, 12, 50])
    S = sheet('Sources', ['food id', 'food', 'used for', 'source', 'link', 'web calories (kcal per 100 g)', 'our calories (kcal per 100 g)', 'difference'], [20, 30, 24, 45, 70, 14, 14, 11])
    first, last = 11, 10 + len(KEYS)
    for n, x in enumerate(foods, 2):
        per, gaps = calculate(x, db)
        F.append([x['id'], x['name'], x['malayalam'], ', '.join(x['other_names']), x['region'], x['group'], x['diet'], ', '.join(x['allergens']), 'calculated' if x.get('ingredients') else 'measured' if db[str(x['fdc'])]['from'] == 'USDA SR Legacy' else 'USDA recipe',
            x['confidence'], *['unknown' if per[k] is None else round(per[k], 3 if per[k] < 1 else 1) for k in KEYS], ', '.join(gaps), '', x['notes']])
        have = {p['name'].lower() for p in x['portions']}
        for p in [{'name': '1 g', 'grams': 1, 'basis': 'exact'}, {'name': '100 g', 'grams': 100, 'basis': 'exact'}] + x['portions']:
            if p['basis'] != 'exact' and p['name'].lower() in ('1 g', '100 g'): continue
            r = P.max_row + 1
            P.append([x['id'], x['name'], p['name'], p['grams'], p['basis'], *[f"=IF(ISNUMBER(Foods!{L(c)}{n}),Foods!{L(c)}{n}*$D{r}/100,\"unknown\")" for c in range(first, last + 1)], p.get('source', '')])
        link = lambda i: f'https://fdc.nal.usda.gov/food-details/{i}/nutrients'
        for i in x.get('ingredients', []):
            u = None if i['fdc'] == 'water' else db[str(i['fdc'])]
            R.append([x['id'], x['name'], i['name'], i['grams'], i['fdc'], u['name'] if u else 'Water', i.get('note', ''), x['cooked_weight_g'], x['cooked_weight_basis']])
        if x.get('fdc'): S.append([x['id'], x['name'], 'all nutrients', f"{db[str(x['fdc'])]['from']}: {db[str(x['fdc'])]['name']}", link(x['fdc'])])
        for u in x.get('recipe_sources', []): S.append([x['id'], x['name'], 'amounts in the recipe', '', u])
        for w in x['web']:
            r = S.max_row + 1; S.append([x['id'], x['name'], 'check of calories only', w.get('site', ''), w['url'], w['kcal_per_100g'], f'=Foods!K{n}', f'=G{r}/F{r}-1'])
    for text in (('Foods', f'{len(foods)} foods. All values are for 100 g of the food as eaten.'),
        ('Portions', 'The same values for one piece, cup, plate, 1 g and so on. Change the grams and the values follow.'),
        ('Recipes', 'What we used to calculate a dish, and its weight after cooking.'), ('Sources', 'Where each food comes from. Web pages were only used to check our calories.'),
        ('method', 'measured = from a laboratory table (USDA). USDA recipe = calculated by USDA. calculated = by us, from the recipe and USDA values of its ingredients.'),
        ('unknown', 'There is no value. It does not mean 0.'), ('not exact', 'A small ingredient (under 5 % of the weight) has no value for these, so the true amount is a little different, mostly higher.'),
        ('Good to know', 'Homes cook differently, so a calculated dish is an estimate. Vitamins C, B1 and B9 may be too high, because cooking destroys a part of them. Sodium depends on the salt used.'),
        ('Not medical advice', 'Allergens are those of the usual recipe. Other recipes can contain more.'),
        ('Licence of the nutrient data', 'U.S. Department of Agriculture, FoodData Central (SR Legacy 2018-04, FNDDS 2024-10-31), public domain, CC0 1.0.')): about.append(text)
    for s in book:
        if s.title != 'Read me': s.auto_filter.ref = s.dimensions
        for row in s.iter_rows(min_row=2):
            for c in row:
                c.font = Font(name='Arial', size=10)
                if s.title == 'Read me' : c.alignment = Alignment(wrap_text=True, vertical='top')
                elif c.data_type == 'f': c.number_format = '0%' if c.column_letter == 'H' and s.title == 'Sources' else '0.00' if s.title == 'Portions' else '0.0'
    book.save(HERE / 'transforma-foods.xlsx'); print('transforma-foods.xlsx written')


def app_list(db):
    """The short list the diet maker uses: five values for 100 g and one usual serving."""
    out = {}
    for _, x in load(sorted((HERE / 'foods').glob('*.json'))):
        value, _ = calculate(x, db)
        sizes = ('medium', 'katori', 'glass', '1 cup', 'piece')
        usual = next((p for size in sizes for p in x['portions'] if size in p['name'].lower()), x['portions'][0])
        out[x['id']] = {'name': x['name'], 'malayalam': x['malayalam'], 'words': ' '.join(x['other_names']), 'diet': x['diet'], 'allergens': x['allergens'], 'group': x['group'],
                        'per100': {k: round(value[v] or 0, 1) for k, v in (('calories', 'calories'), ('protein', 'protein'), ('carbs', 'carbs'), ('fat', 'fat'), ('fibre', 'fibre'))},
                        'serving': {'name': usual['name'], 'grams': usual['grams']}}
    return out


if __name__ == '__main__':
    db, (what, *rest) = usda(), sys.argv[1:] or ['help']
    if what == 'find':
        for i, f in db.items():
            if all(w.lower() in f['name'].lower() for w in rest): print(i, '|', f['name'], '|', f['from'], '|', f['per100']['calories'], 'kcal')
    elif what == 'show':
        for i in rest: print(i, db[i]['name'], '|', db[i]['from'], '\n ', {k: v for k, v in db[i]['per100'].items()}, '\n ', db[i]['portions'])
    elif what == 'check': sys.exit(1 if check(rest, db) else 0)
    elif what == 'build': build(db)
    elif what == 'app': (HERE.parent / 'api/coaching/foods.json').write_text(json.dumps(app_list(db), ensure_ascii=False, separators=(',', ':')) + '\n')
    else: print(__doc__)
