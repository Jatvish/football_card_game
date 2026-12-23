"""Checks that roblox/src/shared/Engine.lua scores possessions exactly like public/engine.js.

Needs Node and Python with lupa (pip install lupa). Run: python3 scripts/check-roblox-engine.py
"""
import json, subprocess, sys
from pathlib import Path
from lupa import lua51

ROOT = Path(__file__).resolve().parents[1]
cases = json.loads(subprocess.check_output(['node', str(ROOT / 'scripts/roblox-parity-cases.mjs'), sys.argv[1] if len(sys.argv) > 1 else '3000']))
L = lua51.LuaRuntime(unpack_returned_tuples=True)
Cards = L.execute((ROOT / 'roblox/src/shared/Cards.lua').read_text())
Engine = L.execute((ROOT / 'roblox/src/shared/Engine.lua').read_text())
lt = lambda xs: L.table_from(xs)
bad = 0
for i, c in enumerate(cases):
    a = lt([Cards.byId[x] for x in c['a']]); d = lt([Cards.byId[x] for x in c['d']])
    r = Engine.evaluate(a, d, lt([m + 1 for m in c['marks']]), Cards.chemistry, lt(c['activated']))
    got = {'margin': r.margin, 'attack': r.attack, 'defense': r.defense, 'matchup': r.matchup, 'goal': r.goal, 'keeper': r.keeperMatchup,
           'abilities': [[e.id, e.value, e.target] for e in r.abilities.values()]}
    want = c['r']; want['abilities'] = sorted(want['abilities']); got['abilities'] = sorted(got['abilities'])
    for k in want:
        w, g = want[k], got[k]
        if isinstance(w, float) or isinstance(g, float):
            ok = abs(float(w) - float(g)) < 1e-6
        else:
            ok = w == g
        if not ok:
            bad += 1; print('case', i, k, 'web', w, 'roblox', g); break
    p = c['pen']
    ch = Engine.penaltyChance(Cards.byId[p['taker']], Cards.byId[p['keeper']], p['aim'], p['dive'])
    if abs(ch - p['chance']) > 1e-9: bad += 1; print('case', i, 'penalty', p['chance'], ch)
    uses = L.table_from({k: v for k, v in c['uses'].items()})
    player = L.table_from({'cards': lt([Cards.byId[x] for x in c['squad']]), 'uses': uses})
    req = sorted(Engine.requiredCards(player, c['kind'], c['cap']).values())
    if req != c['required']: bad += 1; print('case', i, 'required', c['required'], req)
    n = len(Engine.lineups(player, c['kind'], c['cap']))
    if n != c['lineups']: bad += 1; print('case', i, 'lineups', c['lineups'], n)
print(f'{len(cases)} cases, {bad} differences')
sys.exit(1 if bad else 0)
