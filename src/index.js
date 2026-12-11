require('dotenv').config();
const path = require('node:path');
const { createStore } = require('./store');
const { createApp } = require('./app');
const { startDiscord } = require('./discord');
const { createPortalScanner } = require('./portal');
const { createTagMappings } = require('./tag-mappings');

const port = Number(process.env.PORT || 3103);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
const store = createStore(path.join(__dirname, '..', 'data', 'collections.json'));
const scanner = createPortalScanner();
const tagMappings = createTagMappings(path.join(__dirname, '..', 'data', 'tag-mappings.json'));
const server = createApp(store, { scanner, tagMappings }).listen(port, '127.0.0.1', () => console.log(`Dashboard: http://localhost:${port}`));
server.on('error', error => { console.error('Dashboard failed:', error.message); process.exitCode = 1; });
const discordOff = /^(0|false|no|off)$/i.test((process.env.DISCORD_ENABLED || '').trim());
if (discordOff) console.log('Discord disabled by DISCORD_ENABLED.');
else if (process.env.DISCORD_TOKEN) startDiscord(store, process.env.DISCORD_TOKEN, process.env.DISCORD_OWNER_ID);
else console.log('Discord disabled: set DISCORD_TOKEN to connect.');
