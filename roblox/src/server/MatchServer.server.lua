-- Final Whistle server: one match per player against Coach AI. The client asks through the
-- MatchAction RemoteFunction and always gets back {state = ...} or {error = "..."}.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")

local shared = ReplicatedStorage:WaitForChild("FinalWhistle")
local Cards = require(shared:WaitForChild("Cards"))
local Match = require(shared:WaitForChild("Match"))

local remote = Instance.new("RemoteFunction")
remote.Name = "MatchAction"
remote.Parent = shared

-- The game is all on-screen cards, so players don't need an avatar walking around.
Players.CharacterAutoLoads = false

local random = Random.new()
local function roll(n) return random:NextInteger(1, n) end

local matches = {}

-- Wins this session, shown on the Roblox player list.
local function addLeaderstats(player)
  local stats = Instance.new("Folder")
  stats.Name = "leaderstats"
  local wins = Instance.new("IntValue")
  wins.Name = "Wins"
  wins.Parent = stats
  stats.Parent = player
end
Players.PlayerAdded:Connect(addLeaderstats)
for _, p in ipairs(Players:GetPlayers()) do addLeaderstats(p) end
Players.PlayerRemoving:Connect(function(player) matches[player] = nil end)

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

local function recordWin(player, r)
  if r.stage == "ended" and r.winner == 1 and not r.counted and r.forfeit == nil then
    r.counted = true
    local stats = player:FindFirstChild("leaderstats")
    local wins = stats and stats:FindFirstChild("Wins")
    if wins then wins.Value = wins.Value + 1 end
  end
end

remote.OnServerInvoke = function(player, action, data)
  if type(data) ~= "table" then data = {} end
  local r = matches[player]
  local ok, err = true, nil
  if action == "new" then
    if r and (r.stage == "playing" or r.stage == "shootout") then Match.forfeit(r, 1) end
    r = Match.new(Cards, player.DisplayName, word(data.mode), word(data.difficulty), roll)
    matches[player] = r
  elseif not r then
    return {error = "Start a match first."}
  elseif action == "state" then
    -- nothing to change
  elseif action == "select" then
    local ids, activated = strings(data.ids, 3), strings(data.activated or {}, 3)
    if not ids or not activated then return {error = "Choose three cards."} end
    ok, err = Match.select(r, 1, ids, activated)
  elseif action == "mark" then
    local marks = numbers(data.marks, 2)
    if not marks then return {error = "Mark two different attackers."} end
    ok, err = Match.mark(r, 1, marks)
  elseif action == "next" then
    if r.phase == "penalty-result" then ok, err = Match.nextPenalty(r, 1) else ok, err = Match.advance(r, 1) end
  elseif action == "penalty" then
    ok, err = Match.penalty(r, 1, {taker = word(data.taker), aim = word(data.aim), keeper = word(data.keeper), dive = word(data.dive)})
  elseif action == "leave" then
    Match.forfeit(r, 1)
  else
    return {error = "Unknown action."}
  end
  if not ok then return {error = err or "That move isn't allowed."} end
  recordWin(player, r)
  return {state = Match.snapshot(r, 1)}
end
