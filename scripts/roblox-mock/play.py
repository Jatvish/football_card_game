"""Plays full Roblox matches headlessly through the real client screens, using a small mock of
Roblox (mock.lua). Needs Python with lupa (pip install lupa). Run: python3 scripts/roblox-mock/play.py 9
"""
import random, sys
from lupa import lua51
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=str(HERE.parents[1]/'roblox/src')+'/'
L=lua51.LuaRuntime(unpack_returned_tuples=True)
L.execute(open(HERE/'mock.lua').read())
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
function RUN_SCRIPT(inst) local fn = assert(loadstring(inst._source, "=" .. inst._props.Name)) setfenv(fn, setmetatable({script = inst}, {__index = _G})) fn() end
''')
mk=L.eval('function(class,name,parent,src) local o=Instance.new(class) o.Name=name if src then o._source=src end if parent then o.Parent=parent end return o end')
svc=L.eval('function(n) return game:GetService(n) end')
RS=svc('ReplicatedStorage'); folder=mk('Folder','FinalWhistle',RS,None)
for n in ['Engine','Cards','Match']: mk('ModuleScript',n,folder,open(ROOT+'shared/'+n+'.lua').read())
server=mk('Script','MatchServer',svc('ServerScriptService'),open(ROOT+'server/MatchServer.server.lua').read().replace('local matches = {}','local matches = {} _G.MATCHES = matches'))
client=mk('LocalScript','MatchClient',None,open(ROOT+'client/MatchClient.client.lua').read())
run=L.globals().RUN_SCRIPT; run(server); run(client)
player=L.globals().MOCK_PLAYER
gui=player.PlayerGui.FinalWhistle
def desc(o):
  for c in o._children.values():
    yield c; yield from desc(c)
def texts(o): return [c._props.Text for c in desc(o) if c.ClassName in ('TextLabel','TextButton') and c._props.Text]
def buttons(): return [c for c in desc(gui) if c.ClassName=='TextButton']
def click(b):
  s=b.Activated; s.Fire(s)
def btn(t):
  for b in buttons():
    if b._props.Text==t: return b
  return None
def toast(): 
  t=[c for c in desc(gui) if c.ClassName=='TextLabel' and c._props.Visible==True and c._props.ZIndex==10]
  return t[0]._props.Text if t else ''
def cardbtns():
  out=[]
  for b in buttons():
    if b._props.Text=='':
      labs=[c._props.Text for c in desc(b) if c.ClassName=='TextLabel']
      out.append((b,labs))
  return out
import collections
stats=collections.Counter()
for game_i in range(int(sys.argv[1]) if len(sys.argv)>1 else 6):
  mode=['Quick · 6 possessions','Tactical · 12 possessions','Penalties only'][game_i%3]
  click(btn(mode)); click(btn(['Rookie','Pro','Legend'][game_i%3])); click(btn('Kick off'))
  for step in range(800):
    T=texts(gui)
    if 'Play again' in T: stats['ended']+=1; stats[[t for t in T if t in ('You win!','You lose.')][0] if any(t in ('You win!','You lose.') for t in T) else 'other']+=1; click(btn('Home')); break
    if btn('Lock in lineup'): click(btn('Lock in lineup')); stats['locks']+=1; continue
    if btn('Pick three cards'):
      cb=cardbtns(); random.shuffle(cb)
      cb.sort(key=lambda x: 0 if any('must play' in l for l in x[1]) else 1)
      for b,l in cb:
        if b._props.Active is False: continue
        click(b)
        if btn('Lock in lineup'): break
      # arm a random ability
      arm=[b for b in buttons() if b._props.Text.startswith('Arm: ')]
      if arm and random.random()<.5: click(random.choice(arm))
      continue
    if btn('Confirm marking'):
      m=[b for b in buttons() if b._props.Text.startswith('Mark ')]
      click(random.choice(m)); click(btn('Confirm marking')); stats['marks']+=1; continue
    for t in ('Next possession','To full time','Next kick'):
      if btn(t): click(btn(t)); break
    else:
      if btn('Shoot') or btn('Dive'):
        for b,l in cardbtns(): click(b); break
        click(btn(random.choice(['Left','Center','Right'])))
        click(btn('Shoot') or btn('Dive')); stats['pens']+=1; continue
      print('STUCK', T[:40], toast()); sys.exit(1)
  else:
    r=L.eval('function(p) return MATCHES[p] end')(player); print('too many steps', texts(gui)[:20], toast(), r.stage, r.phase, r.shootout and [(h.player,h.goal,h.taker) for h in r.shootout.history.values()], r.shootout.used[1] and list(r.shootout.used[1].values())); sys.exit(1)
print(dict(stats)); print('toast:', toast())
