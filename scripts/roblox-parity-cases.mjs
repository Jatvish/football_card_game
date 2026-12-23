// Random possessions scored by the web engine, for scripts/check-roblox-engine.py to compare with the Roblox port.
import fs from 'node:fs';
import {evaluate, penaltyChance, lineups, requiredCards} from '../public/engine.js';
const db = JSON.parse(fs.readFileSync(new URL('../data/players.json', import.meta.url), 'utf8'));
const by = k => db.cards.filter(c => c.category === k), pick = (a, n) => [...a].sort(() => Math.random() - .5).slice(0, n);
const n = +(process.argv[2] || 3000), cases = [];
for (let i = 0; i < n; i++) {
  const a = pick([...by('F'), ...by('M')], 3), d = [...pick(by('D'), 2), pick(by('G'), 1)[0]];
  const marks = pick([0, 1, 2], 2), activated = [...a, ...d].filter(() => Math.random() < .5).map(c => c.id);
  const r = evaluate(a, d, marks, db.chemistry, activated);
  const aims = ['left', 'center', 'right'], aim = aims[i % 3], dive = aims[(i * 7) % 3];
  const squad = [...pick(by('F'), 3), ...pick(by('M'), 3), ...pick(by('D'), 4), ...pick(by('G'), 2)];
  const uses = Object.fromEntries(squad.map(c => [c.id, Math.floor(Math.random() * 4)]));
  const p = {cards: squad, uses}, kind = i % 2 ? 'attack' : 'defense', cap = i % 3 ? 3 : 2;
  cases.push({a: a.map(c => c.id), d: d.map(c => c.id), marks, activated, r: {margin: r.margin, attack: r.attack, defense: r.defense, matchup: r.matchup, goal: r.goal, keeper: r.keeperMatchup, abilities: r.abilities.map(e => [e.id, e.value, e.target])},
    pen: {taker: a[0].id, keeper: d[2].id, aim, dive, chance: penaltyChance(a[0], d[2], aim, dive)},
    squad: squad.map(c => c.id), uses, kind, cap, required: requiredCards(p, kind, cap).sort(), lineups: lineups(p, kind, cap).length});
}
process.stdout.write(JSON.stringify(cases));
