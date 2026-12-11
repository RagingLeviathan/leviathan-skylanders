const { SlashCommandBuilder } = require('discord.js');

const command = new SlashCommandBuilder().setName('skylander').setDescription('Look up and track Skylanders')
  .addSubcommand(sub => sub.setName('lookup').setDescription('Look up a figure or item')
    .addStringOption(option => option.setName('name').setDescription('Choose a name and game, or enter an ID').setRequired(true).setMaxLength(100).setAutocomplete(true)))
  .addSubcommand(sub => sub.setName('random').setDescription('Show a random figure or item'))
  .addSubcommand(sub => sub.setName('add').setDescription('Add a figure or item to your collection')
    .addStringOption(option => option.setName('name').setDescription('Choose a name and game, or enter an ID').setRequired(true).setMaxLength(100).setAutocomplete(true))
    .addIntegerOption(option => option.setName('quantity').setDescription('Number to add (default 1)').setMinValue(1).setMaxValue(1000000)))
  .addSubcommand(sub => sub.setName('set').setDescription('Set quantity, or use 0 to remove')
    .addStringOption(option => option.setName('name').setDescription('Choose a name and game, or enter an ID').setRequired(true).setMaxLength(100).setAutocomplete(true))
    .addIntegerOption(option => option.setName('quantity').setDescription('New quantity').setRequired(true).setMinValue(0).setMaxValue(1000000)))
  .addSubcommand(sub => sub.setName('list').setDescription('List your collection')
    .addIntegerOption(option => option.setName('page').setDescription('Page number').setMinValue(1)));

module.exports = [command.toJSON()];
