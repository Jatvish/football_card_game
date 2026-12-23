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

// Training: spend coins to raise an owned card's mastery level. Every three
// levels add +1 to all of that card's attributes in Ranked matches (max +3).
export const TRAINING = {maxLevel: 10, costPerLevel: 300};
export const masteryLevel = xp => Math.floor((xp || 0) / 100) + 1;
export const trainingCost = level => level >= TRAINING.maxLevel ? null : TRAINING.costPerLevel * level;
export const trainingBoost = level => Math.min(3, Math.floor((Math.min(level, TRAINING.maxLevel) - 1) / 3));

// Ranked divisions by rating, from Division 10 up to Division 1 and Elite.
// Reaching a division for the first time pays a one-off coin reward.
export const DIVISIONS = [
  {id: 10, name: 'Division 10', min: 0, reward: 0},
  {id: 9, name: 'Division 9', min: 1040, reward: 300},
  {id: 8, name: 'Division 8', min: 1090, reward: 400},
  {id: 7, name: 'Division 7', min: 1150, reward: 500},
  {id: 6, name: 'Division 6', min: 1220, reward: 650},
  {id: 5, name: 'Division 5', min: 1300, reward: 800},
  {id: 4, name: 'Division 4', min: 1390, reward: 1000},
  {id: 3, name: 'Division 3', min: 1490, reward: 1250},
  {id: 2, name: 'Division 2', min: 1600, reward: 1500},
  {id: 1, name: 'Division 1', min: 1720, reward: 2000},
  {id: 0, name: 'Elite Division', min: 1850, reward: 3000}
];
export const divisionFor = rating => [...DIVISIONS].reverse().find(d => rating >= d.min);
export const nextDivision = rating => DIVISIONS.find(d => d.min > rating) || null;
// Coins for every division reached above the best one held before.
export function promotionCoins(bestBefore, rating) {
  return DIVISIONS.filter(d => d.id < bestBefore && rating >= d.min).reduce((s, d) => s + d.reward, 0);
}

// Weekly events: Ranked objectives that reset every Monday (in the app's time zone).
// Each pays once per week, in coins or a free pack drawn with the shop's odds.
export const WEEKLY = [
  {id: 'play5', name: 'Play 5 Ranked matches', stat: 'matches', target: 5, reward: {coins: 600}},
  {id: 'win3', name: 'Win 3 Ranked matches', stat: 'wins', target: 3, reward: {pack: 'standard'}},
  {id: 'goals10', name: 'Score 10 goals', stat: 'goals', target: 10, reward: {coins: 800}},
  {id: 'clean2', name: 'Keep 2 clean sheets', stat: 'clean_sheets', target: 2, reward: {pack: 'premium'}},
  {id: 'win8', name: 'Win 8 Ranked matches', stat: 'wins', target: 8, reward: {pack: 'icon'}}
];
// Monday of the week holding a YYYY-MM-DD day, as YYYY-MM-DD.
export function weekStart(day) {
  const d = new Date(day + 'T00:00:00Z'), back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}
export function daysLeftInWeek(day) {
  const back = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;
  return 7 - back;
}

// Number of player cards in data/players.json (a test keeps this in step).
export const CARD_TOTAL = 150;
// Achievements: each pays a one-off coin reward the first time it is earned.
export const ACHIEVEMENTS = [
  {id: 'first_win', name: 'First Whistle', description: 'Win your first Ranked match.', coins: 200, goal: p => [p.wins, 1]},
  {id: 'clean_sheet', name: 'Shut Out', description: 'Win a Ranked match without conceding.', coins: 250},
  {id: 'hat_trick', name: 'Hat-trick Hero', description: 'Score three or more goals in one Ranked match.', coins: 300},
  {id: 'streak_3', name: 'On a Roll', description: 'Win three Ranked matches in a row.', coins: 400, goal: p => [p.bestStreak, 3]},
  {id: 'mission_hero', name: 'Mission Hero', description: 'Complete every daily mission in one day.', coins: 300},
  {id: 'trainer', name: 'Head Coach', description: 'Train a player to level 4.', coins: 300, goal: p => [Math.max(1, ...Object.values(p.mastery || {}).map(m => m.level || 1)), 4]},
  {id: 'first_icon', name: 'Icon Signing', description: 'Own an Icon card.', coins: 500},
  {id: 'wins_10', name: 'Club Regular', description: 'Win ten Ranked matches.', coins: 800, goal: p => [p.wins, 10]},
  {id: 'collection_25', name: 'Scout Network', description: 'Own 25 different player cards.', coins: 1000, goal: p => [p.owned?.length || 0, 25]},
  {id: 'division_1', name: 'Top Flight', description: 'Reach Division 1 in Ranked.', coins: 2000},
  {id: 'wins_50', name: 'Club Legend', description: 'Win fifty Ranked matches.', coins: 2500, goal: p => [p.wins, 50]},
  {id: 'collection_50', name: 'Full Album', description: `Collect all ${CARD_TOTAL} player cards.`, coins: 3000, goal: p => [p.owned?.length || 0, CARD_TOTAL]}
];
export const achievementById = id => ACHIEVEMENTS.find(a => a.id === id);
// Progress toward an achievement for display, as [current, target], or null when it has no count.
export function achievementProgress(a, profile) {
  if (!a.goal || !profile) return null;
  const [have, need] = a.goal(profile);
  return [Math.min(have || 0, need), need];
}
