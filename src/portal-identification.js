const fs = require('node:fs');
const path = require('node:path');
const catalog = require('./catalog');

const directory = path.join(__dirname, '..', 'vendor', 'portal-master-vault');
const games = ['spyros-adventure', 'giants', 'swap-force', 'trap-team', 'superchargers', 'imaginators'];
const magicItemNames = {
  'Ghost Pirate Swords': 'Ghost Swords',
  'Time Twister Hourglass': 'Time Twister',
  'Sparx the Dragonfly': 'Sparx Dragonfly'
};
// ID-data names that the catalogue spells differently; only used when there is no direct name match.
const catalogueAliases = {
  'Dark Ninja Stealth Elf': 'Dark Stealth Elf',
  'Red Dune Bug': 'Metallic Red Dune Bug',
  'Enchanted Star Strike': 'Enchanted LightCore Star Strike',
  'Snow-Brite Stormblade': 'Employee Edition Snow-Brite Stormblade',
  'Dec-Ember': 'Employee Edition Dec-Ember',
  'Bronze Imaginite Mystery Chest': 'Bronze Mystery Chest',
  'Silver Imaginite Mystery Chest': 'Silver Mystery Chest',
  'Gold Imaginite Mystery Chest': 'Gold Mystery Chest'
};
const rows = games.flatMap(game => {
  const file = path.join(directory, `${game}.json`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (!Array.isArray(data)) throw new Error(`Invalid portal identification data: ${file}`);
  for (const row of data) {
    if (!row || !Number.isInteger(row.toyId) || row.toyId < 0 || row.toyId > 65535 ||
        !Number.isInteger(row.variantId) || row.variantId < 0 || row.variantId > 65535 ||
        typeof row.name !== 'string' || !row.name || typeof row.game !== 'string' || !row.game) {
      throw new Error(`Invalid portal identification entry in ${file}`);
    }
  }
  return data;
});

function identify(toyType, variant) {
  const allFigures = catalog.list();
  const exact = rows.filter(row => row.toyId === toyType && row.variantId === variant);
  // Some physical figures set extra low variant bits; fall back to the same era (high byte), clearly marked approximate.
  let approximate = !exact.length;
  let matches = approximate ? rows.filter(row => row.toyId === toyType && (row.variantId >> 8) === (variant >> 8)) : exact;
  // Unlisted variants (e.g. Heartbreaker Buckshot) share the character's toy ID: offer every catalogue edition of that character.
  let characterOnly = false;
  if (!matches.length) {
    matches = rows.filter(row => row.toyId === toyType);
    characterOnly = matches.length > 0;
  }
  return matches.map(row => {
    let name = row.name;
    if (typeof row.character === 'string' && Array.isArray(row.types) &&
        row.types.includes('Series 2') && row.name === `${row.character} Series 2`) {
      name = row.character;
    }
    if (typeof row.character === 'string' && Array.isArray(row.types) &&
        row.types.includes('LightCore') && row.name === `LightCore ${row.character}`) {
      name = `${row.character} LightCore`;
    }
    const magicItemAlias = row.game === "Spyro's Adventure" && row.type === 'Magic Item' &&
      Object.hasOwn(magicItemNames, row.name);
    if (magicItemAlias) name = magicItemNames[row.name];
    const trapAlias = row.type === 'Trap';
    if (trapAlias) name = row.element && row.trapShape ? `${row.element} ${row.trapShape}` : row.name.replace(/ Trap$/, '');
    const key = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const matchName = target => allFigures.filter(item =>
      (characterOnly ? key(item.name).includes(key(target)) : key(item.name) === key(target)) &&
      (!magicItemAlias || item.category === 'items') &&
      (!trapAlias || item.category === 'crystals') &&
      item.release.replace(/^Skylanders:\s*/i, '').toLowerCase() === row.game.toLowerCase());
    let figures = matchName(name);
    if (!figures.length && Object.hasOwn(catalogueAliases, row.name)) figures = matchName(catalogueAliases[row.name]);
    // The catalogue lists SWAP Force legendaries as LightCore figures.
    if (!figures.length && typeof row.character === 'string' && Array.isArray(row.types) && row.types.includes('Legendary')) {
      figures = matchName(`Legendary LightCore ${row.character}`);
    }
    return { name: row.name, game: row.game, figures, ...((approximate || characterOnly) && { approximate: true }) };
  });
}

function identifySwap(parts) {
  // Real halves sometimes set extra low variant bits, so fall back to the same era (high byte) like single figures do.
  let approximate = false;
  const matches = parts.map(part => {
    const exact = rows.filter(row => row.toyId === part.toyType && row.variantId === part.variant && row.swapPart);
    if (exact.length) return exact;
    const near = rows.filter(row => row.toyId === part.toyType && (row.variantId >> 8) === (part.variant >> 8) && row.swapPart);
    if (near.length) approximate = true;
    return near;
  });
  const found = matches.flat();
  const base = row => row.name.replace(/ - (Top|Bottom)$/, '');
  const key = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const allFigures = catalog.list();
  const suggestions = [];
  for (const top of found.filter(row => row.swapPart === 'top')) {
    for (const bottom of found.filter(row => row.swapPart === 'bottom')) {
      if (top.game !== bottom.game || base(top) !== base(bottom) || suggestions.some(item => item.name === base(top))) continue;
      const inGame = item => item.release.replace(/^Skylanders:\s*/i, '').toLowerCase() === top.game.toLowerCase();
      let figures = allFigures.filter(item => key(item.name) === key(base(top)) && inGame(item));
      // The catalogue lists SWAP Force legendaries as LightCore figures.
      if (!figures.length && /^Legendary /.test(base(top))) {
        const alias = key(base(top).replace(/^Legendary /, 'Legendary LightCore '));
        figures = allFigures.filter(item => key(item.name) === alias && inGame(item));
      }
      suggestions.push({ name: base(top), game: top.game, figures, ...(approximate && { approximate: true }) });
    }
  }
  let warning = null;
  if (!suggestions.length) {
    warning = matches.every(list => list.length)
      ? `These halves do not belong to the same figure (${found.map(row => row.name).join(' + ')}). Reassemble the original top and bottom and scan again.`
      : 'These tags were not recognised as the two halves of a SWAP Force figure.';
  }
  return { suggestions, warning };
}

module.exports = { identify, identifySwap };
