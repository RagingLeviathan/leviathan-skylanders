const { Client, Events, GatewayIntentBits, MessageFlags } = require('discord.js');
const catalog = require('./catalog');
const { idKey } = require('./store');

function embed(item) {
  const fields = [
    { name: 'ID', value: item.id, inline: true },
    { name: 'Type', value: item.category || item.role || 'Unknown', inline: true },
    { name: 'Element', value: item.elementName || 'Unknown', inline: true },
    { name: 'Game', value: item.release || 'Unknown' }
  ];
  if (typeof item.isVariant === 'boolean') fields.push({ name: 'Variant', value: item.isVariant ? 'Yes' : 'No', inline: true });
  if (item.species) fields.push({ name: 'Species', value: item.species, inline: true });
  if (item.abilities?.length) fields.push({ name: 'Abilities', value: item.abilities.join(', '), inline: false });
  for (const field of fields) field.value = field.value.slice(0, 1024);
  const description = [item.quote, item.description].filter(Boolean).join('\n\n');
  const result = { title: item.name.slice(0, 256), description: description ? description.slice(0, 4096) : undefined, color: 0x58b7c8, fields };
  if (item.image && item.image.startsWith('https://')) result.thumbnail = { url: item.image };
  return result;
}

function interactionHandler(store, ownerId) {
  return async interaction => {
    if (interaction.isAutocomplete()) {
      if (interaction.commandName !== 'skylander') return;
      try {
        const choices = ownerId && interaction.user.id !== ownerId ? [] : catalog.list(interaction.options.getFocused())
          .slice(0, 25).map(item => ({
            name: `${item.name} — ${item.release}${item.isVariant ? ' (variant)' : ''}`.slice(0, 100),
            value: item.id
          }));
        await interaction.respond(choices);
      } catch (error) {
        console.error('Discord autocomplete failed:', error.message);
        if (!interaction.responded) await interaction.respond([]).catch(err => console.error('Discord autocomplete response failed:', err.message));
      }
      return;
    }
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'skylander') return;
    try {
      if (ownerId && interaction.user.id !== ownerId) {
        await interaction.reply({ content: 'This bot is restricted to its owner.', flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const action = interaction.options.getSubcommand();
      const id = interaction.user.id;
      let response;
      if (action === 'list') {
        const items = await store.get(id);
        const pages = Math.max(1, Math.ceil(items.length / 10));
        const page = interaction.options.getInteger('page') || 1;
        if (page > pages) throw new Error(`There are only ${pages} pages.`);
        response = { content: items.length ? `Your collection (page ${page}/${pages}):\n${items.slice((page - 1) * 10, page * 10).map(item => `• ${item.skylander.name.slice(0, 65)} — ${item.skylander.release.slice(0, 40)} (ID ${item.skylander.id}) × ${item.quantity}`).join('\n')}` : 'Your collection is empty.' };
      } else {
        const item = action === 'random' ? await catalog.random() : await catalog.lookup(interaction.options.getString('name', true));
        if (action === 'add') {
          const quantity = interaction.options.getInteger('quantity') || 1;
          const items = await store.add(id, item, quantity);
          const owned = items.find(entry => idKey(entry.skylander.id) === idKey(item.id));
          response = { content: `Added ${quantity}. You now have ${owned.quantity}.`, embeds: [embed(owned.skylander)] };
        } else if (action === 'set') {
          const quantity = interaction.options.getInteger('quantity', true);
          await store.set(id, item.id, quantity);
          response = { content: quantity ? `Set ${item.name} quantity to ${quantity}.` : `Removed ${item.name}.` };
        } else {
          const owned = (await store.get(id)).find(entry => idKey(entry.skylander.id) === idKey(item.id));
          response = { embeds: [embed(owned ? owned.skylander : item)] };
        }
      }
      await interaction.editReply({ ...response, allowedMentions: { parse: [] } });
    } catch (error) {
      console.error('Discord command:', error.message);
      const message = error.code ? 'A storage or Discord error occurred. Check the console.' : error.message;
      const reply = { content: `Could not complete command: ${message}`, allowedMentions: { parse: [] } };
      if (interaction.deferred || interaction.replied) await interaction.editReply(reply).catch(err => console.error('Discord reply failed:', err.message));
      else await interaction.reply({ ...reply, flags: MessageFlags.Ephemeral }).catch(err => console.error('Discord reply failed:', err.message));
    }
  };
}

function startDiscord(store, token, ownerId) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.once(Events.ClientReady, ready => console.log(`Discord connected as ${ready.user.tag}`));
  client.on(Events.InteractionCreate, interactionHandler(store, ownerId));
  client.login(token).catch(error => { console.error('Discord login failed:', error.message); process.exitCode = 1; });
  return client;
}

module.exports = { startDiscord, embed, interactionHandler };
