// Card shuffle and deal animation shown at the start of each match.
// Purely visual: the server has already dealt the squads.
const SEEN_KEY = 'final-whistle-dealt';
const CARDS = 16;

function seen() {
  try { return JSON.parse(sessionStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; }
}
export function alreadyDealt(match) { return seen().includes(match); }
function markDealt(match) {
  try { sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen().slice(-20), match])); } catch {}
}
import {play} from './sound.js';
import {reducedMotion} from './prefs.js';
export {reducedMotion};
// Escape skips the deal or the intro, like the Skip button.
const onEscape = finish => { const h = e => { if (e.key === 'Escape') finish(); }; document.addEventListener('keydown', h); return () => document.removeEventListener('keydown', h); };

const text = (tag, className, value) => {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = value;
  return el;
};

// Resolves once the animation finishes or the player skips it.
export function playDeal({match, you, rival, penalties = false}) {
  markDealt(match);
  if (reducedMotion()) return Promise.resolve();
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'deal-overlay';
    overlay.setAttribute('role', 'status');
    const table = document.createElement('div');
    table.className = 'deal-table';
    const rivalSeat = text('div', 'deal-seat rival', rival || 'Your rival');
    const youSeat = text('div', 'deal-seat you', (you || 'You') + ' · YOU');
    const deck = document.createElement('div');
    deck.className = 'deal-deck';
    for (let i = 0; i < CARDS; i++) {
      const card = document.createElement('div');
      card.className = 'deal-card ' + (i % 2 ? 'odd' : 'even');
      card.style.setProperty('--i', i);
      card.style.setProperty('--spread', ((Math.floor(i / 2) % 6) - 2.5).toFixed(1));
      card.append(text('b', '', 'FW'));
      deck.append(card);
    }
    const caption = text('p', 'deal-caption', 'Shuffling the squads…');
    const skip = text('button', 'quiet deal-skip', 'Skip →');
    skip.type = 'button';
    table.append(rivalSeat, deck, youSeat, caption, skip);
    overlay.append(table);
    document.body.append(overlay);

    const timers = [];
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      offEsc();
      timers.forEach(clearTimeout);
      overlay.classList.add('leaving');
      setTimeout(() => { overlay.remove(); resolve(); }, 260);
    };
    skip.addEventListener('click', finish);
    const offEsc = onEscape(finish);
    timers.push(setTimeout(() => skip.focus({preventScroll: true}), 50));
    overlay.addEventListener('click', event => { if (event.target === overlay) finish(); });
    requestAnimationFrame(() => overlay.classList.add('shuffling'));
    timers.push(setTimeout(() => {
      overlay.classList.remove('shuffling');
      overlay.classList.add('dealing');
      caption.textContent = penalties ? 'Dealing penalty takers and keepers…' : 'Dealing 12 cards to each manager…';
    }, 1350));
    for (let i = 0; i < 8; i++) timers.push(setTimeout(() => play('deal'), 1400 + i * 130));
    timers.push(setTimeout(() => { caption.textContent = 'Kick-off!'; }, 2550));
    timers.push(setTimeout(finish, 3000));
  });
}

// Kick-off card after the deal: both managers, their squad strength and who attacks first.
export function playIntro({you, rival, youOvr, rivalOvr, firstName, mode}) {
  if (reducedMotion()) return Promise.resolve();
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'intro-overlay';
    overlay.setAttribute('role', 'status');
    const side = (name, ovr, cls) => {
      const box = text('div', 'intro-side ' + cls, '');
      const badge = text('span', 'crest crest-' + (cls === 'home' ? 0 : 1), '');
      badge.append(text('b', '', String(name || '?').split(/[\s_-]+/).filter(Boolean).map(x => x[0]).slice(0, 2).join('').toUpperCase() || '?'));
      box.append(badge, text('strong', '', name || 'Rival'), text('small', '', ovr ? `SQUAD ${ovr.toFixed(1)} OVR` : ''));
      return box;
    };
    const vs = text('div', 'intro-vs', 'VS');
    const row = text('div', 'intro-row', '');
    row.append(side(you, youOvr, 'home'), vs, side(rival, rivalOvr, 'away'));
    const label = mode === 'penalties' ? 'PENALTY SHOOTOUT' : mode === 'ranked' ? 'RANKED MATCH' : mode === 'quick' ? 'QUICK MATCH' : 'TACTICAL MATCH';
    overlay.append(text('p', 'intro-mode', label), row, text('p', 'intro-toss', firstName ? `${firstName} won the coin toss and goes first` : ''));
    document.body.append(overlay);
    let done = false;
    let offEsc = () => {};
    const finish = () => { if (done) return; done = true; offEsc(); overlay.classList.add('leaving'); setTimeout(() => { overlay.remove(); resolve(); }, 250); };
    overlay.addEventListener('click', finish);
    offEsc = onEscape(finish);
    setTimeout(finish, 2100);
  });
}
