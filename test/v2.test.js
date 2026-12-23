import test from 'node:test';
import assert from 'node:assert/strict';
import {db, draft} from '../game-server.js';
import {createV2} from '../v2-server.js';
import {face, resolve, squadChemistry, penalty, RULES, LANES} from '../public/v2/rules.js';

test('card faces give every card ATK, DEF and a favourite lane', () => {
  for (const c of db.cards) { const f = face(c); assert.ok(f.atk > 0 && f.atk <= 100 && f.def > 0 && f.def <= 100, c.name); assert.ok(LANES.includes(f.lane)); }
  assert.equal(face(db.cards.find(c => c.position === 'LW')).lane, 'left');
  assert.equal(face(db.cards.find(c => c.position === 'RB')).lane, 'right');
});
test('squad chemistry adds +1 per link up to +3 and raises team OVR', () => {
  const barca = db.cards.filter(c => c.connections.some(x => x.team === 'Barcelona')).slice(0, 6);
  const chem = squadChemistry(barca, db.chemistry);
  assert.ok(chem.links.length > 0);
  assert.ok(Object.values(chem.boost).every(b => b >= 0 && b <= RULES.chemCap));
  assert.ok(chem.boostedOvr > chem.ovr);
});
test('guessing the lane makes scoring much harder, and about half of attacks score overall', () => {
  let g = 0, n = 0, gg = 0, gn = 0, og = 0, on = 0;
  for (let m = 0; m < 150; m++) {
    const [A, D] = draft(), ca = squadChemistry(A, db.chemistry), cd = squadChemistry(D, db.chemistry);
    const at = A.filter(c => 'FM'.includes(c.category)).map(c => ({...c, boost: ca.boost[c.id]})), de = D.filter(c => c.category === 'D').map(c => ({...c, boost: cd.boost[c.id]})), ke = D.filter(c => c.category === 'G').map(c => ({...c, boost: cd.boost[c.id]}));
    for (const al of LANES) for (const dl of LANES) {
      const r = resolve({shooter: at[m % 6], helper: at[(m + 1) % 6], lane: al}, {defender: de[m % 4], keeper: ke[m % 2], lane: dl}, db.chemistry);
      n++; g += r.goal; if (r.guessed) { gn++; gg += r.goal; } else { on++; og += r.goal; }
    }
  }
  assert.ok(g / n > .38 && g / n < .65, 'goal rate ' + (g / n).toFixed(2));
  assert.ok(gg / gn < og / on - .3, `guessed ${(gg / gn).toFixed(2)} vs open ${(og / on).toFixed(2)}`);
});
test('a penalty to the wrong corner always scores', () => {
  const [A, D] = draft(), t = A.find(c => c.category === 'F'), k = D.find(c => c.category === 'G');
  assert.equal(penalty(t, k, 'left', 'right').goal, true);
});
test('a full Updated match against the bot runs to full time, with rested cards and penalties when level', async () => {
  for (let run = 0; run < 25; run++) {
    const v2 = createV2({db, draft});
    let s = await v2.handle('/api/v2/create', {name: 'Me', practice: true}); const code = s.code, token = s.token; s = s.state;
    let guard = 0;
    while (s.stage !== 'ended' && guard++ < 200) {
      if (s.phase === 'pick') {
        const att = s.attacker === s.you;
        if (att) { for (const id of s.rested.atk) assert.ok(!s.hand.attackers.includes(id), 'rested cards are not in the hand'); s = await v2.handle('/api/v2/play', {code, token, shooter: s.hand.attackers[0], helper: s.hand.attackers[1], lane: 'left'}); }
        else s = await v2.handle('/api/v2/play', {code, token, defender: s.hand.defenders[0], keeper: s.hand.keepers[0], lane: LANES[guard % 3]});
      } else if (s.phase === 'pen') s = await v2.handle('/api/v2/kick', {code, token, lane: LANES[guard % 3]});
      else s = await v2.handle('/api/v2/next', {code, token});
    }
    assert.equal(s.stage, 'ended'); assert.equal(s.history.length, RULES.turns);
    const [a, b] = s.players.map(p => p.score);
    if (a === b) { assert.ok(s.pens); assert.notEqual(s.pens.scores[0], s.pens.scores[1]); assert.equal(s.winner, s.pens.scores[0] > s.pens.scores[1] ? 0 : 1); }
    else assert.equal(s.winner, a > b ? 0 : 1);
  }
});
test('Updated rooms refuse bad picks and unknown players', async () => {
  const v2 = createV2({db, draft}), r = await v2.handle('/api/v2/create', {name: 'Me', practice: false});
  await assert.rejects(async () => await v2.handle('/api/v2/state', {code: r.code, token: 'nope'}), /not in this room/);
  const j = await v2.handle('/api/v2/join', {code: r.code, name: 'Friend'});
  const s = await v2.handle('/api/v2/state', {code: r.code, token: r.token}), att = s.attacker === s.you;
  await assert.rejects(async () => await v2.handle('/api/v2/play', {code: r.code, token: r.token, ...(att ? {shooter: 'X', helper: 'Y'} : {defender: 'X', keeper: 'Y'}), lane: 'left'}), /Pick/);
  await assert.rejects(async () => await v2.handle('/api/v2/join', {code: r.code, name: 'Third'}), /full/);
  assert.ok(j.token);
});
test('Updated Ranked plays the saved squad, adds training to boosts and saves the result once', async () => {
  const {dbInternals} = await import('../database.js');
  const squad = dbInternals.starterCardIds(db.cards), saved = [];
  const store = {session: async t => t === 'good' ? {id: 1, username: 'jat'} : null, getProfile: async () => ({squad, owned: squad, mastery: {[squad[0]]: {level: 7}}}),
    recordRankedResult: async (account, match, perf) => { saved.push({account, match, perf}); return {profile: {coins: 99}, reward: {match, coins: 300, rating: perf.ratingDelta}}; }};
  const v2 = createV2({db, draft, store, validSquad: dbInternals.validSquad, trainingBoost: l => l >= 7 ? 2 : 0});
  await assert.rejects(async () => await v2.handle('/api/v2/create', {ranked: true, authToken: 'bad'}), /Sign in/);
  const c = await v2.handle('/api/v2/create', {ranked: true, authToken: 'good'});
  assert.deepEqual([...c.state.players[0].squad].sort(), [...squad].sort());
  const room = v2.rooms.get(c.code), first = room.players[0].squad.find(x => x.id === squad[0]);
  assert.equal(first.boost, room.players[0].chem.boost[squad[0]] + 2, 'training level 7 adds +2');
  const s = await v2.handle('/api/v2/leave', {code: c.code, token: c.token});
  assert.equal(s.stage, 'ended'); await new Promise(r => setTimeout(r, 10));
  assert.equal(saved.length, 1); assert.equal(saved[0].perf.forfeit, true); assert.equal(saved[0].perf.won, false);
  const after = await v2.handle('/api/v2/state', {code: c.code, token: c.token});
  assert.equal(after.ranked.reward.coins, 300);
  await assert.rejects(async () => await v2.handle('/api/v2/rematch', {code: c.code, token: c.token}), /new match/);
});
