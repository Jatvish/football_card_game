// Pack opening: the pack glows in the colour of its best card, then each card
// flips over, best card last. Purely visual; the server already chose the cards.
import {TIERS, formatCoins} from './economy.js';
import {reducedMotion} from './deal.js';
import {play} from './sound.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const rank = id => TIERS.findIndex(t => t.id === id);
const tierName = id => TIERS.find(t => t.id === id)?.name || '';

function cardFace(item, card) {
  const face = el('div', `walkout-card tier-${item.tier}`);
  const top = el('div', 'walkout-card-top');
  top.append(el('b', '', String(card.ovr)), el('small', '', card.position));
  const img = document.createElement('img');
  img.src = card.photo?.src || 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150"><rect width="120" height="150" fill="#1b291c"/><text x="60" y="90" font-family="Arial" font-size="40" font-weight="900" text-anchor="middle" fill="#c6f45d">${card.name.split(/[\s'-]+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()}</text></svg>`); img.alt = '';
  const name = el('strong', '', card.name);
  const tier = el('span', 'walkout-tier', tierName(item.tier).toUpperCase());
  face.append(top, img, name, tier);
  if (item.duplicate) face.append(el('span', 'walkout-dupe', `DUPLICATE · +${formatCoins(item.coins)} COINS`));
  else face.append(el('span', 'walkout-new', 'NEW TO YOUR CLUB'));
  return face;
}

// items: [{id, tier, duplicate, coins}], cards: full card list. Resolves when closed.
export function playWalkout({title, items, cards, coinsBack = 0}) {
  return new Promise(resolve => {
    const order = items.map((item, i) => ({item, i})).sort((a, b) => rank(b.item.tier) - rank(a.item.tier) || a.i - b.i).map(x => x.item);
    const best = order.at(-1);
    const overlay = el('div', `walkout-overlay best-${best.tier}`);
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', title);
    const stage = el('div', 'walkout-stage');
    const pack = el('div', 'walkout-pack');
    pack.append(el('b', '', 'FW'), el('span', '', title.toUpperCase()));
    const beams = el('div', 'walkout-beams');
    const row = el('div', 'walkout-row');
    const caption = el('p', 'walkout-caption', 'Opening…');
    const actions = el('div', 'walkout-actions');
    const skip = el('button', 'quiet walkout-skip', 'Show all →');
    const done = el('button', 'primary walkout-done', 'Add to club →');
    skip.type = done.type = 'button';
    done.hidden = true;
    actions.append(skip, done);
    stage.append(beams, pack, row, caption, actions);
    overlay.append(stage);
    document.body.append(overlay);

    const faces = order.map(item => {
      const card = cards.find(c => c.id === item.id);
      const slot = el('div', 'walkout-slot');
      const back = el('div', 'walkout-back');
      back.append(el('b', '', 'FW'));
      slot.append(back, cardFace(item, card));
      row.append(slot);
      return {slot, item};
    });

    const timers = [];
    let finished = false;
    const showAll = () => {
      timers.forEach(clearTimeout);
      overlay.classList.add('opened');
      faces.forEach(f => f.slot.classList.add('flipped'));
      const dupes = order.filter(i => i.duplicate).length;
      caption.textContent = dupes
        ? `${order.length - dupes} new, ${dupes} duplicate${dupes > 1 ? 's' : ''} turned into ${formatCoins(coinsBack)} coins.`
        : `${order.length} new player${order.length > 1 ? 's' : ''} for your club.`;
      skip.hidden = true; done.hidden = false; done.focus();
    };
    const close = () => {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      overlay.classList.add('leaving');
      setTimeout(() => { overlay.remove(); resolve(); }, 220);
    };
    skip.addEventListener('click', showAll);
    done.addEventListener('click', close);
    overlay.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });

    if (reducedMotion()) { showAll(); return; }
    requestAnimationFrame(() => overlay.classList.add('charging'));
    caption.textContent = best.tier === 'icon' ? 'Something special…' : best.tier === 'legend' ? 'A big one…' : 'Opening…';
    let t = 1500;
    timers.push(setTimeout(() => { overlay.classList.add('opened'); caption.textContent = ''; }, t));
    faces.forEach((f, i) => {
      const last = i === faces.length - 1;
      t += last && rank(f.item.tier) <= rank('legend') ? 1100 : 650;
      timers.push(setTimeout(() => {
        f.slot.classList.add('flipped');
        play('reveal', f.item.tier);
        if (last) caption.textContent = `${tierName(f.item.tier)} · ${cards.find(c => c.id === f.item.id).name}`;
      }, t));
    });
    timers.push(setTimeout(showAll, t + 900));
  });
}
