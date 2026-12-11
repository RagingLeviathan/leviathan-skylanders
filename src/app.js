const path = require('node:path');
const express = require('express');
const catalog = require('./catalog');
const { userId } = require('./store');
const { identify, identifySwap } = require('./portal-identification');

function createApp(store, { scanner, tagMappings } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const host = req.headers.host || '';
    const origin = req.get('origin');
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) ||
        (origin && origin !== `http://${host}`) || req.get('sec-fetch-site') === 'cross-site') {
      return res.status(403).json({ error: 'Local access only.' });
    }
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' https:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    next();
  });
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  const route = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
  app.get('/api/catalog', route(async (req, res) => res.json(catalog.list(req.query.q || ''))));
  app.get('/api/random', route(async (req, res) => res.json(await catalog.random())));
  app.get('/api/collections/:userId', route(async (req, res) => {
    res.json({ version: 1, items: await store.get(userId(req.params.userId)) });
  }));
  app.post('/api/collections/:userId/portal/scan', route(async (req, res) => {
    const user = userId(req.params.userId);
    if (!scanner || !tagMappings) return res.status(503).json({ error: 'Portal scanning is not configured.' });
    let scan;
    try { scan = await scanner.scan(); }
    catch (error) {
      console.error('Portal scan failed:', error.message);
      throw new Error(`Portal scan failed: ${error.message}`);
    }
    if (scan.parts) {
      const swap = identifySwap(scan.parts);
      return res.json({ scan, figure: null, suggestions: swap.suggestions, swapWarning: swap.warning, mappingWarning: null });
    }
    const mapping = await tagMappings.get(user, scan.tag);
    const matches = mapping && mapping.toyType === scan.toyType && mapping.variant === scan.variant;
    const figure = matches ? catalog.list().find(item => item.id === mapping.figureId) || null : null;
    res.json({ scan, figure, suggestions: identify(scan.toyType, scan.variant), mappingWarning: mapping && (!matches || !figure) ? 'Saved match no longer agrees with this tag or catalogue. Choose the figure again.' : null });
  }));
  app.put('/api/collections/:userId/portal/mappings/:tag', route(async (req, res) => {
    const user = userId(req.params.userId);
    if (!scanner || !tagMappings) return res.status(503).json({ error: 'Portal scanning is not configured.' });
    const { figureId, toyType, variant } = req.body || {};
    const figure = await catalog.lookup(figureId);
    if (figure.id !== figureId || !figure.id.startsWith('fig-')) throw new Error('Choose a catalogue figure.');
    await tagMappings.set(user, req.params.tag, { figureId, toyType, variant });
    res.json({ figure });
  }));
  app.post('/api/collections/:userId/items', route(async (req, res) => {
    const item = await catalog.lookup(req.body.lookup);
    res.json({ items: await store.add(userId(req.params.userId), item, req.body.quantity) });
  }));
  app.put('/api/collections/:userId/items/:id', route(async (req, res) => {
    res.json({ items: await store.set(userId(req.params.userId), req.params.id, req.body.quantity) });
  }));
  app.put('/api/collections/:userId/items/:id/image', route(async (req, res) => {
    res.json({ items: await store.setImage(userId(req.params.userId), req.params.id, req.body.image) });
  }));
  app.post('/api/collections/:userId/import/preview', route(async (req, res) => {
    res.json(await store.preview(userId(req.params.userId), req.body.collection, req.body.mode));
  }));
  app.post('/api/collections/:userId/import', route(async (req, res) => {
    res.json({ items: await store.import(userId(req.params.userId), req.body.collection, req.body.mode, req.body.revision) });
  }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error('Dashboard error:', error.message);
    const invalidJson = error.type === 'entity.parse.failed';
    const tooLarge = error.type === 'entity.too.large';
    const knownClientError = error instanceof Error && !error.code;
    res.status(tooLarge ? 413 : invalidJson || knownClientError ? 400 : 500)
      .json({ error: tooLarge ? 'Import is too large (maximum 2 MB).' : invalidJson ? 'Invalid JSON.' : knownClientError ? error.message : 'Storage error. Check the console.' });
  });
  return app;
}

module.exports = { createApp };
