// Les recettes sources contiennent aussi des intertitres et des mesures libres.
export function catalogIngredients(lines) {
  let section = '';
  return lines.flatMap((source, index) => {
    const raw = source.trim();
    if (/[:：]$/.test(raw)) {
      section = raw;
      return [];
    }
    if (
      !raw ||
      /^pour\s+\d+\s+(personnes?|portions?|convives?)\s*[.!]?$/iu.test(raw) ||
      /^\(.*\)$/u.test(raw)
    )
      return [];
    const match =
      /^(\d+(?:[.,]\d+)?)\s*(kilogrammes?|kg|grammes?|gr|g|millilitres?|ml|centilitres?|cl|litres?|l|pièces?)\b\s*(?:d[e’']\s+|d['’])?(.+)$/iu.exec(
        raw,
      );
    let name = raw,
      unit = 'pièce',
      quantity = 1000;
    if (match) {
      const u = match[2].toLowerCase();
      const factor = /^(k|l)/.test(u) ? 1000 : /^(cl|cent)/.test(u) ? 10 : 1;
      const scaled = Math.round(
        Number(match[1].replace(',', '.')) * 1000 * factor,
      );
      if (scaled > 0 && scaled <= 1e9 && match[3].trim()) {
        quantity = scaled;
        unit = /^(k|g)/.test(u) ? 'g' : u.startsWith('pièce') ? 'pièce' : 'ml';
        name = match[3].trim();
      }
    }
    if (!match) {
      const count =
        /^(\d+)\s+((?:[œo]e?ufs?|tomates?|courgettes?|carottes?|pommes?|oignons?|bananes?|citrons?|poires?)(?:\s.*)?)$/iu.exec(
          raw,
        );
      if (count && Number(count[1]) > 0 && Number(count[1]) <= 1000000) {
        name = count[2];
        quantity = Number(count[1]) * 1000;
      }
    }
    if (name.length > 140) name = name.slice(0, 139).trimEnd() + '…';
    return [
      { index, raw, section, item: { name, quantity, unit, list: 'Courses' } },
    ];
  });
}
