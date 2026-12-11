const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createTagMappings } = require('../src/tag-mappings');

test('persists concurrent per-user matches and rejects invalid or corrupt data', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'skylanders-tags-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'tag-mappings.json');
  const mappings = createTagMappings(file);
  const mapping = { figureId: 'fig-0123456789abcdef', toyType: 105, variant: 4096 };
  await Promise.all([
    mappings.set('12345', '01020304', mapping),
    mappings.set('67890', '01020304', { ...mapping, toyType: 2 })
  ]);
  assert.deepEqual(await createTagMappings(file).get('12345', '01020304'), mapping);
  assert.equal((await mappings.get('67890', '01020304')).toyType, 2);
  assert.equal(await mappings.get('12345', 'aabbccdd'), null);
  assert.throws(() => mappings.set('12345', 'bad', mapping), /tag ID/);
  assert.throws(() => mappings.set('12345', '01020304', { ...mapping, variant: -1 }), /Invalid tag mapping/);
  await fs.writeFile(file, '{broken');
  await assert.rejects(mappings.get('12345', '01020304'), /invalid JSON/);
});
