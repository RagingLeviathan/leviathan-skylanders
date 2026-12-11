const $ = selector => document.querySelector(selector);
const state = { userId: '', items: [], catalog: [], preview: null, page: 0, collectionPage: 0, scan: null, scanRequest: 0, userRequest: 0 };
const pageSize = 24;
const collectionPageSize = 12;
const typeNames = { skylanders: 'Skylander', items: 'Item', crystals: 'Crystal / trap', vehicles: 'Vehicle' };
const notice = (message, error = false) => { $('#notice').textContent = message; $('#notice').className = error ? 'error' : ''; };
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json' } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}
const collectionUrl = () => `/api/collections/${encodeURIComponent(state.userId)}`;
const post = (url, body, method = 'POST') => api(url, { method, body: JSON.stringify(body) });
function button(text, fn, className = '') {
  const node = element('button', text, className);
  node.type = 'button';
  node.addEventListener('click', () => Promise.resolve().then(fn).catch(error => notice(error.message, true)));
  return node;
}
function invalidatePreview() {
  state.preview = null;
  $('#confirm-import').hidden = true;
  $('#import-summary').textContent = '';
}
function card(item, quantity) {
  const node = element('article', undefined, 'card');
  const art = element('div', undefined, 'art');
  const placeholder = element('div', 'Image unavailable', 'placeholder');
  if (item.image) {
    const image = element('img');
    image.alt = item.name;
    image.referrerPolicy = 'no-referrer';
    image.loading = 'lazy';
    image.addEventListener('error', () => image.replaceWith(placeholder));
    image.src = item.image;
    art.append(image);
  } else art.append(placeholder);
  const body = element('div', undefined, 'card-body');
  const label = typeNames[item.category] || item.role || 'Legacy character';
  body.append(element('small', `${item.id}  ·  ${label}${item.isVariant ? ' · Variant' : ''}`), element('h3', item.name));
  if (item.release) body.append(element('small', item.release));
  if (item.elementName) body.append(element('small', `Element: ${item.elementName}`));
  if (item.species) body.append(element('small', item.species));
  if (item.quote) body.append(element('p', `“${item.quote}”`, 'quote'));
  if (item.description || item.gender || item.role || item.abilities?.length) {
    const details = element('details');
    details.append(element('summary', 'More details'));
    if (item.gender) details.append(element('p', `Gender: ${item.gender}`));
    if (item.role) details.append(element('p', `Role: ${item.role}`));
    if (item.description) details.append(element('p', item.description));
    if (item.abilities?.length) details.append(element('p', `Abilities: ${item.abilities.join(', ')}`));
    body.append(details);
  }
  const actions = element('div', undefined, 'card-actions');
  if (quantity !== undefined) {
    body.append(element('div', `Owned: ${quantity}`, 'quantity'));
    const input = element('input');
    input.type = 'number'; input.min = '0'; input.max = '1000000'; input.value = quantity;
    input.setAttribute('aria-label', `Quantity of ${item.name}`);
    actions.append(input, button('Save', async () => {
      if (!input.value || !input.checkValidity()) throw new Error('Enter a whole quantity from 0 to 1,000,000.');
      if (Number(input.value) === 0 && !confirm(`Remove ${item.name} from your collection?`)) return;
      state.items = (await post(`${collectionUrl()}/items/${encodeURIComponent(item.id)}`, { quantity: Number(input.value) }, 'PUT')).items;
      invalidatePreview(); renderCollection(); notice('Collection updated.');
    }), button('Image URL', async () => {
      const image = prompt('Enter an HTTPS image URL you have permission to use, or leave blank for no image:', item.image);
      if (image === null) return;
      state.items = (await post(`${collectionUrl()}/items/${encodeURIComponent(item.id)}/image`, { image: image.trim() }, 'PUT')).items;
      invalidatePreview(); renderCollection(); notice('Image updated.');
    }, 'secondary'));
  } else {
    actions.append(button('+ Add to collection', async () => {
      state.items = (await post(`${collectionUrl()}/items`, { lookup: item.id, quantity: 1 })).items;
      if ($('#collection-sort').value === 'newest') state.collectionPage = 0;
      invalidatePreview(); renderCollection(); notice(`${item.name} added to your collection.`);
    }));
  }
  body.append(actions); node.append(art, body); return node;
}
function renderCollection() {
  const container = $('#collection');
  const sort = $('#collection-sort').value;
  const entries = [...state.items];
  if (sort === 'newest') entries.reverse();
  else if (sort === 'name-asc' || sort === 'name-desc') {
    const direction = sort === 'name-asc' ? 1 : -1;
    entries.sort((a, b) => direction * a.skylander.name.localeCompare(b.skylander.name));
  }
  const pages = Math.max(1, Math.ceil(entries.length / collectionPageSize));
  state.collectionPage = Math.min(state.collectionPage, pages - 1);
  const start = state.collectionPage * collectionPageSize;
  container.replaceChildren(...entries.slice(start, start + collectionPageSize).map(entry => card(entry.skylander, entry.quantity)));
  $('#collection-empty').hidden = !!state.items.length;
  $('#collection-controls').hidden = !state.items.length;
  $('#collection-pagination').hidden = !state.items.length;
  $('#collection-page-label').textContent = `Page ${state.collectionPage + 1} of ${pages}`;
  $('#collection-previous').disabled = state.collectionPage === 0;
  $('#collection-next').disabled = state.collectionPage >= pages - 1;
  const total = state.items.reduce((sum, item) => sum + item.quantity, 0);
  $('#collection-summary').textContent = `${state.items.length} unique entries · ${total} total · User ${state.userId}`;
  renderCatalog();
}
const ownedIds = () => new Set(state.items.map(entry => entry.skylander.id));
const isMissing = (item, owned) => item.category === 'skylanders' && !item.chase && !owned.has(item.id);
function renderCatalog() {
  const search = $('#search').value.trim().toLowerCase();
  const game = $('#game-filter').value;
  const type = $('#type-filter').value;
  const variant = $('#variant-filter').value;
  const status = $('#status-filter').value;
  const owned = ownedIds();
  const items = state.catalog.filter(item =>
    (!search || item.name.toLowerCase().includes(search) || item.id.includes(search)) &&
    (!game || item.release === game) && (!type || item.category === type) &&
    (!variant || String(item.isVariant) === variant) &&
    (!status || (status === 'missing' ? isMissing(item, owned) : status === 'owned' ? owned.has(item.id) : !owned.has(item.id))))
    // Missing playable figures float to the top; the sort is stable so the catalogue's order is otherwise kept.
    .sort((a, b) => isMissing(b, owned) - isMissing(a, owned));
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  state.page = Math.min(state.page, pages - 1);
  $('#catalog').replaceChildren(...items.slice(state.page * pageSize, (state.page + 1) * pageSize).map(item => {
    const node = card(item);
    if (isMissing(item, owned)) {
      node.classList.add('missing');
      node.querySelector('.card-body').prepend(element('span', 'Missing from your collection', 'missing-badge'));
    }
    return node;
  }));
  $('#catalog-empty').hidden = !!items.length;
  const missingCount = state.catalog.filter(item => isMissing(item, owned)).length;
  $('#catalog-summary').textContent = `${items.length} matching entries · ${missingCount} playable figures missing (excluding chase and promo variants)`;
  $('#page-label').textContent = `Page ${state.page + 1} of ${pages}`;
  $('#previous-page').disabled = state.page === 0;
  $('#next-page').disabled = state.page >= pages - 1;
}
function clearScan() {
  state.scanRequest++;
  state.scan = null;
  $('#scan-result').hidden = true;
  $('#scan-search').value = '';
  $('#add-scan').hidden = true;
}
function renderScanOptions(selected = '') {
  const search = $('#scan-search').value.trim().toLowerCase();
  const matches = state.catalog.filter(item => `${item.name} ${item.id} ${item.release}`.toLowerCase().includes(search));
  $('#scan-figure').replaceChildren(new Option('Choose a figure', ''),
    ...matches.map(item => new Option(`${item.name} — ${item.release} (${typeNames[item.category] || item.category})${item.isVariant ? ' · Variant' : ''}`, item.id)));
  if (matches.some(item => item.id === selected)) $('#scan-figure').value = selected;
}
function renderScanMatch() {
  const scan = state.scan;
  $('#save-mapping').hidden = scan.pair;
  if (scan.pair) {
    $('#scan-match').textContent = scan.swapWarning || 'Choose the figure matching both halves. SWAP Force matches are not saved because the halves can be swapped.';
    $('#add-scan').hidden = !$('#scan-figure').value;
    return;
  }
  $('#scan-match').textContent = scan.figure ? `Saved match: ${scan.figure.name} — ${scan.figure.release}` :
    (scan.mappingWarning || 'No saved match. Choose the exact figure and game, then save the match.');
  $('#add-scan').hidden = !scan.figure || $('#scan-figure').value !== scan.figure.id;
}
function renderScanSuggestions(suggestions) {
  const container = $('#scan-suggestions');
  container.replaceChildren();
  if (!suggestions.length) {
    container.append(element('p', 'No ID match found. Search the catalogue manually.'));
    return;
  }
  container.append(element('p', suggestions.some(item => item.approximate)
    ? 'No exact ID match. These are approximate matches (same toy type and era, different variant bits); check your figure carefully before saving:'
    : 'Possible ID matches (variants can share an ID; check your figure before saving):'));
  const list = element('div', undefined, 'scan-suggestions');
  for (const suggestion of suggestions) {
    if (!suggestion.figures.length) {
      list.append(element('p', `${suggestion.name} — ${suggestion.game}: no exact catalogue entry found.`));
      continue;
    }
    for (const figure of suggestion.figures) {
      const choice = button(`Use ${figure.name} — ${figure.release}`, () => {
        $('#scan-search').value = '';
        renderScanOptions(figure.id);
        renderScanMatch();
        notice('Check the figure, then select Save match.');
      }, 'secondary scan-suggestion');
      if (figure.image) {
        const image = element('img');
        image.alt = '';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => image.remove());
        image.src = figure.image;
        choice.prepend(image);
      }
      list.append(choice);
    }
  }
  container.append(list);
}
$('#user-form').addEventListener('submit', async event => {
  event.preventDefault();
  const request = ++state.userRequest;
  clearScan();
  $('#scan-portal').disabled = true;
  try {
    const id = $('#user-id').value.trim().toLowerCase();
    const [collection, catalog] = await Promise.all([api(`/api/collections/${encodeURIComponent(id)}`), api('/api/catalog')]);
    if (request !== state.userRequest) return;
    state.userId = id; state.items = collection.items; state.catalog = catalog; state.collectionPage = 0;
    sessionStorage.setItem('skylanders-user-id', id);
    invalidatePreview(); $('#workspace').hidden = false; $('#search').value = ''; state.page = 0;
    const gameFilter = $('#game-filter');
    gameFilter.replaceChildren(new Option('All games', ''), ...[...new Set(catalog.map(item => item.release))].sort().map(game => new Option(game, game)));
    $('#type-filter').value = ''; $('#variant-filter').value = ''; $('#status-filter').value = '';
    renderCollection(); renderCatalog(); notice('Collection opened.');
  } catch (error) { if (request === state.userRequest) notice(error.message, true); }
  finally { if (request === state.userRequest) $('#scan-portal').disabled = false; }
});
$('#scan-search').addEventListener('input', () => {
  renderScanOptions($('#scan-figure').value);
  if (state.scan) renderScanMatch();
});
$('#scan-figure').addEventListener('change', () => { if (state.scan) renderScanMatch(); });
$('#scan-portal').addEventListener('click', async () => {
  clearScan();
  const request = state.scanRequest;
  const user = state.userId;
  const userRequest = state.userRequest;
  $('#scan-portal').disabled = true;
  try {
    const result = await post(`/api/collections/${encodeURIComponent(user)}/portal/scan`, {});
    if (request !== state.scanRequest || userRequest !== state.userRequest) return;
    const pair = !!result.scan.parts;
    state.scan = { ...result.scan, user, pair, figure: result.figure, mappingWarning: result.mappingWarning, swapWarning: result.swapWarning };
    $('#scan-details').textContent = pair
      ? `SWAP Force figure · ${result.scan.parts.map(part => `Tag ${part.tag} · Toy type ${part.toyType} · Variant ${part.variant}`).join(' | ')}`
      : `Tag ${result.scan.tag} · Toy type ${result.scan.toyType} · Variant ${result.scan.variant}`;
    const singleSuggestion = result.suggestions.length === 1 && result.suggestions[0].figures.length === 1
      ? result.suggestions[0].figures[0].id : '';
    renderScanOptions(result.figure?.id || singleSuggestion);
    renderScanMatch();
    renderScanSuggestions(result.suggestions);
    $('#scan-result').hidden = false;
    notice('Scan complete. Your collection has not changed.');
  } catch (error) {
    if (request === state.scanRequest && userRequest === state.userRequest) notice(error.message, true);
  } finally {
    if (request === state.scanRequest && userRequest === state.userRequest) $('#scan-portal').disabled = false;
  }
});
$('#save-mapping').addEventListener('click', async () => {
  const scan = state.scan;
  const figureId = $('#scan-figure').value;
  if (!scan || !figureId) return notice('Choose the exact catalogue figure first.', true);
  const userRequest = state.userRequest;
  $('#save-mapping').disabled = true;
  try {
    const result = await post(`/api/collections/${encodeURIComponent(scan.user)}/portal/mappings/${encodeURIComponent(scan.tag)}`,
      { figureId, toyType: scan.toyType, variant: scan.variant }, 'PUT');
    if (state.scan !== scan || userRequest !== state.userRequest) return;
    scan.figure = result.figure; scan.mappingWarning = null;
    renderScanMatch(); notice('Figure match saved. Your collection has not changed.');
  } catch (error) {
    if (state.scan === scan && userRequest === state.userRequest) notice(error.message, true);
  } finally { $('#save-mapping').disabled = false; }
});
$('#add-scan').addEventListener('click', async () => {
  const scan = state.scan;
  const figure = scan && (scan.pair ? state.catalog.find(item => item.id === $('#scan-figure').value) : scan.figure);
  if (!figure) return notice(scan?.pair ? 'Choose a figure first.' : 'Save a figure match first.', true);
  const userRequest = state.userRequest;
  $('#add-scan').disabled = true;
  try {
    const result = await post(`/api/collections/${encodeURIComponent(scan.user)}/items`,     { lookup: figure.id, quantity: 1 });
    if (state.scan !== scan || userRequest !== state.userRequest) return;
    state.items = result.items;
    if ($('#collection-sort').value === 'newest') state.collectionPage = 0;
    invalidatePreview(); renderCollection();
    notice(`${figure.name} added to your collection.`);
  } catch (error) {
    if (state.scan === scan && userRequest === state.userRequest) notice(error.message, true);
  } finally { $('#add-scan').disabled = false; }
});
$('#collection-sort').addEventListener('change', () => { state.collectionPage = 0; renderCollection(); });
$('#collection-previous').addEventListener('click', () => { state.collectionPage--; renderCollection(); });
$('#collection-next').addEventListener('click', () => { state.collectionPage++; renderCollection(); });
for (const selector of ['#search', '#game-filter', '#type-filter', '#variant-filter', '#status-filter']) {
  $(selector).addEventListener(selector === '#search' ? 'input' : 'change', () => { state.page = 0; renderCatalog(); });
}
$('#previous-page').addEventListener('click', () => { state.page--; renderCatalog(); });
$('#next-page').addEventListener('click', () => { state.page++; renderCatalog(); });
$('#random').addEventListener('click', async () => {
  try {
    const item = await api('/api/random');
    $('#search').value = item.id; $('#game-filter').value = ''; $('#type-filter').value = ''; $('#variant-filter').value = ''; $('#status-filter').value = '';
    state.page = 0; renderCatalog(); notice(`Meet ${item.name}!`);
  } catch (error) { notice(error.message, true); }
});
$('#export').addEventListener('click', async () => {
  try {
    const id = state.userId;
    const collection = await api(`/api/collections/${encodeURIComponent(id)}`);
    const blob = new Blob([JSON.stringify(collection, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = element('a'); link.href = url; link.download = `skylanders-${id}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (state.userId === id) { state.items = collection.items; renderCollection(); invalidatePreview(); }
    notice('Collection exported.');
  } catch (error) { notice(error.message, true); }
});
$('#import-toggle').addEventListener('click', () => { $('#import-panel').hidden = !$('#import-panel').hidden; });
$('#import-file').addEventListener('change', invalidatePreview);
$('#import-mode').addEventListener('change', invalidatePreview);
$('#preview-import').addEventListener('click', async () => {
  invalidatePreview();
  try {
    const file = $('#import-file').files[0];
    if (!file) throw new Error('Choose a JSON file first.');
    if (file.size > 2 * 1024 * 1024) throw new Error('Import is too large (maximum 2 MB).');
    let collection;
    try { collection = JSON.parse(await file.text()); } catch { throw new Error('The selected file is not valid JSON.'); }
    const mode = $('#import-mode').value;
    const summary = await post(`${collectionUrl()}/import/preview`, { collection, mode });
    state.preview = { collection, mode, revision: summary.revision, userId: state.userId };
    $('#import-summary').textContent = `${summary.incomingCount} entries imported; resulting collection: ${summary.resultingCount} unique, ${summary.totalQuantity} total figures. ${mode === 'merge' ? 'Existing quantities will be added.' : 'The existing collection will be replaced; a backup will be created.'}`;
    $('#confirm-import').hidden = false;
  } catch (error) { notice(error.message, true); }
});
$('#confirm-import').addEventListener('click', async () => {
  try {
    const preview = state.preview;
    if (!preview || preview.userId !== state.userId) throw new Error('Preview the import again.');
    if (!confirm(`Confirm ${preview.mode} import for user ${state.userId}?`)) return;
    state.items = (await post(`${collectionUrl()}/import`, preview)).items;
    state.collectionPage = 0;
    invalidatePreview(); renderCollection(); notice('Import complete.');
  } catch (error) { invalidatePreview(); notice(error.message, true); }
});
$('#user-id').value = sessionStorage.getItem('skylanders-user-id') || '';
