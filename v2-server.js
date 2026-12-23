// Server side of the "Updated" game: rooms, turns, the bot and penalties.
// Rules live in public/v2/rules.js so the page can show the same numbers.
import {randomBytes, randomInt} from 'node:crypto';
import {GameError} from './public/engine.js';
import {LANES, RULES, face, resolve, penalty, squadChemistry, botAttack, botDefend} from './public/v2/rules.js';

const token = () => randomBytes(18).toString('base64url');
const lane = x => { if (!LANES.includes(x)) throw new GameError('Pick left, centre or right.'); return x; };

export function createV2({db, draft, store = null, ratingDelta = won => won ? 16 : -12, validSquad = null, trainingBoost = () => 0}) {
  const rooms = new Map();
  const seat = (name, bot = false) => ({name: String(name || 'Manager').trim().slice(0, 24) || 'Manager', token: token(), bot, score: 0, squad: [], restAtk: [], restDef: [], ready: false, rematch: false});
  const byId = new Map(db.cards.map(c => [c.id, c]));
  function deal(r) {
    const squads = draft();
    // Ranked: the manager plays their own saved squad, and trained cards add their training level on top of chemistry.
    if (r.ranked) squads[0] = r.ranked.squad.map(id => byId.get(id));
    r.players.forEach((p, i) => {
      if (!p) return;
      const chem = squadChemistry(squads[i], db.chemistry);
      const train = i === 0 && r.ranked ? r.ranked.train : {};
      p.squad = squads[i].map(c => ({...c, boost: chem.boost[c.id] + (train[c.id] || 0)}));
      p.train = train;
      p.chem = chem; p.score = 0; p.restAtk = []; p.restDef = []; p.ready = false; p.rematch = false;
    });
    Object.assign(r, {rankReward: null, rankSaving: null, match: token(), first: randomInt(2), turn: 0, phase: 'pick', picks: [null, null], last: null, history: [], pens: null, winner: null, forfeit: null});
  }
  function create(name, practice, ranked = null) {
    let code; do code = randomBytes(3).toString('hex').toUpperCase(); while (rooms.has(code));
    const r = {code, ranked, stage: practice ? 'playing' : 'lobby', players: [seat(name), practice ? seat(ranked ? 'Ranked Coach' : 'Coach AI', true) : null], lastSeen: Date.now()};
    rooms.set(code, r); deal(r); bot(r); return r;
  }
  const attacker = r => (r.first + r.turn) % 2;
  const hand = (r, i) => {
    const p = r.players[i];
    if (attacker(r) === i) return {attackers: p.squad.filter(c => 'FM'.includes(c.category) && !p.restAtk.includes(c.id))};
    return {defenders: p.squad.filter(c => c.category === 'D' && !p.restDef.includes(c.id)), keepers: p.squad.filter(c => c.category === 'G' && !p.restDef.includes(c.id))};
  };
  function play(r, i, b) {
    if (r.stage !== 'playing' || r.phase !== 'pick') throw new GameError('Wait for the next turn.');
    if (r.picks[i]) throw new GameError('You have already played this turn.');
    const h = hand(r, i), has = (list, id) => list.some(c => c.id === id);
    if (attacker(r) === i) {
      if (!has(h.attackers, b.shooter) || !has(h.attackers, b.helper) || b.shooter === b.helper) throw new GameError('Pick a shooter and a helper from your rested forwards and midfielders.');
      r.picks[i] = {shooter: b.shooter, helper: b.helper, lane: lane(b.lane)};
    } else {
      if (!has(h.defenders, b.defender) || !has(h.keepers, b.keeper)) throw new GameError('Pick a rested defender and a rested keeper.');
      r.picks[i] = {defender: b.defender, keeper: b.keeper, lane: lane(b.lane)};
    }
    if (r.picks.every(Boolean)) settle(r);
  }
  function settle(r) {
    const ai = attacker(r), a = r.players[ai], d = r.players[1 - ai], pa = r.picks[ai], pd = r.picks[1 - ai];
    const get = (p, id) => p.squad.find(c => c.id === id);
    const out = resolve({shooter: get(a, pa.shooter), helper: get(a, pa.helper), lane: pa.lane}, {defender: get(d, pd.defender), keeper: get(d, pd.keeper), lane: pd.lane}, db.chemistry);
    if (out.goal) a.score++;
    a.restAtk = [pa.shooter, pa.helper]; d.restDef = [pd.defender, pd.keeper];
    r.last = {number: r.turn + 1, attacker: ai, ...out, plays: {attack: pa, defense: pd}};
    r.history.push(r.last); r.phase = 'result'; r.picks = [null, null];
    r.players.forEach(p => p.ready = !!p.bot);
  }
  function next(r, i) {
    if (r.phase === 'result') {
      r.players[i].ready = true;
      if (!r.players.every(p => p.ready)) return;
      r.turn++;
      if (r.turn < RULES.turns) { r.phase = 'pick'; return; }
      const [s0, s1] = r.players.map(p => p.score);
      if (s0 !== s1) return end(r, s0 > s1 ? 0 : 1);
      r.phase = 'pen'; r.pens = {kick: 0, scores: [0, 0], history: [], picks: [null, null]}; r.players.forEach(p => p.ready = false);
    } else if (r.phase === 'pen-result') {
      r.players[i].ready = true;
      if (!r.players.every(p => p.ready)) return;
      const k = r.pens, taken = [0, 1].map(x => k.history.filter(h => h.shooter === x).length);
      const regulation = taken.every(t => t >= 5), equalKicks = taken[0] === taken[1];
      // Out of reach in the first five: the leader can't be caught with the kicks left.
      const caught = [0, 1].some(x => k.scores[x] + Math.max(0, 5 - taken[x]) < k.scores[1 - x]);
      if ((!regulation && caught) || (regulation && equalKicks && k.scores[0] !== k.scores[1]) || k.kick >= 30) return end(r, k.scores[0] === k.scores[1] ? r.first : k.scores[0] > k.scores[1] ? 0 : 1);
      r.phase = 'pen';
    } else throw new GameError('Nothing to continue.');
  }
  const taker = (r, s) => { const list = r.players[s].squad.filter(c => 'FM'.includes(c.category)).sort((a, b) => face(b).atk - face(a).atk); return list[Math.floor(r.pens.history.filter(h => h.shooter === s).length) % list.length]; };
  const keeper = (r, s) => r.players[s].squad.filter(c => c.category === 'G').sort((a, b) => face(b).def - face(a).def)[0];
  const shooterSide = r => (r.first + r.pens.kick) % 2;
  function kick(r, i, b) {
    if (r.phase !== 'pen') throw new GameError('There is no penalty to take.');
    const k = r.pens; if (k.picks[i]) throw new GameError('You have already chosen.');
    k.picks[i] = lane(b.lane);
    if (!k.picks.every(Boolean)) return;
    const s = shooterSide(r), t = taker(r, s), g = keeper(r, 1 - s), out = penalty(t, g, k.picks[s], k.picks[1 - s]);
    if (out.goal) k.scores[s]++;
    k.history.push({number: k.kick + 1, shooter: s, taker: t.name, keeper: g.name, aim: k.picks[s], dive: k.picks[1 - s], goal: out.goal});
    k.kick++; k.picks = [null, null]; r.phase = 'pen-result'; r.players.forEach(p => p.ready = !!p.bot);
  }
  function end(r, w) { r.stage = 'ended'; r.phase = 'ended'; r.winner = w; if (r.ranked) saveRanked(r); }
  // What a finished Ranked match earns: the same profile, rating, coins and missions as the Old game.
  function performance(r) {
    const me = 0, mastery = new Map(), row = id => { if (!mastery.has(id)) mastery.set(id, {cardId: id, xp: 0, appearances: 0, goals: 0, defensiveStops: 0}); return mastery.get(id); };
    let goals = 0, midfielderGoals = 0, defensiveStops = 0; const scorers = new Map();
    for (const h of r.history) {
      if (h.attacker === me) {
        for (const id of [h.plays.attack.shooter, h.plays.attack.helper]) { const m = row(id); m.appearances++; m.xp += 10; }
        if (h.goal) { goals++; const m = row(h.plays.attack.shooter); m.goals++; m.xp += 25; scorers.set(h.plays.attack.shooter, (scorers.get(h.plays.attack.shooter) || 0) + 1); if (byId.get(h.plays.attack.shooter).category === 'M') midfielderGoals++; }
      } else {
        for (const id of [h.plays.defense.defender, h.plays.defense.keeper]) { const m = row(id); m.appearances++; m.xp += 10; }
        if (!h.goal) { defensiveStops++; for (const id of [h.plays.defense.defender, h.plays.defense.keeper]) { const m = row(id); m.defensiveStops++; m.xp += 15; } }
      }
    }
    const won = r.winner === me, forfeit = r.forfeit === me;
    const mvp = [...scorers].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    return {won, forfeit, difficulty: 'pro', ratingDelta: ratingDelta(won), scoreFor: r.players[0].score, scoreAgainst: r.players[1].score, goals, midfielderGoals, defensiveStops, mvpCardId: mvp, cardMastery: [...mastery.values()]};
  }
  function saveRanked(r) {
    if (!store || r.rankSaving) return;
    const match = r.match;
    r.rankSaving = store.recordRankedResult(r.ranked.account, 'v2:' + match, performance(r))
      .then(x => { if (r.match === match) { r.rankReward = x.reward; r.rankProfile = x.profile; } })
      .catch(e => { console.error('Could not save Updated Ranked result', match, e.message); if (r.match === match) r.rankSaving = null; });
  }
  function bot(r) {
    const bi = r.players.findIndex(p => p?.bot); if (bi < 0 || r.stage !== 'playing') return;
    if (r.phase === 'pick' && !r.picks[bi]) {
      const h = hand(r, bi);
      play(r, bi, attacker(r) === bi ? botAttack(h.attackers) : botDefend(h.defenders, h.keepers));
    }
    if (r.phase === 'pen' && !r.pens.picks[bi]) kick(r, bi, {lane: LANES[randomInt(3)]});
  }
  function view(r, i) {
    const me = r.players[i], op = r.players[1 - i];
    const pub = p => p && {name: p.name, bot: p.bot, score: p.score, chem: {links: p.chem.links, boost: p.chem.boost, ovr: p.chem.ovr, boostedOvr: p.chem.boostedOvr, chem: p.chem.chem}, squad: p.squad.map(c => c.id), ready: p.ready, rematch: p.rematch};
    return {code: r.code, match: r.match, stage: r.stage, phase: r.phase, you: i, turn: r.turn, turns: RULES.turns, attacker: attacker(r), first: r.first,
      players: [pub(r.players[0]), pub(r.players[1])], hand: r.stage === 'playing' && r.phase === 'pick' ? Object.fromEntries(Object.entries(hand(r, i)).map(([k, v]) => [k, v.map(c => c.id)])) : null,
      rested: {atk: me.restAtk, def: me.restDef}, submitted: !!(r.phase === 'pen' ? r.pens?.picks[i] : r.picks[i]), opponentSubmitted: !!(op && (r.phase === 'pen' ? r.pens?.picks[1 - i] : r.picks[1 - i])),
      ranked: r.ranked ? {reward: r.rankReward, profile: r.rankProfile || null, saving: !!r.rankSaving && !r.rankReward} : null,
      last: r.last, history: r.history, pens: r.pens && {kick: r.pens.kick, scores: r.pens.scores, history: r.pens.history, shooter: shooterSide(r)}, winner: r.winner, forfeit: r.forfeit};
  }
  function find(b) {
    const r = rooms.get(String(b.code || '').toUpperCase()); if (!r) throw new GameError('That room does not exist.', 404);
    const i = r.players.findIndex(p => p && p.token === b.token); if (i < 0) throw new GameError('You are not in this room.', 403);
    r.lastSeen = Date.now(); return [r, i];
  }
  // Route one /api/v2/ request. Returns the reply body; throws GameError for player mistakes.
  async function handle(path, b) {
    if (path === '/api/v2/create') {
      if (rooms.size >= 1000) throw new GameError('Room limit reached. Try again shortly.', 429);
      let ranked = null, name = b.name;
      if (b.ranked === true) {
        if (!store) throw new GameError('Ranked needs the database. Add DATABASE_URL in your Render settings.', 503);
        const account = await store.session(b.authToken); if (!account) throw new GameError('Sign in to play Ranked.', 401);
        const profile = await store.getProfile(account);
        if (validSquad && !validSquad(profile.squad, profile.owned, db.cards)) throw new GameError('Save a squad of 3 forwards, 3 midfielders, 4 defenders and 2 keepers from your club first.');
        const train = Object.fromEntries(Object.entries(profile.mastery || {}).map(([id, m]) => [id, trainingBoost(m.level || 1)]).filter(([, v]) => v > 0));
        ranked = {account, squad: profile.squad, train}; name = account.username;
      }
      const r = create(name, b.practice === true || !!ranked, ranked); return {code: r.code, token: r.players[0].token, state: view(r, 0)};
    }
    if (path === '/api/v2/join') {
      const r = rooms.get(String(b.code || '').toUpperCase()); if (!r) throw new GameError('That room does not exist.', 404);
      if (r.players[1]) throw new GameError('That room is full.');
      r.players[1] = seat(b.name); deal(r); r.stage = 'playing'; r.lastSeen = Date.now();
      return {code: r.code, token: r.players[1].token, state: view(r, 1)};
    }
    const [r, i] = find(b);
    if (path === '/api/v2/state') return view(r, i);
    if (path === '/api/v2/play') play(r, i, b);
    else if (path === '/api/v2/next') next(r, i);
    else if (path === '/api/v2/kick') kick(r, i, b);
    else if (path === '/api/v2/leave') { if (r.stage !== 'ended') { r.forfeit = i; end(r, 1 - i); } }
    else if (path === '/api/v2/rematch') {
      if (r.stage !== 'ended' || r.forfeit !== null || r.ranked) throw new GameError('Start a new match instead.');
      r.players[i].rematch = true; r.players.forEach(p => { if (p.bot) p.rematch = true; });
      if (r.players.every(p => p.rematch)) { deal(r); r.stage = 'playing'; }
    } else throw new GameError('Unknown action.', 404);
    bot(r);
    return view(r, i);
  }
  const sweep = () => { for (const [c, r] of rooms) if (Date.now() - r.lastSeen > 7200000) rooms.delete(c); };
  return {handle, sweep, rooms, _test: {create, play, next, kick, hand, attacker}};
}
