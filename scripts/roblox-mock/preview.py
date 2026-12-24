"""Draws the Roblox screens as HTML pages, so their layout can be checked without Roblox Studio.

It plays a Coach AI match through the real client with the mock (mock.lua), turns the GUI tree into
HTML at each step and writes one page per screen to the folder given (default /tmp/roblox-preview).
Open them in a browser, or screenshot them. Photos come from public/players. It approximates Roblox
layout (UDim2 sizes, list and grid layouts, corners, strokes, gradients), so it shows layout and
colour, not exact pixels. Needs Python with lupa. Run: python3 scripts/roblox-mock/preview.py [out]
"""
import html, json, random, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/roblox-preview')
OUT.mkdir(parents=True, exist_ok=True)
random.seed(7)

# Fake photo ids so the preview shows the portraits from public/players.
cards = json.loads((ROOT / 'data/players.json').read_text(encoding='utf-8'))['cards']
fake = {c['id']: 900000 + i for i, c in enumerate(cards) if c.get('photo')}
by_asset = {v: (ROOT / 'public/players' / (k + '.webp')).as_uri() for k, v in fake.items()}
photos_src = (ROOT / 'roblox/src/shared/Photos.lua').read_text(encoding='utf-8').replace('Photos.ids = {\n}', 'Photos.ids = {' + ', '.join(f'{k} = {v}' for k, v in fake.items()) + '}')

import importlib.util
spec = importlib.util.spec_from_file_location('play_setup', HERE / 'play.py')
src = (HERE / 'play.py').read_text(encoding='utf-8')
# Reuse play.py's setup (mock, scripts and Client helper) but not its test run.
setup = src.split('A, B = Client(players[0]), Client(players[1])')[0]
setup = setup.replace("for n in ['Engine', 'Cards', 'Match', 'Shop', 'Photos']: mk('ModuleScript', n, folder, (ROOT / 'shared' / (n + '.lua')).read_text(encoding='utf-8'))",
  "for n in ['Engine', 'Cards', 'Match', 'Shop']: mk('ModuleScript', n, folder, (ROOT / 'shared' / (n + '.lua')).read_text(encoding='utf-8'))\nmk('ModuleScript', 'Photos', folder, PHOTOS_SRC)")
assert 'PHOTOS_SRC' in setup
env = {'__file__': str(HERE / 'play.py'), 'PHOTOS_SRC': photos_src}
exec(compile(setup, 'play-setup', 'exec'), env)
Client, players, G = env['Client'], env['players'], env['G']
A = Client(players[0])

def rgb(c, alpha=1.0):
  return f'rgba({round(c.r * 255)},{round(c.g * 255)},{round(c.b * 255)},{alpha:.3f})' if c is not None else 'transparent'
def udim(s, o): return f'{o}px' if not s else f'calc({s * 100:.4f}% + {o}px)'
def enum(v): return str(v).split('.')[-1] if v is not None else ''
def children(o): return sorted(list(o._children.values()), key=lambda c: (c._props.LayoutOrder or 0))
def kids_of(o, cls): return [c for c in o._children.values() if c.ClassName == cls]

GUI = ('Frame', 'TextLabel', 'TextButton', 'ImageLabel', 'ImageButton', 'ScrollingFrame')
def render(o, layout=None):
  if o.ClassName not in GUI: return ''
  P = o._props
  if P.Visible is False: return ''
  st = []
  size = P.Size
  auto = enum(P.AutomaticSize)
  grid_cell = layout and layout.ClassName == 'UIGridLayout'
  if grid_cell:
    cs = layout._props.CellSize
    st += [f'width:{udim(cs.xs, cs.xo)}', f'height:{udim(cs.ys, cs.yo)}', 'position:relative', 'flex:none']
  else:
    if size:
      st.append('width:auto' if auto in ('X', 'XY') else f'width:{udim(size.xs, size.xo)}')
      st.append(f'min-height:{size.yo}px;height:auto' if auto in ('Y', 'XY') else f'height:{udim(size.ys, size.yo)}')
      if auto in ('X', 'XY'): st.append(f'min-width:{size.xo}px')
    if layout:
      st += ['position:relative', 'flex:none']
    else:
      pos = P.Position
      st.append('position:absolute')
      if pos: st += [f'left:{udim(pos.xs, pos.xo)}', f'top:{udim(pos.ys, pos.yo)}']
      else: st += ['left:0', 'top:0']
  tr = []
  ap = P.AnchorPoint
  if ap and not layout and not grid_cell and (ap.args[1] or ap.args[2]): tr.append(f'translate({-ap.args[1] * 100}%,{-ap.args[2] * 100}%)')
  if P.Rotation: tr.append(f'rotate({P.Rotation}deg)')
  for sc in kids_of(o, 'UIScale'):
    if sc._props.Scale not in (None, 1): tr.append(f'scale({sc._props.Scale})')
  if tr: st.append('transform:' + ' '.join(tr))
  bt = P.BackgroundTransparency or 0
  grads = kids_of(o, 'UIGradient')
  if bt < 1 and P.BackgroundColor3 is not None:
    if grads and grads[0]._props.Color:
      g = grads[0]._props
      bc = P.BackgroundColor3
      mul = lambda c: type('c', (), {'r': c.r * bc.r, 'g': c.g * bc.g, 'b': c.b * bc.b})
      st.append(f'background:linear-gradient({(g.Rotation or 0) + 90}deg,{rgb(mul(g.Color.a), 1 - bt)},{rgb(mul(g.Color.b), 1 - bt)})')
    else:
      st.append(f'background:{rgb(P.BackgroundColor3, 1 - bt)}')
  elif bt < 1 and o.ClassName in ('Frame', 'TextButton', 'ScrollingFrame'):
    st.append(f'background:rgba(163,162,165,{1 - bt})')
  for c in kids_of(o, 'UICorner'):
    r = c._props.CornerRadius
    st.append(f'border-radius:{r.o if r and not r.s else 9999}px')
  for s in kids_of(o, 'UIStroke'):
    if s._props.Enabled is not False:
      st.append(f'box-shadow:0 0 0 {s._props.Thickness or 1}px {rgb(s._props.Color, 1 - (s._props.Transparency or 0))}')
  for p in kids_of(o, 'UIPadding'):
    q = p._props
    st.append('padding:' + ' '.join(f'{(getattr(q, k) or env_udim0).o}px' for k in ('PaddingTop', 'PaddingRight', 'PaddingBottom', 'PaddingLeft')))
    st.append('box-sizing:border-box')
  for c in kids_of(o, 'UISizeConstraint'):
    m = c._props.MaxSize
    if m and m.args[1] < 1e9: st.append(f'max-width:{m.args[1]}px')
  if P.ClipsDescendants or o.ClassName == 'ScrollingFrame' and False: st.append('overflow:hidden')
  if P.ZIndex: st.append(f'z-index:{P.ZIndex}')
  lay = (kids_of(o, 'UIListLayout') + kids_of(o, 'UIGridLayout') or [None])[0]
  inner = ''
  if lay is not None:
    L = lay._props
    if lay.ClassName == 'UIGridLayout':
      cp = L.CellPadding
      st += ['display:flex', 'flex-wrap:wrap', 'align-content:flex-start', f'gap:{cp.yo}px {cp.xo}px']
    else:
      horiz = enum(L.FillDirection) == 'Horizontal'
      gap = L.Padding.o if L.Padding else 0
      st += ['display:flex', f'flex-direction:{"row" if horiz else "column"}', f'gap:{gap}px']
      if L.Wraps: st.append('flex-wrap:wrap')
      ha = enum(L.HorizontalAlignment)
      va = enum(L.VerticalAlignment)
      if horiz:
        st.append('justify-content:' + {'Center': 'center', 'Right': 'flex-end'}.get(ha, 'flex-start'))
        st.append('align-items:' + {'Center': 'center', 'Bottom': 'flex-end'}.get(va, 'flex-start'))
      else:
        st.append('align-items:' + {'Center': 'center', 'Right': 'flex-end'}.get(ha, 'flex-start'))
    inner = ''.join(render(c, lay) for c in children(o))
  else:
    inner = ''.join(render(c, None) for c in children(o))
  if o.ClassName in ('TextLabel', 'TextButton') and P.Text:
    font = enum(P.Font)
    weight = 900 if 'Black' in font else 700 if 'Bold' in font else 400
    tt = P.TextTransparency or 0
    xa = enum(P.TextXAlignment) or 'Center'
    st += [f'font-size:{P.TextSize or 14}px', f'font-weight:{weight}', f'color:{rgb(P.TextColor3, 1 - tt) if P.TextColor3 else "#000"}', 'line-height:1.15',
           'text-align:' + {'Left': 'left', 'Right': 'right'}.get(xa, 'center')]
    if P.TextWrapped: st.append('white-space:normal;overflow-wrap:anywhere')
    else: st.append('white-space:nowrap')
    if enum(P.TextTruncate) == 'AtEnd': st.append('overflow:hidden;text-overflow:ellipsis')
    if lay is None:
      st += ['display:flex', 'align-items:center', 'justify-content:' + {'Left': 'flex-start', 'Right': 'flex-end'}.get(xa, 'center')]
      inner = f'<span style="min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis">{html.escape(P.Text)}</span>' + inner
  if o.ClassName in ('ImageLabel', 'ImageButton') and P.Image:
    aid = int(P.Image.split('id=')[1].split('&')[0]) if 'id=' in P.Image else None
    if aid in by_asset: st.append(f"background:url('{by_asset[aid]}') center 15%/cover")
  return f'<div style="{";".join(st)}">{inner}</div>'

env_udim0 = G.UDim.new(0, 0)

def page(name, w=1366, h=768):
  gui = A.gui
  body = ''.join(render(c) for c in children(gui))
  doc = f'''<!doctype html><meta charset="utf-8"><style>body{{margin:0;background:#2a3a30;font-family:Montserrat,"Gotham","Segoe UI",Arial,sans-serif}}
  #s{{position:relative;width:{w}px;min-height:{h}px;overflow:hidden}} #s>div{{min-height:{h}px}}</style><div id="s">{body}</div>'''
  (OUT / f'{name}.html').write_text(doc, encoding='utf-8')
  print('wrote', OUT / f'{name}.html')

# Lobby, then a Coach AI match, capturing each kind of screen once.
page('lobby')
A.click(A.btn('Coach AI'))
page('coach-menu')
A.click(A.btn('Kick off against Coach AI'))
seen = set()
for _ in range(400):
  T = A.texts()
  kind = 'end' if 'Back to lobby' in T else 'attack' if 'Build your attack.' in T else 'defend' if 'Set your defence.' in T else 'mark' if 'Who marks who?' in T else 'result' if 'MATCH HIGHLIGHT' in T else None
  if kind and kind not in seen:
    seen.add(kind); page(kind, h=2200)
    if kind in ('attack', 'defend'):
      r = A.step(); page(kind + '-picked', h=2200); continue
  if kind == 'end': break
  if A.step() is None: break
print('screens:', sorted(seen))
