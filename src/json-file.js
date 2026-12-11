const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

async function writeJsonAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });
    await fs.rename(temporary, file);
  } finally {
    try { await fs.unlink(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

module.exports = { writeJsonAtomic };
