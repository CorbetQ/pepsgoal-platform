// Format d'échange PepsFood : champs CSV entre guillemets, millièmes et centimes entiers.
export function readLotsCSV(text) {
  const rows = [];
  let row = [],
    value = '',
    quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === ',') {
      row.push(value);
      value = '';
    } else if (!quoted && c === '\n') {
      row.push(value.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      value = '';
    } else value += c;
  }
  if (quoted) throw Error('Guillemets CSV incomplets.');
  if (value || row.length) {
    row.push(value.replace(/\r$/, ''));
    rows.push(row);
  }
  const header = rows.shift(),
    keys = [
      'name',
      'gtin',
      'location',
      'unit',
      'quantity',
      'remaining',
      'expiry',
      'date',
      'price',
    ];
  if (header?.join(',') !== keys.join(','))
    throw Error('Utilisez les neuf colonnes de l’export des lots PepsFood.');
  if (!rows.length || rows.length > 500)
    throw Error('Le fichier doit contenir 1 à 500 lots.');
  const integer = (s, optional = false) => {
    if (optional && s === '') return null;
    if (!/^\d+$/.test(s) || !Number.isSafeInteger(Number(s)))
      throw Error('Valeur entière attendue dans le CSV.');
    return Number(s);
  };
  return rows.map((fields) => {
    if (fields.length !== keys.length)
      throw Error('Nombre de colonnes invalide.');
    const [
      name,
      gtin,
      location,
      unit,
      quantity,
      remaining,
      expiry,
      date,
      price,
    ] = fields.map((v) => v.replace(/^'(?=[=+@\-\t\r])/, ''));
    return {
      name,
      gtin: gtin || null,
      location,
      unit,
      quantity: integer(quantity),
      remaining: integer(remaining),
      expiry,
      date: date || null,
      price: integer(price, true),
    };
  });
}
