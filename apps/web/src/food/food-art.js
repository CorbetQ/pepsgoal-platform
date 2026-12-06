// Les noms libres peuvent contenir une marque, des accents et des pluriels.
function key(text, rules) {
  const name = text
    .toLowerCase()
    .replaceAll('œ', 'oe')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return rules.find(([pattern]) => pattern.test(name))?.[1];
}
const products = [
  [/\b(?:pomme de terre|pommes de terre|patate)s?\b/, 'potato'],
  [/\b(?:tomate)s?\b/, 'tomato'],
  [/\b(?:carotte)s?\b/, 'carrot'],
  [/\b(?:courgette)s?\b/, 'zucchini'],
  [/\b(?:pomme)s?\b/, 'apple'],
  [/\b(?:oeuf)s?\b/, 'egg'],
  [/\b(?:lait)s?\b/, 'milk'],
  [/\b(?:fromage|emmental|comte|parmesan)s?\b/, 'cheese'],
  [/\b(?:pain|baguette)s?\b/, 'bread'],
  [/\b(?:pates|spaghetti|tagliatelle|penne|coquillettes)s?\b/, 'noodles'],
  [/\b(?:riz)s?\b/, 'rice'],
  [/\b(?:poisson|saumon|thon|cabillaud|sardine|truite)s?\b/, 'fish'],
  [/\b(?:oignon)s?\b/, 'onion'],
  [/\b(?:banane)s?\b/, 'banana'],
  [/\b(?:citron)s?\b/, 'lemon'],
  [/\b(?:fraise)s?\b/, 'berry'],
  [/\b(?:brocoli)s?\b/, 'broccoli'],
  [/\b(?:ail)s?\b/, 'garlic'],
  [/\b(?:farine)s?\b/, 'flour'],
  [/\b(?:huile)s?\b/, 'oil'],
  [/\b(?:poulet)s?\b/, 'chicken'],
  [/\b(?:jus)s?\b/, 'juice'],
];
const recipes = [
  [/\b(?:soupe|potage|veloute|bouillon|minestrone|gaspacho)s?\b/, 'soup'],
  [/\b(?:salade|salades|crudites)s?\b/, 'salad'],
  [/\b(?:tarte|tartes|tartelette|quiche)s?\b/, 'tart'],
  [
    /\b(?:pates|spaghetti|tagliatelle|lasagne|linguine|penne|macaroni|ravioli)s?\b/,
    'pasta',
  ],
  [
    /\b(?:gateau|gateaux|brownie|cake|fondant|moelleux|buche|desserts|patisseries)s?\b/,
    'cake',
  ],
  [/\b(?:pain|baguette|brioche|pains)s?\b/, 'loaf'],
  [/\b(?:cocktail|boisson|limonade|smoothie|cocktails|boissons)s?\b/, 'juice'],
];

export function productArt(name) {
  return key(name, products) ?? 'basket';
}
export function recipeArt(name, categories = []) {
  return key(name, recipes) ?? key(categories.join(' '), recipes) ?? 'pot';
}
export function artImage(key, className) {
  const img = document.createElement('img');
  img.src = 'illustrations/' + key + '.webp';
  img.alt = '';
  img.loading = 'lazy';
  img.className = className;
  return img;
}
