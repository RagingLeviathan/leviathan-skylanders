const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createStore } = require('../src/store');
const { createApp } = require('../src/app');
const { createTagMappings } = require('../src/tag-mappings');

test('dashboard API manages isolated collections and rejects foreign origins', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'skylanders-api-'));
  const store = createStore(path.join(dir, 'collections.json'));
  const server = createApp(store).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await fs.rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await fetch(base + '/', { headers: { Origin: 'https://example.com' } })).status, 403);
  const foreignHostStatus = await new Promise((resolve, reject) => {
    http.get(`${base}/`, { headers: { Host: 'attacker.example' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });

  assert.equal(foreignHostStatus, 403);
  const figures = await (await fetch(base + '/api/catalog?q=Anvil%20Rain')).json();
  assert.equal(figures[0].category, 'items');
  assert.equal((await request('/api/collections/123456789012345678/items', { lookup: figures[0].id, quantity: 2 })).status, 200);
  const collection = await (await fetch(base + '/api/collections/123456789012345678')).json();
  assert.equal(collection.items[0].quantity, 2);
  assert.equal(collection.items[0].skylander.name, 'Anvil Rain');
  assert.equal((await (await fetch(base + '/api/collections/987654321098765432')).json()).items.length, 0);
  assert.equal((await request('/api/collections/123456789012345678/import/preview', { collection: { version: 2, items: [] }, mode: 'merge' })).status, 400);
});

test('portal scans and explicit matches do not change collections', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'skylanders-scan-api-'));
  const store = createStore(path.join(dir, 'collections.json'));
  const scanner = { scan: async () => ({ tag: '01020304', toyType: 100, variant: 4096 }) };
  const tagMappings = createTagMappings(path.join(dir, 'tag-mappings.json'));
  const server = createApp(store, { scanner, tagMappings }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await fs.rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const user = '123456789012345678';
  const other = '987654321098765432';
  const call = (url, method, body = {}) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const scanUrl = id => `/api/collections/${id}/portal/scan`;
  const figure = (await (await fetch(base + '/api/catalog?q=Anvil%20Rain')).json())[0];
  const initialScan = await (await call(scanUrl(user), 'POST')).json();
  assert.equal(initialScan.figure, null);
  assert.equal(initialScan.suggestions[0].figures[0].name, 'Jet-Vac');
  assert.equal((await store.get(user)).length, 0);
  const mappingUrl = `/api/collections/${user}/portal/mappings/01020304`;
  assert.equal((await call(mappingUrl, 'PUT', { figureId: '001', toyType: 100, variant: 4096 })).status, 400);
  assert.equal((await call(mappingUrl, 'PUT', { figureId: figure.id, toyType: 100, variant: 4096 })).status, 200);
  assert.equal((await (await call(scanUrl(user), 'POST')).json()).figure.id, figure.id);
  assert.equal((await (await call(scanUrl(other), 'POST')).json()).figure, null);
  assert.equal((await store.get(user)).length, 0);
  scanner.scan = async () => ({ tag: '01020304', toyType: 106, variant: 4096 });
  const changed = await (await call(scanUrl(user), 'POST')).json();
  assert.equal(changed.figure, null);
  assert.match(changed.mappingWarning, /no longer agrees/);
  assert.equal((await call(`/api/collections/${user}/items`, 'POST', { lookup: figure.id, quantity: 1 })).status, 200);
  assert.equal((await store.get(user))[0].quantity, 1);

  scanner.scan = async () => ({ tag: '05060708', toyType: 203, variant: 0 });
  const swords = await (await call(scanUrl(user), 'POST')).json();
  assert.equal(swords.suggestions[0].name, 'Ghost Pirate Swords');
  assert.equal(swords.suggestions[0].figures[0].name, 'Ghost Swords');
  const swordsId = swords.suggestions[0].figures[0].id;
  assert.equal((await call(`/api/collections/${user}/portal/mappings/05060708`, 'PUT',
    { figureId: swordsId, toyType: 203, variant: 0 })).status, 200);
  assert.equal((await (await call(scanUrl(user), 'POST')).json()).figure.id, swordsId);
  assert.equal((await store.get(user)).length, 1);
  assert.equal((await call(`/api/collections/${user}/items`, 'POST', { lookup: swordsId, quantity: 1 })).status, 200);
  assert.equal((await store.get(user))[1].skylander.name, 'Ghost Swords');
});
