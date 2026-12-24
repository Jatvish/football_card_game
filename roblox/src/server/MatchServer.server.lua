-- Final Whistle server. It builds the lobby, keeps each player's profile, and runs every match:
-- against Coach AI, through the Quick and Ranked queues, or at a 1v1 table. The client asks through
-- the MatchAction RemoteFunction and gets back {state = ...}, {error = "..."} and so on;
-- MatchUpdate pushes changes the player didn't ask for, such as a rival's move.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")
local DataStoreService = game:GetService("DataStoreService")
local Workspace = game:GetService("Workspace")

local shared = ReplicatedStorage:WaitForChild("FinalWhistle")
local Cards = require(shared:WaitForChild("Cards"))
local Match = require(shared:WaitForChild("Match"))
local Shop = require(shared:WaitForChild("Shop"))
local lobby = require(script.Parent:WaitForChild("Lobby")).build(Workspace)

local remote = Instance.new("RemoteFunction")
remote.Name = "MatchAction"
local update = Instance.new("RemoteEvent")
update.Name = "MatchUpdate"

local random = Random.new()
local function roll(n) return random:NextInteger(1, n) end

local seats = {}     -- player -> {room = r, idx = 1 or 2, rival = player or nil}
local queue = {}     -- "quick", "full", "penalties" or "ranked" -> waiting player
local atTable = {}   -- player -> table label
local profiles = {}  -- player -> {wins, coins, rp, owned = {id = true}, title, trail, canSave}
local refreshServerBoard

-- Profiles are kept between visits in a DataStore. In Studio this needs "Enable Studio Access to API
-- Services" in Game Settings > Security; without it progress still counts for the session.
local function store(name, ordered)
  local ok, s = pcall(function()
    if ordered then return DataStoreService:GetOrderedDataStore(name) end
    return DataStoreService:GetDataStore(name)
  end)
  return ok and s or nil
end
local winStore = store("FinalWhistleWins") -- wins saved before profiles existed
local profileStore = store("FinalWhistleProfiles")
local rankStore = store("FinalWhistleRanks", true)

local function whole(x) return type(x) == "number" and x == x and math.max(0, math.floor(x)) or 0 end
local function loadProfile(player)
  local p = {wins = 0, coins = 0, rp = 0, owned = {}, canSave = false}
  if not profileStore then return p end
  local ok, saved = pcall(function() return profileStore:GetAsync("p_" .. player.UserId) end)
  -- After a failed load, never save: it would overwrite the real profile with an empty one.
  if not ok then return p end
  p.canSave = true
  if type(saved) == "table" then
    p.wins, p.coins, p.rp = whole(saved.wins), whole(saved.coins), whole(saved.rp)
    for _, id in ipairs(type(saved.owned) == "table" and saved.owned or {}) do if Shop.byId[id] then p.owned[id] = true end end
    if p.owned[saved.title] then p.title = saved.title end
    if p.owned[saved.trail] then p.trail = saved.trail end
  elseif winStore then
    local okWins, wins = pcall(function() return winStore:GetAsync("wins_" .. player.UserId) end)
    if okWins then p.wins = whole(wins) else p.canSave = false end
  end
  return p
end
local function saveProfile(player)
  local p = profiles[player]
  if not p or not p.canSave then return end
  local owned = {}
  for id in pairs(p.owned) do table.insert(owned, id) end
  local data = {wins = p.wins, coins = p.coins, rp = p.rp, owned = owned, title = p.title, trail = p.trail}
  local ok, err = pcall(function() profileStore:SetAsync("p_" .. player.UserId, data) end)
  if not ok then warn("Could not save " .. player.Name .. ": " .. tostring(err)) end
  if rankStore and p.rp > 0 then pcall(function() rankStore:SetAsync(tostring(player.UserId), p.rp) end) end
end

local function view(player)
  local p = profiles[player]
  if not p then return nil end
  local owned = {}
  for id in pairs(p.owned) do table.insert(owned, id) end
  return {wins = p.wins, coins = p.coins, rp = p.rp, rank = Shop.rankFor(p.rp), owned = owned, title = p.title, trail = p.trail}
end

-- Name tag with rank and title, plus the equipped trail.
local function rgb(c) return Color3.fromRGB(c[1], c[2], c[3]) end
local function dress(player)
  local character, p = player.Character, profiles[player]
  if not character or not p then return end
  local head, body = character:WaitForChild("Head", 10), character:WaitForChild("HumanoidRootPart", 10)
  if not head or not body then return end
  for _, holder in ipairs({head, body}) do
    for _, name in ipairs({"FinalWhistleTag", "FinalWhistleTrail", "TrailTop", "TrailBottom"}) do
      local old = holder:FindFirstChild(name)
      if old then old:Destroy() end
    end
  end
  local title = p.title and Shop.byId[p.title]
  local gui = Instance.new("BillboardGui")
  gui.Name = "FinalWhistleTag"; gui.Size = UDim2.fromScale(6, 1.1); gui.StudsOffset = Vector3.new(0, 3.1, 0); gui.MaxDistance = 70
  local text = Instance.new("TextLabel")
  text.Size = UDim2.fromScale(1, 1); text.BackgroundTransparency = 1; text.TextScaled = true; text.Font = Enum.Font.GothamBlack
  text.TextStrokeTransparency = .4
  text.Text = string.upper(Shop.rankFor(p.rp)) .. (title and (" · " .. title.name) or "")
  text.TextColor3 = title and rgb(title.color) or Color3.fromRGB(238, 244, 232)
  text.Parent = gui
  gui.Parent = head
  local trail = p.trail and Shop.byId[p.trail]
  if trail then
    local top, bottom = Instance.new("Attachment"), Instance.new("Attachment")
    top.Name = "TrailTop"; top.Position = Vector3.new(0, 1, 0); top.Parent = body
    bottom.Name = "TrailBottom"; bottom.Position = Vector3.new(0, -1.5, 0); bottom.Parent = body
    local t = Instance.new("Trail")
    t.Name = "FinalWhistleTrail"; t.Attachment0 = top; t.Attachment1 = bottom; t.Lifetime = .6; t.LightEmission = .6
    t.Color = ColorSequence.new(rgb(trail.color)); t.Transparency = NumberSequence.new(.2, 1); t.Parent = body
  end
end

local function sync(player)
  local p = profiles[player]
  local stats = player:FindFirstChild("leaderstats")
  if p and stats then stats.Wins.Value = p.wins; stats.RP.Value = p.rp end
  update:FireClient(player, {profile = view(player)})
  refreshServerBoard()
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

local function active(player) local seat = seats[player] return seat ~= nil and seat.room.stage ~= "ended" end
local function snap(r, idx)
  local s = Match.snapshot(r, idx)
  s.ranked, s.table, s.reward = r.ranked, r.table, r.rewards and r.rewards[idx] or nil
  return s
end

local function finish(r)
  if r.stage ~= "ended" or r.counted then return end
  r.counted = true
  r.rewards = {}
  local played = #r.history >= 2 or (r.shootout ~= nil and #r.shootout.history >= 2)
  for idx = 1, 2 do
    local player = r.humans[idx]
    local p = player and profiles[player]
    if p then
      local won = r.winner == idx
      local reward = Shop.reward(won, r.forfeit == idx, played, r.vsBot, r.ranked, p.rp)
      p.coins = p.coins + reward.coins
      p.rp = p.rp + reward.rp
      if won then p.wins = p.wins + 1 end
      r.rewards[idx] = reward
      sync(player)
      if reward.rp ~= 0 then task.spawn(dress, player) end
      task.spawn(saveProfile, player)
    end
  end
end

local function pushRival(player)
  local seat = seats[player]
  if seat and seat.rival and seat.rival.Parent then
    update:FireClient(seat.rival, {state = snap(seat.room, 3 - seat.idx)})
  end
end
local function leaveQueue(player) for mode, p in pairs(queue) do if p == player then queue[mode] = nil end end end
local function forfeit(player)
  local seat = seats[player]
  if not seat then return end
  if Match.forfeit(seat.room, seat.idx) then finish(seat.room); pushRival(player) end
end
-- Leaves the match for good, so an old rival can't push its screens to this player any more.
local function detach(player)
  forfeit(player)
  local seat = seats[player]
  local other = seat and seat.rival and seats[seat.rival]
  if other and other.room == seat.room then other.rival = nil end
  seats[player] = nil
end

local function start(player, rival, mode, difficulty, tableLabel)
  detach(player); leaveQueue(player)
  if rival then detach(rival); leaveQueue(rival) end
  local ranked = mode == "ranked"
  local r = Match.new(Cards, player.DisplayName, ranked and "quick" or mode, difficulty, roll, rival and rival.DisplayName or nil)
  r.vsBot, r.ranked, r.table = rival == nil, ranked, tableLabel
  r.humans = {player, rival}
  seats[player] = {room = r, idx = 1, rival = rival}
  if rival then seats[rival] = {room = r, idx = 2, rival = player} end
  refreshServerBoard()
  return r
end

-- Boards.
local function statusOf(player)
  if active(player) then return "In a match" end
  for _, p in pairs(queue) do if p == player then return "Finding a match" end end
  if atTable[player] then return "At a table" end
  return "In the lobby"
end
function refreshServerBoard()
  local people = {}
  for _, player in ipairs(Players:GetPlayers()) do if profiles[player] then table.insert(people, player) end end
  table.sort(people, function(a, b)
    if profiles[a].rp ~= profiles[b].rp then return profiles[a].rp > profiles[b].rp end
    return a.UserId < b.UserId
  end)
  local lines = {}
  for i, player in ipairs(people) do
    lines[i] = {player.DisplayName .. " · " .. Shop.rankFor(profiles[player].rp) .. " " .. profiles[player].rp .. " RP", statusOf(player)}
  end
  lobby.setBoard("server", lines)
end
local names = {}
local function refreshTopBoard()
  local entries
  if rankStore then
    local ok, page = pcall(function() return rankStore:GetSortedAsync(false, 10):GetCurrentPage() end)
    if ok then entries = page end
  end
  if not entries then lobby.setBoard("top", {{"Rankings are offline", ""}}) return end
  local lines = {}
  for i, entry in ipairs(entries) do
    if not names[entry.key] then
      local ok, name = pcall(function() return Players:GetNameFromUserIdAsync(tonumber(entry.key)) end)
      if ok then names[entry.key] = name end
    end
    lines[i] = {i .. ". " .. (names[entry.key] or "Player"), entry.value .. " RP"}
  end
  if #lines == 0 then lines[1] = {"Win a ranked match to be first", ""} end
  lobby.setBoard("top", lines)
end

-- 1v1 tables: the match starts once two different players are sitting opposite each other.
local function sitter(seat)
  local humanoid = seat.Occupant
  return humanoid and Players:GetPlayerFromCharacter(humanoid.Parent) or nil
end
for _, t in ipairs(lobby.tables) do
  local sitting = {}
  local function changed()
    local a, b = sitter(t.seats[1]), sitter(t.seats[2])
    for i, now in pairs({a or false, b or false}) do
      local before = sitting[i]
      if before and before ~= now and atTable[before] == t.label then
        atTable[before] = nil
        if before.Parent then update:FireClient(before, {table = false}) end
      end
      sitting[i] = now or nil
    end
    for _, player in pairs(sitting) do
      if not atTable[player] then
        atTable[player] = t.label
        leaveQueue(player)
        update:FireClient(player, {table = t.label, queued = false})
      end
    end
    if a and b and not active(a) and not active(b) then
      local r = start(a, b, t.mode, "pro", t.label)
      update:FireClient(a, {state = snap(r, 1)})
      update:FireClient(b, {state = snap(r, 2)})
    end
    t.setStatus(a and b and "Match on" or (a or b) and "1 seat open: sit to play" or "Sit down to play")
    refreshServerBoard()
  end
  for _, seat in ipairs(t.seats) do seat:GetPropertyChangedSignal("Occupant"):Connect(changed) end
end

local function join(player)
  local stats = Instance.new("Folder")
  stats.Name = "leaderstats"
  for _, name in ipairs({"RP", "Wins"}) do
    local value = Instance.new("IntValue")
    value.Name = name; value.Parent = stats
  end
  stats.Parent = player
  player.CharacterAdded:Connect(function() dress(player) end)
  local profile = loadProfile(player)
  if not player.Parent then return end -- left while loading
  profiles[player] = profile
  sync(player)
  dress(player)
end

remote.OnServerInvoke = function(player, action, data)
  if type(data) ~= "table" then data = {} end
  if action == "profile" then return {profile = view(player)} end
  if action == "new" then
    return {state = snap(start(player, nil, word(data.mode), word(data.difficulty)), 1)}
  end
  if action == "queue" then
    if active(player) then return {error = "Finish your match first."} end
    local mode = word(data.mode)
    if mode ~= "quick" and mode ~= "full" and mode ~= "penalties" and mode ~= "ranked" then mode = "quick" end
    if mode == "ranked" and not profiles[player] then return {error = "Your profile is still loading."} end
    leaveQueue(player)
    local waiting = queue[mode]
    if waiting and waiting ~= player and waiting.Parent then
      local r = start(waiting, player, mode, "pro")
      update:FireClient(waiting, {state = snap(r, 1)})
      return {state = snap(r, 2)}
    end
    queue[mode] = player
    refreshServerBoard()
    return {queued = mode}
  end
  if action == "unqueue" then leaveQueue(player); refreshServerBoard() return {queued = false} end
  if action == "lobby" then
    detach(player)
    -- Stand up, so sitting down again starts a rematch.
    local humanoid = player.Character and player.Character:FindFirstChildOfClass("Humanoid")
    if humanoid then humanoid.Sit = false end
    refreshServerBoard()
    return {lobby = true, profile = view(player)}
  end
  if action == "buy" or action == "equip" then
    local p, item = profiles[player], Shop.byId[word(data.id) or ""]
    if not p then return {error = "Your profile is still loading."} end
    if not item then return {error = "That item isn't in the shop."} end
    if action == "buy" then
      if p.owned[item.id] then return {error = "You already own that."} end
      if p.coins < item.price then return {error = "You need " .. (item.price - p.coins) .. " more coins."} end
      p.coins = p.coins - item.price
      p.owned[item.id] = true
      p[item.kind] = item.id
      task.spawn(saveProfile, player)
    else
      if not p.owned[item.id] then return {error = "Buy it first."} end
      p[item.kind] = p[item.kind] ~= item.id and item.id or nil
    end
    task.spawn(dress, player)
    return {profile = view(player)}
  end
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
  finish(r)
  pushRival(player)
  return {state = snap(r, idx)}
end
remote.Parent = shared
update.Parent = shared

Players.PlayerAdded:Connect(join)
for _, player in ipairs(Players:GetPlayers()) do task.spawn(join, player) end
Players.PlayerRemoving:Connect(function(player)
  leaveQueue(player); detach(player); saveProfile(player)
  atTable[player] = nil
  profiles[player] = nil
  refreshServerBoard()
end)
game:BindToClose(function() for _, player in ipairs(Players:GetPlayers()) do saveProfile(player) end end)

refreshServerBoard()
task.spawn(function()
  while true do
    refreshTopBoard()
    if not task.wait(60) then break end
  end
end)
