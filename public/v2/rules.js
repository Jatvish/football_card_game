// Final Whistle "Updated" rules. Pure functions shared by the server and the page.
// One guess each turn: the attacker picks a lane, the defender guesses it.
export const LANES = ['left', 'centre', 'right'];
export const RULES = {turns: 6, laneBonus: 3, guessBonus: 6, linkBonus: 2, baseline: -5, chemPerLink: 1, chemCap: 3};

const r = n => Math.round(n);
// The four numbers on the new card face, worked out from the full attributes.
export function face(c) {
  const s = c.stats;
  const atk = c.category === 'G' ? r(.3 * s.passing + .3 * s.composure + .4 * s.vision) - 30
    : r(.35 * s.finishing + .2 * s.attacking_positioning + .15 * s.composure + .15 * s.dribbling + .15 * s.pace);
  const def = c.category === 'G' ? r(.4 * s.reflexes + .25 * s.gk_positioning + .2 * s.one_on_one + .15 * s.handling)
    : r(.3 * s.tackling + .3 * s.marking + .25 * s.awareness + .15 * Math.max(s.strength, s.pace));
  const lane = /^(LW|LB|LM|LWB)$/.test(c.position) ? 'left' : /^(RW|RB|RM|RWB)$/.test(c.position) ? 'right' : 'centre';
  return {atk, def, lane};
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

// Abilities now trigger on their own when their condition holds.
const AUTO = {
  finish: (x) => x.role === 'shooter' && x.side === 'attack' && 2,
  aerial: (x) => x.role === 'shooter' && x.lane === 'centre' && 2,
  control: (x) => x.side === 'attack' && x.guessed && 2,
  burst: (x) => x.side === 'attack' && !x.guessed && 2,
  vision: (x) => x.role === 'helper' && 2,
  engine: (x) => x.side === 'attack' && 1,
  leader: (x) => x.side === 'defense' && x.guessed && 2,
  recovery: (x) => x.side === 'defense' && x.cardLane === x.lane && 2,
  sweeper: (x) => x.role === 'keeper' && !x.guessed && 2,
  reflex: (x) => x.role === 'keeper' && x.guessed && 2
};
export const AUTO_TEXT = {
  finish: '+2 when shooting', aerial: '+2 shooting through the centre', control: '+2 in attack when the lane is guessed',
  burst: '+2 in attack when the lane is open', vision: '+2 as the helper', engine: '+1 in attack',
  leader: '+2 in defence when the lane is guessed', recovery: '+2 defending their own side', sweeper: '+2 in goal when the lane is open',
  reflex: '+2 in goal when the lane is guessed'
};

// Settle one attack. attack = {shooter, helper, lane}, defense = {defender, keeper, lane}; cards carry .boost (squad OVR+).
export function resolve(attack, defense, chemistry) {
  const guessed = attack.lane === defense.lane, events = [];
  const f = c => face(c), pk = (a, b) => [a.id, b.id].sort().join(':');
  const ability = (c, role, side) => {
    const fn = AUTO[c.ability]; const v = fn ? fn({role, side, guessed, lane: attack.lane, cardLane: f(c).lane}) || 0 : 0;
    if (v) events.push({id: c.id, name: c.name, ability: c.ability, value: v, side});
    return v;
  };
  const sh = attack.shooter, he = attack.helper, de = defense.defender, ke = defense.keeper;
  const aLink = chemistry[pk(sh, he)] ? RULES.linkBonus : 0, dLink = chemistry[pk(de, ke)] ? RULES.linkBonus : 0;
  const laneFit = f(sh).lane === attack.lane ? RULES.laneBonus : 0;
  const atk = .65 * (f(sh).atk + (sh.boost || 0)) + .35 * (f(he).atk + (he.boost || 0)) + aLink + laneFit + ability(sh, 'shooter', 'attack') + ability(he, 'helper', 'attack');
  const def = .55 * (f(de).def + (de.boost || 0)) + .45 * (f(ke).def + (ke.boost || 0)) + dLink + (guessed ? RULES.guessBonus : 0) + RULES.baseline + ability(de, 'defender', 'defense') + ability(ke, 'keeper', 'defense');
  const margin = Math.round((atk - def) * 10) / 10;
  return {goal: margin > 0, margin, guessed, attack: Math.round(atk * 10) / 10, defense: Math.round(def * 10) / 10, laneFit: !!laneFit, links: {attack: !!aLink, defense: !!dLink}, events};
}

// Penalty: a guessed corner is saved unless the taker is far better than the keeper.
export function penalty(taker, keeper, aim, dive) {
  if (aim !== dive) return {goal: true, saved: false};
  const goal = face(taker).atk + (taker.boost || 0) - (face(keeper).def + (keeper.boost || 0)) >= 6;
  return {goal, saved: !goal};
}

// Bot choices. rnd is injectable for tests.
export function botAttack(hand, rnd = Math.random) {
  const s = [...hand].sort((a, b) => face(b).atk + (b.boost || 0) - face(a).atk - (a.boost || 0));
  const shooter = s[0], helper = s[1];
  const lane = rnd() < .5 ? face(shooter).lane : LANES[Math.floor(rnd() * 3)];
  return {shooter: shooter.id, helper: helper.id, lane};
}
export function botDefend(defenders, keepers, rnd = Math.random) {
  const best = xs => [...xs].sort((a, b) => face(b).def - face(a).def)[0];
  return {defender: best(defenders).id, keeper: best(keepers).id, lane: LANES[Math.floor(rnd() * 3)]};
}
