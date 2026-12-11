const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../src/store');
const catalog = require('../src/catalog');
const { interactionHandler } = require('../src/discord');
const { MessageFlags } = require('discord.js');

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'skylanders-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, file: path.join(dir, 'collections.json'), store: createStore(path.join(dir, 'collections.json')) };
}
const user = '123456789012345678';
const other = '987654321098765432';

test('usernames are normalised, validated and kept separate from Discord IDs', async t => {
  const { store, file } = await setup(t);
  const spyro = await catalog.lookup('001');
  await store.add('Nicki_B', spyro, 2);
  assert.equal((await store.get('nicki_b'))[0].quantity, 2);
  assert.equal((await createStore(file).get('NICKI_B'))[0].quantity, 2);
  assert.deepEqual(await store.get(user), []);
  for (const bad of ['ab', '12345678901234567890123456789012', 'has space', '../x', 'a'.repeat(33), '']) {
    await assert.rejects(store.get(bad));
  }
});

test('concurrent adds persist independently for each user', async t => {
  const { store, file } = await setup(t);
  const spyro = await catalog.lookup('001');
  await Promise.all([...Array(20)].map(() => store.add(user, spyro, 1)));
  await store.add(other, spyro, 3);
  assert.equal((await store.get(user))[0].quantity, 20);
  assert.equal((await store.get(other))[0].quantity, 3);
  assert.equal((await createStore(file).get(user))[0].quantity, 20);
  await store.set(user, '1', 0);
  assert.deepEqual(await store.get(user), []);
  assert.equal((await store.get(other))[0].quantity, 3);
});

test('merge adds quantities; replace backs up and rejects stale previews', async t => {
  const { dir, store } = await setup(t);
  const spyro = await catalog.lookup('001');
  const eruptor = await catalog.lookup('002');
  await store.add(user, spyro, 2);
  const collection = { version: 1, items: [{ skylander: { ...spyro, id: '1' }, quantity: 3 }, { skylander: eruptor, quantity: 1 }] };
  const preview = await store.preview(user, collection, 'merge');
  assert.deepEqual([preview.incomingCount, preview.resultingCount, preview.totalQuantity], [2, 2, 6]);
  await store.import(user, collection, 'merge', preview.revision);
  assert.deepEqual((await store.get(user)).map(x => x.quantity), [5, 1]);
  await assert.rejects(store.import(user, collection, 'merge', preview.revision), /changed since preview/);
  const replacement = { version: 1, items: [{ skylander: eruptor, quantity: 4 }] };
  const replacePreview = await store.preview(user, replacement, 'replace');
  await store.import(user, replacement, 'replace', replacePreview.revision);
  const backups = (await fs.readdir(dir)).filter(name => name.startsWith(`collection-backup-${user}-`));
  assert.equal(backups.length, 1);
  const backup = JSON.parse(await fs.readFile(path.join(dir, backups[0]), 'utf8'));
  assert.deepEqual(backup.items.map(x => x.quantity), [5, 1]);
  assert.deepEqual((await store.get(user)).map(x => x.quantity), [4]);
});

test('adding or increasing a quantity moves that entry to the newest position', async t => {
  const { store, file } = await setup(t);
  const spyro = await catalog.lookup('001');
  const eruptor = await catalog.lookup('002');
  await store.add(user, spyro, 1);
  await store.add(user, eruptor, 1);
  await store.add(user, spyro, 2);
  assert.deepEqual((await createStore(file).get(user)).map(item => [item.skylander.id, item.quantity]), [['002', 1], ['001', 3]]);
  await store.set(user, '002', 2);
  assert.deepEqual((await store.get(user)).map(item => item.skylander.id), ['001', '002']);
  await store.set(user, '001', 2);
  await store.setImage(user, '001', '');
  assert.deepEqual((await store.get(user)).map(item => item.skylander.id), ['001', '002']);
});

test('merge import treats incoming entries as newly added in file order; replace preserves file order', async t => {
  const { store } = await setup(t);
  const spyro = await catalog.lookup('001');
  const eruptor = await catalog.lookup('002');
  const third = await catalog.lookup('003');
  await store.add(user, spyro, 1);
  await store.add(user, eruptor, 2);
  const incoming = { version: 1, items: [{ skylander: third, quantity: 1 }, { skylander: spyro, quantity: 3 }] };
  const preview = await store.preview(user, incoming, 'merge');
  assert.deepEqual((await store.get(user)).map(item => item.skylander.id), ['001', '002']);
  const merged = await store.import(user, incoming, 'merge', preview.revision);
  assert.deepEqual(merged.map(item => [item.skylander.id, item.quantity]), [['002', 2], ['003', 1], ['001', 4]]);
  const replacement = { version: 1, items: [merged[2], merged[0]] };
  const replacePreview = await store.preview(user, replacement, 'replace');
  assert.deepEqual((await store.import(user, replacement, 'replace', replacePreview.revision)).map(item => item.skylander.id), ['001', '002']);
});

test('invalid imports and invalid quantities leave saved data unchanged', async t => {
  const { store } = await setup(t);
  const spyro = await catalog.lookup('001');
  await store.add(user, spyro, 2);
  await assert.rejects(store.preview(user, { version: 1, items: [
    { skylander: spyro, quantity: 1 },
    { skylander: { ...spyro, id: '1' }, quantity: 1 }
  ] }, 'merge'), /Duplicate/);
  await assert.rejects(store.preview(user, { version: 1, items: [{ skylander: { ...spyro, image: 'javascript:alert(1)' }, quantity: 1 }] }, 'merge'), /HTTPS/);
  await assert.rejects(store.add(user, spyro, 1000000), /Quantity/);
  await assert.rejects(store.set(user, '001', -1), /Quantity/);
  assert.equal((await store.get(user))[0].quantity, 2);
});

test('legacy IDs remain usable and names distinguish separate figure editions', async () => {
  const all = catalog.list();
  assert.ok(all.length >= 500);
  assert.equal(new Set(all.map(item => item.id)).size, all.length);
  assert.ok(all.some(item => item.isVariant));
  assert.ok(all.some(item => item.category === 'crystals'));
  assert.ok(all.some(item => item.category === 'vehicles'));
  assert.equal((await catalog.lookup('011')).release, '');
  assert.equal((await catalog.lookup('24')).name, 'Spy Rise');
  assert.ok((await catalog.random()).name);
  const spyros = catalog.list('spyro').filter(item => item.name === 'Spyro');
  assert.ok(spyros.length >= 2);
  assert.notEqual(spyros[0].id, spyros[1].id);
  await assert.rejects(catalog.lookup('spyro'), /Multiple figures/);
  assert.equal((await catalog.lookup(spyros[0].id)).release, spyros[0].release);
  assert.equal((await catalog.lookup('Anvil Rain')).category, 'items');
  await assert.rejects(catalog.lookup('not a skylander'), /No figure found/);
});

test('new figures keep their details without changing legacy entries', async t => {
  const { store, file } = await setup(t);
  const old = await catalog.lookup('001');
  const figure = catalog.list('spyro').find(item => item.name === 'Spyro');
  await store.add(user, old, 2);
  await store.add(user, figure, 3);
  const items = await createStore(file).get(user);
  assert.equal(items.length, 2);
  assert.deepEqual(items.map(item => item.quantity), [2, 3]);
  assert.equal(items[0].skylander.id, '001');
  assert.equal(items[1].skylander.id, figure.id);
  assert.deepEqual(items[1].skylander.abilities, figure.abilities);
  await store.set(user, figure.id, 4);
  const after = await store.get(user);
  assert.deepEqual(after.map(item => item.quantity), [2, 4]);
  const exported = { version: 1, items: after };
  const preview = await store.preview(other, exported, 'merge');
  await store.import(other, exported, 'merge', preview.revision);
  assert.deepEqual(await store.get(other), after);
});

test('Discord add and list operate on the invoking user with private replies', async t => {
  const { store } = await setup(t);
  const run = interactionHandler(store);
  const makeInteraction = (action, id) => ({
    commandName: 'skylander',
    isAutocomplete: () => false,
    isChatInputCommand: () => true,
    user: { id },
    options: {
      getSubcommand: () => action,
      getString: () => '001',
      getInteger: key => key === 'quantity' ? 2 : null
    },
    async deferReply(value) { this.deferred = true; this.flags = value.flags; },
    async editReply(value) { this.output = value; }
  });
  const add = makeInteraction('add', user);
  await run(add);
  assert.equal(add.flags, MessageFlags.Ephemeral);
  assert.match(add.output.content, /now have 2/);
  assert.equal(add.output.embeds[0].title, 'Spyro');
  const list = makeInteraction('list', other);
  await run(list);
  assert.equal(list.output.content, 'Your collection is empty.');
  assert.equal((await store.get(user))[0].quantity, 2);
});

test('Discord autocomplete offers separate games with figure IDs', async t => {
  const { store } = await setup(t);
  const interaction = {
    isAutocomplete: () => true,
    commandName: 'skylander',
    user: { id: user },
    options: { getFocused: () => 'Spyro' },
    async respond(choices) { this.choices = choices; }
  };
  await interactionHandler(store)(interaction);
  const spyros = interaction.choices.filter(choice => choice.name.startsWith('Spyro —'));
  assert.ok(spyros.length >= 2);
  assert.notEqual(spyros[0].value, spyros[1].value);
  assert.match(spyros[0].value, /^fig-/);
});
