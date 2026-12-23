// Final Whistle "Updated" rules: Push the ball. Pure functions shared by the server and the page.
// Each duel both managers play one card in secret. The side with the ball adds ATK, the other side DEF.
// Win with the ball and it moves one zone toward goal; win in the box and it's a goal.
// Win without the ball and you take it where it is.
export const ZONES = 5; // 0 and 4 are the boxes. Side 0 attacks toward 4, side 1 toward 0.
export const RULES = {duels: 16, kickoff: 2, push: 6, comboBonus: 2, rest: 1, uses: 3, chemPerLink: 1, chemCap: 3};
export const ZONE_NAMES = ['Box', 'Final third', 'Midfield', 'Final third', 'Box'];

const r = n => Math.round(n);
// The numbers on the card face, worked out from the full attributes.
export function face(c) {
  const s = c.stats;
  const atk = c.category === 'G' ? r(.3 * s.passing + .3 * s.composure + .4 * s.vision) - 30
    : r(.35 * s.finishing + .2 * s.attacking_positioning + .15 * s.composure + .15 * s.dribbling + .15 * s.pace);
  const def = c.category === 'G' ? r(.4 * s.reflexes + .25 * s.gk_positioning + .2 * s.one_on_one + .15 * s.handling)
    : r(.3 * s.tackling + .3 * s.marking + .25 * s.awareness + .15 * Math.max(s.strength, s.pace));
  return {atk, def};
}

// Squad chemistry, FC Mobile style: every link to a squadmate (shared club or national
// team) adds +1 to a card's rating in this squad, up to +3.
export function squadChemistry(cards, chemistry) {
  const key = (a, b) => [a, b].sort().join(':');
  const links = [];
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
    const c = chemistry[key(cards[i].id, cards[j].id)];
    if (c) links.push({a: cards[i].id, b: cards[j].id, value: c.value, reason: c.reason});
  }
  const boost = Object.fromEntries(cards.map(c => [c.id, Math.min(RULES.chemCap, links.filter(l => l.a === c.id || l.b === c.id).length * RULES.chemPerLink)]));
  const base = cards.reduce((s, c) => s + c.ovr, 0) / (cards.length || 1);
  const total = cards.reduce((s, c) => s + c.ovr + boost[c.id], 0) / (cards.length || 1);
  return {links, boost, ovr: Math.round(base * 10) / 10, boostedOvr: Math.round(total * 10) / 10, chem: Object.values(boost).reduce((s, x) => s + x, 0)};
}

// Where the ball is, seen from one side: 'own' box, 'deep', 'mid', 'attack' or 'box' (the rival's box).
export function zoneFor(x, side) { const d = side === 0 ? x : ZONES - 1 - x; return ['own', 'deep', 'mid', 'attack', 'box'][d]; }
export const goalZone = side => side === 0 ? ZONES - 1 : 0;
export const step = side => side === 0 ? 1 : -1;

// Abilities trigger on their own when their moment comes, each worth +2.
const AUTO = {
  finish: x => x.attacking && x.zone === 'box',
  aerial: x => x.attacking && x.zone === 'box',
  burst: x => x.attacking && (x.zone === 'deep' || x.zone === 'own'),
  control: x => x.attacking && x.zone === 'mid',
  vision: x => x.attacking && x.zone === 'mid',
  engine: x => x.attacking && x.zone === 'attack',
  leader: x => !x.attacking && x.zone === 'own',
  recovery: x => !x.attacking && x.zone === 'deep',
  sweeper: x => !x.attacking && x.zone === 'own',
  reflex: x => !x.attacking && x.zone === 'own'
};
export const AUTO_TEXT = {
  finish: '+2 shooting in the box', aerial: '+2 shooting in the box', burst: '+2 breaking out from deep',
  control: '+2 carrying the ball through midfield', vision: '+2 passing through midfield', engine: '+2 attacking the final third',
  leader: '+2 defending your box', recovery: '+2 defending your final third', sweeper: '+2 defending your box', reflex: '+2 defending your box'
};
export const abilityBonus = (c, attacking, zone) => (AUTO[c.ability]?.({attacking, zone}) ? 2 : 0);

// The keeper helps whoever defends the box: +2, or +3 or +4 for the best keepers (DEF 90 and 94 or more).
export const keeperHelp = k => k ? 2 + (face(k).def + (k.boost || 0) >= 90) + (face(k).def + (k.boost || 0) >= 94) : 0;

// One card's strength in a duel. prev is the card the same manager played in their last duel.
export function power(card, {attacking, zone, prev, keeper, chemistry}) {
  const f = face(card), parts = [];
  const base = attacking ? f.atk : f.def; parts.push({label: attacking ? 'ATK' : 'DEF', value: base});
  if (card.boost) parts.push({label: 'Squad OVR+', value: card.boost});
  const combo = prev && prev.id !== card.id && chemistry[[prev.id, card.id].sort().join(':')] ? RULES.comboBonus : 0;
  if (combo) parts.push({label: 'Link with ' + prev.name, value: combo});
  const ab = abilityBonus(card, attacking, zone); if (ab) parts.push({label: AUTO_TEXT[card.ability], value: ab});
  if (attacking) parts.push({label: 'On the ball', value: RULES.push});
  if (!attacking && zone === 'own') { const k = keeperHelp(keeper); if (k) parts.push({label: 'Keeper ' + keeper.name, value: k}); }
  return {total: parts.reduce((s, p) => s + p.value, 0), parts};
}

// Settle one duel. ball = {x, side} where side has the ball. Ties go to the defence.
export function duel(ball, att, def, ctx) {
  const zA = zoneFor(ball.x, ball.side), zD = zoneFor(ball.x, 1 - ball.side);
  const a = power(att.card, {attacking: true, zone: zA, prev: att.prev, chemistry: ctx.chemistry});
  const d = power(def.card, {attacking: false, zone: zD, prev: def.prev, keeper: def.keeper, chemistry: ctx.chemistry});
  const won = a.total > d.total;
  let next, goal = false;
  if (!won) next = {x: ball.x, side: 1 - ball.side};
  else if (ball.x === goalZone(ball.side)) { goal = true; next = {x: RULES.kickoff, side: 1 - ball.side}; }
  else next = {x: ball.x + step(ball.side), side: ball.side};
  return {won, goal, attack: a, defense: d, margin: a.total - d.total, zone: zA, from: ball, to: next};
}

// Penalty: a guessed corner is saved unless the taker is far better than the keeper.
export const SIDES = ['left', 'centre', 'right'];
export function penalty(taker, keeper, aim, dive) {
  if (aim !== dive) return {goal: true, saved: false};
  const goal = face(taker).atk + (taker.boost || 0) - (face(keeper).def + (keeper.boost || 0)) >= 6;
  return {goal, saved: !goal};
}

// Bot choice: usually its strongest rested card for the job, sometimes the second, so it isn't predictable.
export function botPick(cards, attacking, rnd = Math.random) {
  const v = c => (attacking ? face(c).atk : face(c).def) + (c.boost || 0);
  const s = [...cards].sort((a, b) => v(b) - v(a));
  return (rnd() < .3 && s[1] ? s[1] : s[0]).id;
}
