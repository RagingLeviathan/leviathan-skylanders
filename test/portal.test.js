const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createPortalScanner } = require('../src/portal');
const { identify, identifySwap } = require('../src/portal-identification');

function fakePortal({ statuses = [1, 1], changed = false, failBlock = false, toyTypes = [105, 105], variant = 4096 } = {}) {
  const endpoint = new EventEmitter();
  endpoint.startPoll = () => { endpoint.pollActive = true; };
  endpoint.stopPoll = callback => { endpoint.pollActive = false; callback(); };
  const commands = [];
  let blockZeroReads = 0;
  const iface = {
    claim() { this.claimed = true; },
    endpoint() { return endpoint; },
    release(close, callback) { this.released = true; callback(); }
  };
  const device = {
    deviceDescriptor: { idVendor: 0x1430, idProduct: 0x0150 },
    open() { this.opened = true; },
    close() { this.closed = true; },
    interface() { return iface; },
    controlTransfer(type, request, value, index, buffer, callback) {
      assert.deepEqual([type, request, value, index, buffer.length], [0x21, 0x09, 0x0200, 0, 32]);
      const command = String.fromCharCode(buffer[0]);
      commands.push(command);
      assert.ok(['A', 'S', 'Q'].includes(command), 'only activation, status and read commands are permitted');
      callback(null);
      if (command === 'A' && buffer[1] === 0) return;
      const response = Buffer.alloc(32);
      response[0] = buffer[0];
      if (command === 'A') response[1] = 1;
      if (command === 'S') response.writeUInt32LE(statuses.shift() ?? 1, 1);
      if (command === 'Q') {
        response[1] = failBlock ? 1 : buffer[1];
        response[2] = buffer[2];
        const slot = buffer[1] & 0x0f;
        if (buffer[2] === 0) {
          blockZeroReads++;
          response.writeUInt32LE(changed && blockZeroReads > 1 ? 2 : slot + 1, 3);
        } else {
          response.writeUInt16LE(toyTypes[slot], 3);
          response.writeUInt16LE(variant, 15);
        }
      }
      setImmediate(() => endpoint.emit('data', response));
    }
  };
  return { device, iface, commands };
}

test('reads one stable tag using only read commands and cleans up', async () => {
  const { device, iface, commands } = fakePortal();
  const result = await createPortalScanner(() => [device]).scan();
  assert.deepEqual(result, { tag: '01000000', toyType: 105, variant: 4096 });
  assert.deepEqual(commands, ['A', 'S', 'Q', 'Q', 'Q', 'S', 'A']);
  assert.ok(iface.released && device.closed);
});

test('rejects missing, multiple, changed and unreadable tags with cleanup', async () => {
  for (const [options, expected] of [
    [{ statuses: [0] }, /No figure/],
    [{ statuses: [0x15] }, /More than two tags/],
    [{ changed: true }, /changed during/],
    [{ statuses: [1, 0] }, /changed during/],
    [{ failBlock: true }, /Could not read/]
  ]) {
    const { device, iface } = fakePortal(options);
    await assert.rejects(createPortalScanner(() => [device]).scan(), expected);
    assert.ok(iface.released && device.closed);
  }
  await assert.rejects(createPortalScanner(() => []).scan(), /Portal not found/);
  const portal = fakePortal().device;
  await assert.rejects(createPortalScanner(() => [portal, portal]).scan(), /only one compatible portal/);
});

test('rejects a second scan while the portal is busy', async () => {
  const { device } = fakePortal();
  const scanner = createPortalScanner(() => [device]);
  const first = scanner.scan();
  await assert.rejects(scanner.scan(), /already in progress/);
  await first;
});

test('reads two SWAP Force halves and identifies the combined figure', async () => {
  const { device, iface } = fakePortal({ statuses: [5, 5], toyTypes: [2005, 1005], variant: 9218 });
  const result = await createPortalScanner(() => [device]).scan();
  assert.deepEqual(result, { parts: [
    { tag: '01000000', toyType: 2005, variant: 9218 },
    { tag: '02000000', toyType: 1005, variant: 9218 }
  ] });
  assert.ok(iface.released && device.closed);
  const swap = identifySwap(result.parts);
  assert.deepEqual(swap.suggestions.map(item => [item.name, item.figures.map(figure => figure.name)]),
    [['Jade Fire Kraken', ['Jade Fire Kraken']]]);
  const mixed = identifySwap([{ toyType: 2005, variant: 9218 }, { toyType: 1005, variant: 8192 }]);
  assert.deepEqual(mixed.suggestions, []);
  assert.match(mixed.warning, /do not belong to the same figure/);
});

test('identification suggests exact matches without collapsing shared or unknown IDs', () => {
  const jetVac = identify(100, 4096);
  assert.equal(jetVac.length, 1);
  assert.equal(jetVac[0].name, 'Jet-Vac');
  assert.equal(jetVac[0].figures[0].release, 'Skylanders: Giants');
  const bash = identify(4, 0);
  assert.deepEqual(bash.map(result => result.name).sort(), ['Bash', 'Blue Bash']);
  assert.deepEqual(bash.map(result => result.figures[0].name).sort(), ['Bash', 'Blue Bash']);
  const seriesTwo = identify(0, 6145);
  assert.equal(seriesTwo[0].figures[0].name, 'Whirlwind');
  assert.equal(seriesTwo[0].figures[0].release, 'Skylanders: Giants');
  assert.deepEqual(identify(60000, 65535), []);
  const approximate = identify(108, 0x3805);
  assert.deepEqual(approximate.map(result => [result.name, result.approximate, result.figures[0]?.name]),
    [['Fizzy Frenzy Pop Fizz', true, 'Fizzy Frenzy Pop Fizz']]);
  assert.equal(identify(108, 0x3801)[0].approximate, undefined);
  const heartbreaker = identify(618, 0x540C);
  assert.equal(heartbreaker[0].approximate, true);
  assert.ok(heartbreaker[0].figures.some(figure => figure.name === 'Heartbreaker Buckshot'));
});

test('identification matches reversed LightCore names without losing shared-ID variants', () => {
  const suggestions = identify(7, 4614);
  assert.deepEqual(suggestions.map(result => [result.name, result.figures.map(figure => figure.name)]), [
    ['LightCore Prism Break', ['Prism Break LightCore']],
    ['Employee Edition LightCore Prism Break', ['Employee Edition LightCore Prism Break']]
  ]);
  assert.ok(suggestions.every(result => result.figures.every(figure => figure.release === 'Skylanders: Giants')));
  const eruptor = identify(9, 4614).find(result => result.name === 'LightCore Eruptor');
  assert.equal(eruptor.figures[0].name, 'Eruptor LightCore');
});

test('identification matches Trap Team traps by element and shape', () => {
  assert.deepEqual(identify(3413, 17667)[0].figures.map(figure => figure.name), ['LegendaryHurricaneJet-Vac']);
  const banded = identify(216, 12292);
  assert.deepEqual(banded.map(result => [result.name, result.figures.map(figure => [figure.name, figure.category])]),
    [['Banded Boulder', [['Earth Orb', 'crystals']]]]);
  assert.ok(identify(216, 12292)[0].figures.every(figure => figure.release === 'Skylanders: Trap Team'));
});

test('identification matches magic items with different catalogue names', () => {
  for (const [toyType, sourceName, catalogueName] of [
    [203, 'Ghost Pirate Swords', 'Ghost Swords'],
    [204, 'Time Twister Hourglass', 'Time Twister'],
    [207, 'Sparx the Dragonfly', 'Sparx Dragonfly']
  ]) {
    const suggestions = identify(toyType, 0);
    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0].name, sourceName);
    assert.deepEqual(suggestions[0].figures.map(figure => [figure.name, figure.release, figure.category]),
      [[catalogueName, "Skylanders: Spyro's Adventure", 'items']]);
    assert.ok(identify(toyType, 65535).every(match => match.approximate));
  }
});

test('SWAP pairs match catalogue names that differ only by spacing and tolerate extra variant bits', () => {
  const darkRam = Object.values(require('../vendor/portal-master-vault/swap-force.json')).find(row => row.name === 'Dark Mega Ram Spyro');
  assert.equal(identify(darkRam.toyId, darkRam.variantId)[0].figures[0]?.name, 'Dark Mega Ram Spyro');
  assert.equal(identify(26, 11266)[0].figures[0]?.name, 'Dark Stealth Elf');
  assert.equal(identify(3013, 0x2603)[0].figures[0]?.name, 'Legendary LightCore Grim Creeper');
  const petVac = identify(508, 13314);
  assert.equal(petVac[0].figures[0]?.name, 'Power Punch Pet Vac');
  assert.equal(petVac[0].approximate, undefined);
  for (const variant of [0x2402, 0x2403]) {
    const [match] = identifySwap([{ toyType: 2013, variant }, { toyType: 1013, variant }]).suggestions;
    assert.equal(match.figures[0]?.name, 'Quick Draw Rattle Shake');
    assert.equal(match.approximate, variant === 0x2403 ? true : undefined);
  }
});
