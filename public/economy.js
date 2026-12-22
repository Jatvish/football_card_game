// In-game coin economy shared by the server (prices, odds, rewards) and the
// browser (labels). Coins are earned by playing; nothing here takes real money.

// Card tiers by OVR, best first.
export const TIERS = [
  {id: 'icon', name: 'Icon', min: 97, quickSell: 1200, price: 12000},
  {id: 'legend', name: 'Legend', min: 96, quickSell: 600, price: 6000},
  {id: 'elite', name: 'Elite', min: 94, quickSell: 300, price: 3000},
  {id: 'gold', name: 'Gold', min: 0, quickSell: 150, price: 1500}
];
export const tierOf = card => TIERS.find(t => card.ovr >= t.min);

// Packs: each slot draws a tier by weight, then a card from that tier.
// `guarantee` makes the first slot draw only from tiers at or above it.
export const PACKS = [
  {id: 'standard', name: 'Standard Pack', price: 1200, cards: 3, weights: {gold: 60, elite: 30, legend: 8, icon: 2},
    blurb: 'Three players. A good way to fill gaps in your squad.'},
  {id: 'premium', name: 'Premium Pack', price: 3000, cards: 4, guarantee: 'elite', weights: {gold: 40, elite: 38, legend: 17, icon: 5},
    blurb: 'Four players, the first one Elite or better.'},
  {id: 'icon', name: 'Icon Pack', price: 7500, cards: 1, guarantee: 'legend', weights: {legend: 75, icon: 25},
    blurb: 'One Legend or Icon. A one-in-four shot at an Icon.'}
];
export const packById = id => PACKS.find(p => p.id === id);

// The weights a slot uses, with tiers below the guarantee removed.
export function slotWeights(pack, slot) {
  const floor = slot === 0 && pack.guarantee ? TIERS.findIndex(t => t.id === pack.guarantee) : TIERS.length - 1;
  return Object.fromEntries(TIERS.filter((t, i) => i <= floor && pack.weights[t.id]).map(t => [t.id, pack.weights[t.id]]));
}
// Chance of each tier in a single slot, as percentages that add up to 100.
export function slotOdds(pack, slot = 1) {
  const w = slotWeights(pack, slot), total = Object.values(w).reduce((s, x) => s + x, 0);
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.round(v / total * 1000) / 10]));
}

// random() returns a number in [0, 1).
export function drawPack(pack, cards, random = Math.random) {
  const picks = [];
  for (let slot = 0; slot < pack.cards; slot++) {
    const weights = slotWeights(pack, slot), total = Object.values(weights).reduce((s, x) => s + x, 0);
    let roll = random() * total, tier = Object.keys(weights).at(-1);
    for (const [id, w] of Object.entries(weights)) { roll -= w; if (roll < 0) { tier = id; break; } }
    let pool = cards.filter(c => tierOf(c).id === tier && !picks.includes(c));
    if (!pool.length) pool = cards.filter(c => !picks.includes(c));
    picks.push(pool[Math.floor(random() * pool.length)]);
  }
  return picks;
}

// Daily market: six cards that change each day (the date string seeds the pick),
// always with at least one Legend or Icon.
function seeded(seed) {
  let h = 2166136261;
  for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 1e6) / 1e6; };
}
export const MARKET_SIZE = 6;
export function dailyMarket(cards, day) {
  const random = seeded('fw-market:' + day), pool = [...cards].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const picks = pool.slice(0, MARKET_SIZE);
  if (!picks.some(c => c.ovr >= 96)) picks[MARKET_SIZE - 1] = pool.find(c => c.ovr >= 96);
  return picks.sort((a, b) => b.ovr - a.ovr).map(c => ({id: c.id, price: tierOf(c).price, tier: tierOf(c).id}));
}

// Coins earned from play.
export const COINS = {start: 1000, rankedWin: 300, rankedLoss: 120, perGoal: 20, mission: 75, levelUp: 250};
export function matchCoins({won, forfeit, goals = 0}) {
  if (forfeit) return 0;
  return (won ? COINS.rankedWin : COINS.rankedLoss) + COINS.perGoal * goals;
}
export const formatCoins = n => Number(n || 0).toLocaleString('en-US');
