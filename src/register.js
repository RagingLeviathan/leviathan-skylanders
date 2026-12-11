require('dotenv').config();
const { REST, Routes } = require('discord.js');
const commands = require('./commands');
const { DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !DISCORD_CLIENT_ID || !DISCORD_GUILD_ID) {
  console.error('Set DISCORD_TOKEN, DISCORD_CLIENT_ID, and DISCORD_GUILD_ID in .env.');
  process.exit(1);
}
new REST().setToken(DISCORD_TOKEN).put(Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID), { body: commands })
  .then(() => console.log('Registered /skylander for your server.'))
  .catch(error => { console.error('Command registration failed:', error.message); process.exitCode = 1; });
