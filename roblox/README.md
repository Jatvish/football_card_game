# Final Whistle on Roblox

This is the **Old** game, ported to Roblox: the same 150 cards, chemistry, abilities, marking, Quick and Tactical matches, penalties and Coach AI (Rookie, Pro and Legend). Play Coach AI, or tap **Play someone in this server** to be matched with another player who picks the same mode. Wins show on the player list and are saved between visits. The rules are a line-by-line port of `public/engine.js`.

## Try it in Roblox Studio (Windows or Mac)

1. Download [`FinalWhistle.rbxlx`](FinalWhistle.rbxlx) from this folder. On GitHub, open the file and use the download button.
2. Open Roblox Studio and sign in.
3. Choose **File → Open from File** and pick `FinalWhistle.rbxlx`.
4. Press **Play** (F5). The game opens on its home screen.
5. To try two players, open the **Test** tab, set **Clients and Servers** to 2 players and press **Start**. In both windows, pick the same mode and tap **Play someone in this server**.
6. To save wins while testing in Studio, turn on **Game Settings → Security → Enable Studio Access to API Services**. Without it, wins still count for that session.

## Publish it

1. In Studio, choose **File → Publish to Roblox As…**, then pick **New game** and give it a name.
2. Open **Home → Game Settings**: set the genre, description and icon, and allow phones and tablets under **Basic Info → Devices**.
3. When you're ready for players, set the game to **Public** in **Game Settings → Permissions**, or on the game's page on the Creator Hub.

## How it's built

- `src/shared/Engine.lua`: the rules (scores, marking, abilities, penalties), ported from `public/engine.js`.
- `src/shared/Cards.lua`: every card and chemistry link, generated from `data/players.json`.
- `src/shared/Match.lua`: a match against Coach AI: dealing squads, lineups, marking, results and the shootout.
- `src/server/MatchServer.server.lua`: runs every match on the server so it can't be changed by the client, pairs players who queue for the same mode, and saves wins in a DataStore.
- `src/client/MatchClient.client.lua`: all the screens, drawn in code.

If you use [Rojo](https://rojo.space), `default.project.json` maps the same files into Studio.

After changing players or scripts, rebuild:

```
node scripts/build-roblox-data.mjs
node scripts/build-roblox-place.mjs
```

Checks, which need Python with `lupa` (`pip install lupa`):

```
python3 scripts/check-roblox-engine.py 3000
python3 scripts/roblox-mock/play.py 9
```

The first compares 3,000 random possessions, penalties and lineup rules with the website's engine. The second plays full matches through the real screens with a small mock of Roblox, against Coach AI and between two players.

## Not in this version yet

- Your club, coins and packs from the website. Roblox matches deal random squads, like Quick Match on the website.
- Player photos. Roblox can't show images from the web, so cards show initials. Photos would need uploading to Roblox as decals.
