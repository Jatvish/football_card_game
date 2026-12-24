-- One Final Whistle match against Coach AI, ported from game-server.js.
-- The server owns the state; the client only sees snapshot(). rng(n) returns 1..n (math.random by default).
local Engine = require(script and script.Parent and script.Parent:FindFirstChild("Engine") or "Engine")
local Match = {}

local MODES = {quick = {cap = 2, turns = 6}, full = {cap = 3, turns = 12}, penalties = {cap = 3, turns = 0}}
local DIRECTIONS = {"left", "center", "right"}
Match.DIRECTIONS = DIRECTIONS

local function sum(cards) local s = 0 for _, c in ipairs(cards) do s = s + c.ovr end return s end
local function filter(list, fn) local out = {} for _, x in ipairs(list) do if fn(x) then table.insert(out, x) end end return out end
local function ids(cards) local out = {} for i, c in ipairs(cards) do out[i] = c.id end return out end
local contains = Engine.contains

-- Deal two balanced 12-card squads: 3 forwards, 3 midfielders, 4 defenders and 2 keepers each.
local function draftOnce(cards, rng)
  local squads = {{}, {}}
  for _, spec in ipairs({{"F", 3}, {"M", 3}, {"D", 4}, {"G", 2}}) do
    local pool = filter(cards, function(c) return c.category == spec[1] end)
    for i = #pool, 2, -1 do local j = rng(i) pool[i], pool[j] = pool[j], pool[i] end
    local dealt = {}
    for i = 1, spec[2] * 2 do dealt[i] = pool[i] end
    table.sort(dealt, function(a, b) return a.ovr > b.ovr end)
    local groups = {{}, {}}
    for i = 1, #dealt, 2 do
      local delta = sum(groups[1]) - sum(groups[2])
      local lower
      if delta == 0 then
        local s1, s2 = sum(squads[1]), sum(squads[2])
        if s1 == s2 then lower = rng(2) elseif s1 < s2 then lower = 1 else lower = 2 end
      elseif delta < 0 then lower = 1 else lower = 2 end
      table.insert(groups[lower], dealt[i]); table.insert(groups[3 - lower], dealt[i + 1])
    end
    for s = 1, 2 do for _, c in ipairs(groups[s]) do table.insert(squads[s], c) end end
  end
  return squads
end
function Match.draft(cards, rng)
  rng = rng or math.random
  for _ = 1, 1000 do
    local squads = draftOnce(cards, rng)
    local ok = math.abs(sum(squads[1]) - sum(squads[2])) <= 8
    for _, cat in ipairs({"F", "M", "D", "G"}) do
      local a = sum(filter(squads[1], function(c) return c.category == cat end))
      local b = sum(filter(squads[2], function(c) return c.category == cat end))
      if math.abs(a - b) > 8 then ok = false end
    end
    if ok then return squads end
  end
  return draftOnce(cards, rng)
end

local function newPlayer(name, bot) return {name = name, bot = bot, cards = {}, uses = {}, spent = {}, lineup = nil, activated = {}, score = 0, ready = false, penalty = nil} end

local function startShootout(r)
  r.stage, r.phase = "shootout", "penalty"
  r.shootout = {first = r.first, scores = {0, 0}, attempts = {0, 0}, history = {}, used = {{}, {}}}
  for _, p in ipairs(r.players) do p.penalty = nil; p.ready = false end
end

-- mode: "quick", "full" or "penalties"; difficulty: "rookie", "pro" or "legend".
-- With rivalName the second seat is another player instead of Coach AI.
function Match.new(db, name, mode, difficulty, rng, rivalName)
  rng = rng or math.random
  local m = MODES[mode] or MODES.quick
  local squads = Match.draft(db.list, rng)
  local r = {db = db, rng = rng, mode = MODES[mode] and mode or "quick", cap = m.cap, turnLimit = m.turns,
    difficulty = (difficulty == "rookie" or difficulty == "legend") and difficulty or "pro",
    players = {newPlayer(name, false), rivalName and newPlayer(rivalName, false) or newPlayer("Coach AI", true)}, first = rng(2), turn = 0,
    stage = "playing", phase = "select", history = {}, last = nil, winner = nil, shootout = nil, forfeit = nil}
  r.players[1].cards, r.players[2].cards = squads[1], squads[2]
  -- Lets the client play each possession's replay once.
  r.id = tostring(rng(1000000000))
  if r.mode == "penalties" then startShootout(r) end
  Match.runBot(r)
  return r
end

function Match.attackingIndex(r) return ((r.first - 1 + r.turn) % 2) + 1 end
local function card(p, id) return Engine.findCard(p, id) end

function Match.select(r, idx, lineup, activated)
  if r.stage ~= "playing" or r.phase ~= "select" then return false, "Card selection is closed." end
  local p = r.players[idx]
  if p.lineup then return false, "Your lineup is already locked." end
  local kind = idx == Match.attackingIndex(r) and "attack" or "defense"
  local ok, err = Engine.validateLineup(p, lineup, kind, r.cap)
  if not ok then return false, err end
  activated = activated or {}
  for i, id in ipairs(activated) do
    if not contains(lineup, id) or contains(p.spent, id) then return false, "Activate only selected cards with an unused ability." end
    for j = i + 1, #activated do if activated[j] == id then return false, "Activate each ability once." end end
  end
  p.lineup = {lineup[1], lineup[2], lineup[3]}; p.activated = {unpack(activated)}
  if r.players[1].lineup and r.players[2].lineup then r.phase = "marking" end
  if not p.bot then Match.runBot(r) end
  return true
end

-- marks = {attackSlotForDefender1, attackSlotForDefender2}, slots 1..3.
function Match.mark(r, idx, marks)
  if r.stage ~= "playing" or r.phase ~= "marking" or idx == Match.attackingIndex(r) then return false, "It is not your marking phase." end
  if type(marks) ~= "table" or #marks ~= 2 or marks[1] == marks[2] then return false, "Mark two different attackers." end
  for _, m in ipairs(marks) do if type(m) ~= "number" or m % 1 ~= 0 or m < 1 or m > 3 then return false, "Mark two different attackers." end end
  local ai = Match.attackingIndex(r)
  local a, d = r.players[ai], r.players[3 - ai]
  local A, D = {}, {}
  for i, id in ipairs(a.lineup) do A[i] = card(a, id) end
  for i, id in ipairs(d.lineup) do D[i] = card(d, id) end
  local active = {}
  for _, id in ipairs(a.activated) do table.insert(active, id) end
  for _, id in ipairs(d.activated) do table.insert(active, id) end
  local result = Engine.evaluate(A, D, {marks[1], marks[2]}, r.db.chemistry, active)
  if result.goal then a.score = a.score + 1 end
  for _, p in ipairs({a, d}) do
    for _, id in ipairs(p.lineup) do p.uses[id] = (p.uses[id] or 0) + 1 end
    for _, id in ipairs(p.activated) do table.insert(p.spent, id) end
    p.ready = p.bot
  end
  result.number, result.attacker, result.attackIds, result.defenseIds, result.marks = r.turn + 1, ai, ids(A), ids(D), {marks[1], marks[2]}
  r.last = result; table.insert(r.history, result); r.turn = r.turn + 1; r.phase = "result"
  return true
end

function Match.advance(r, idx)
  if r.stage ~= "playing" or r.phase ~= "result" then return false, "Nothing to continue." end
  r.players[idx].ready = true
  for _, p in ipairs(r.players) do if not p.ready then return true end end
  for _, p in ipairs(r.players) do p.lineup = nil; p.activated = {}; p.ready = false end
  if r.turn >= r.turnLimit then
    if r.players[1].score == r.players[2].score then startShootout(r)
    else r.stage, r.phase = "ended", "ended"; r.winner = r.players[1].score > r.players[2].score and 1 or 2 end
  else r.phase = "select" end
  Match.runBot(r)
  return true
end

function Match.shooter(r) local s = r.shootout return ((s.first - 1 + #s.history) % 2) + 1 end

-- Shooter: {taker = id, aim = dir}. Keeper side: {keeper = id, dive = dir}.
function Match.penalty(r, idx, b, random)
  if r.stage ~= "shootout" or r.phase ~= "penalty" then return false, "No penalty selection in progress." end
  local p, s, shooter = r.players[idx], r.shootout, Match.shooter(r)
  if p.penalty then return false, "Your penalty choice is already locked." end
  if idx == shooter then
    local t = card(p, b.taker)
    if not t or not (t.category == "F" or t.category == "M") or contains(s.used[idx], t.id) then return false, "Choose an eligible unused penalty taker." end
    if not contains(DIRECTIONS, b.aim) then return false, "Choose a shot direction." end
    p.penalty = {taker = t, aim = b.aim}
  else
    local k = card(p, b.keeper)
    if not k or k.category ~= "G" then return false, "Choose your goalkeeper." end
    if not contains(DIRECTIONS, b.dive) then return false, "Choose a dive direction." end
    p.penalty = {keeper = k, dive = b.dive}
  end
  if not (r.players[1].penalty and r.players[2].penalty) then return true end
  local a, d = r.players[shooter].penalty, r.players[3 - shooter].penalty
  local chance = Engine.penaltyChance(a.taker, d.keeper, a.aim, d.dive)
  local goal = (random or function() return (r.rng(1000000) - 1) / 1000000 end)() < chance
  if goal then s.scores[shooter] = s.scores[shooter] + 1 end
  s.attempts[shooter] = s.attempts[shooter] + 1
  table.insert(s.used[shooter], a.taker.id)
  table.insert(s.history, {number = #s.history + 1, player = shooter, taker = a.taker.name, keeper = d.keeper.name, takerId = a.taker.id, keeperId = d.keeper.id, aim = a.aim, dive = d.dive, chance = chance, goal = goal})
  if #s.used[shooter] == 6 then s.used[shooter] = {} end
  for _, x in ipairs(r.players) do x.penalty = nil; x.ready = x.bot end
  r.phase = "penalty-result"
  local rem = {math.max(0, 5 - s.attempts[1]), math.max(0, 5 - s.attempts[2])}
  local early = math.max(s.attempts[1], s.attempts[2]) <= 5 and (s.scores[1] > s.scores[2] + rem[2] or s.scores[2] > s.scores[1] + rem[1])
  local sudden = s.attempts[1] >= 5 and s.attempts[1] == s.attempts[2] and s.scores[1] ~= s.scores[2]
  if early or sudden then r.stage, r.phase = "ended", "ended"; r.winner = s.scores[1] > s.scores[2] and 1 or 2 end
  return true
end
function Match.nextPenalty(r, idx)
  if r.stage ~= "shootout" or r.phase ~= "penalty-result" then return false, "No penalty result to continue from." end
  r.players[idx].ready = true
  if r.players[1].ready and r.players[2].ready then r.phase = "penalty"; for _, p in ipairs(r.players) do p.ready = false end end
  Match.runBot(r)
  return true
end
function Match.forfeit(r, idx)
  if r.stage ~= "playing" and r.stage ~= "shootout" then return false end
  r.stage, r.phase, r.winner, r.forfeit = "ended", "ended", 3 - idx, idx
  return true
end

-- Coach AI. Like the web game it never reads the human's hidden lineup; it marks after the reveal.
local function botActivations(r, p, cards, kind)
  local level = r.difficulty
  local chance = ({rookie = {ready = .6, depends = .5, never = .3}, pro = {ready = 1, depends = .45, never = 0}, legend = {ready = 1, depends = 0, never = 0}})[level]
  local out = {}
  for i, c in ipairs(cards) do
    if not contains(p.spent, c.id) then
      local outlook, s = Engine.abilityOutlook(c, i, kind, cards), c.stats
      local likely = ({control = s.dribbling >= 90, aerial = s.aerial >= 85, burst = s.pace >= 92, recovery = s.pace >= 86, sweeper = s.reflexes >= 88, reflex = s.reflexes >= 88})[c.ability]
      local take
      if level == "legend" and outlook == "depends" then take = likely and true or false
      else take = (r.rng(1000) - 1) / 1000 < chance[outlook] end
      if take then table.insert(out, c.id) end
    end
  end
  return out
end
function Match.runBot(r)
  if not (r.players[1].bot or r.players[2].bot) then return end
  local idx = r.players[1].bot and 1 or 2
  local p = r.players[idx]
  if r.stage == "playing" then
    if r.phase == "select" and not p.lineup then
      local kind = idx == Match.attackingIndex(r) and "attack" or "defense"
      local options = {}
      for _, cs in ipairs(Engine.lineups(p, kind, r.cap)) do
        table.insert(options, {cs = cs, value = (kind == "attack" and Engine.attack or Engine.defense)(cs, r.db.chemistry).value})
      end
      table.sort(options, function(a, b) return a.value > b.value end)
      local n, pick = #options, nil
      if r.difficulty == "rookie" then pick = options[r.rng(math.max(1, math.ceil(n * .55)))]
      elseif r.difficulty == "pro" then pick = options[r.rng(math.min(3, n))]
      else pick = options[1] end
      Match.select(r, idx, ids(pick.cs), botActivations(r, p, pick.cs, kind))
    end
    if r.phase == "marking" and idx ~= Match.attackingIndex(r) then
      local op = r.players[3 - idx]
      local A, D = {}, {}
      for i, id in ipairs(op.lineup) do A[i] = card(op, id) end
      for i, id in ipairs(p.lineup) do D[i] = card(p, id) end
      local active = {}
      for _, x in ipairs(r.players) do for _, id in ipairs(x.activated) do table.insert(active, id) end end
      local choices = {}
      for i = 1, 3 do for j = 1, 3 do if i ~= j then
        table.insert(choices, {marks = {i, j}, margin = Engine.evaluate(A, D, {i, j}, r.db.chemistry, active).margin})
      end end end
      table.sort(choices, function(a, b) return a.margin < b.margin end)
      local roll, k = (r.rng(1000) - 1) / 1000, 1
      if r.difficulty == "pro" then k = roll < .7 and 1 or 1 + r.rng(2)
      elseif r.difficulty == "rookie" then k = roll < .35 and 1 or r.rng(#choices) end
      Match.mark(r, idx, choices[k].marks)
    end
  elseif r.stage == "shootout" and r.phase == "penalty" and not p.penalty then
    if idx == Match.shooter(r) then
      local cands = filter(p.cards, function(c) return (c.category == "F" or c.category == "M") and not contains(r.shootout.used[idx], c.id) end)
      table.sort(cands, function(a, b) return a.stats.finishing > b.stats.finishing end)
      Match.penalty(r, idx, {taker = cands[1].id, aim = DIRECTIONS[r.rng(3)]})
    else
      local k = filter(p.cards, function(c) return c.category == "G" end)[1]
      Match.penalty(r, idx, {keeper = k.id, dive = DIRECTIONS[r.rng(3)]})
    end
  end
end

-- What the human sees. Only ids cross the network; the client looks cards up in Cards.
function Match.snapshot(r, idx)
  local p, op = r.players[idx], r.players[3 - idx]
  local ai = r.stage == "playing" and Match.attackingIndex(r) or nil
  local kind = ai == idx and "attack" or "defense"
  local revealed = nil
  if r.phase == "marking" then
    local a, d = r.players[ai], r.players[3 - ai]
    revealed = {attack = {unpack(a.lineup)}, defense = {unpack(d.lineup)}, activated = {}}
    for _, x in ipairs({a, d}) do for _, id in ipairs(x.activated) do table.insert(revealed.activated, id) end end
  end
  local s = r.shootout
  return {
    match = r.id, mode = r.mode, cap = r.cap, turnLimit = r.turnLimit, difficulty = r.difficulty, you = idx, turn = r.turn, stage = r.stage, phase = r.phase,
    attacker = ai, kind = kind, names = {r.players[1].name, r.players[2].name}, scores = {r.players[1].score, r.players[2].score},
    vsBot = op.bot, ready = {r.players[1].ready, r.players[2].ready}, rivalSubmitted = (r.phase == "penalty" and op.penalty ~= nil) or (r.phase ~= "penalty" and op.lineup ~= nil),
    cards = ids(p.cards), rival = ids(op.cards), uses = p.uses, spent = p.spent, submitted = p.lineup ~= nil, lineup = p.lineup, activated = p.activated,
    required = (r.stage == "playing" and r.phase == "select") and Engine.requiredCards(p, kind, r.cap) or {},
    revealed = revealed, last = r.last, history = r.history, winner = r.winner, forfeit = r.forfeit,
    shootout = s and {scores = s.scores, attempts = s.attempts, history = s.history, used = s.used[idx], shooter = Match.shooter(r), submitted = p.penalty ~= nil, rivalSubmitted = op.penalty ~= nil} or nil,
  }
end

return Match
