const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vaultDirectory = path.join(__dirname, '..', 'vendor', 'portal-master-vault');
const library = require('skylander.js');
const legacy = require('skylander.js/resource/skylanders.json').filter(item => item.name);
const upstreamFigures = require('../vendor/skylanders-api/figures.json');
// Figures present in the portal ID data but missing from the upstream catalogue (the image is a stand-in until set).
const supplemental = require('../vendor/supplemental-figures.json');
// The upstream "Dark Spyro" (Swap Force) entry is really Dark Mega Ram Spyro, which the supplemental file now provides.
const removedUpstream = new Set([JSON.stringify(['Dark Spyro', 'Skylanders: Swap Force'])]);
const figures = [...upstreamFigures.filter(figure => !removedUpstream.has(JSON.stringify([figure.name, figure.game]))), ...supplemental];
const characters = require('../vendor/skylanders-api/skylanders.json');
const imageFor = require('./images');

const characterByName = new Map(characters.map(item => [item.name.toLowerCase(), item]));
const nameKey = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
// Chase/promo variants: flagged in the portal ID data, or recognisable by prefix.
const chaseNames = new Set();
for (const file of fs.readdirSync(vaultDirectory).filter(name => name.endsWith('.json'))) {
  for (const row of JSON.parse(fs.readFileSync(path.join(vaultDirectory, file), 'utf8').replace(/^\uFEFF/, ''))) {
    if (Array.isArray(row.types) && row.types.includes('Chase Variant')) chaseNames.add(nameKey(row.name.replace(/ - (Top|Bottom)$/, '')));
  }
}
const chasePattern = /^(metallic|iridescent|color shift|flocked|white flocked|bronze|snow-brite|employee edition)\b|frito|easter|power blue/i;
const isChase = name => chaseNames.has(nameKey(name)) || chasePattern.test(name);
const catalog = figures.map(figure => {
  const identity = JSON.stringify([figure.name, figure.game, figure.type]);
  const character = characterByName.get(figure.name.toLowerCase());
  return {
    id: `fig-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 16)}`,
    name: figure.name,
    image: figure.image.replace(
      'https://github.com/MatteoBernard/SkylandersApi/raw/master/',
      'https://raw.githubusercontent.com/MatteoBernard/SkylandersApi/4d6f74a7ad4082e4c7f946eec2fb1a63c29eb48b/'
    ),
    gender: character?.gender || '',
    species: character?.species || '',
    release: figure.game,
    role: character?.role || '',
    element: '',
    quote: character?.quote || '',
    category: figure.type,
    isVariant: figure.isVariant,
    chase: isChase(figure.name),
    elementName: character?.element || '',
    description: character?.description || '',
    abilities: character ? Object.values(character.abilities || {}).filter(value => typeof value === 'string') : []
  };
});

if (new Set(catalog.map(item => item.id)).size !== catalog.length) {
  throw new Error('The figure catalogue contains duplicate identities.');
}

function normalizeLegacy(item) {
  const result = {};
  for (const field of ['id', 'name', 'image', 'gender', 'species', 'release', 'role', 'element', 'quote']) {
    result[field] = typeof item[field] === 'string' ? item[field] : '';
  }
  result.image = imageFor(result.id) || result.image;
  return result;
}

function list(query = '') {
  if (typeof query !== 'string' || query.length > 100) throw new Error('Search must be at most 100 characters.');
  const search = query.trim().toLowerCase();
  return catalog.filter(item => item.name.toLowerCase().includes(search) || item.id.includes(search))
    .sort((a, b) => {
      const score = item => item.name.toLowerCase() === search ? 0 : item.name.toLowerCase().startsWith(search) ? 1 : 2;
      return score(a) - score(b);
    });
}

async function lookup(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 100) throw new Error('Enter a figure name or ID.');
  const query = value.trim();
  if (/^\d+$/.test(query)) {
    const match = legacy.find(item => Number(item.id) === Number(query));
    if (match) return normalizeLegacy(await library.getSkylanderById(Number(match.id)));
  }
  const byId = catalog.find(item => item.id === query.toLowerCase());
  if (byId) return byId;
  const matches = catalog.filter(item => item.name.toLowerCase() === query.toLowerCase());
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new Error(`Multiple figures match "${query}". Choose a game from autocomplete or use a figure ID.`);
  }
  throw new Error(`No figure found for "${query}".`);
}

async function random() {
  return catalog[crypto.randomInt(catalog.length)];
}

module.exports = { list, lookup, random };
