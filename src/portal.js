const VENDOR_ID = 0x1430;
const PRODUCT_ID = 0x0150;
const RESPONSE_TIMEOUT = 3000;

function presentSlots(packet) {
  if (packet.length < 5) throw new Error('The portal returned an incomplete status.');
  const status = packet.readUInt32LE(1);
  const slots = [];
  for (let slot = 0; slot < 16; slot++) {
    if ((status >>> (slot * 2)) & 1) slots.push(slot);
  }
  return slots;
}

function createPortalScanner(getDevices = () => require('usb').getDeviceList()) {
  let busy = false;
  return {
    async scan() {
      if (busy) throw new Error('A portal scan is already in progress.');
      busy = true;
      try {
        const portals = getDevices().filter(device =>
          device.deviceDescriptor.idVendor === VENDOR_ID && device.deviceDescriptor.idProduct === PRODUCT_ID);
        if (!portals.length) throw new Error('Portal not found. Connect the PS3/PS4 portal by USB.');
        if (portals.length > 1) throw new Error('Connect only one compatible portal at a time.');
        return await readPortal(portals[0]);
      } finally {
        busy = false;
      }
    }
  };
}

async function readPortal(device) {
  let iface;
  let endpoint;
  let opened = false;
  let claimed = false;
  let polling = false;
  let activated = false;
  let pending;
  let deviceError;
  let failure;

  function finish(data, error) {
    if (!pending) return;
    const current = pending;
    pending = null;
    clearTimeout(current.timer);
    current.resolve({ data, error });
  }
  function send(command, first = 0, second = 0) {
    const buffer = Buffer.alloc(32);
    buffer[0] = command.charCodeAt(0);
    buffer[1] = first;
    buffer[2] = second;
    return new Promise((resolve, reject) => {
      device.controlTransfer(0x21, 0x09, 0x0200, 0, buffer, error => error ? reject(error) : resolve());
    });
  }
  async function request(command, first, second, matches) {
    if (deviceError) throw deviceError;
    const response = new Promise(resolve => {
      pending = { matches, resolve, timer: setTimeout(() => finish(null, new Error('Portal did not respond. Check the connection and try again.')), RESPONSE_TIMEOUT) };
    });
    try { await send(command, first, second); }
    catch (error) {
      finish(null, error);
      await response;
      throw error;
    }
    const result = await response;
    if (result.error) throw result.error;
    return result.data;
  }
  async function status() {
    const packet = await request('S', 0, 0, data => data[0] === 0x53);
    return presentSlots(packet);
  }
  async function readBlock(slot, block) {
    const index = 0x10 | slot;
    const packet = await request('Q', index, block, data =>
      data[0] === 0x51 && data[2] === block && (data[1] === index || data[1] === 1));
    if (packet.length < 19 || packet[1] === 1) throw new Error('Could not read the figure. Keep it on the portal and try again.');
    return packet.subarray(3, 19);
  }
  try {
    device.open();
    opened = true;
    device.timeout = RESPONSE_TIMEOUT;
    iface = device.interface(0);
    iface.claim();
    claimed = true;
    endpoint = iface.endpoint(0x81);
    endpoint.on('data', data => {
      if (pending && pending.matches(data)) finish(data, null);
    });
    endpoint.on('error', error => {
      deviceError = error;
      finish(null, error);
    });
    endpoint.startPoll(1, 32);
    polling = true;
    activated = true;
    await request('A', 1, 0, data => data[0] === 0x41 && data[1] === 1);
    // The portal can briefly report an empty pad immediately after activation.
    await new Promise(resolve => setTimeout(resolve, 350));
    const slots = await status();
    if (!slots.length) throw new Error('No figure detected. Place one figure on the portal.');
    if (slots.length > 2) throw new Error('More than two tags detected. Place one figure (or one assembled SWAP Force figure) on the portal.');
    const parts = [];
    let changed = false;
    for (const slot of slots) {
      const uid = await readBlock(slot, 0);
      const identity = await readBlock(slot, 1);
      const confirmUid = await readBlock(slot, 0);
      if (!uid.subarray(0, 4).equals(confirmUid.subarray(0, 4))) changed = true;
      parts.push({
        tag: uid.subarray(0, 4).toString('hex'),
        toyType: identity.readUInt16LE(0),
        variant: identity.readUInt16LE(12)
      });
    }
    const finalSlots = await status();
    if (changed || finalSlots.length !== slots.length || finalSlots.some((slot, index) => slot !== slots[index])) {
      throw new Error('The figure changed during the scan. Keep it on the portal and try again.');
    }
    if (parts.length === 2 && parts[0].tag === parts[1].tag) throw new Error('The portal reported the same tag twice. Remove the figure and try again.');
    return parts.length === 1 ? parts[0] : { parts };
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    const errors = [];
    if (activated) {
      try { await send('A', 0); } catch (error) { errors.push(error); }
    }
    if (polling) {
      try {
        if (endpoint.pollActive) await new Promise(resolve => endpoint.stopPoll(resolve));
        else if (endpoint.pollPending > 0) await new Promise(resolve => endpoint.once('end', resolve));
      } catch (error) { errors.push(error); }
    }
    if (claimed) {
      try { await new Promise((resolve, reject) => iface.release(true, error => error ? reject(error) : resolve())); } catch (error) { errors.push(error); }
    }
    if (opened) {
      try { device.close(); } catch (error) { errors.push(error); }
    }
    if (errors.length) {
      if (failure) console.error('Portal cleanup failed:', errors.map(error => error.message).join('; '));
      else throw new Error(`Portal cleanup failed: ${errors.map(error => error.message).join('; ')}`);
    }
  }
}

module.exports = { createPortalScanner, presentSlots };
