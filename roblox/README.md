# Final Whistle on Roblox

This is the **Old** game, ported to Roblox: the same 150 cards, chemistry, abilities, marking, Quick and Tactical matches, penalties and Coach AI (Rookie, Pro and Legend). Players walk around a football-themed lobby and choose how to play. The rules are a line-by-line port of `public/engine.js`.

- **1v1 tables**: sit opposite another player and the match starts. There are two tables each for Quick, Tactical and Penalties.
- **Quick Match** and **Ranked**: use the kiosks or the menu, then keep walking around until a rival in the same server joins.
- **Ranked**: a win gives 25 rank points and a loss takes up to 15, from Bronze to Legend.
- **Coach AI**: practise on Rookie, Pro or Legend.
- **Shop**: spend coins earned in matches on titles and trails. They only change how you look.
- **Boards**: the top managers across all servers, and who is in this server and what they are doing.

Wins, coins, rank points and shop items are saved between visits.

## Try it in Roblox Studio (Windows or Mac)

1. Download [`FinalWhistle.rbxlx`](FinalWhistle.rbxlx) from this folder. On GitHub, open the file and use the download button.
2. Open Roblox Studio and sign in.
3. Choose **File → Open from File** and pick `FinalWhistle.rbxlx`.
4. Press **Play** (F5). You start in the lobby.
5. To try two players, open the **Test** tab, set **Clients and Servers** to 2 players and press **Start**. Sit both players at the same table, or tap **Quick Match** in both windows.
6. To save progress while testing in Studio, turn on **Game Settings → Security → Enable Studio Access to API Services**. Without it, progress still counts for that session.

## Publish it

1. In Studio, choose **File → Publish to Roblox As…**, then pick **New game** and give it a name.
2. Open **Home → Game Settings**: set the genre, description and icon, and allow phones and tablets under **Basic Info → Devices**.
3. When you're ready for players, set the game to **Public** in **Game Settings → Permissions**, or on the game's page on the Creator Hub.

## How it's built

- `src/shared/Engine.lua`: the rules (scores, marking, abilities, penalties), ported from `public/engine.js`.
- `src/shared/Cards.lua`: every card and chemistry link, generated from `data/players.json`.
- `src/shared/Match.lua`: a match against Coach AI: dealing squads, lineups, marking, results and the shootout.
- `src/server/MatchServer.server.lua`: runs every match on the server so it can't be changed by the client, pairs players from the queues and tables, and saves profiles in a DataStore.
- `src/server/Lobby.lua`: builds the map: kiosks, tables, shop and boards.
- `src/shared/Shop.lua`: shop items, ranks and match rewards.
- `src/client/MatchClient.client.lua`: the lobby menu, shop and match screens, drawn in code.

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

The first compares 3,000 random possessions, penalties and lineup rules with the website's engine. The second plays full matches through the real screens with a small mock of Roblox, against Coach AI, through the queues and at every table, then checks the shop, boards and saving.

## Not in this version yet

- Matching players across different servers. Quick Match and Ranked pair players in the same server.
- Your club, coins and packs from the website. Coins here are separate. Roblox matches deal random squads, like Quick Match on the website.

## Player photos

Roblox only shows images uploaded to Roblox, so the photos have to be uploaded once to the account that publishes the game. Until then, cards show initials.

1. On the Creator Hub, open **Open Cloud → API Keys** and create a key. Give it the **Assets** API with read and write access, and set it to expire after a day.
2. Save the key in a file called `roblox-api-key.txt` in this repo's folder. It's in `.gitignore`, so it won't be committed.
3. Run `python scripts/upload-roblox-photos.py <your Roblox user id>`. It uploads the 149 photos as decals and writes their ids to `src/shared/Photos.lua`. If it stops, run it again and it carries on.
4. Run `node scripts/build-roblox-place.mjs`, then reopen the place file.

The **Credits** button in the lobby lists each photographer and licence, as the photos' licences ask.

## Checking the screens without Studio

`python3 scripts/roblox-mock/preview.py /tmp/roblox-preview` plays a Coach AI match through the real client and writes each screen as an HTML page, with photos, so you can check the layout in a browser.
