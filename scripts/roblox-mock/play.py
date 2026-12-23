"""Plays full Roblox matches headlessly through the real client screens, using a small mock of
Roblox (mock.lua): first against Coach AI, then two players in one server.
Needs Python with lupa (pip install lupa). Run: python3 scripts/roblox-mock/play.py 9
"""
import collections, random, sys
from pathlib import Path
from lupa import lua51

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1] / 'roblox/src'
L = lua51.LuaRuntime(unpack_returned_tuples=True)
L.execute((HERE / 'mock.lua').read_text())
L.execute(r'''
local real_require = require
function require(x)
  if type(x) == "table" and x._source then
    if x._loaded == nil then
      local fn = assert(loadstring(x._source, "=" .. x._props.Name))
      setfenv(fn, setmetatable({script = x}, {__index = _G}))
      x._loaded = fn()
    end
    return x._loaded
  end
  return real_require(x)
end
function RUN_SCRIPT(inst, player) if player then CURRENT_PLAYER = player end local fn = assert(loadstring(inst._source, "=" .. inst._props.Name)) setfenv(fn, setmetatable({script = inst}, {__index = _G})) fn() end
function SET_PLAYER(p) CURRENT_PLAYER = p end
''')
mk = L.eval('function(class,name,parent,src) local o=Instance.new(class) o.Name=name if src then o._source=src end if parent then o.Parent=parent end return o end')
svc = L.eval('function(n) return game:GetService(n) end')
folder = mk('Folder', 'FinalWhistle', svc('ReplicatedStorage'), None)
for n in ['Engine', 'Cards', 'Match']: mk('ModuleScript', n, folder, (ROOT / 'shared' / (n + '.lua')).read_text())
server = mk('Script', 'MatchServer', svc('ServerScriptService'), (ROOT / 'server/MatchServer.server.lua').read_text())
G = L.globals()
G.RUN_SCRIPT(server, None)
players = [G.MOCK_PLAYERS[1], G.MOCK_PLAYERS[2]]
for p in players:
  client = mk('LocalScript', 'MatchClient', None, (ROOT / 'client/MatchClient.client.lua').read_text())
  G.RUN_SCRIPT(client, p)

def desc(o):
  for c in o._children.values():
    yield c; yield from desc(c)
class Client:
  def __init__(self, player): self.player = player; self.gui = player.PlayerGui.FinalWhistle
  def texts(self): return [c._props.Text for c in desc(self.gui) if c.ClassName in ('TextLabel', 'TextButton') and c._props.Text]
  def buttons(self): return [c for c in desc(self.gui) if c.ClassName == 'TextButton']
  def btn(self, t): return next((b for b in self.buttons() if b._props.Text == t), None)
  def click(self, b): G.SET_PLAYER(self.player); s = b.Activated; s.Fire(s)
  def toast(self):
    t = [c for c in desc(self.gui) if c.ClassName == 'TextLabel' and c._props.Visible == True and c._props.ZIndex == 10]
    return t[0]._props.Text if t else ''
  def cards(self): return [(b, [c._props.Text for c in desc(b) if c.ClassName == 'TextLabel']) for b in self.buttons() if b._props.Text == '']
  # One move if there is one to make. Returns what it did, or None while waiting.
  def step(self):
    T = self.texts()
    if 'Play again' in T or 'Find another match' in T:
      return 'ended:' + next((t for t in T if t in ('You win!', 'You lose.', 'They left. You win.', 'You left the match.')), '?')
    if self.btn('Lock in lineup'): self.click(self.btn('Lock in lineup')); return 'lock'
    if self.btn('Pick three cards'):
      cb = self.cards(); random.shuffle(cb)
      cb.sort(key=lambda x: 0 if any('must play' in l for l in x[1]) else 1)
      for b, _ in cb:
        if b._props.Active is False: continue
        self.click(b)
        if self.btn('Lock in lineup'): break
      arm = [b for b in self.buttons() if b._props.Text.startswith('Arm: ')]
      if arm and random.random() < .5: self.click(random.choice(arm))
      return 'pick'
    if self.btn('Confirm marking'):
      self.click(random.choice([b for b in self.buttons() if b._props.Text.startswith('Mark ')])); self.click(self.btn('Confirm marking')); return 'mark'
    for t in ('Next possession', 'To full time', 'Next kick'):
      if self.btn(t): self.click(self.btn(t)); return 'next'
    if self.btn('Shoot') or self.btn('Dive'):
      for b, _ in self.cards(): self.click(b); break
      self.click(self.btn(random.choice(['Left', 'Center', 'Right'])))
      self.click(self.btn('Shoot') or self.btn('Dive')); return 'pen'
    return None

A, B = Client(players[0]), Client(players[1])
stats = collections.Counter()
games = int(sys.argv[1]) if len(sys.argv) > 1 else 6
MODES = ['Quick · 6 possessions', 'Tactical · 12 possessions', 'Penalties only']
for g in range(games):
  A.click(A.btn(MODES[g % 3])); A.click(A.btn(['Rookie', 'Pro', 'Legend'][g % 3])); A.click(A.btn('Kick off against Coach AI'))
  for _ in range(900):
    r = A.step()
    if r and r.startswith('ended'): stats['bot ' + r] += 1; A.click(A.btn('Home')); break
    if r is None: print('STUCK vs bot', A.texts()[:30], A.toast()); sys.exit(1)
  else: print('too long'); sys.exit(1)
# Two players in one server.
for g in range(games):
  mode = MODES[g % 3]
  A.click(A.btn(mode)); A.click(A.btn('Play someone in this server'))
  assert 'FINDING A RIVAL' in A.texts(), A.texts()[:10]
  B.click(B.btn(mode)); B.click(B.btn('Play someone in this server'))
  done = set()
  for _ in range(3000):
    ra, rb = A.step(), B.step()
    for who, r in (('A', ra), ('B', rb)):
      if r and r.startswith('ended'): done.add(who + r)
    if len(done) == 2: break
    if ra is None and rb is None: print('STUCK 2p', A.texts()[:25], '|', B.texts()[:25], A.toast(), B.toast()); sys.exit(1)
  else: print('too long 2p'); sys.exit(1)
  res = sorted(done); stats['2p'] += 1
  assert ('Aended:You win!' in res) != ('Bended:You win!' in res), res
  A.click(A.btn('Home')); B.click(B.btn('Home'))
# A rival who leaves concedes.
A.click(A.btn('Play someone in this server')); B.click(B.btn('Play someone in this server'))
B.click(B.btn('Leave match'))
assert 'They left. You win.' in A.texts(), A.texts()[:20]
wins = [p.leaderstats.Wins.Value for p in players]
print(dict(stats), 'wins', wins)
