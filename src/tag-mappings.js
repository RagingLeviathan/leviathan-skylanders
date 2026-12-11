const fs = require('node:fs/promises');
const { userId } = require('./store');
const { writeJsonAtomic } = require('./json-file');

function tagId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}$/.test(value)) throw new Error('Invalid portal tag ID.');
  return value;
}

function validateMapping(mapping) {
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping) ||
      typeof mapping.figureId !== 'string' || !/^fig-[0-9a-f]{16}$/.test(mapping.figureId) ||
      !Number.isInteger(mapping.toyType) || mapping.toyType < 0 || mapping.toyType > 65535 ||
      !Number.isInteger(mapping.variant) || mapping.variant < 0 || mapping.variant > 65535) {
    throw new Error('Invalid tag mapping.');
  }
  return { figureId: mapping.figureId, toyType: mapping.toyType, variant: mapping.variant };
}

function createTagMappings(file) {
  let queue = Promise.resolve();
  const run = operation => {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  };
  async function read() {
    let text;
    try { text = await fs.readFile(file, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') return { version: 1, users: Object.create(null) };
      throw error;
    }
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('Tag mappings file contains invalid JSON; restore a backup.'); }
    if (!data || data.version !== 1 || !data.users || typeof data.users !== 'object' || Array.isArray(data.users)) {
      throw new Error('Tag mappings file has an unsupported format; restore a backup.');
    }
    for (const [user, tags] of Object.entries(data.users)) {
      userId(user);
      if (!tags || typeof tags !== 'object' || Array.isArray(tags)) throw new Error('Invalid tag mappings.');
      for (const [tag, mapping] of Object.entries(tags)) {
        tagId(tag);
        validateMapping(mapping);
      }
    }
    return data;
  }
  return {
    get(user, tag) {
      userId(user); tagId(tag);
      return run(async () => {
        const data = await read();
        return data.users[user]?.[tag] || null;
      });
    },
    set(user, tag, mapping) {
      userId(user); tagId(tag);
      const validated = validateMapping(mapping);
      return run(async () => {
        const data = await read();
        if (!Object.hasOwn(data.users, user)) data.users[user] = Object.create(null);
        data.users[user][tag] = validated;
        await writeJsonAtomic(file, data);
        return validated;
      });
    }
  };
}

module.exports = { createTagMappings };
