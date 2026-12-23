-- Final Whistle server. Each player plays Coach AI, or another player in the same server through
-- the queue. The client asks through the MatchAction RemoteFunction and gets back {state = ...}
-- or {error = "..."}; MatchUpdate pushes the new state to a human rival after every move.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")
local DataStoreService = game:GetService("DataStoreService")

local shared = ReplicatedStorage:WaitForChild("FinalWhistle")
local Cards = require(shared:WaitForChild("Cards"))
local Match = require(shared:WaitForChild("Match"))

local remote = Instance.new("RemoteFunction")
remote.Name = "MatchAction"
remote.Parent = shared
local update = Instance.new("RemoteEvent")
update.Name = "MatchUpdate"
update.Parent = shared

-- The game is all on-screen cards, so players don't need an avatar walking around.
Players.CharacterAutoLoads = false

local random = Random.new()
local function roll(n) return random:NextInteger(1, n) end

local seats = {}   -- player -> {room = r, idx = 1 or 2, rival = player or nil}
local queue = {}   -- mode -> waiting player

-- Wins are kept between visits in a DataStore. In Studio this needs "Enable Studio Access to API
-- Services" in Game Settings > Security; without it wins still count for the session.
local okStore, winStore = pcall(function() return DataStoreService:GetDataStore("FinalWhistleWins") end)
local function key(player) return "wins_" .. player.UserId end
local function addLeaderstats(player)
  local stats = Instance.new("Folder")
  stats.Name = "leaderstats"
  local wins = Instance.new("IntValue")
  wins.Name = "Wins"
  wins.Parent = stats
  stats.Parent = player
  if okStore and winStore then
    local ok, saved = pcall(function() return winStore:GetAsync(key(player)) end)
    if ok and type(saved) == "number" then wins.Value = saved end
  end
end
local function saveWins(player)
  local stats = player:FindFirstChild("leaderstats")
  local wins = stats and stats:FindFirstChild("Wins")
  if wins and okStore and winStore then pcall(function() winStore:SetAsync(key(player), wins.Value) end) end
end

-- Only plain lists of short strings or small whole numbers come in from the client.
local function strings(list, max)
  if type(list) ~= "table" then return nil end
  local out = {}
  for i = 1, math.min(#list, max) do
    if type(list[i]) ~= "string" or #list[i] > 8 then return nil end
    out[i] = list[i]
  end
  return out
end
local function numbers(list, max)
  if type(list) ~= "table" then return nil end
  local out = {}
  for i = 1, math.min(#list, max) do
    if type(list[i]) ~= "number" then return nil end
    out[i] = list[i]
  end
  return out
end
local function word(x) return type(x) == "string" and #x <= 12 and x or nil end

local function recordWins(r)
  if r.stage ~= "ended" or r.counted then return end
  r.counted = true
  local winner = r.humans and r.humans[r.winner]
  if winner and winner.Parent then
    local stats = winner:FindFirstChild("leaderstats")
    local wins = stats and stats:FindFirstChild("Wins")
    if wins then wins.Value = wins.Value + 1; task.spawn(saveWins, winner) end
  end
end

local function pushRival(player)
  local seat = seats[player]
  if seat and seat.rival and seat.rival.Parent then
    update:FireClient(seat.rival, {state = Match.snapshot(seat.room, 3 - seat.idx)})
  end
end

local function leaveQueue(player) for mode, p in pairs(queue) do if p == player then queue[mode] = nil end end end
local function forfeit(player)
  local seat = seats[player]
  if not seat then return end
  if Match.forfeit(seat.room, seat.idx) then recordWins(seat.room); pushRival(player) end
end

local function start(player, rival, mode, difficulty)
  forfeit(player); if rival then forfeit(rival) end
  local r = Match.new(Cards, player.DisplayName, mode, difficulty, roll, rival and rival.DisplayName or nil)
  r.vsBot = rival == nil
  r.humans = {player, rival}
  seats[player] = {room = r, idx = 1, rival = rival}
  if rival then seats[rival] = {room = r, idx = 2, rival = player} end
  return r
end

Players.PlayerAdded:Connect(addLeaderstats)
for _, p in ipairs(Players:GetPlayers()) do addLeaderstats(p) end
Players.PlayerRemoving:Connect(function(player)
  leaveQueue(player); forfeit(player); saveWins(player)
  local seat = seats[player]
  if seat and seat.rival then local other = seats[seat.rival] if other then other.rival = nil end end
  seats[player] = nil
end)

remote.OnServerInvoke = function(player, action, data)
  if type(data) ~= "table" then data = {} end
  if action == "new" then
    leaveQueue(player)
    local r = start(player, nil, word(data.mode), word(data.difficulty))
    return {state = Match.snapshot(r, 1)}
  end
  if action == "queue" then
    local mode = word(data.mode)
    if mode ~= "quick" and mode ~= "full" and mode ~= "penalties" then mode = "quick" end
    leaveQueue(player)
    local waiting = queue[mode]
    if waiting and waiting ~= player and waiting.Parent then
      queue[mode] = nil
      local r = start(waiting, player, mode, "pro")
      update:FireClient(waiting, {state = Match.snapshot(r, 1)})
      return {state = Match.snapshot(r, 2)}
    end
    queue[mode] = player
    return {queued = mode}
  end
  if action == "unqueue" then leaveQueue(player) return {queued = false} end
  local seat = seats[player]
  if not seat then return {error = "Start a match first."} end
  local r, idx = seat.room, seat.idx
  local ok, err = true, nil
  if action == "state" then
    -- nothing to change
  elseif action == "select" then
    local ids, activated = strings(data.ids, 3), strings(data.activated or {}, 3)
    if not ids or not activated then return {error = "Choose three cards."} end
    ok, err = Match.select(r, idx, ids, activated)
  elseif action == "mark" then
    local marks = numbers(data.marks, 2)
    if not marks then return {error = "Mark two different attackers."} end
    ok, err = Match.mark(r, idx, marks)
  elseif action == "next" then
    if r.phase == "penalty-result" then ok, err = Match.nextPenalty(r, idx) else ok, err = Match.advance(r, idx) end
  elseif action == "penalty" then
    ok, err = Match.penalty(r, idx, {taker = word(data.taker), aim = word(data.aim), keeper = word(data.keeper), dive = word(data.dive)})
  elseif action == "leave" then
    forfeit(player)
  else
    return {error = "Unknown action."}
  end
  if not ok then return {error = err or "That move isn't allowed."} end
  recordWins(r)
  pushRival(player)
  return {state = Match.snapshot(r, idx)}
end
