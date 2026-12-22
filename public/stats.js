// Match statistics built from the possession history that the server already sends.
export function matchStats(history, players) {
  const side = i => {
    const own = history.filter(h => h.attacker === i), against = history.filter(h => h.attacker !== i);
    const avg = (xs, f) => xs.length ? Math.round(xs.reduce((s, x) => s + f(x), 0) / xs.length) : 0;
    const goals = own.filter(h => h.goal).length;
    return {
      name: players[i]?.name || 'Player',
      attacks: own.length,
      goals,
      conversion: own.length ? Math.round(100 * goals / own.length) : 0,
      attackPower: avg(own, h => h.attack),
      defencePower: avg(against, h => h.defense),
      stops: against.filter(h => !h.goal).length,
      bestMargin: own.length ? Math.max(...own.map(h => h.margin)) : 0,
      chemistry: avg(own, h => h.attackChem || 0),
      abilities: history.reduce((s, h) => s + (h.abilities || []).filter(a => a.triggered && (h.attacker === i ? h.attackCards : h.defenseCards)?.some(c => c.id === a.id)).length, 0)
    };
  };
  const scorers = new Map();
  for (const h of history.filter(h => h.goal)) {
    const lead = h.attackCards?.[0];
    if (!lead) continue;
    const k = lead.id + ':' + h.attacker, cur = scorers.get(k) || {name: lead.name, side: h.attacker, goals: 0};
    cur.goals++; scorers.set(k, cur);
  }
  return {sides: [side(0), side(1)], scorers: [...scorers.values()].sort((a, b) => b.goals - a.goals), timeline: history.map(h => ({n: h.number, side: h.attacker, goal: h.goal, margin: h.margin}))};
}
