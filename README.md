# Skylanders collection tracker

A Discord slash-command bot and localhost dashboard sharing per-Discord-user collections in a JSON file. The figure catalogue uses data from [SkylandersApi](https://github.com/MatteoBernard/SkylandersApi); legacy character IDs remain supported by [skylander.js](https://github.com/mezotv/skylander.js).

## Setup

1. Install Node.js 20 or newer. From this folder, run `npm install` (`npm.cmd install` if PowerShell blocks npm).
2. Copy `.env-example` to `.env`. Never share the `.env` file or bot token.
3. Optional: follow [Discord setup](#discord-setup) to connect the bot.
4. Run `npm start` and open http://localhost:3103. Set `PORT` in `.env` to change the port. The dashboard works without Discord credentials.

The dashboard binds to `127.0.0.1` and has no login. Anyone with access to the computer can open any username or Discord user ID and read or change that collection; do not expose the dashboard to a network. Discord commands act only on the invoking user's collection and replies are private. Enable Discord Developer Mode and use **Copy User ID** on a profile to find its ID.

**Usernames and optional Discord.** The dashboard works without Discord: enter a username (3–32 letters, digits, `_` or `-`, case-insensitive, and not all digits) to open or create that collection. Usernames are a separate namespace from Discord IDs; a collection is not linked between the two, so use Export/Import to copy one to the other. To run the dashboard only, set `DISCORD_ENABLED=false` in `.env` (any token is then ignored). Leave it unset to connect Discord whenever `DISCORD_TOKEN` is set.

## Discord setup

These steps install the bot in one server and register its slash command there. If you already created the application, select it in step 1 instead of creating another.

1. Open the [Discord Developer Portal](https://discord.com/developers/applications), sign in, and select **New Application**. Give it a name and create it.
2. On **General Information**, copy the **Application ID** into `DISCORD_CLIENT_ID` in this project's `.env`.
3. Open **Bot** in the sidebar:
   - Under **Token**, copy your existing bot token into `DISCORD_TOKEN` in `.env`. If you no longer have it, use **Reset Token** and copy the new token immediately. Resetting invalidates the old token and disconnects any other app using it.
   - Leave the **Presence**, **Server Members**, and **Message Content** privileged intents off; this bot does not need them.
   - Leave **Requires OAuth2 Code Grant** off. **Public Bot** is optional: turn it off if you do not want others to install your app. Save any changes.
   - The **Bot Permissions** section on this page is a permissions calculator; selecting boxes there alone does not grant the bot access to a server. Configure the install permissions in the next step.
4. Open **Installation** in the sidebar:
   - Under **Installation Contexts**, enable **Guild Install**. User Install is not needed for this server bot.
   - Under **Install Link**, select **Discord Provided Link**.
   - Under **Default Install Settings** for **Guild Install**, add the `applications.commands` and `bot` scopes.
   - In its **Permissions** menu, select **View Channels**, **Send Messages**, and **Embed Links** so the bot can be used in the intended channels and display Skylander cards. Do not select **Administrator**. Save changes.
5. Copy the install link from **Installation**, open it in your browser, choose **Add to server**, select your server, and authorize. You need permission to manage that server. If the bot is already installed, check its server role and channel permissions instead; channel overrides can block access even when the role allows it.
6. In Discord, enable **User Settings > Advanced > Developer Mode**. Right-click your server icon and choose **Copy Server ID**; paste it into `DISCORD_GUILD_ID` in `.env`. To restrict the bot to yourself, right-click your profile, choose **Copy User ID**, and put it in `DISCORD_OWNER_ID`; otherwise leave that field blank. The same user ID selects your collection in the dashboard.
7. In a terminal in this project folder, run `npm run register-commands` (or `npm.cmd run register-commands` if PowerShell blocks npm). **This replaces all guild commands for this application in the configured server.** Run it again if you change the server ID or the command definitions.
8. Run `npm start` (or `npm.cmd start`), wait for the Discord connection message, and try `/skylander lookup`: type `Spyro` and **choose the desired game from autocomplete** in a channel the bot can access. The bot must remain running to respond. Replies are visible only to the person who ran the command.

Keep `.env` and the bot token private; do not paste them into chat or commit them. If a token is exposed, reset it in the Developer Portal and update `.env`. This bot uses Discord's Gateway connection, so it does not need an Interactions Endpoint URL, public web server, or privileged intents.

If `/skylander` does not appear, verify the application and server IDs, the install scopes, server/channel permissions, and the registration output; then restart Discord and try again. Discord's [bot setup guide](https://docs.discord.com/developers/quick-start/getting-started) and [ID instructions](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID) have screenshots.

## Using the tracker

- Search the catalogue in the dashboard, filter by game, type or variant, and add figures, items, crystals, or vehicles. Change quantities or set a quantity to zero to remove an entry. Use **Image URL** on a saved entry to set an HTTPS image URL you have permission to use.
- Your collection is paginated and can be sorted by recently added, oldest added, or name. Adding another copy or increasing a quantity moves that entry to the newest position; reducing a quantity does not. Merge imports treat incoming entries as newly added in file order; replace imports retain the file's order. Older collections use their saved order, since past duplicate additions were not recorded.
- `/skylander lookup`, `/skylander random`, `/skylander add`, `/skylander set`, and `/skylander list` provide the same core collection operations in Discord. Start typing a name and choose the matching game and variant from autocomplete. Exact case-insensitive names work when unambiguous; figure IDs and legacy numeric IDs also work. `/skylander list` supports pages.
- Export downloads the selected user's current collection as JSON. Import a previously exported file, choose **merge** or **replace**, preview the result, and confirm. Merge **adds** quantities for matching IDs; importing the same file twice adds them twice. Replace first saves a backup of that user's previous collection. The preview must be repeated if the collection changes before confirmation.

Data is in `data\collections.json`; replacement backups are in the same folder and named with the user ID. To restore a backup, import it in replace mode for the appropriate user. Back up this folder independently. JSON writes are serialized and atomically replaced **within one running app process**; do not run multiple instances against the same data file or edit it while the app is running. Invalid or unreadable data is reported rather than silently reset.

## Read-only portal scanning

The dashboard can scan a PS3/PS4 Traptanium Portal of Power connected to the same computer. This was tested on Windows with the portal using an existing `libusbK` driver; other drivers, operating systems, and portal models have not been verified. If access fails, close games or other programs using the portal. Do not change USB drivers without understanding the impact on other software.

Open your collection, put one figure on the portal, and select **Scan portal**. The app activates and queries the portal but never writes to the figure. It suggests matches using the toy type and variant IDs, when available. Check the figure and game and select **Save match**, or search the catalogue manually. These are suggestions, not guaranteed identifications: some physical variants share IDs, and the ID database or catalogue can be incomplete. Subsequent scans show your saved match. Selecting **Add one to collection** is a separate action; scanning or matching alone never changes quantities.

For example, regular and employee-edition LightCore Prism Break share an ID. Choose the version you physically own; the scan cannot distinguish them. If a figure's variant ID is not in the database (some figures set extra bits), the app falls back to figures with the same toy type and era and labels them as approximate.
The scanner's Ghost Pirate Swords suggestion corresponds to the catalogue entry named Ghost Swords.

The offline ID data comes from [Portal Master Vault](https://github.com/PinkLemonade45/Portal-Master-Collection-Vault) at commit `5daa5be244a938049bf5752cadfada6e0f4cb0f3`; the unmodified catalogue files and Apache-2.0 licence are in `vendor\portal-master-vault`. The Skylanders NFC resource links to other ID tools, but its linked ID list does not state a licence, so it is not bundled. Figures that exist in the ID data but not in the upstream catalogue can be added to `vendor\supplemental-figures.json` (currently Dark Mega Ram Spyro, which replaces upstream's duplicate "Dark Spyro" Swap Force entry and uses its picture).

Scan one figure at a time. A SWAP Force figure presents two tags (top and bottom halves); the app reads both and suggests the figure only when the halves belong together (for example Jade Fire Kraken top and bottom). Mixed halves are reported rather than guessed. SWAP Force matches are not saved to `tag-mappings.json`, because the halves can be swapped; choose the figure and use **Add one to collection**. Three or more tags are rejected. The tag identifier is used to recognize individual physical tags, not as a guaranteed unique or tamper-proof identifier.

Matches are stored per user in `data\tag-mappings.json`. Collection export and import do **not** include them. Back up and restore the whole `data` folder separately if you want to keep matches, and stop the app before restoring it.

## Catalogue and images

The bundled [SkylandersApi](https://github.com/MatteoBernard/SkylandersApi) snapshot contains 582 figure entries, including variants, items, crystals/traps, and vehicles, plus details for 183 characters. This is local data, not a live API, and it may still be incomplete. Character details are shown only when the figure name exactly matches a character name; figure images are linked from the source repository and require internet access. Images are loaded from their hosts by the browser or Discord; they are not stored in the collection JSON file, which holds only their URLs.

The user confirmed permission to use the SkylandersApi material. Its repository does not state a licence; obtain the necessary permission before sharing or redistributing its data or images.

Existing collections and exports remain readable. Older numeric-ID character entries stay unchanged because they do not identify a particular game or variant. Newly added figure entries have separate `fig-...` IDs derived from their name, game and category; they do not automatically merge with older entries, even if the names match. To replace a legacy entry, add the correct figure, transfer its quantity manually, and then remove the legacy entry. Export a backup first. Older versions of this app cannot read the new figure IDs.

The clone is in `vendor\skylander.js`; its `getSkylanderRandom.js` import has been corrected to match the actual `getSkylanderById.js` filename on case-sensitive systems. It retains the upstream MIT licence. This is a separate Git clone with an uncommitted local fix: preserve that directory and its change when copying or versioning the app, and re-check the fix if updating the clone. The dependency is installed from this local directory, not downloaded from npm.

## Tests

Run `npm test`. Tests use temporary directories and mocked portal devices; they do not touch your collection, connect a Discord bot, or communicate with a physical portal.
