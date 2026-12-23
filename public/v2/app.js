// Final Whistle "Updated": one guess each turn, chemistry boosts, a short match.
import {RULES, SIDES, face, AUTO_TEXT, squadChemistry, zoneFor, power} from './rules.js';
import {PACKS, formatCoins, divisionFor} from '/economy.js';
const $ = id => document.getElementById(id), app = $('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
let cards = new Map(), chemistry = {}, code = '', tok = '', state = null, pick = {}, poll = null, busy = false, view = 'match', lastKey = '';
// The club is shared with the Old game: same sign-in, coins, collection, squad and rating.
let animatedKey = '';
let auth = localStorage.getItem('fw-auth-token') || '', profile = null, homeTab = 'play', draftSquad = null, swapSlot = null, shop = null, confirmKey = null;
const tier = c => c.ovr >= 97 ? 'icon' : c.ovr >= 96 ? 'legend' : c.ovr >= 94 ? 'elite' : 'gold';
const laneName = l => ({left: 'Left', centre: 'Centre', right: 'Right'})[l];
const initials = n => n.split(/[\s'-]+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const photo = c => c.photo?.src ? esc(c.photo.src) : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100"><rect width="120" height="100" fill="#1f3024"/><circle cx="60" cy="50" r="34" fill="#0003"/><text x="60" y="62" font-family="Arial" font-size="30" font-weight="900" text-anchor="middle" fill="#c6f45d">${initials(c.name)}</text></svg>`);
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 3200); }
async function api(path, body = {}) {
  const res = await fetch('/api/v2/' + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({code, token: tok, ...body})});
  const data = await res.json(); if (!res.ok) throw new Error(data.error || 'Something went wrong.'); return data;
}

async function acct(path, body = {}) {
  const res = await fetch('/api/' + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({authToken: auth, ...body})});
  const data = await res.json(); if (!res.ok) throw new Error(data.error || 'Something went wrong.'); return data;
}
const coins = n => `<span class="coins">● ${formatCoins(n)}</span>`;
// How many of a squad's cards a card links with.
const linksWith = (id, ids) => ids.filter(x => x !== id && chemistry[[id, x].sort().join(':')]).length;
const linkText = n => `${n} link${n === 1 ? '' : 's'}`;
const chemOf = ids => squadChemistry(ids.map(id => cards.get(id)), chemistry);

// One card face: photo or initials, OVR, ATK / DEF and the squad OVR+ boost.
function cardHTML(id, {boost = 0, action = '', picked = '', tired = false, small = false, left = null} = {}) {
  const c = cards.get(id), f = face(c);
  const nums = c.category === 'G' ? `<span>GK <b>${f.def}</b></span>` : `<span>ATK <b>${f.atk}</b></span><span>DEF <b>${f.def}</b></span>`;
  const inner = `<img src="${photo(c)}" alt=""><span class="ovr">${c.ovr + boost}<small>${esc(c.position)}</small></span>${boost ? `<span class="boost">+${boost}</span>` : ''}${left !== null ? `<span class="lane">${left} LEFT</span>` : ''}<span class="body"><span class="name">${esc(c.name)}</span><span class="nums">${nums}</span></span>${picked ? `<span class="role">${picked}</span>` : ''}`;
  const cls = `card ${tier(c)} ${picked ? 'picked' : ''} ${tired ? 'tired' : ''}`;
  return action ? `<button class="${cls}" data-act="${action}" data-id="${id}" ${tired ? 'disabled' : ''} title="${esc(c.name)}: ${esc(AUTO_TEXT[c.ability] || '')}">${inner}</button>` : `<div class="${cls}" title="${esc(AUTO_TEXT[c.ability] || '')}">${inner}</div>`;
}

// Squad on a pitch with a line for every chemistry link, like FC Mobile.
function squadHTML(p, title, edit = false) {
  const ids = p.squad, by = cat => ids.filter(id => cards.get(id).category === cat);
  const rows = [[by('F'), 12], [by('M'), 36], [by('D'), 60], [by('G'), 85]], pos = {};
  for (const [list, y] of rows) list.forEach((id, i) => pos[id] = {x: (i + 1) * 100 / (list.length + 1), y});
  const lines = p.chem.links.map(l => `<line class="link v${l.value}" x1="${pos[l.a].x}" y1="${pos[l.a].y}" x2="${pos[l.b].x}" y2="${pos[l.b].y}"><title>${esc(l.reason)}</title></line>`).join('');
  const up = Math.round((p.chem.boostedOvr - p.chem.ovr) * 10) / 10;
  return `<section class="panel"><p class="eyebrow">${esc(title)}</p><div class="team-ovr"><span>TEAM OVR <b>${p.chem.boostedOvr}</b></span><span class="up">+${up} from chemistry</span><span class="muted">${p.chem.links.length} links · ${p.chem.chem} boost points</span></div>
  <div class="keyline"><span><i></i>Long spell together (18+ months)</span><span><i class="one"></i>Shorter spell</span></div>
  <div class="pitch"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${ids.map(id => { const c = cards.get(id), bst = p.chem.boost[id]; return `<div class="slot ${tier(c)} ${edit && swapSlot === id ? 'swap' : ''}" ${edit ? `role="button" tabindex="0" data-act="slot" data-id="${id}"` : ''} data-x="${pos[id].x}" data-y="${pos[id].y}" title="${esc(c.name)}"><img src="${photo(c)}" alt=""><b>${c.ovr + bst}</b>${bst ? `<i>+${bst}</i>` : ''}<small>${esc(c.name.split(' ').at(-1))}</small></div>`; }).join('')}</div>
  <p class="muted">Each link to a squadmate who shared a club or national team adds +1 to that card's rating, up to +3. Build squads full of teammates to raise your team OVR.</p></section>`;
}
// Position pitch slots with CSSOM (the page's security policy blocks inline style attributes).
function placeSlots() { document.querySelectorAll('.slot[data-x]').forEach(s => { s.style.setProperty('left', s.dataset.x + '%'); s.style.setProperty('top', s.dataset.y + '%'); }); }

function home() {
  stopPoll(); state = null;
  const name = localStorage.getItem('fw2-name') || '';
  const signedIn = !!profile;
  const tabs = `<div class="tabs" role="tablist">${['play', 'club', 'shop'].map(t => `<button role="tab" data-act="home-tab" data-id="${t}" aria-selected="${homeTab === t}">${{play: 'Play', club: 'My club', shop: 'Packs'}[t]}</button>`).join('')}</div>`;
  const acctPanel = signedIn
    ? `<section class="panel club-bar"><div><b>${esc(profile.username)}</b><small>${esc(divisionFor(profile.rating ?? 1000).name)} · rating ${profile.rating ?? 1000} · ${profile.owned.length} cards</small></div>${coins(profile.coins ?? 0)}<button data-act="signout">Sign out</button></section>`
    : `<section class="panel"><p class="eyebrow">YOUR CLUB</p><p class="muted">Sign in to play Ranked, open packs and build a squad full of chemistry. It's the same club as the Old game.</p><div class="row"><input id="user" maxlength="24" placeholder="Username" autocomplete="username"><input id="pass" type="password" placeholder="Password" autocomplete="current-password"></div><p></p><div class="row"><button class="primary" data-act="signin">Sign in</button><button data-act="register">Create club</button></div></section>`;
  let body = '';
  if (homeTab === 'club') body = signedIn ? clubHTML() : '<p class="muted">Sign in to build your club.</p>';
  else if (homeTab === 'shop') body = signedIn ? shopHTML() : '<p class="muted">Sign in to open packs. Packs cost coins you earn by playing Ranked. There are no real-money purchases.</p>';
  else body = `<div class="hero"><section><p class="eyebrow">UPDATED VERSION · PUSH THE BALL</p><h1>One card each.<br>Win the duel. Push the ball.</h1>
  <ol class="steps"><li>Each duel, you and your rival each play <b>one card</b> in secret.</li><li>The side with the ball adds its card's <b>ATK</b>, the other side adds <b>DEF</b>. Higher number wins, and the defence wins a tie.</li><li>Win with the ball and it moves <b>one zone</b> toward goal. Win in their box and it's a <b>goal</b>. Lose and they take the ball.</li><li>Each card plays up to ${RULES.uses} times and rests after it plays. Play two linked teammates in a row for +${RULES.comboBonus}.</li></ol>
  <p class="muted">${RULES.duels} duels, about 3 minutes. Level at full time? Penalties.</p></section>
  <section class="panel">${signedIn ? `<button class="primary play-big" data-act="ranked">Play Ranked with my squad</button><p class="muted">Team OVR ${chemOf(profile.squad).boostedOvr}. Win: +16 rating and coins. Loss: −12.</p>` : ''}
  <label>Your name<input id="name" maxlength="24" value="${esc(name)}" placeholder="Manager"></label><p></p>
  <button class="${signedIn ? '' : 'primary'} play-big" id="playBot">Quick match vs Coach AI</button><p class="muted">Quick matches deal random squads. Or play a friend:</p>
  <div class="row"><button id="create">Create room</button></div><p></p><div class="row"><input id="joinCode" maxlength="6" placeholder="Room code"><button id="join">Join</button></div></section></div>`;
  app.innerHTML = acctPanel + tabs + body; placeSlots();
  if (homeTab !== 'play') return;
  const nm = () => { const v = $('name').value.trim(); localStorage.setItem('fw2-name', v); return v || profile?.username || 'Manager'; };
  $('playBot').onclick = () => start('create', {name: nm(), practice: true});
  $('create').onclick = () => start('create', {name: nm(), practice: false});
  $('join').onclick = () => start('join', {name: nm(), code: $('joinCode').value.trim().toUpperCase()});
}

// My club: the saved Ranked squad on a pitch. Tap a player, then pick a replacement from the collection.
function clubHTML() {
  draftSquad ||= [...profile.squad];
  const ch = chemOf(draftSquad), saved = chemOf(profile.squad), changed = draftSquad.join() !== profile.squad.join();
  let picker = '';
  if (swapSlot) {
    const out = cards.get(swapSlot), others = draftSquad.filter(x => x !== swapSlot);
    const options = profile.owned.filter(id => !draftSquad.includes(id) && cards.get(id).category === out.category)
      .map(id => ({id, ovr: chemOf([...others, id]).boostedOvr})).sort((a, b) => b.ovr - a.ovr);
    picker = `<section class="panel"><h2>Replace ${esc(out.name)}</h2>${options.length ? `<p class="muted">Sorted by the team OVR each one gives you.</p><div class="hand">${options.map(o => `<button class="option" data-act="swap" data-id="${o.id}">${cardHTML(o.id)}<span class="gain ${o.ovr >= ch.boostedOvr ? 'up' : 'down'}">Team ${o.ovr} · ${linkText(linksWith(o.id, others))}</span></button>`).join('')}</div>` : `<p class="muted">You have no other ${{F: 'forwards', M: 'midfielders', D: 'defenders', G: 'keepers'}[out.category]} yet. Open packs to find more.</p>`}<button data-act="swap-cancel">Cancel</button></section>`;
  }
  return `<section class="panel club-actions"><div><p class="eyebrow">YOUR RANKED SQUAD</p><b class="big">${ch.boostedOvr}</b> team OVR ${ch.boostedOvr !== saved.boostedOvr ? `<span class="${ch.boostedOvr > saved.boostedOvr ? 'up' : 'down'}">(${ch.boostedOvr > saved.boostedOvr ? '+' : ''}${Math.round((ch.boostedOvr - saved.boostedOvr) * 10) / 10} vs saved)</span>` : ''}</div>
  <div class="row"><button data-act="best">Best chemistry</button><button class="primary" data-act="save-squad" ${changed && !busy ? '' : 'disabled'}>Save squad</button></div></section>${picker}
  ${squadHTML({squad: draftSquad, chem: ch}, 'TAP A PLAYER TO SWAP', true)}`;
}
// Hill-climb: keep making the single swap that raises team OVR most, until none does.
function bestChemistry(ids) {
  let cur = [...ids], best = chemOf(cur).boostedOvr;
  for (let round = 0; round < 40; round++) {
    let move = null;
    for (const out of cur) for (const inn of profile.owned) {
      if (cur.includes(inn) || cards.get(inn).category !== cards.get(out).category) continue;
      const next = cur.map(x => x === out ? inn : x), v = chemOf(next).boostedOvr;
      if (v > best + 1e-9) { best = v; move = next; }
    }
    if (!move) break; cur = move;
  }
  return cur;
}

// Packs and today's market, paid with coins earned by playing.
function shopHTML() {
  if (!shop) { loadShop(); return '<p class="muted">Loading packs…</p>'; }
  const c = profile.coins ?? 0;
  const packs = PACKS.map(p => `<article class="panel pack pack-${p.id}"><div class="pack-art"><b>FW</b><span>${esc(p.name.toUpperCase())}</span></div><div><h2>${esc(p.name)}</h2><p class="muted">${esc(p.blurb)}</p>
    <button class="primary" data-act="buy-pack" data-id="${p.id}" ${c < p.price || busy ? 'disabled' : ''}>${confirmKey === 'pack:' + p.id ? 'Tap to confirm' : 'Buy · ' + formatCoins(p.price)}</button>${c < p.price ? `<small class="muted"> ${formatCoins(p.price - c)} more coins needed</small>` : ''}</div></article>`).join('');
  const market = shop.market.map(m => { const owned = profile.owned.includes(m.id), links = linksWith(m.id, profile.squad);
    return `<div class="market-item">${cardHTML(m.id)}<span class="gain ${links ? 'up' : ''}">${linkText(links)} with your squad</span><button data-act="buy-card" data-id="${m.id}" ${owned || m.boughtToday || c < m.price || busy ? 'disabled' : ''}>${owned ? 'In your club' : m.boughtToday ? 'Bought' : confirmKey === 'card:' + m.id ? 'Tap to confirm' : 'Buy · ' + formatCoins(m.price)}</button></div>`; }).join('');
  return `<p class="muted">Look for players who link with your squad: every link adds +1 OVR, up to +3 per player.</p><div class="packs">${packs}</div><h2>Today's market</h2><div class="hand">${market}</div>`;
}
async function loadShop() { try { shop = await acct('shop'); profile = shop.profile; home(); } catch (e) { toast(e.message); } }
// Pack opening: cards flip one by one, each showing how it links with your squad.
function reveal(title, list) {
  return new Promise(resolve => {
    const ov = document.createElement('div'); ov.className = 'reveal'; ov.setAttribute('role', 'dialog');
    ov.innerHTML = `<p class="eyebrow">${esc(title)}</p><div class="reveal-row">${list.map(x => `<div class="flip"><div class="back">FW</div><div class="front">${cardHTML(x.id)}<span class="gain ${x.duplicate ? '' : 'up'}">${x.duplicate ? `Duplicate · +${formatCoins(x.coins)} coins` : `NEW · ${linkText(linksWith(x.id, profile.squad))} with your squad`}</span></div></div>`).join('')}</div><button class="primary" data-close>Add to club →</button>`;
    document.body.append(ov);
    const flips = [...ov.querySelectorAll('.flip')], timers = flips.map((f, i) => setTimeout(() => f.classList.add('open'), 500 + i * 650));
    ov.querySelector('[data-close]').onclick = () => { timers.forEach(clearTimeout); ov.remove(); resolve(); };
  });
}
async function buy(kind, id) {
  const key = kind + ':' + id;
  if (confirmKey !== key) { confirmKey = key; home(); setTimeout(() => { if (confirmKey === key) { confirmKey = null; home(); } }, 4000); return; }
  confirmKey = null; busy = true; home();
  try {
    const r = await acct(kind === 'pack' ? 'shop/buy-pack' : 'shop/buy-card', {[kind]: id});
    profile = r.profile; if (kind === 'card') shop.market = shop.market.map(m => m.id === id ? {...m, boughtToday: true} : m);
    await reveal(kind === 'pack' ? PACKS.find(p => p.id === id).name : 'Market signing', r.cards);
    const better = bestChemistry(profile.squad);
    if (chemOf(better).boostedOvr > chemOf(profile.squad).boostedOvr) toast(`Your new players can raise your team OVR to ${chemOf(better).boostedOvr}. Open My club and tap Best chemistry.`);
  } catch (e) { toast(e.message); }
  busy = false; draftSquad = null; home();
}
async function start(kind, body) {
  try { const r = await api(kind, body); code = r.code; tok = r.token; view = 'match'; receive(r.state); startPoll(); }
  catch (e) { toast(e.message); }
}
const startPoll = () => { stopPoll(); poll = setInterval(async () => { try { receive(await api('state')); } catch {} }, 1500); };
const stopPoll = () => clearInterval(poll);
function receive(s) {
  const key = JSON.stringify(s);
  if (state && s.turn !== state.turn || s.phase !== state?.phase) pick = {};
  state = s; if (key === lastKey) return; lastKey = key; render();
}

// Short tips for a first match, each shown once.
const seenTips = () => JSON.parse(localStorage.getItem('fw2-tips') || '[]');
function tipHTML() {
  if (!state || state.stage !== 'playing') return '';
  const att = state.attacker === state.you;
  const tip = state.phase === 'pick' ? (att ? ['attack', 'You have the ball', 'Play one card. Its ATK counts. Beat their card and the ball moves one zone toward their goal.'] : ['defend', 'They have the ball', 'Play one card. Its DEF counts. Win and the ball is yours where it is. Your keeper helps in your box.']) : state.phase === 'result' ? ['result', 'How it was decided', 'Each number adds up the card, squad OVR+, links, abilities and the keeper. Save your best cards for the box.'] : null;
  if (!tip || seenTips().includes(tip[0])) return '';
  return `<div class="coach"><div><b>${tip[1]}</b><p>${tip[2]}</p></div><button data-act="tip" data-id="${tip[0]}">Got it</button></div>`;
}

function render() {
  if (!state) return;
  const me = state.players[state.you], op = state.players[1 - state.you];
  const tabs = `<div class="tabs" role="tablist"><button role="tab" data-act="tab" data-id="match" aria-selected="${view === 'match'}">Match</button><button role="tab" data-act="tab" data-id="squad" aria-selected="${view === 'squad'}">Your squad</button>${op ? `<button role="tab" data-act="tab" data-id="rival" aria-selected="${view === 'rival'}">Rival squad</button>` : ''}</div>`;
  const score = `<section class="panel score"><div class="who"><b>${esc(me.name)}</b><small>YOU · OVR ${me.chem.boostedOvr}</small></div><div><div class="num">${me.score} : ${op?.score ?? 0}</div><small class="muted">${state.stage === 'lobby' ? 'WAITING' : state.stage === 'ended' ? 'FULL TIME' : state.phase.startsWith('pen') ? 'PENALTIES' : `DUEL ${Math.min(state.turn + 1, state.duels)} / ${state.duels}`}</small></div><div class="who"><b>${esc(op?.name || 'Waiting…')}</b><small>${op ? 'OVR ' + op.chem.boostedOvr : ''}</small></div></section>`;
  let body = '';
  if (view === 'squad') body = squadHTML(me, 'YOUR SQUAD');
  else if (view === 'rival' && op) body = squadHTML(op, 'RIVAL SQUAD');
  else if (state.stage === 'lobby') body = `<section class="panel"><h2>Room ${esc(state.code)}</h2><p>Send this code to a friend. The match starts when they join.</p></section>`;
  else if (state.stage === 'ended') body = endHTML();
  else if (state.phase === 'pick') body = pickHTML();
  else if (state.phase === 'result') body = resultHTML(state.last);
  else body = penHTML();
  app.innerHTML = `<div class="row"><button data-act="leave">← ${state.stage === 'ended' ? 'Home' : 'Leave match'}</button></div><p></p>` + score + tipHTML() + tabs + body;
  placeSlots(); placeBall();
  // Play a duel's reveal once; later redraws of the same result show it settled.
  const key = state.phase === 'result' && view === 'match' ? state.match + ':' + state.last.number : '';
  if (key && key === animatedKey) app.querySelector('.duel-result')?.classList.add('settled');
  // Hold the scoreline back until the ball has gone in, so the reveal isn't spoiled.
  if (key && key !== animatedKey && state.last.goal && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const num = app.querySelector('.score .num'), real = num.textContent, sc = state.players.map(p => p?.score ?? 0);
    sc[state.last.attacker]--; num.textContent = `${sc[state.you]} : ${sc[1 - state.you]}`;
    setTimeout(() => { if (num.isConnected) num.textContent = real; }, 1900);
  }
  if (key) animatedKey = key;
}
// The pitch from your side: you always attack to the right.
const ZONE_VIEW = ['Your box', 'Your third', 'Midfield', 'Their third', 'Their box'];
const viewX = x => state.you === 0 ? x : 4 - x;
function pitchHTML(ball, move = null) {
  const zones = ZONE_VIEW.map((z, i) => `<span class="zone ${i === viewX(ball.x) ? 'here' : ''}">${z}</span>`).join('');
  const mine = ball.side === state.you;
  const data = move ? `data-from="${move.from}" data-to="${move.to}"` : `data-from="${viewX(ball.x)}" data-to="${viewX(ball.x)}"`;
  return `<div class="push-pitch"><span class="net left"></span>${zones}<span class="net right"></span><span class="pball ${mine ? 'mine' : 'theirs'} ${move ? 'moving' : ''}" ${data}>⚽</span></div>
  <p class="ballnote">${mine ? 'Your ball' : 'Their ball'} · ${esc(ZONE_VIEW[viewX(ball.x)])}${zoneFor(ball.x, ball.side) === 'box' ? (mine ? ' · win this duel to score' : ' · win this duel to stop the goal') : ''}</p>`;
}
const placeBall = () => document.querySelectorAll('.pball').forEach(el => { const pos = v => (v < 0 ? 2.5 : v > 4 ? 97.5 : 10 + v * 20) + '%'; el.style.setProperty('--from', pos(+el.dataset.from)); el.style.setProperty('--to', pos(+el.dataset.to)); });
function myPower(id) {
  const me = state.players[state.you], att = state.attacker === state.you, c = {...cards.get(id), boost: me.chem.boost[id] || 0};
  const keeper = !att && state.keeper ? {...cards.get(state.keeper), boost: me.chem.boost[state.keeper] || 0} : null;
  return power(c, {attacking: att, zone: zoneFor(state.ball.x, state.you), prev: state.prev ? cards.get(state.prev) : null, keeper, chemistry}).total;
}
function pickHTML() {
  const att = state.attacker === state.you, me = state.players[state.you], b = me.chem.boost;
  const head = `<span class="badge ${att ? 'att' : 'def'}">${att ? 'YOUR BALL · ATK COUNTS' : 'THEIR BALL · DEF COUNTS'}</span>${pitchHTML(state.ball)}`;
  if (state.submitted) return `<section class="panel">${head}<h2>Locked in.</h2><p class="muted">${state.opponentSubmitted ? 'Revealing…' : 'Waiting for your rival to choose.'}</p></section>`;
  const order = [...state.hand].sort((x, y) => myPower(y) - myPower(x));
  const tired = me.squad.filter(id => cards.get(id).category !== 'G' && !state.hand.includes(id));
  const chosen = pick.card ? myPower(pick.card) : null;
  return `<section class="panel">${head}<h2>${att ? 'Pick a card to attack with.' : 'Pick a card to defend with.'}</h2>
  <div class="hand">${order.map(id => cardHTML(id, {boost: b[id], action: 'card', picked: pick.card === id ? String(myPower(id)) : '', left: RULES.uses - (state.used[id] || 0)})).join('')}</div>
  ${tired.length ? `<p class="muted">Resting or used up: ${esc(tired.map(id => cards.get(id).name.split(' ').at(-1)).join(', '))}.</p>` : ''}
  <button class="primary play-big" data-act="lock" ${pick.card && !busy ? '' : 'disabled'}>${chosen ? `Play ${esc(cards.get(pick.card).name)} · ${chosen}` : 'Pick a card'}</button></section>`;
}
function resultHTML(h) {
  const mine = h.attacker === state.you, a = state.players[h.attacker], d = state.players[1 - h.attacker];
  const iWon = h.won === mine;
  const from = viewX(h.from.x), to = h.goal ? (mine ? 5 : -1) : viewX(h.to.x);
  const verdict = h.goal ? (mine ? 'GOAL!' : 'They score.') : h.won ? (mine ? 'Pushed forward.' : 'They push on.') : (mine ? 'Tackled. Their ball.' : 'Won it back!');
  const parts = (pw, cls) => `<ul class="parts">${pw.parts.map(p => `<li class="${cls}"><span>${esc(p.label)}</span><b>+${p.value}</b></li>`).join('')}</ul>`;
  const side = (p, id, pw, label, cls) => `<div class="side">${cardHTML(id, {boost: p.chem.boost[id]})}<div class="vs-num">${pw.total}<small>${label}</small></div>${parts(pw, cls)}</div>`;
  const ready = state.players[state.you].ready;
  return `<section class="panel duel-result ${iWon ? 'won' : 'lost'}"><p class="eyebrow">DUEL ${h.number} · ${esc(a.name)} HAD THE BALL</p>
  ${pitchHTML(h.from, {from, to})}
  <div class="versus">${side(a, h.plays.attack, h.attack, 'ATTACK', 'good')}<div class="vs">VS</div>${side(d, h.plays.defense, h.defense, 'DEFENCE', 'bad')}</div>
  <div class="verdict late ${h.goal ? (mine ? 'goal' : 'bad') : iWon ? 'goal' : 'bad'}">${verdict}</div>
  <button class="primary play-big late" data-act="next" ${ready || busy ? 'disabled' : ''}>${ready ? 'Waiting for your rival…' : state.turn + 1 >= state.duels ? 'To full time →' : 'Next duel →'}</button></section>`;
}
function penHTML() {
  const k = state.pens, shooting = k.shooter === state.you, last = k.history.at(-1);
  const top = `<p class="eyebrow">PENALTIES · ${k.scores[state.you]} – ${k.scores[1 - state.you]}</p>`;
  if (state.phase === 'pen-result') {
    const ready = state.players[state.you].ready, mineKick = last.shooter === state.you;
    return `<section class="panel">${top}<div class="verdict ${last.goal ? 'goal' : 'save'}">${last.goal ? (mineKick ? 'SCORED!' : 'They score.') : (mineKick ? 'Saved.' : 'SAVED!')}</div><p>${esc(last.taker)} aimed ${last.aim}, ${esc(last.keeper)} dived ${last.dive}.</p><button class="primary play-big" data-act="next" ${ready ? 'disabled' : ''}>${ready ? 'Waiting…' : 'Next kick →'}</button></section>`;
  }
  if (state.submitted) return `<section class="panel">${top}<h2>Locked in.</h2><p class="muted">Waiting for your rival.</p></section>`;
  return `<section class="panel">${top}<h2>${shooting ? 'Pick your corner.' : 'Which way will you dive?'}</h2><div class="lanes">${SIDES.map(l => `<button data-act="kick" data-id="${l}">${laneName(l)}</button>`).join('')}</div><p class="muted">${shooting ? 'If the keeper guesses your corner, only a much better shooter still scores.' : 'Guess the corner to save it.'}</p></section>`;
}
function endHTML() {
  const won = state.winner === state.you, me = state.players[state.you];
  const tl = state.history.map(h => `<span class="${h.attacker === state.you ? 'you' : 'them'} ${h.goal ? 'goal' : ''}">${h.goal ? '●' : '·'}</span>`).join('');
  const duelsWon = state.history.filter(h => h.won === (h.attacker === state.you)).length;
  return `<section class="panel"><p class="eyebrow">FULL TIME</p><div class="verdict ${won ? 'goal' : 'save'}">${state.forfeit !== null && state.forfeit !== undefined ? (won ? 'They left. You win.' : 'You left the match.') : won ? 'You win!' : 'You lose.'}</div>
  ${state.pens ? `<p>Penalties: ${state.pens.scores[state.you]} – ${state.pens.scores[1 - state.you]}</p>` : ''}<div class="timeline">${tl}</div><p class="muted">You won ${duelsWon} of ${state.history.length} duels.</p>
  ${rankedHTML()}<div class="row">${state.forfeit === null && !state.ranked ? `<button class="primary" data-act="rematch" ${me.rematch ? 'disabled' : ''}>${me.rematch ? 'Waiting for rival…' : 'Rematch with new squads'}</button>` : ''}<button data-act="leave">Home</button></div></section>`;
}

function rankedHTML() {
  const rk = state.ranked; if (!rk) return '';
  if (!rk.reward) return `<p class="muted">${rk.saving ? 'Saving your Ranked result…' : 'Saving your Ranked result. It will be retried if the connection drops.'}</p>`;
  const w = rk.reward; if (rk.profile) profile = {...rk.profile, username: profile?.username || rk.profile.username};
  return `<div class="rewards"><div><small>RATING</small><b>${w.rating > 0 ? '+' : ''}${w.rating}</b></div><div><small>COINS</small><b>+${formatCoins(w.coins)}</b></div><div><small>XP</small><b>+${w.xp}</b></div></div>${w.promotion ? `<p class="promo">Promoted to ${esc(w.promotion.division)}! +${formatCoins(w.promotion.coins)} coins included.</p>` : ''}${(w.missions || []).length ? `<p class="muted">Missions done: ${w.missions.map(m => esc(m.name)).join(', ')}</p>` : ''}${(w.achievements || []).length ? `<p class="muted">Achievements: ${w.achievements.map(a => esc(a.name)).join(', ')}</p>` : ''}`;
}
app.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.slot[data-act]')) { e.preventDefault(); e.target.click(); } });
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const act = b.dataset.act, id = b.dataset.id;
  if (act === 'home-tab') { homeTab = id; swapSlot = null; home(); return; }
  if (act === 'signin' || act === 'register') {
    const username = $('user').value.trim(), password = $('pass').value;
    try { const r = await acct(act === 'signin' ? 'auth/login' : 'auth/register', {username, password}); auth = r.token; localStorage.setItem('fw-auth-token', auth); profile = {...r.profile, username: r.user.username}; draftSquad = null; shop = null; toast(act === 'signin' ? 'Signed in.' : 'Club created with 1,000 coins and a starter squad.'); }
    catch (err) { toast(err.message); }
    home(); return;
  }
  if (act === 'signout') { try { await acct('auth/logout'); } catch {} auth = ''; profile = null; localStorage.removeItem('fw-auth-token'); home(); return; }
  if (act === 'slot') { swapSlot = swapSlot === id ? null : id; home(); return; }
  if (act === 'swap-cancel') { swapSlot = null; home(); return; }
  if (act === 'swap') { draftSquad = draftSquad.map(x => x === swapSlot ? id : x); swapSlot = null; home(); return; }
  if (act === 'best') { const before = chemOf(draftSquad).boostedOvr; draftSquad = bestChemistry(draftSquad); const after = chemOf(draftSquad).boostedOvr; toast(after > before ? `Team OVR ${before} → ${after}. Save to keep it.` : 'This is already your best chemistry.'); home(); return; }
  if (act === 'save-squad') { busy = true; try { profile = {...(await acct('profile/squad', {squad: draftSquad})).profile, username: profile.username}; toast('Squad saved.'); } catch (err) { toast(err.message); } busy = false; draftSquad = null; home(); return; }
  if (act === 'buy-pack') { buy('pack', id); return; }
  if (act === 'buy-card') { buy('card', id); return; }
  if (act === 'ranked') { start('create', {ranked: true, authToken: auth}); return; }
  if (act === 'tab') { view = id; render(); return; }
  if (act === 'tip') { localStorage.setItem('fw2-tips', JSON.stringify([...seenTips(), id])); render(); return; }
  if (act === 'card') { pick.card = pick.card === id ? undefined : id; render(); return; }
  if (act === 'leave') { if (state?.stage !== 'ended') { if (!confirm(state?.ranked ? 'Leave the match? It counts as a Ranked loss.' : 'Leave the match?')) return; try { await api('leave'); } catch {} } if (auth) { try { const me = await acct('auth/me'); profile = {...me.profile, username: me.user.username}; } catch {} } shop = null; home(); return; }
  if (busy) return; busy = true;
  try {
    if (act === 'lock') receive(await api('play', {card: pick.card}));
    if (act === 'next') receive(await api('next'));
    if (act === 'kick') receive(await api('kick', {lane: id}));
    if (act === 'rematch') receive(await api('rematch'));
  } catch (err) { toast(err.message); }
  busy = false; render();
});

(async () => {
  const db = await (await fetch('/api/cards')).json();
  cards = new Map(db.cards.map(c => [c.id, c])); chemistry = db.chemistry;
  if (auth) { try { const me = await acct('auth/me'); profile = {...me.profile, username: me.user.username}; } catch { auth = ''; localStorage.removeItem('fw-auth-token'); } }
  home();
})();
