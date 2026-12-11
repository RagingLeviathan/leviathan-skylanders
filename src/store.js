const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { writeJsonAtomic } = require('./json-file');

const fields = ['id', 'name', 'image', 'gender', 'species', 'release', 'role', 'element', 'quote'];
const maxQuantity = 1000000;
const idKey = id => id.replace(/^0+(?=\d)/, '');

// Discord IDs are 5–22 digits. Usernames are 3–32 letters/digits/_/-, case-insensitive,
// and must contain a non-digit so they can never collide with a Discord ID.
function userId(value) {
  if (typeof value === 'string' && /^\d{5,22}$/.test(value)) return value;
  if (typeof value === 'string' && /^[A-Za-z0-9_-]{3,32}$/.test(value) && /\D/.test(value)) return value.toLowerCase();
  throw new Error('Enter a Discord user ID (5–22 digits) or a username (3–32 letters, digits, _ or -).');
}

function validateItems(items) {
  if (!Array.isArray(items) || items.length > 10000) throw new Error('Items must be an array of at most 10,000 entries.');
  const ids = new Set();
  return items.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !entry.skylander || typeof entry.skylander !== 'object' || Array.isArray(entry.skylander)) {
      throw new Error('Each entry must contain Skylander details and a quantity.');
    }
    if (!Number.isSafeInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > maxQuantity) throw new Error(`Quantity must be between 1 and ${maxQuantity}.`);
    const skylander = {};
    for (const field of fields) {
      const value = entry.skylander[field];
      if (typeof value !== 'string' || value.length > 2000) throw new Error(`Invalid Skylander ${field}.`);
      skylander[field] = value;
    }
    if (!/^(?:\d{1,20}|fig-[0-9a-f]{16})$/.test(skylander.id) || !skylander.name.trim()) throw new Error('Each entry needs a valid figure ID and name.');
    for (const field of ['category', 'elementName', 'description']) {
      if (entry.skylander[field] !== undefined) {
        if (typeof entry.skylander[field] !== 'string' || entry.skylander[field].length > 2000) throw new Error(`Invalid Skylander ${field}.`);
        skylander[field] = entry.skylander[field];
      }
    }
    if (entry.skylander.isVariant !== undefined) {
      if (typeof entry.skylander.isVariant !== 'boolean') throw new Error('Invalid variant flag.');
      skylander.isVariant = entry.skylander.isVariant;
    }
    if (entry.skylander.abilities !== undefined) {
      if (!Array.isArray(entry.skylander.abilities) || entry.skylander.abilities.length > 30 ||
          entry.skylander.abilities.some(value => typeof value !== 'string' || value.length > 2000)) throw new Error('Invalid abilities.');
      skylander.abilities = [...entry.skylander.abilities];
    }
    if (ids.has(idKey(skylander.id))) throw new Error(`Duplicate Skylander ID ${skylander.id}.`);
    ids.add(idKey(skylander.id));
    for (const field of ['image', 'element']) {
      if (skylander[field]) {
        let url;
        try { url = new URL(skylander[field]); } catch { throw new Error(`Invalid ${field} URL.`); }
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error(`${field} must be an HTTPS URL.`);
      }
    }
    return { skylander, quantity: entry.quantity };
  });
}

function validateExport(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1) throw new Error('Unsupported collection format or version.');
  return validateItems(value.items);
}

function revision(items) {
  return crypto.createHash('sha256').update(JSON.stringify(items)).digest('hex');
}

function createStore(file) {
  let queue = Promise.resolve();
  const run = operation => {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  };
  async function read() {
    let data;
    try { data = await fs.readFile(file, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') return { version: 1, collections: {} };
      throw error;
    }
    let parsed;
    try { parsed = JSON.parse(data); } catch { throw new Error('Collection file contains invalid JSON; restore a backup.'); }
    if (!parsed || parsed.version !== 1 || !parsed.collections || typeof parsed.collections !== 'object' || Array.isArray(parsed.collections)) {
      throw new Error('Collection file has an unsupported format; restore a backup.');
    }
    const collections = Object.create(null);
    for (const [id, items] of Object.entries(parsed.collections)) collections[userId(id)] = validateItems(items);
    return { version: 1, collections };
  }
  const get = id => run(async () => {
    const data = await read();
    return data.collections[userId(id)] || [];
  });
  const change = (id, operation) => run(async () => {
    userId(id);
    const data = await read();
    const items = data.collections[id] || [];
    const updated = validateItems(await operation(items));
    data.collections[id] = updated;
    await writeJsonAtomic(file, data);
    return updated;
  });
  return {
    get,
    add(id, skylander, quantity) {
      return change(id, items => {
        const [entry] = validateItems([{ skylander, quantity }]);
        const old = items.find(item => idKey(item.skylander.id) === idKey(entry.skylander.id));
        if (old) {
          old.quantity += quantity;
          items.splice(items.indexOf(old), 1);
          items.push(old);
        } else items.push(entry);
        return items;
      });
    },
    set(id, skylanderId, quantity) {
      return change(id, items => {
        const entry = items.find(item => idKey(item.skylander.id) === idKey(skylanderId));
        if (!entry) throw new Error('Skylander is not in this collection.');
        if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > maxQuantity) throw new Error(`Quantity must be between 0 and ${maxQuantity}.`);
        if (quantity === 0) return items.filter(item => item !== entry);
        if (quantity > entry.quantity) {
          items.splice(items.indexOf(entry), 1);
          items.push(entry);
        }
        entry.quantity = quantity;
        return items;
      });
    },
    setImage(id, skylanderId, image) {
      return change(id, items => {
        const entry = items.find(item => idKey(item.skylander.id) === idKey(skylanderId));
        if (!entry) throw new Error('Skylander is not in this collection.');
        entry.skylander.image = image;
        return items;
      });
    },
    async preview(id, value, mode) {
      if (!['merge', 'replace'].includes(mode)) throw new Error('Import mode must be merge or replace.');
      const incoming = validateExport(value);
      const current = await get(id);
      const combined = combine(current, incoming, mode);
      return { revision: revision(current), incomingCount: incoming.length, resultingCount: combined.length, totalQuantity: combined.reduce((sum, item) => sum + item.quantity, 0) };
    },
    import(id, value, mode, expectedRevision) {
      const incoming = validateExport(value);
      if (!['merge', 'replace'].includes(mode)) throw new Error('Import mode must be merge or replace.');
      return change(id, async current => {
        if (typeof expectedRevision !== 'string' || revision(current) !== expectedRevision) throw new Error('Collection changed since preview. Preview the import again.');
        const updated = combine(current, incoming, mode);
        if (mode === 'replace') {
          await fs.mkdir(path.dirname(file), { recursive: true });
          const backup = path.join(path.dirname(file), `collection-backup-${id}-${Date.now()}-${crypto.randomUUID()}.json`);
          await fs.writeFile(backup, `${JSON.stringify({ version: 1, items: current }, null, 2)}\n`, { flag: 'wx' });
        }
        return updated;
      });
    }
  };
}

function combine(current, incoming, mode) {
  if (mode === 'replace') return incoming;
  const result = current.map(item => ({ skylander: item.skylander, quantity: item.quantity }));
  for (const entry of incoming) {
    const old = result.find(item => idKey(item.skylander.id) === idKey(entry.skylander.id));
    if (old) {
      old.quantity += entry.quantity;
      result.splice(result.indexOf(old), 1);
      result.push(old);
    } else result.push(entry);
  }
  return validateItems(result);
}

module.exports = { createStore, validateExport, userId, idKey };
