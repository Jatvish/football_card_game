-- Final Whistle rules, ported from public/engine.js. Pure functions shared by server and client.
-- Written in plain Lua 5.1 style (no type annotations) so it runs in Roblox and in the parity check.
-- Index conventions: attack slots 1 Finisher, 2 Creator, 3 Runner; defence slots 1 and 2 are
-- defenders, 3 the keeper. marks[i] is the attack slot that defender i marks.
local Engine = {}

Engine.CAP = 3
Engine.BALANCE = {defenceBaseline = 3, markerDivisor = 3, duelCap = 4, matchupCap = 8}
Engine.ATTACK_ROLES = {"Finisher", "Creator", "Runner"}
Engine.DEFENSE_ROLES = {"Defender 1", "Defender 2", "Goalkeeper"}

local function clamp(n, lo, hi) if n < lo then return lo elseif n > hi then return hi end return n end
local function round3(n) return math.floor(n * 1000 + 0.5) / 1000 end
local function contains(list, x) for _, v in ipairs(list) do if v == x then return true end end return false end
local function indexOf(list, x) for i, v in ipairs(list) do if v == x then return i end end return 0 end
Engine.clamp = clamp
Engine.round3 = round3
Engine.contains = contains

function Engine.pairKey(a, b) if a < b then return a .. ":" .. b end return b .. ":" .. a end

function Engine.penaltyChance(taker, keeper, aim, dive)
  local quality = .55 * taker.stats.finishing + .45 * taker.stats.composure
  local saving = .55 * keeper.stats.reflexes + .45 * keeper.stats.gk_positioning
  local advantage = (quality - saving) / 200
  if aim == dive then return clamp(.15 + advantage, .05, .25) end
  return clamp(.76 + advantage, .25, .95)
end

Engine.ABILITIES = {
  engine = {name = "Midfield engine", text = "Once per match: +2 attack as Runner with off-ball movement of at least 75."},
  control = {name = "Elite close control", text = "Once per match: +3 matchup when marked and dribbling beats the marker's average tackling and awareness."},
  aerial = {name = "Aerial threat", text = "Once per match: +2 matchup as a marked finisher with greater aerial ability than the marker."},
  vision = {name = "Defence-splitting pass", text = "Once per match: +2 attack as Creator when vision is at least 92."},
  burst = {name = "Explosive run", text = "Once per match: +2 matchup as Runner when unmarked or faster than the marker."},
  finish = {name = "Ice-cold finish", text = "Once per match: +2 attack as Finisher when composure is at least 90."},
  leader = {name = "Defensive leader", text = "Once per match: +2 defence when both selected defenders are centre-backs."},
  recovery = {name = "Recovery tackle", text = "Once per match: +2 defence when marking the Runner with at least as much pace."},
  sweeper = {name = "Sweeper keeper", text = "Once per match: +2 defence against a Runner with pace of at least 90."},
  reflex = {name = "Last line", text = "Once per match: +2 defence against a Finisher with finishing of at least 92."},
}

-- What a manager can know before the reveal: "ready", "never" or "depends".
function Engine.abilityOutlook(c, slot, kind, lineup)
  local s, a = c.stats, c.ability
  if kind == "attack" then
    if a == "engine" then return (slot == 3 and s.off_ball >= 75) and "ready" or "never" end
    if a == "vision" then return (slot == 2 and s.vision >= 92) and "ready" or "never" end
    if a == "finish" then return (slot == 1 and s.composure >= 90) and "ready" or "never" end
    if a == "control" then return "depends" end
    if a == "aerial" then return slot == 1 and "depends" or "never" end
    if a == "burst" then return slot == 3 and "depends" or "never" end
    return "never"
  end
  lineup = lineup or {}
  if a == "leader" then
    return (slot < 3 and #lineup == 3 and lineup[1].position == "CB" and lineup[2].position == "CB") and "ready" or "never"
  end
  if a == "recovery" then return slot < 3 and "depends" or "never" end
  if a == "sweeper" or a == "reflex" then return slot == 3 and "depends" or "never" end
  return "never"
end

local function suitability(c, role)
  local p = c.position
  if role == 1 then
    if p == "ST" or p == "CF" then return 2 elseif p == "CAM" or p == "CM" then return -2 elseif p == "CDM" then return -3 end
    return 0
  elseif role == 2 then
    if p == "ST" or p == "CF" then return -2 elseif p == "CAM" or p == "CM" then return 2 elseif p == "CDM" then return 1 end
    return 0
  end
  if p == "LW" or p == "RW" then return 2 elseif p == "CDM" then return -2 end
  return 0
end
Engine.suitability = suitability

function Engine.roleScore(c, role)
  local s = c.stats
  local v
  if role == 1 then v = .45 * s.finishing + .25 * s.attacking_positioning + .2 * s.composure + .1 * s.pace
  elseif role == 2 then v = .35 * s.passing + .3 * s.vision + .2 * s.dribbling + .15 * s.control
  else v = .4 * s.pace + .3 * s.dribbling + .2 * s.off_ball + .1 * s.physicality end
  return v + suitability(c, role)
end
function Engine.dScore(c) local s = c.stats return .3 * s.pace + .25 * s.tackling + .25 * s.marking + .2 * s.awareness end
function Engine.gScore(c) local s = c.stats return .4 * s.reflexes + .25 * s.gk_positioning + .2 * s.one_on_one + .15 * s.handling end

function Engine.chemistryLinks(cards, chemistry)
  local links = {}
  for i = 1, #cards do
    for j = i + 1, #cards do
      local link = chemistry[Engine.pairKey(cards[i].id, cards[j].id)]
      table.insert(links, {a = cards[i].name, b = cards[j].name, value = link and link.value or 0, reason = link and link.reason or "No curated shared-playing link"})
    end
  end
  return links
end

function Engine.attack(cards, chemistry)
  local scores = {Engine.roleScore(cards[1], 1), Engine.roleScore(cards[2], 2), Engine.roleScore(cards[3], 3)}
  local links = Engine.chemistryLinks(cards, chemistry)
  local total = 0
  for _, l in ipairs(links) do total = total + l.value end
  local chem = math.min(4, total)
  local p1, p2, p3 = cards[1].position, cards[2].position, cards[3].position
  local shape = 0
  if p1 == p2 and p2 == p3 then shape = -3
  elseif (p1 == "ST" or p1 == "CF") and (p2 == "CAM" or p2 == "CM" or p2 == "CDM") and (p3 == "LW" or p3 == "RW") then shape = 3 end
  local base = .4 * scores[1] + .35 * scores[2] + .25 * scores[3]
  return {value = base + chem + shape, base = base, chemistry = chem, shape = shape, scores = scores, links = links}
end

function Engine.defense(cards, chemistry)
  local scores = {Engine.dScore(cards[1]), Engine.dScore(cards[2]), Engine.gScore(cards[3])}
  local links = Engine.chemistryLinks({cards[1], cards[2]}, chemistry)
  local chem = math.min(2, links[1].value)
  local cb = cards[1].position == "CB" or cards[2].position == "CB"
  local fb = cards[1].position == "LB" or cards[1].position == "RB" or cards[2].position == "LB" or cards[2].position == "RB"
  local shape = (cb and fb) and 2 or 0
  local base = .275 * scores[1] + .275 * scores[2] + .45 * scores[3]
  return {value = base + chem + shape + Engine.BALANCE.defenceBaseline, base = base, chemistry = chem, shape = shape, baseline = Engine.BALANCE.defenceBaseline, scores = scores, links = links}
end

function Engine.markerScore(a, d, role)
  local x, y = a.stats, d.stats
  local raw
  if role == 1 then raw = .25 * (x.finishing - y.tackling) + .2 * (x.dribbling - y.marking) + .2 * (x.physicality - y.strength) + .2 * (x.off_ball - y.awareness) + .15 * (x.aerial - y.aerial)
  elseif role == 2 then raw = .25 * (x.passing - y.awareness) + .25 * (x.vision - y.marking) + .3 * (x.dribbling - y.tackling) + .2 * (x.control - y.awareness)
  else raw = .4 * (x.pace - y.pace) + .2 * (x.dribbling - y.tackling) + .25 * (x.off_ball - y.awareness) + .15 * (x.physicality - y.strength) end
  return clamp(raw / Engine.BALANCE.markerDivisor, -Engine.BALANCE.duelCap, Engine.BALANCE.duelCap)
end

-- Settle one possession. a and d are 3-card lists, marks = {attackSlotForDefender1, attackSlotForDefender2}.
function Engine.evaluate(a, d, marks, chemistry, activated)
  activated = activated or {}
  local A, D, events = Engine.attack(a, chemistry), Engine.defense(d, chemistry), {}
  local duels = {}
  for i, r in ipairs(marks) do
    table.insert(duels, {attacker = a[r].name, defender = d[i].name, role = Engine.ATTACK_ROLES[r], value = Engine.markerScore(a[r], d[i], r)})
  end
  local keeper = clamp((.6 * a[1].stats.finishing + .4 * a[1].stats.composure - (.6 * d[3].stats.reflexes + .4 * d[3].stats.gk_positioning)) / 10, -2, 2)
  local aBonus, dBonus, mBonus = 0, 0, 0
  local all = {a[1], a[2], a[3], d[1], d[2], d[3]}
  for _, c in ipairs(all) do
    if contains(activated, c.id) then
      local r, di = indexOf(a, c), indexOf(d, c)
      local marker = indexOf(marks, r)
      local op = (r > 0 and marker > 0) and d[marker] or nil
      local value, target = 0, "attack"
      local s = c.stats
      if c.ability == "control" and r > 0 and op and s.dribbling > (op.stats.tackling + op.stats.awareness) / 2 then value, target = 3, "matchup" end
      if c.ability == "aerial" and r == 1 and op and s.aerial > op.stats.aerial then value, target = 2, "matchup" end
      if c.ability == "engine" and r == 3 and s.off_ball >= 75 then value = 2 end
      if c.ability == "vision" and r == 2 and s.vision >= 92 then value = 2 end
      if c.ability == "burst" and r == 3 and (not op or s.pace > op.stats.pace) then value, target = 2, "matchup" end
      if c.ability == "finish" and r == 1 and s.composure >= 90 then value = 2 end
      if c.ability == "leader" and di >= 1 and di <= 2 and d[1].position == "CB" and d[2].position == "CB" then value, target = 2, "defense" end
      if c.ability == "recovery" and di >= 1 and di <= 2 and marks[di] == 3 and s.pace >= a[3].stats.pace then value, target = 2, "defense" end
      if c.ability == "sweeper" and di == 3 and a[3].stats.pace >= 90 then value, target = 2, "defense" end
      if c.ability == "reflex" and di == 3 and a[1].stats.finishing >= 92 then value, target = 2, "defense" end
      if target == "attack" then aBonus = aBonus + value elseif target == "defense" then dBonus = dBonus + value else mBonus = mBonus + value end
      local ab = Engine.ABILITIES[c.ability]
      table.insert(events, {id = c.id, player = c.name, name = ab and ab.name or c.ability, value = value, target = target, triggered = value > 0})
    end
  end
  local duelSum = 0
  for _, x in ipairs(duels) do duelSum = duelSum + x.value end
  local matchup = clamp(duelSum + keeper + mBonus, -Engine.BALANCE.matchupCap, Engine.BALANCE.matchupCap)
  local margin = round3(A.value + aBonus - D.value - dBonus + matchup)
  for _, x in ipairs(duels) do x.value = round3(x.value) end
  return {
    goal = margin > 0, margin = margin, attack = round3(A.value + aBonus), defense = round3(D.value + dBonus), matchup = round3(matchup),
    attackChem = A.chemistry, defChem = D.chemistry, attackShape = A.shape, defShape = D.shape,
    attackBase = round3(A.base), defenseBase = round3(D.base), attackAbility = aBonus, defenseAbility = dBonus, matchupAbility = mBonus,
    duels = duels, keeperMatchup = round3(keeper), abilities = events,
  }
end

local function isAttacker(c) return c.category == "F" or c.category == "M" end
function Engine.turnsLeft(player, kind, cap)
  cap = cap or Engine.CAP
  local remaining = 0
  for _, c in ipairs(player.cards) do
    if (kind == "attack" and isAttacker(c)) or (kind ~= "attack" and c.category == "G") then remaining = remaining + cap - (player.uses[c.id] or 0) end
  end
  return remaining / (kind == "attack" and 3 or 1)
end
-- Tactical mode keeps the original rotation: a card must play now if it still needs every remaining turn.
function Engine.requiredCards(player, kind, cap)
  cap = cap or Engine.CAP
  if cap < Engine.CAP then return {} end
  local turns, out = Engine.turnsLeft(player, kind, cap), {}
  for _, c in ipairs(player.cards) do
    local ok = (kind == "attack" and isAttacker(c)) or (kind ~= "attack" and (c.category == "D" or c.category == "G"))
    if ok and cap - (player.uses[c.id] or 0) == turns then table.insert(out, c.id) end
  end
  return out
end
local function find(player, id) for _, c in ipairs(player.cards) do if c.id == id then return c end end return nil end
Engine.findCard = find
-- Returns the cards, or nil and a message the player can read.
function Engine.validateLineup(player, ids, kind, cap)
  cap = cap or Engine.CAP
  if type(ids) ~= "table" or #ids ~= 3 or ids[1] == ids[2] or ids[1] == ids[3] or ids[2] == ids[3] then return nil, "Choose three different cards." end
  local selected = {}
  for i, id in ipairs(ids) do
    local c = find(player, id)
    if not c then return nil, "That card is not in your squad." end
    if (player.uses[c.id] or 0) >= cap then return nil, c.name .. " is exhausted." end
    local okType
    if kind == "attack" then okType = isAttacker(c) elseif i == 3 then okType = c.category == "G" else okType = c.category == "D" end
    if not okType then return nil, "Choose the correct card type for each role." end
    selected[i] = c
  end
  local missing = {}
  for _, id in ipairs(Engine.requiredCards(player, kind, cap)) do if not contains(ids, id) then table.insert(missing, find(player, id).name) end end
  if #missing > 0 then return nil, "Use " .. table.concat(missing, ", ") .. " now so every card can finish its three uses." end
  return selected
end
-- Every legal lineup for a kind, used by Coach AI.
function Engine.lineups(player, kind, cap)
  cap = cap or Engine.CAP
  local pool, thirds = {}, {}
  for _, c in ipairs(player.cards) do
    if (player.uses[c.id] or 0) < cap then
      if (kind == "attack" and isAttacker(c)) or (kind ~= "attack" and c.category == "D") then table.insert(pool, c) end
      if (kind == "attack" and isAttacker(c)) or (kind ~= "attack" and c.category == "G") then table.insert(thirds, c) end
    end
  end
  local required, result = Engine.requiredCards(player, kind, cap), {}
  for _, a in ipairs(pool) do for _, b in ipairs(pool) do for _, c in ipairs(thirds) do
    if a.id ~= b.id and a.id ~= c.id and b.id ~= c.id and not (kind ~= "attack" and a.id > b.id) then
      local ok = true
      for _, id in ipairs(required) do if id ~= a.id and id ~= b.id and id ~= c.id then ok = false break end end
      if ok then table.insert(result, {a, b, c}) end
    end
  end end end
  return result
end

return Engine
