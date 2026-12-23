import test from 'node:test';
import assert from 'node:assert/strict';
import {db, draft} from '../game-server.js';
import {createV2} from '../v2-server.js';
import {face, duel, squadChemistry, penalty, RULES, SIDES, botPick} from '../public/v2/rules.js';

test('card faces give every card ATK and DEF', () => {
  for (const c of db.cards) { const f = face(c); assert.ok(f.atk > 0 && f.atk <= 100 && f.def > 0 && f.def <= 100, c.name); }
});
test('squad chemistry adds +1 per link up to +3 and raises team OVR', () => {
  const barca = db.cards.filter(c => c.connections.some(x => x.team === 'Barcelona')).slice(0, 6);
  const chem = squadChemistry(barca, db.chemistry);
  assert.ok(chem.links.length > 0);
  assert.ok(Object.values(chem.boost).every(b => b >= 0 && b <= RULES.chemCap));
  assert.ok(chem.boostedOvr > chem.ovr);
});
test('a duel won with the ball moves it forward, a win in the box scores, and a lost duel turns it over', () => {
  const [A, D] = draft(), att = A.find(c => c.category === 'F'), def = D.find(c => c.category === 'D'), keeper = D.find(c => c.category === 'G');
  const weak = {...def, stats: {...def.stats, tackling: 1, marking: 1, awareness: 1, strength: 1, pace: 1}};
  const strong = {...def, stats: {...def.stats, tackling: 99, marking: 99, awareness: 99, strength: 99, pace: 99}};
  const fwd = duel({x: 2, side: 0}, {card: att}, {card: weak, keeper}, {chemistry: {}});
  assert.equal(fwd.won, true); assert.deepEqual(fwd.to, {x: 3, side: 0});
  const goal = duel({x: 4, side: 0}, {card: att}, {card: weak, keeper}, {chemistry: {}});
  assert.equal(goal.goal, true); assert.deepEqual(goal.to, {x: RULES.kickoff, side: 1});
  const lost = duel({x: 1, side: 1}, {card: {...att, stats: {...att.stats, finishing: 1}}}, {card: strong, keeper}, {chemistry: {}});
  assert.equal(lost.won, false); assert.deepEqual(lost.to, {x: 1, side: 0});
  assert.ok(goal.defense.parts.some(p => p.label.startsWith('Keeper')), 'the keeper helps in the box');
});
test('bot matches score about two or three goals and squad OVR+ helps', () => {
  let goals = 0, matches = 300;
  for (let m = 0; m < matches; m++) {
    const sq = draft().map(s => { const c = squadChemistry(s, db.chemistry); return s.map(x => ({...x, boost: c.boost[x.id]})); });
    const keeper = i => sq[i].filter(c => c.category === 'G').sort((a, b) => face(b).def - face(a).def)[0];
    let ball = {x: RULES.kickoff, side: m % 2}; const used = [{}, {}], rest = [null, null], prev = [null, null];
    for (let t = 0; t < RULES.duels; t++) {
      const pick = i => { const id = botPick(sq[i].filter(c => c.category !== 'G' && c.id !== rest[i] && (used[i][c.id] || 0) < RULES.uses), ball.side === i); return sq[i].find(c => c.id === id); };
      const a = pick(ball.side), d = pick(1 - ball.side), o = duel(ball, {card: a, prev: prev[ball.side]}, {card: d, prev: prev[1 - ball.side], keeper: keeper(1 - ball.side)}, {chemistry: db.chemistry});
      goals += o.goal;
      for (const [i, c] of [[ball.side, a], [1 - ball.side, d]]) { used[i][c.id] = (used[i][c.id] || 0) + 1; rest[i] = c.id; prev[i] = c; }
      ball = o.to;
    }
  }
  assert.ok(goals / matches > 1.6 && goals / matches < 3.6, 'goals per match ' + (goals / matches).toFixed(2));
});
test('a penalty to the wrong corner always scores', () => {
  const [A, D] = draft(), t = A.find(c => c.category === 'F'), k = D.find(c => c.category === 'G');
  assert.equal(penalty(t, k, 'left', 'right').goal, true);
});
test('a full Updated match against the bot runs to full time, with resting cards and penalties when level', async () => {
  for (let run = 0; run < 25; run++) {
    const v2 = createV2({db, draft});
    let s = await v2.handle('/api/v2/create', {name: 'Me', practice: true}); const code = s.code, token = s.token; s = s.state;
    let guard = 0;
    while (s.stage !== 'ended' && guard++ < 200) {
      if (s.phase === 'pick') {
        if (s.rest) assert.ok(!s.hand.includes(s.rest), 'the card you just played rests');
        for (const id of s.hand) assert.ok((s.used[id] || 0) < RULES.uses);
        s = await v2.handle('/api/v2/play', {code, token, card: s.hand[guard % s.hand.length]});
      } else if (s.phase === 'pen') s = await v2.handle('/api/v2/kick', {code, token, lane: SIDES[guard % 3]});
      else s = await v2.handle('/api/v2/next', {code, token});
    }
    assert.equal(s.stage, 'ended'); assert.equal(s.history.length, RULES.duels);
    const [a, b] = s.players.map(p => p.score);
    if (a === b) { assert.ok(s.pens); assert.notEqual(s.pens.scores[0], s.pens.scores[1]); assert.equal(s.winner, s.pens.scores[0] > s.pens.scores[1] ? 0 : 1); }
    else assert.equal(s.winner, a > b ? 0 : 1);
  }
});
test('Updated rooms refuse bad picks and unknown players', async () => {
  const v2 = createV2({db, draft}), r = await v2.handle('/api/v2/create', {name: 'Me', practice: false});
  await assert.rejects(async () => await v2.handle('/api/v2/state', {code: r.code, token: 'nope'}), /not in this room/);
  const j = await v2.handle('/api/v2/join', {code: r.code, name: 'Friend'});
  const s = await v2.handle('/api/v2/state', {code: r.code, token: r.token});
  await assert.rejects(async () => await v2.handle('/api/v2/play', {code: r.code, token: r.token, card: 'X'}), /Pick/);
  const keeper = s.players[s.you].squad.find(id => db.cards.find(c => c.id === id).category === 'G');
  await assert.rejects(async () => await v2.handle('/api/v2/play', {code: r.code, token: r.token, card: keeper}), /outfield/);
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
