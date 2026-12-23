# Final Whistle

A complete browser-based football strategy card duel, with online private rooms, Coach AI practice and a separate database-backed Ranked Club. Built with Node 20+ and vanilla JavaScript; the only runtime dependency is the PostgreSQL driver.

## Run

```sh
npm start
# Open http://localhost:3000
npm test
npm run simulate -- 500
```

Choose **Quick Match** (6 possessions, 2 uses per card and no forced rotation), **Tactical Match** (12 possessions and the original 3-use rotation), or **Penalties only**. Friendly modes support private rooms and Coach AI practice. A separate **Ranked Season** uses only the player's unlocked 12-card collection squad against Coach AI. For a two-person game, create a room and share its link. Each browser tab keeps its own session, so two tabs can also test a match. Refresh resumes that tab's match. Practice uses the same server rules as multiplayer.

## Implemented rules

- 50 distinct peak-version cards. Each squad contains 3 forwards, 3 midfielders, 4 defenders and 2 keepers. No duplicates across squads. Total OVR and each category's OVR gap are at most 8.
- A server coin toss decides the first attacker. Twelve alternating possessions; six attacks and six defences each.
- Tactical matches: three uses per card, with a **must-play constraint**: if a card has as many uses left as eligible turns remaining, it must play now. This guarantees all 36 uses per squad can be spent without a deadlocked final turn.
- Explicit Finisher, Creator and Runner roles; mandatory two defenders plus goalkeeper. During lineup selection, drag a pool card onto a role or drag filled role cards to swap positions. On touch screens, tap two filled roles to swap. Double-click / quickly tap a filled role twice to clear it; clicking an assigned pool card again also removes it. Natural-role modifiers, formation bonus, overlapping senior club and international career windows, centre-back/full-back shape, marker matchups and goalkeeper matchup.
- Quick matches use a two-use cap with no must-play rotation, so players can repeat favourites. Tactical and Ranked matches retain three uses and the original rotation.
- Each card has a special ability. Managers choose activations before revealing. An activated ability is consumed when the possession resolves, whether its trigger succeeds or fails. The selection screen labels each ability as will trigger, can't trigger in this role, or depends on the opponent. Armed cards show an on-card status and expected bonus; resolved lineup slots and the replay show the exact `+2` / `+3` outcome or `NOT TRIGGERED · USED` beside the player.
- Both lineups remain secret until committed. The defender then assigns two different markers. One attacker stays unmarked. Both players review the full result before the next possession.
- Full-time ties and the Penalties only mode use alternating kicks, early clinching, then sudden death. On each kick the shooter commits a taker and aim; the defender commits a keeper and dive. Resolve that single kick, review the result, then swap roles. Five attempts each; sudden-death wins require equal attempts. All six takers must be used before reuse. Normal charges and abilities are suspended. Penalties are probabilistic; normal possessions are deterministic.
- Look and feel: card frames by tier (Gold, Elite, Legend, Icon, with a moving shine on Legend and Icon), club crests on the scoreboard and a score pop when a goal goes in, a VS kick-off card after the deal, a full-screen GOAL!, SAVED! or BLOCKED! moment after each possession and kick, mode tiles and difficulty pills on the home page, and a collection with tier progress, owned and locked filters and sorting.
- Match presentation: a card shuffle and deal animation opens each match and rematch (skippable, and off when the device asks for reduced motion), squad cards land one by one, and revealed lineups flip over. Defenders pick markers by tapping attackers, penalties use tappable taker cards and a three-zone goal, abilities arm with one tap, and an invitation link opens a join card for that room. The club panels (spin, packs, missions, leaderboard, achievements) appear after sign-in.
- Three Coach AI difficulties (Rookie, Pro, Legend) that differ in lineup choice, ability arming and marking, simplified match result summaries with expandable calculations, illustrated goal/save/block replays, visible ability bonuses above the player in the replay and result lineup, match journal, searchable collection, attribute/ability inspector, chemistry explanations, lineup suggestions, rematches, mobile layout and reconnect handling.
- Database-backed Ranked Club: account registration/sign-in, a 12-card starter collection, owned-card squad management (3 F / 3 M / 4 D / 2 GK), XP and manager levels, rating, win/loss record, win streaks, daily missions, daily prize wheel, player packs with animated three-card reveals, collection completion achievements, weekly leaderboard, Player of the Match, and per-card mastery XP/levels from appearances, goals, defensive stops and successful abilities.

## Training and divisions

- **Training:** open an owned player in the collection and spend coins to raise their training level (300 coins × the current level, up to level 10). Levels 4, 7 and 10 give that card +1, +2 and +3 on every attribute in Ranked matches only. Trained cards show a TRAINED badge in the match.
- **Divisions:** Ranked rating places you in Division 10 up to the Elite Division. Reaching a division for the first time pays a one-off coin reward (300 to 3,000 coins), shown on the match rewards screen. Migration `003_progression.sql` stores the best division reached.
- **Pick my best 12:** the Ranked squad dialog can fill your squad with your highest-rated players in one tap.

## Roblox version

The Old game is also ported to Roblox, in [`roblox/`](roblox/README.md). Download `roblox/FinalWhistle.rbxlx`, open it in Roblox Studio and press Play. The README there explains how to publish it.

## Updated version (beta)

A switch at the top of the page moves between **Old**, the game as it was, and **Updated** at `/v2/`. Updated is **Push the ball**, a faster, simpler match:

- The pitch has five zones, and the ball starts in midfield. Each duel, both managers play one outfield card in secret.
- The side with the ball adds its card's ATK, plus 6 for being on the ball. The other side adds DEF. The higher number wins, and a tie goes to the defence.
- Win with the ball and it moves one zone toward goal. Win in the rival's box and it's a goal, then the other side kicks off. Lose and the rival takes the ball where it is.
- The keeper helps whoever defends their own box, with +2 to +4. Abilities add +2 in their moment, and playing two linked teammates in a row adds +2.
- Each card plays up to 3 duels and can't play two in a row. There are 16 duels, about 2 to 3 goals a match. Level at full time goes to penalties.
- **Squad chemistry:** every link to a squadmate who shared a club or national team gives that card +1 OVR, up to +3. The squad view draws each link on the pitch and shows the team OVR with and without chemistry.

**Your club in Updated:** sign in with the same account as the Old game (same coins, collection, rating and missions). *My club* shows your Ranked squad on a pitch: tap a player to swap them for one from your collection, with each option sorted by the team OVR it gives you, or tap *Best chemistry* to find the strongest linked squad. *Packs* sells the same packs and daily market, and every card shows how many links it has with your squad. *Play Ranked* uses your saved squad, with training levels added on top of chemistry, and pays the same rating, coins, missions and achievements.

The rules are in `public/v2/rules.js`, the rooms are in `v2-server.js` under `/api/v2/`, and the page is in `public/v2/`. The Old game's files and API are unchanged apart from the switch.

## Player cards

There are 150 cards: the original 50 with licensed photos, and 100 added in v3.0 (30 forwards, 29 midfielders, 26 defenders and 15 goalkeepers, from Beckenbauer and Van Basten to Yamal and Musiala). The new cards show a badge with the player's initials until licensed photos are added. Chemistry is rebuilt from every card's club and national-team windows, so the new players link with the original 50 (for example Eto'o with Messi, or Bergkamp with Henry at Arsenal). With the bigger pool, the defence baseline is 3 instead of 4, which keeps about half of attacks scoring.

## Load speed

Text files (HTML, JS, CSS and the card list) are compressed with Brotli or gzip once at startup and served with an ETag, so a repeat visit only revalidates. JSON replies over 1 KB, including the match state that is polled during play, are gzipped. Player photos are cached for a week. The page preloads its JavaScript modules so they download in parallel. Static files are held in memory, so restart the server after editing them.

## Achievements and leaderboard

- **Achievements:** twelve club milestones, from First Whistle (200 coins) to Full Album (3,000 coins). Each pays its coins once, the first time it's earned, whether in a match, in the shop, from training or from a weekly event. Locked achievements show progress, like 4 / 10 wins.
- **Full leaderboard:** "Full leaderboard" under the weekly table opens This week (by wins) and All time (by rating), with medals for the top three and your own row added if you're outside the top 25.

## Tutorial, settings and accessibility

- **First-match tutorial:** a short tip appears for each phase of your first match (attacking, defending, marking, results, penalties, full time). "Got it" moves on and "Skip tutorial" turns it off. Settings can show it again.
- **Settings (⚙):** match sounds, reduce motion (skips the deal, intro and goal animations even if the device doesn't ask for it) and the tutorial.
- **Keyboard:** Tab moves between cards and buttons, Enter or Space picks, and Escape skips the deal, the intro and pack reveals. Focus is always outlined.
- **Phones:** the top bar wraps onto two rows and the menu scrolls sideways.

## Sounds and match stats

- **Sounds:** whistles at kick-off and full time, a crowd roar for goals, a thud for saves, card flicks during the deal and chimes for pack reveals and training. They are made in the browser with the Web Audio API, so there are no audio files. The speaker button in the top bar mutes them, and the choice is remembered on that device.
- **Match stats:** the full-time screen shows a possession-by-possession timeline, side-by-side bars for goals, attacks, conversion, attack and defence power, stops, abilities and chemistry, and who finished each goal.

## Weekly events

The shop's **Weekly events** tab lists five Ranked objectives that reset every Monday: play 5 matches (600 coins), win 3 (Standard Pack), score 10 goals (800 coins), keep 2 clean sheets (Premium Pack) and win 8 (Icon Pack). Each reward is claimed once per week. Forfeited matches don't count. Migration `004_weekly.sql` adds the progress table.

## Coins and the shop

Signed-in managers earn coins by playing: 300 for a Ranked win or 120 for a loss, plus 20 per goal, 75 for each daily mission and 250 for each new Manager Level. Leaving a Ranked match early earns nothing. New and existing accounts start with 1,000 coins. There are no real-money purchases.

The shop (header button, coin balance or the club panel) sells three packs and a daily market. Prices, tiers and odds live in `public/economy.js`, which the server uses to charge and draw and the browser uses to display.

- Tiers by OVR: Icon 97+, Legend 96, Elite 94–95, Gold up to 93.
- Standard Pack (1,200): three players, 60% Gold, 30% Elite, 8% Legend, 2% Icon per card.
- Premium Pack (3,000): four players, the first one Elite or better.
- Icon Pack (7,500): one player, 75% Legend, 25% Icon.
- Daily market: six players chosen from the date, always including a Legend or Icon, priced by tier (Gold 1,500, Elite 3,000, Legend 6,000, Icon 12,000). Players you own can't be bought.
- Duplicates from packs are sold automatically: Gold 150, Elite 300, Legend 600, Icon 1,200.

Purchases run in one database transaction that locks the profile, so two purchases at once can't spend the same coins twice. Every purchase is recorded in `fw_shop_purchases`. Opening a pack plays a reveal in the colour of the best card, with the best card turned over last.

## Scoring contract

`public/engine.js` is the pure shared rules implementation. Browser previews and the server use the same functions. The server validates and resolves every action.

Attack = 0.40 Finisher + 0.35 Creator + 0.25 Runner + chemistry (cap 4) + shape + attack abilities.

Defence = 0.275 Defender 1 + 0.275 Defender 2 + 0.45 Keeper + chemistry (cap 2) + shape + defence abilities + organised-defence baseline (4).

The tuning values live in `BALANCE` in `public/engine.js` (defence baseline 4, marker divisor 3, per-duel cap ±4, matchup cap ±8). With these values about half of attacks score in simulated matches, and the defender's choice of markers decides roughly a third of possessions. A test fails if the goal rate drifts out of range.

Role stat weights and natural-position modifiers are displayed in the in-game playbook. The marker comparisons depend on the marked role; finisher duels include aerial and physical attributes. Each duel is the weighted stat difference divided by 3, capped at ±4. The goalkeeper matchup compares 60% finishing + 40% composure to 60% reflexes + 40% positioning, divided by 10 and capped at ±2. Marker terms, keeper term and matchup abilities sum to one modifier capped at ±8.

Margin = attack − defence + matchup, rounded to three decimal places to remove floating-point tie noise. A positive margin scores; zero favours defence. No bonus is counted twice. UI scores round to one decimal; the journal/API retains three decimals.

Penalty stat advantage = (0.55 FIN + 0.45 COM − 0.55 REF − 0.45 GK_POS)/200. A correct dive gives goal chance clamp(0.15 + advantage, 0.05, 0.25): 85% save chance at equal stats, bounded at 75–95%. A different dive gives goal chance clamp(0.76 + advantage, 0.25, 0.95). The result and kick history show both goal and save probabilities. The server uses cryptographic randomness. One kick resolves only after the shooter and defender commit their role-specific choice. Both managers acknowledge its result before the next kick; hidden directions are never exposed before resolution.

## Data

Ratings, OVR and peak versions are hand-authored **gameplay estimates**, not official or empirically validated football statistics. OVR is a squad-deal label; individual attributes decide gameplay. New cards have distinct profiles rather than copied attribute templates. All 50 cards include locally bundled Wikimedia photos with six prominent attributes. Author, original source and license are visible in each card inspector and recorded in `PHOTO_CREDITS.md`. Photos may show a different season from the fictional peak rating. Photo licenses apply independently of game code; images were resized and converted to WebP. To refresh assets, run `python scripts/fetch-player-photos.py` with Pillow installed. No image network requests are needed during gameplay.

Chemistry is generated by comparing every unordered pair among all 50 cards (1,225 checks) against month-level windows for shared senior club teams and senior national teams. Every overlapping pair receives a link; pairs without any shared window remain zero. Link strength is a game-design bonus (+1 for shorter overlap, +2 for 18+ months), not a measured player partnership. Career-window sources and gap handling are documented in `data/chemistry-sources.md`. Chemistry strengths are design values, not measured partnership statistics.

## Verification

`npm test` checks formulas, zero-margin outcomes, matchup counters, ability triggers and successful-trigger-only consumption, illegal selections, hidden information, exhaustion, 1,000 balanced drafts, 500 complete tactical matches, six-possession Quick matches, Ranked squad composition and result persistence, daily-spin/pack/mission/leaderboard/achievement UI, alternating penalty choices, result acknowledgement, early clinching/sudden death, penalty-only rooms/rematches, bot play, all 50 local portraits with credits, and the complete two-client HTTP lifecycle. `scripts/simulate.js` runs legal greedy lineups and best defensive marking to report scoring and first-attacker outcomes. These are regression/balance checks, not a substitute for human playtesting.

## Database-backed Ranked Club

The server uses PostgreSQL via the `pg` driver. Set `DATABASE_URL` to enable account registration/sign-in, owned card collections, Ranked squad validation, XP/levels, rating, records/streaks, daily missions, daily reward spins, pack inventory/openings, achievements, weekly leaderboard data, match MVPs and per-card mastery. Manager XP raises the Ranked level by one each time another 250 XP is earned; each level-up unlocks one random player card while locked cards remain. XP does not directly alter player attributes, match calculations or rating. The server applies `migrations/001_initial.sql` idempotently during startup. Daily spin and mission resets use `APP_TIME_ZONE` (defaults to `Asia/Kolkata`) so the reward day follows the configured product timezone. If `DATABASE_URL` is absent, Quick/Tactical/Penalties friendly modes still work; account and Ranked APIs return a clear 503 instead of pretending progress is persistent.

Passwords are stored as salted scrypt hashes. Session tokens are random, 30-day tokens stored hashed in the database. Ranked squads are validated server-side against the account's owned cards. Ranked rewards are written transactionally and are idempotent per match. Rating change depends on the Coach AI difficulty (Rookie +6 / −14, Pro +16 / −12, Legend +26 / −8). Leaving a Ranked match, or abandoning it until the room expires, records a loss with no match XP and does not count toward daily missions. Card mastery tracks Ranked appearances, goals, defensive stops and activated abilities.

## Deploy on Render with Neon Postgres

Recommended low-cost setup: keep the Node web service on Render and use Neon Postgres for persistent game data. Render's free Postgres databases expire after 30 days, so they are not a good home for a player collection or Ranked profile that should last. Neon Free currently includes 1 GB of Postgres storage per project, 100 CU-hours per project per month and 5 GB of public network transfer per project per month; compute scales to zero after 5 minutes of inactivity. This is a good fit for a small hobby-game prototype, but usage limits apply and the free tier is not a production SLA.

1. Create a free PostgreSQL project in Neon (Singapore is a practical region for players in India).
2. In Neon, open **Connect** and copy the pooled connection string (the hostname includes `-pooler`). Keep `sslmode=require` in the URL.
3. In the Render service for Final Whistle, open **Environment** and add `DATABASE_URL` with that connection string. Leave `PG_POOL_MAX` at `5` initially and set `APP_TIME_ZONE=Asia/Kolkata` for the daily reset.
4. Redeploy the Render service. At startup the app creates/updates the required tables. Check `/health`; it should return `database: true` and `version: "2.4"`.
5. Create a manager account in Final Whistle. Ranked, spins, packs, missions, achievements, card mastery and the weekly leaderboard are then account-backed across browsers/devices.

`render.yaml` declares `DATABASE_URL` with `sync: false` so the secret is added in Render's Environment UI rather than committed to Git. Never commit `.env` or a live database URL. `.env.example` shows the expected local-development variables. Local development can use the same Neon URL in a private `.env` file.

Use **one Render web-service instance** for now. Live match rooms remain in server memory: a restart/deploy clears active rooms, and rooms expire after two hours without activity. Ranked accounts, cards, XP, rating, rewards, mastery and match history persist in PostgreSQL. Ranked currently plays against Coach AI; online PvP ranked matchmaking is not included yet. The weekly leaderboard ranks managers who have completed Ranked matches.

Security settings:

- The database connection always verifies the server's TLS certificate. Neon's certificates come from a public authority that Node already trusts, so a Neon URL with `sslmode=require` (or `sslmode=verify-full`) needs nothing else. For a provider with a private certificate authority or a self-signed certificate, put its PEM certificate in `PG_CA_CERT`, or `sslmode=require` will refuse to connect. `sslmode=prefer` and `allow` don't force TLS.
- Set `CLIENT_IP_HEADER=true-client-ip` on Render (already in `render.yaml`) so the room and sign-in limits count each player separately. Render's edge rewrites that header with the real address, and the server reads it only from requests that come through a private proxy address. Without it, every player behind Render's proxy shares one limit.
- Failed sign-ins are limited to 8 per username from each address and 30 per address in 15 minutes, and new accounts to 5 per address per hour.
- Players only see messages written for them. Unexpected errors return a generic message with a short reference, and the full error is written to the server log under that reference.
- A finished Ranked result is saved in the background, so a slow or failing database can't freeze the end-of-match screen. A failed save goes into a retry queue that tries every 15 seconds for up to an hour, even after a rematch or after the player leaves, and a match is never counted twice.

Session tokens are kept by the browser and sent only in POST bodies, never invitation links. Mutations reject stale match/turn identifiers, cross-origin browser requests, oversized bodies and unauthorized players. The included room-creation rate cap is a basic safeguard; a public competitive launch should add distributed rate limiting, stronger abuse monitoring, automated backups and a proper matchmaking service.