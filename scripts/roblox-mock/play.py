"""Plays full Roblox matches headlessly through the real client screens, using a small mock of
Roblox (mock.lua): against Coach AI, through the queues, at a 1v1 table, then the shop and boards.
Needs Python with lupa (pip install lupa). Run: python3 scripts/roblox-mock/play.py 9
"""
import collections, random, sys
from pathlib import Path
from lupa import lua51

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1] / 'roblox/src'
L = lua51.LuaRuntime(unpack_returned_tuples=True)
L.execute((HERE / 'mock.lua').read_text(encoding='utf-8'))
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
for n in ['Engine', 'Cards', 'Match', 'Shop', 'Photos']: mk('ModuleScript', n, folder, (ROOT / 'shared' / (n + '.lua')).read_text(encoding='utf-8'))
mk('ModuleScript', 'Lobby', svc('ServerScriptService'), (ROOT / 'server/Lobby.lua').read_text(encoding='utf-8'))
server = mk('Script', 'MatchServer', svc('ServerScriptService'), (ROOT / 'server/MatchServer.server.lua').read_text(encoding='utf-8'))
G = L.globals()
L.execute('STORES.FinalWhistleWins = nil; local s = game:GetService("DataStoreService"):GetDataStore("FinalWhistleWins"); s.data["wins_1"] = 7')
G.RUN_SCRIPT(server, None)
players = [G.MOCK_PLAYERS[1], G.MOCK_PLAYERS[2]]
for p in players:
  client = mk('LocalScript', 'MatchClient', None, (ROOT / 'client/MatchClient.client.lua').read_text(encoding='utf-8'))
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
    if 'Back to lobby' in T:
      return 'ended:' + next((t for t in T if t in ('You win!', 'You lose.', 'They left. You win.', 'You left the match.')), '?')
    if self.btn('Lock in lineup'): self.click(self.btn('Lock in lineup')); return 'lock'
    if self.btn('Pick three cards'):
      cb = [x for x in self.cards() if any(l.endswith(' uses') for l in x[1])]; random.shuffle(cb)
      cb.sort(key=lambda x: 0 if 'PLAY NOW' in x[1] else 1)
      for b, _ in cb:
        if b._props.Active is False: continue
        self.click(b)
        if self.btn('Lock in lineup'): break
      arm = [b for b in self.buttons() if b._props.Text.startswith('✦ ') and not b._props.Text.startswith('✦ ARMED')]
      if arm and random.random() < .5: self.click(random.choice(arm))
      return 'pick'
    if self.btn('Confirm marking'):
      marks = [b for b in self.buttons() if b._props.Text.replace('✓  ', '').split(' · ')[0] in ('Finisher', 'Creator', 'Runner')]
      assert len(marks) == 6, [b._props.Text for b in self.buttons()]
      self.click(random.choice(marks)); self.click(self.btn('Confirm marking')); return 'mark'
    for t in ('Next possession →', 'To full time →', 'Next kick →'):
      if self.btn(t): self.click(self.btn(t)); return 'next'
    if self.btn('Shoot') or self.btn('Dive'):
      for b, labs in self.cards():
        if any(l.startswith('FIN ') or l.startswith('REF ') for l in labs): self.click(b); break
      self.click(self.btn(random.choice(['Left', 'Center', 'Right'])))
      self.click(self.btn('Shoot') or self.btn('Dive')); return 'pen'
    return None

A, B = Client(players[0]), Client(players[1])
stats = collections.Counter()
games = int(sys.argv[1]) if len(sys.argv) > 1 else 6
MODES = ['Quick · 6 possessions', 'Tactical · 12 possessions', 'Penalties only']
world = svc('Workspace').Lobby
def in_lobby(c): return c.gui.Hud._props.Visible is True
def prompt(c, name):
  p = next(o for o in desc(world) if o.ClassName == 'ProximityPrompt' and o._props.attr_Open == name)
  G.SET_PLAYER(c.player); svc('ProximityPromptService').PromptTriggered.FireFor(svc('ProximityPromptService').PromptTriggered, c.player, p)
def to_lobby(c): c.click(c.btn('Back to lobby')); assert in_lobby(c), c.texts()[:20]
def play_out(what):
  done = {}
  for _ in range(3000):
    ra, rb = A.step(), B.step()
    for who, r in (('A', ra), ('B', rb)):
      if r and r.startswith('ended'): done[who] = r
    if len(done) == 2: break
    if ra is None and rb is None: print('STUCK', what, A.texts()[:25], '|', B.texts()[:25], A.toast(), B.toast()); sys.exit(1)
  else: print('too long', what); sys.exit(1)
  assert (done['A'] == 'ended:You win!') != (done['B'] == 'ended:You win!'), done
  stats[what] += 1
  return 'A' if done['A'] == 'ended:You win!' else 'B'
val = lambda p, k: p.leaderstats[k].Value
def coins(c): return int(next(t for t in c.texts() if t.endswith(' coins') and ' RP' in t).split('· ')[-1].split()[0])

assert in_lobby(A) and in_lobby(B)
assert val(players[0], 'Wins') == 7, 'wins saved by the older version carry over'
prompt(A, 'coach')
for g in range(games):
  if in_lobby(A): A.click(A.btn('Coach AI'))
  A.click(A.btn(MODES[g % 3])); A.click(A.btn(['Rookie', 'Pro', 'Legend'][g % 3])); A.click(A.btn('Kick off against Coach AI'))
  for _ in range(900):
    r = A.step()
    if r and r.startswith('ended'): stats['bot ' + r] += 1; to_lobby(A); break
    if r is None: print('STUCK vs bot', A.texts()[:30], A.toast()); sys.exit(1)
  else: print('too long'); sys.exit(1)
assert val(players[0], 'RP') == 0, 'Coach AI matches give no rank points'

# Queues: the first player keeps roaming until a second one joins.
for g in range(games):
  kind = ['quick', 'ranked'][g % 2]
  prompt(A, kind)
  assert in_lobby(A) and any('Finding a r' in t for t in A.texts())
  before = [val(p, 'RP') for p in players]
  prompt(B, kind)
  assert not in_lobby(A) and not in_lobby(B)
  winner = play_out(kind)
  gained = [val(p, 'RP') - b for p, b in zip(players, before)]
  w = 0 if winner == 'A' else 1
  if kind == 'ranked': assert gained[w] == 25 and gained[1 - w] == -min(15, before[1 - w]), gained
  else: assert gained == [0, 0], gained
  to_lobby(A)
  assert in_lobby(A)
  B.click(B.btn('Back to lobby')); assert in_lobby(A) and in_lobby(B), 'a finished rival must not reopen the match'

# A cancelled queue, and different queues, never pair.
prompt(A, 'quick'); A.click(A.btn('Cancel')); prompt(B, 'quick'); assert in_lobby(A) and in_lobby(B)
prompt(A, 'ranked'); assert in_lobby(A) and in_lobby(B)
A.click(A.btn('Cancel')); B.click(B.btn('Cancel'))

# Every 1v1 table starts a match when both seats are taken.
seats = [o for o in desc(world) if o.ClassName == 'Seat']
assert len(seats) == 12
def sit(p, seat): seat.Occupant = p.Character.Humanoid if p else None
for t in range(6):
  a, b = seats[2 * t], seats[2 * t + 1]
  sit(players[0], a)
  assert in_lobby(A) and any('waiting for someone to sit' in t for t in A.texts() if t)
  sit(players[1], b)
  assert not in_lobby(A) and not in_lobby(B)
  play_out('table'); to_lobby(A); to_lobby(B)
  assert players[0].Character.Humanoid._props.Sit is False
  sit(None, a); sit(None, b)

# An early forfeit concedes the match but pays no coins or rank points to the winner.
rp, money = val(players[0], 'RP'), coins(A)
prompt(A, 'ranked'); prompt(B, 'ranked'); B.click(B.btn('Leave match ↗'))
assert 'They left. You win.' in A.texts(), A.texts()[:20]
to_lobby(A); to_lobby(B)
assert (val(players[0], 'RP'), coins(A)) == (rp, money)

# Shop: too poor, buy, wear and take off; the server refuses items that aren't owned.
call = L.eval('function(p, action, id) return game:GetService("ReplicatedStorage").FinalWhistle.MatchAction._props.OnServerInvoke(p, action, {id = id}) end')
assert call(players[0], 'equip', 'r_gold').error and call(players[0], 'buy', 'nope').error
prompt(A, 'shop'); assert not in_lobby(A)
buy = next(b for b in A.buttons() if b._props.Text == 'Buy · 100 coins')
money = coins(A); A.click(buy)
assert coins(A) == money - 100 and A.btn('Take off'), A.texts()[:30]
tag = players[0].Character.Head.FinalWhistleTag
assert any('The Boss' in c._props.Text for c in desc(tag) if c.ClassName == 'TextLabel')
A.click(A.btn('Take off')); assert A.btn('Wear') and coins(A) == money - 100
A.click(A.btn('Close')); assert in_lobby(A)
while not call(players[0], 'buy', 'r_gold').error: pass
board = [c._props.Text for c in desc(world.Board_server) if c.ClassName == 'TextLabel' and c._props.Text]
assert any(t.startswith('Jat · ') for t in board) and 'In the lobby' in board, board

# Leaving saves the profile.
svc('Players').PlayerRemoving.Fire(svc('Players').PlayerRemoving, players[0])
saved = G.STORES.FinalWhistleProfiles.data.p_1
assert saved.wins == val(players[0], 'Wins') and 't_boss' in list(saved.owned.values()), dict(saved)
print(dict(stats), 'wins', [val(p, 'Wins') for p in players], 'RP', [val(p, 'RP') for p in players])
