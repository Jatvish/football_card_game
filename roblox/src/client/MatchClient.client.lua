-- Final Whistle client: the lobby menu, the shop, and every match screen, built in code from the
-- server's snapshots.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")
local ProximityPromptService = game:GetService("ProximityPromptService")

local shared = ReplicatedStorage:WaitForChild("FinalWhistle")
local Engine = require(shared:WaitForChild("Engine"))
local Cards = require(shared:WaitForChild("Cards"))
local Shop = require(shared:WaitForChild("Shop"))
local remote = shared:WaitForChild("MatchAction")
local updates = shared:WaitForChild("MatchUpdate")
local player = Players.LocalPlayer

-- Colours match the website.
local C = {
  bg = Color3.fromRGB(13, 21, 16), panel = Color3.fromRGB(22, 34, 27), line = Color3.fromRGB(52, 74, 58),
  text = Color3.fromRGB(238, 244, 232), muted = Color3.fromRGB(159, 176, 160), lime = Color3.fromRGB(198, 244, 93),
  red = Color3.fromRGB(255, 138, 101), blue = Color3.fromRGB(124, 196, 255), gold = Color3.fromRGB(246, 212, 107), dark = Color3.fromRGB(17, 17, 17),
}
local TIER = function(ovr) if ovr >= 97 then return C.red elseif ovr >= 96 then return C.blue elseif ovr >= 94 then return C.gold end return C.lime end
local ATTACK_ROLES, DEFENSE_ROLES = Engine.ATTACK_ROLES, Engine.DEFENSE_ROLES

local state, ui = nil, {}
local draft = {slots = {}, armed = {}, marks = {1, 2}, taker = nil, keeper = nil, dir = nil}
local mode, difficulty = "quick", "pro"
local queued = false     -- the queue this player is waiting in, or false
local atTable = false    -- the 1v1 table they are sitting at, or false
local profile = nil      -- coins, rank points and shop items
local openScreen = nil   -- the practice or shop screen, if one is open
local busy = false

-- Small helpers to build instances.
local function make(class, props, children)
  local o = Instance.new(class)
  for k, v in pairs(props or {}) do if k ~= "Parent" then o[k] = v end end
  for _, ch in ipairs(children or {}) do ch.Parent = o end
  if props and props.Parent then o.Parent = props.Parent end
  return o
end
local function corner(r) return make("UICorner", {CornerRadius = UDim.new(0, r or 10)}) end
local function stroke(color, t) return make("UIStroke", {Color = color or C.line, Thickness = t or 1, ApplyStrokeMode = Enum.ApplyStrokeMode.Border}) end
local function pad(n) return make("UIPadding", {PaddingTop = UDim.new(0, n), PaddingBottom = UDim.new(0, n), PaddingLeft = UDim.new(0, n), PaddingRight = UDim.new(0, n)}) end
local function list(gap, horizontal, center)
  return make("UIListLayout", {Padding = UDim.new(0, gap or 8), FillDirection = horizontal and Enum.FillDirection.Horizontal or Enum.FillDirection.Vertical,
    SortOrder = Enum.SortOrder.LayoutOrder, HorizontalAlignment = center and Enum.HorizontalAlignment.Center or Enum.HorizontalAlignment.Left,
    VerticalAlignment = Enum.VerticalAlignment.Center, Wraps = horizontal and true or nil})
end
local order = 0
local function nextOrder() order = order + 1 return order end
local function text(parent, str, size, color, bold)
  return make("TextLabel", {Parent = parent, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y,
    Text = str, TextSize = size or 16, TextColor3 = color or C.text, Font = bold and Enum.Font.GothamBlack or Enum.Font.Gotham, TextWrapped = true, TextXAlignment = Enum.TextXAlignment.Left, RichText = false})
end
local function button(parent, str, onClick, primary, width)
  local b = make("TextButton", {Parent = parent, LayoutOrder = nextOrder(), Size = UDim2.new(width or 1, width and -8 or 0, 0, 44), AutoButtonColor = true,
    BackgroundColor3 = primary and C.lime or C.panel, Text = str, TextSize = 16, Font = Enum.Font.GothamBold, TextColor3 = primary and C.dark or C.text}, {corner(10), stroke(primary and C.lime or C.line)})
  b.Activated:Connect(function() if not busy then onClick() end end)
  return b
end
local function row(parent, height)
  return make("Frame", {Parent = parent, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, height or 0), AutomaticSize = height and Enum.AutomaticSize.None or Enum.AutomaticSize.Y}, {list(8, true, false)})
end
local function panel(parent)
  return make("Frame", {Parent = parent, LayoutOrder = nextOrder(), BackgroundColor3 = C.panel, Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y}, {corner(14), stroke(C.line), pad(14), list(10)})
end
local function initials(name)
  local out = ""
  local count = 0
  for w in string.gmatch(name, "[^%s'%-]+") do
    -- First whole UTF-8 character, so names like Özil keep their letter.
    if count < 2 then out = out .. string.upper(string.match(w, "^[\1-\127\194-\244][\128-\191]*") or ""); count = count + 1 end
  end
  return out
end

-- One card: OVR, position, initials, name and an optional note such as uses left.
local function card(parent, id, opts)
  opts = opts or {}
  local c = Cards.byId[id]
  local w = opts.small and 92 or 112
  local f = make(opts.onClick and "TextButton" or "Frame", {Parent = parent, LayoutOrder = opts.order or nextOrder(), Size = UDim2.fromOffset(w, opts.small and 124 or 150),
    BackgroundColor3 = opts.picked and Color3.fromRGB(46, 66, 30) or Color3.fromRGB(28, 42, 33)}, {corner(12), stroke(opts.picked and C.lime or TIER(c.ovr), opts.picked and 3 or 1.5)})
  if opts.onClick then f.Text = ""; f.AutoButtonColor = true; f.Active = not opts.disabled; f.Activated:Connect(function() if not opts.disabled and not busy then opts.onClick() end end) end
  if opts.disabled then f.BackgroundTransparency = .5 end
  -- A soft tier-coloured glow from the top, like the website's card faces.
  make("UIGradient", {Parent = f, Rotation = 90, Color = ColorSequence.new(TIER(c.ovr):Lerp(Color3.fromRGB(28, 42, 33), .78), Color3.fromRGB(20, 30, 24))})
  if c.ability and not opts.small then
    make("TextLabel", {Parent = f, AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -6, 0, 6), Size = UDim2.fromOffset(18, 18), BackgroundColor3 = C.lime, Text = "★", TextSize = 11,
      Font = Enum.Font.GothamBlack, TextColor3 = C.dark}, {corner(9)})
  end
  make("TextLabel", {Parent = f, BackgroundTransparency = 1, Position = UDim2.fromOffset(8, 4), Size = UDim2.fromOffset(50, 26), Text = tostring(c.ovr), TextSize = 22, Font = Enum.Font.GothamBlack, TextColor3 = C.text, TextXAlignment = Enum.TextXAlignment.Left})
  make("TextLabel", {Parent = f, BackgroundTransparency = 1, Position = UDim2.fromOffset(8, 28), Size = UDim2.fromOffset(50, 14), Text = c.position, TextSize = 11, Font = Enum.Font.GothamBold, TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left})
  make("TextLabel", {Parent = f, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(.5, 0, 0, opts.small and 30 or 36), Size = UDim2.fromOffset(opts.small and 40 or 52, opts.small and 40 or 52),
    BackgroundColor3 = Color3.fromRGB(18, 28, 22), Text = initials(c.name), TextSize = opts.small and 16 or 20, Font = Enum.Font.GothamBlack, TextColor3 = C.lime}, {corner(30)})
  make("TextLabel", {Parent = f, BackgroundTransparency = 1, Position = UDim2.new(0, 6, 1, opts.note and -44 or -30), Size = UDim2.new(1, -12, 0, 26), Text = c.name, TextSize = 12, Font = Enum.Font.GothamBold,
    TextColor3 = C.text, TextWrapped = true, TextScaled = false, TextTruncate = Enum.TextTruncate.AtEnd})
  if opts.note then make("TextLabel", {Parent = f, BackgroundTransparency = 1, Position = UDim2.new(0, 6, 1, -18), Size = UDim2.new(1, -12, 0, 14), Text = opts.note, TextSize = 10, Font = Enum.Font.GothamBold, TextColor3 = opts.noteColor or C.muted}) end
  return f
end

-- Screen skeleton: a centred, scrolling column.
local gui = make("ScreenGui", {Name = "FinalWhistle", ResetOnSpawn = false, IgnoreGuiInset = true, DisplayOrder = 10, ZIndexBehavior = Enum.ZIndexBehavior.Sibling})
local root = make("Frame", {Parent = gui, Size = UDim2.fromScale(1, 1), BackgroundColor3 = C.bg, Visible = false, Active = true})
local scroll = make("ScrollingFrame", {Parent = root, Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, CanvasSize = UDim2.new(0, 0, 0, 0), AutomaticCanvasSize = Enum.AutomaticSize.Y, ScrollBarThickness = 6, BorderSizePixel = 0})
local column = make("Frame", {Parent = scroll, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(.5, 0, 0, 60), Size = UDim2.new(1, -24, 0, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1},
  {make("UISizeConstraint", {MaxSize = Vector2.new(920, math.huge)}), list(12)})
local toast = make("TextLabel", {Parent = gui, AnchorPoint = Vector2.new(.5, 1), Position = UDim2.new(.5, 0, 1, -20), Size = UDim2.new(.9, 0, 0, 44), BackgroundColor3 = C.lime, TextColor3 = C.dark, TextSize = 15,
  Font = Enum.Font.GothamBold, Text = "", Visible = false, TextWrapped = true, ZIndex = 10}, {corner(10), make("UISizeConstraint", {MaxSize = Vector2.new(460, 60)})})
-- Lobby menu: your rank and coins at the top, buttons down the left, and a banner while you wait.
local hud = make("Frame", {Parent = gui, Name = "Hud", Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1})
local hudStats = make("TextLabel", {Parent = hud, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(.5, 0, 0, 62), Size = UDim2.fromOffset(280, 34), BackgroundColor3 = C.panel,
  Text = "Loading your profile…", TextSize = 14, Font = Enum.Font.GothamBold, TextColor3 = C.gold}, {corner(17), stroke(C.line)})
local hudWait = make("TextLabel", {Parent = hud, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(.5, 0, 0, 104), Size = UDim2.new(.6, 0, 0, 48), BackgroundColor3 = C.lime, Visible = false,
  Text = "", TextSize = 14, TextWrapped = true, Font = Enum.Font.GothamBold, TextColor3 = C.dark}, {corner(10), make("UISizeConstraint", {MaxSize = Vector2.new(420, 60)})})
local hudCancel = make("TextButton", {Parent = hud, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(.5, 0, 0, 158), Size = UDim2.fromOffset(120, 36), BackgroundColor3 = C.panel, Visible = false,
  Text = "Cancel", TextSize = 14, Font = Enum.Font.GothamBold, TextColor3 = C.text}, {corner(10), stroke(C.line)})
local hudMenu = make("Frame", {Parent = hud, AnchorPoint = Vector2.new(0, .5), Position = UDim2.new(0, 14, .42, 0), Size = UDim2.fromOffset(132, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1}, {list(8)})
local toastId = 0
local function showToast(msg)
  toastId = toastId + 1
  local mine = toastId
  toast.Text = msg; toast.Visible = true
  task.delay(3, function() if toastId == mine then toast.Visible = false end end)
end
local function clear() for _, ch in ipairs(column:GetChildren()) do if not ch:IsA("UIListLayout") and not ch:IsA("UISizeConstraint") then ch:Destroy() end end order = 0 end

local render, lobby
-- The match, shop and practice screens cover the lobby. While one is open the avatar stands still
-- and kiosk prompts are hidden.
local function setOpen(open)
  root.Visible = open
  hud.Visible = not open
  ProximityPromptService.Enabled = not open
  pcall(function()
    local scripts = player:FindFirstChild("PlayerScripts")
    local module = scripts and scripts:FindFirstChild("PlayerModule")
    if not module then return end
    local controls = require(module):GetControls()
    if open then controls:Disable() else controls:Enable() end
  end)
end
local function updateHud()
  if profile then hudStats.Text = string.format("%s · %d RP · %d coins", string.upper(profile.rank), profile.rp, profile.coins) end
  if queued then hudWait.Text = queued == "ranked" and "Finding a ranked rival. Look around while you wait." or "Finding a rival. Look around while you wait."
  elseif atTable then hudWait.Text = atTable .. ": waiting for someone to sit opposite. Jump to leave." end
  hudWait.Visible = (queued or atTable) and true or false
  hudCancel.Visible = queued and true or false
end
local function rivalName() return state and state.names[3 - state.you] or "your rival" end
local function accept(newState)
  local before = state
  state = newState
  queued = false
  openScreen = nil
  if not before or before.phase ~= state.phase or before.turn ~= state.turn then draft = {slots = {}, armed = {}, marks = {1, 2}} end
  updateHud()
  setOpen(true)
  render()
end
local function receive(res)
  if res.profile then profile = res.profile end
  if res.table ~= nil then atTable = res.table end
  if res.queued ~= nil then queued = res.queued end
  if res.lobby then lobby() end
  if res.state then accept(res.state) return end
  updateHud()
  if openScreen then openScreen() end
end
local function send(action, data)
  if busy then return end
  busy = true
  local ok, res = pcall(function() return remote:InvokeServer(action, data) end)
  busy = false
  if not ok then warn(res) showToast("Something went wrong. Try again.") return end
  if res.error then showToast(res.error) return end
  receive(res)
end
-- News from the server: a rival's move, a table, or new coins and rank points.
updates.OnClientEvent:Connect(function(data) if type(data) == "table" then receive(data) end end)

function lobby()
  state, openScreen = nil, nil
  clear()
  setOpen(false)
  updateHud()
end
local function show(screen)
  if state then return end
  openScreen = screen
  setOpen(true)
  screen()
end
local function queueFor(kind) lobby(); send("queue", {mode = kind}) end

local function practiceScreen()
  clear()
  text(column, "COACH AI", 30, C.lime, true)
  text(column, "Outthink the other manager. Each possession, the attacker picks three players and the defender picks two defenders and a keeper. Then the defender chooses who to mark. Abilities, chemistry and shape all count.", 15, C.muted)
  local p = panel(column)
  text(p, "MODE", 12, C.lime, true)
  local modes = row(p)
  for _, m in ipairs({{"quick", "Quick · 6 possessions"}, {"full", "Tactical · 12 possessions"}, {"penalties", "Penalties only"}}) do
    button(modes, m[2], function() mode = m[1]; practiceScreen() end, mode == m[1], .32)
  end
  text(p, "DIFFICULTY", 12, C.lime, true)
  local diffs = row(p)
  for _, d in ipairs({{"rookie", "Rookie"}, {"pro", "Pro"}, {"legend", "Legend"}}) do
    button(diffs, d[2], function() difficulty = d[1]; practiceScreen() end, difficulty == d[1], .32)
  end
  button(p, "Kick off against Coach AI", function() send("new", {mode = mode, difficulty = difficulty}) end, true)
  button(p, "Close", lobby, false)
  local how = panel(column)
  text(how, "HOW A POSSESSION WORKS", 12, C.lime, true)
  text(how, "1. Attacker: pick a Finisher, a Creator and a Runner. Defender: pick two defenders and a keeper.", 14)
  text(how, "2. Arm abilities if you want. Each card's ability works once per match, and it is used up whether it triggers or not.", 14)
  text(how, "3. The defender marks two of the three attackers. The unmarked one gets a free run.", 14)
  text(how, "4. Attack against defence, plus the marking duels and the keeper. A positive margin is a goal.", 14)
end

local function shopScreen()
  clear()
  text(column, "SHOP", 30, C.gold, true)
  text(column, (profile and profile.coins or 0) .. " coins. Earn more by finishing matches. Items only change how you look.", 15, C.muted)
  for _, kind in ipairs({{"title", "TITLES"}, {"trail", "TRAILS"}}) do
    local p = panel(column)
    text(p, kind[2], 12, C.lime, true)
    for _, item in ipairs(Shop.items) do
      if item.kind == kind[1] then
        local r = row(p)
        local name = text(r, item.name, 17, Color3.fromRGB(item.color[1], item.color[2], item.color[3]), true)
        name.Size = UDim2.new(.5, 0, 0, 0)
        local owned = profile and Engine.contains(profile.owned, item.id)
        local equipped = profile and profile[item.kind] == item.id
        button(r, equipped and "Take off" or owned and "Wear" or ("Buy · " .. item.price .. " coins"), function()
          send(owned and "equip" or "buy", {id = item.id})
        end, not owned and profile ~= nil and profile.coins >= item.price, .45)
      end
    end
  end
  button(column, "Close", lobby, false)
end

local OPEN = {
  quick = function() queueFor("quick") end, ranked = function() queueFor("ranked") end,
  coach = function() show(practiceScreen) end, shop = function() show(shopScreen) end,
}
ProximityPromptService.PromptTriggered:Connect(function(prompt)
  local open = OPEN[prompt:GetAttribute("Open")]
  if open and not state and not busy then open() end
end)
for _, b in ipairs({{"Quick Match", "quick"}, {"Ranked", "ranked"}, {"Coach AI", "coach"}, {"Shop", "shop"}}) do button(hudMenu, b[1], OPEN[b[2]], b[2] == "quick") end
hudCancel.Activated:Connect(function() send("unqueue", {}) end)

local function scoreboard()
  local p = panel(column)
  local you, them = state.you, 3 - state.you
  local status
  if state.stage == "ended" then status = "FULL TIME"
  elseif state.stage == "shootout" then status = "PENALTIES"
  else status = "POSSESSION " .. math.min(state.turn + 1, state.turnLimit) .. " / " .. state.turnLimit end
  text(p, state.names[you] .. "   " .. state.scores[you] .. " : " .. state.scores[them] .. "   " .. state.names[them], 24, C.text, true).TextXAlignment = Enum.TextXAlignment.Center
  text(p, status, 12, C.muted, true).TextXAlignment = Enum.TextXAlignment.Center
  local leave = button(p, "Leave match", function() send("leave", {}) end, false)
  leave.Size = UDim2.new(0, 140, 0, 34); leave.TextSize = 13
end

local function usesLeft(id) return state.cap - (state.uses[id] or 0) end
local function cardsByIds(ids) local out = {} for i, id in ipairs(ids) do out[i] = Cards.byId[id] end return out end

local function selectScreen()
  local p = panel(column)
  local attacking = state.kind == "attack"
  text(p, attacking and "YOU ATTACK" or "YOU DEFEND", 12, attacking and C.lime or C.blue, true)
  if state.submitted then text(p, "Locked in. Waiting for " .. rivalName() .. "…", 18, C.text, true) return end
  text(p, attacking and "Pick a Finisher, a Creator and a Runner." or "Pick two defenders and a keeper.", 18, C.text, true)
  if state.turn < 2 then
    text(p, attacking and "Tip: strikers suit Finisher, midfielders suit Creator and wingers suit Runner. Teammates with a link add chemistry. A ★ card has an ability you can arm once per match."
      or "Tip: pick defenders who can handle their attackers' pace and dribbling. A centre-back with a full-back gives +2 shape. You choose who to mark after both lineups are shown.", 13, C.muted)
  end
  if #state.required > 0 then
    local names = {}
    for _, id in ipairs(state.required) do table.insert(names, Cards.byId[id].name) end
    text(p, "Must play now so every card finishes its uses: " .. table.concat(names, ", "), 13, C.gold)
  end
  local roles = attacking and ATTACK_ROLES or DEFENSE_ROLES
  local slotRow = row(p)
  for i = 1, 3 do
    local holder = make("Frame", {Parent = slotRow, LayoutOrder = i, BackgroundTransparency = 1, Size = UDim2.fromOffset(120, 0), AutomaticSize = Enum.AutomaticSize.Y}, {list(4)})
    text(holder, string.upper(roles[i]), 11, C.muted, true)
    local id = draft.slots[i]
    if id then
      card(holder, id, {picked = true, onClick = function() draft.slots[i] = nil; draft.armed[id] = nil; render() end})
      local c = Cards.byId[id]
      if c.ability and not Engine.contains(state.spent, id) then
        local lineup = {}
        for k = 1, 3 do lineup[k] = draft.slots[k] and Cards.byId[draft.slots[k]] or nil end
        local outlook = Engine.abilityOutlook(c, i, state.kind, (lineup[1] and lineup[2] and lineup[3]) and lineup or {})
        local ab = Engine.ABILITIES[c.ability]
        local b = button(holder, (draft.armed[id] and "Armed: " or "Arm: ") .. ab.name, function() draft.armed[id] = not draft.armed[id] or nil; render() end, draft.armed[id], nil)
        b.Size = UDim2.new(1, 0, 0, 40); b.TextSize = 11; b.TextWrapped = true
        text(holder, outlook == "ready" and "Will trigger here" or outlook == "never" and "Can't trigger here" or "Depends on their lineup", 10, outlook == "ready" and C.lime or outlook == "never" and C.red or C.muted)
      elseif c.ability then
        text(holder, "Ability used", 10, C.muted)
      end
    else
      make("TextLabel", {Parent = holder, LayoutOrder = nextOrder(), Size = UDim2.fromOffset(112, 150), BackgroundColor3 = Color3.fromRGB(18, 28, 22), Text = "Tap a card", TextColor3 = C.muted, TextSize = 13, Font = Enum.Font.Gotham}, {corner(12), stroke(C.line)})
    end
  end
  local full = draft.slots[1] and draft.slots[2] and draft.slots[3]
  if full then
    local chosen = cardsByIds({draft.slots[1], draft.slots[2], draft.slots[3]})
    local v = (attacking and Engine.attack or Engine.defense)(chosen, Cards.chemistry)
    text(p, string.format("%s %.1f · chemistry +%d · shape %+d", attacking and "Attack" or "Defence", v.value, v.chemistry, v.shape), 15, C.lime, true)
  end
  local armed = {}
  for id in pairs(draft.armed) do table.insert(armed, id) end
  button(p, full and "Lock in lineup" or "Pick three cards", function()
    if full then send("select", {ids = {draft.slots[1], draft.slots[2], draft.slots[3]}, activated = armed}) end
  end, full)
  text(p, "YOUR CARDS", 12, C.muted, true)
  local hand = make("Frame", {Parent = p, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y},
    {make("UIGridLayout", {CellSize = UDim2.fromOffset(112, 150), CellPadding = UDim2.fromOffset(8, 8), SortOrder = Enum.SortOrder.LayoutOrder})})
  local n = 0
  for _, id in ipairs(state.cards) do
    local c = Cards.byId[id]
    local fits = attacking and (c.category == "F" or c.category == "M") or (not attacking and (c.category == "D" or c.category == "G"))
    if fits then
      n = n + 1
      local left = usesLeft(id)
      local inSlot = draft.slots[1] == id or draft.slots[2] == id or draft.slots[3] == id
      card(hand, id, {order = n, picked = inSlot, disabled = left <= 0, note = left .. " use" .. (left == 1 and "" or "s") .. " left" .. (Engine.contains(state.required, id) and " · must play" or ""),
        noteColor = Engine.contains(state.required, id) and C.gold or nil, onClick = function()
          for i = 1, 3 do if draft.slots[i] == id then draft.slots[i] = nil; draft.armed[id] = nil; render() return end end
          local target
          for i = 1, 3 do
            local ok = attacking or (i == 3 and c.category == "G") or (i < 3 and c.category == "D")
            if ok and not draft.slots[i] then target = i break end
          end
          if not target then showToast("That role is full. Tap a chosen card to swap it out.") return end
          draft.slots[target] = id; render()
        end})
    end
  end
end

local function markingScreen()
  local p = panel(column)
  local rv = state.revealed
  if state.kind == "attack" then text(p, rivalName() .. " is choosing who to mark…", 18, C.text, true) return end
  text(p, "THEY ATTACK WITH", 12, C.red, true)
  local att = row(p)
  for i, id in ipairs(rv.attack) do card(att, id, {small = true, note = ATTACK_ROLES[i]}) end
  text(p, "Pick who each defender marks. The attacker you leave free gets an open run.", 15, C.text, true)
  for d = 1, 2 do
    local r = row(p)
    card(r, rv.defense[d], {small = true, note = DEFENSE_ROLES[d]})
    for a = 1, 3 do
      local b = button(r, "Mark " .. ATTACK_ROLES[a], function()
        draft.marks[d] = a
        -- Two defenders can't mark the same attacker: move the other one to a free attacker.
        if draft.marks[3 - d] == a then for k = 1, 3 do if k ~= a then draft.marks[3 - d] = k break end end end
        render()
      end, draft.marks[d] == a, nil)
      b.Size = UDim2.fromOffset(150, 40); b.TextSize = 13
    end
  end
  if #rv.activated > 0 then
    local names = {}
    for _, id in ipairs(rv.activated) do table.insert(names, Cards.byId[id].name .. " (" .. Engine.ABILITIES[Cards.byId[id].ability].name .. ")") end
    text(p, "Abilities armed: " .. table.concat(names, ", "), 13, C.muted)
  end
  button(p, "Confirm marking", function() send("mark", {marks = {draft.marks[1], draft.marks[2]}}) end, true)
end

-- The verdict appears after a short pause so the numbers read first.
local function reveal(label, delay)
  label.TextTransparency = 1
  TweenService:Create(label, TweenInfo.new(.5, Enum.EasingStyle.Back, Enum.EasingDirection.Out, 0, false, delay or 1.2), {TextTransparency = 0}):Play()
end

-- A short replay on a mini pitch: the Creator plays it to the Finisher, then the shot goes in or
-- is stopped by the keeper or the defender marking the Finisher.
local function replay(parent, h)
  local pitch = make("Frame", {Parent = parent, LayoutOrder = nextOrder(), Size = UDim2.new(1, 0, 0, 170), BackgroundColor3 = Color3.fromRGB(34, 82, 50), ClipsDescendants = true}, {corner(12), stroke(Color3.fromRGB(61, 107, 73))})
  make("Frame", {Parent = pitch, AnchorPoint = Vector2.new(.5, .5), Position = UDim2.fromScale(.5, .5), Size = UDim2.new(0, 2, 1, 0), BackgroundColor3 = Color3.fromRGB(80, 130, 92), BorderSizePixel = 0})
  make("Frame", {Parent = pitch, AnchorPoint = Vector2.new(1, .5), Position = UDim2.fromScale(1, .5), Size = UDim2.new(.16, 0, .56, 0), BackgroundTransparency = 1}, {stroke(Color3.fromRGB(120, 170, 130), 2)})
  make("Frame", {Parent = pitch, AnchorPoint = Vector2.new(1, .5), Position = UDim2.new(1, 0, .5, 0), Size = UDim2.new(0, 8, .3, 0), BackgroundColor3 = C.text, BorderSizePixel = 0})
  local spots = {
    attack = {UDim2.fromScale(.66, .5), UDim2.fromScale(.42, .62), UDim2.fromScale(.55, .2)},
    defense = {UDim2.fromScale(.78, .38), UDim2.fromScale(.78, .66), UDim2.fromScale(.93, .5)},
  }
  local function dot(id, pos, color)
    return make("TextLabel", {Parent = pitch, AnchorPoint = Vector2.new(.5, .5), Position = pos, Size = UDim2.fromOffset(34, 34), BackgroundColor3 = color, Text = initials(Cards.byId[id].name),
      TextSize = 12, Font = Enum.Font.GothamBlack, TextColor3 = C.dark, ZIndex = 2}, {corner(17)})
  end
  for i, id in ipairs(h.attackIds) do dot(id, spots.attack[i], C.lime) end
  for i, id in ipairs(h.defenseIds) do dot(id, spots.defense[i], C.blue) end
  local finisherMarker = 0
  for d, slot in ipairs(h.marks) do if slot == 1 then finisherMarker = d end end
  local stop = (h.keeperMatchup <= 0 or finisherMarker == 0) and spots.defense[3] or spots.defense[finisherMarker]
  local target = h.goal and UDim2.new(1, -4, .5, 0) or stop
  local ball = make("TextLabel", {Parent = pitch, AnchorPoint = Vector2.new(.5, .5), Position = spots.attack[2], Size = UDim2.fromOffset(22, 22), BackgroundTransparency = 1, Text = "⚽", TextSize = 18, ZIndex = 3})
  local pass = TweenService:Create(ball, TweenInfo.new(.6, Enum.EasingStyle.Quad, Enum.EasingDirection.Out, 0, false, .2), {Position = spots.attack[1]})
  local shot = TweenService:Create(ball, TweenInfo.new(.5, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {Position = target})
  pass.Completed:Connect(function() shot:Play() end)
  pass:Play()
end

local function resultScreen()
  local h = state.last
  local p = panel(column)
  local mine = h.attacker == state.you
  text(p, "POSSESSION " .. h.number .. " · " .. (mine and "YOU ATTACKED" or "THEY ATTACKED"), 12, C.lime, true)
  replay(p, h)
  local att = row(p)
  for i, id in ipairs(h.attackIds) do card(att, id, {small = true, note = ATTACK_ROLES[i]}) end
  text(p, "VS", 14, C.muted, true)
  local def = row(p)
  for i, id in ipairs(h.defenseIds) do card(def, id, {small = true, note = DEFENSE_ROLES[i]}) end
  text(p, string.format("Attack %.1f   Defence %.1f   Matchup %+.1f   Margin %+.1f", h.attack, h.defense, h.matchup, h.margin), 16, C.text, true)
  for _, d in ipairs(h.duels) do text(p, string.format("%s marked %s (%s): %+.1f", d.defender, d.attacker, d.role, d.value), 13, C.muted) end
  text(p, string.format("Keeper duel: %+.1f", h.keeperMatchup), 13, C.muted)
  for _, e in ipairs(h.abilities) do text(p, e.player .. " · " .. e.name .. (e.triggered and string.format(" +%d %s", e.value, string.upper(e.target)) or " did not trigger"), 13, e.triggered and C.lime or C.muted) end
  local verdict = text(p, h.goal and (mine and "GOAL!" or "THEY SCORE") or (mine and "BLOCKED" or "STOPPED!"), 40, (h.goal == mine) and C.lime or C.red, true)
  reveal(verdict, 1.5)
  if state.ready[state.you] then text(p, "Waiting for " .. rivalName() .. "…", 15, C.muted) return end
  button(p, state.turn >= state.turnLimit and "To full time" or "Next possession", function() send("next", {}) end, true)
end

local function penaltyScreen()
  local s = state.shootout
  local p = panel(column)
  text(p, "PENALTIES  " .. s.scores[state.you] .. " – " .. s.scores[3 - state.you], 12, C.lime, true)
  if state.phase == "penalty-result" then
    local last = s.history[#s.history]
    local mine = last.player == state.you
    text(p, last.taker .. " aimed " .. last.aim .. ", " .. last.keeper .. " dived " .. last.dive .. ".", 15, C.text)
    reveal(text(p, last.goal and (mine and "SCORED!" or "THEY SCORE") or (mine and "SAVED" or "SAVED!"), 40, (last.goal == mine) and C.lime or C.red, true))
    if state.ready[state.you] then text(p, "Waiting for " .. rivalName() .. "…", 15, C.muted) return end
    button(p, "Next kick", function() send("next", {}) end, true)
    return
  end
  local shooting = s.shooter == state.you
  if s.submitted then text(p, "Locked in. Waiting for " .. rivalName() .. "…", 18, C.text, true) return end
  text(p, shooting and "Pick a taker and a corner." or "Pick your keeper and a dive.", 18, C.text, true)
  local r = row(p)
  for _, id in ipairs(state.cards) do
    local c = Cards.byId[id]
    local ok = shooting and (c.category == "F" or c.category == "M") and not Engine.contains(s.used, id) or (not shooting and c.category == "G")
    if ok then
      local picked = shooting and draft.taker == id or (not shooting and draft.keeper == id)
      card(r, id, {small = true, picked = picked, onClick = function() if shooting then draft.taker = id else draft.keeper = id end render() end})
    end
  end
  local dirs = row(p)
  for _, d in ipairs({"left", "center", "right"}) do
    local b = button(dirs, string.upper(string.sub(d, 1, 1)) .. string.sub(d, 2), function() draft.dir = d; render() end, draft.dir == d, .32)
    b.TextSize = 15
  end
  local ready = draft.dir and (shooting and draft.taker or (not shooting and draft.keeper))
  button(p, shooting and "Shoot" or "Dive", function()
    if not ready then showToast(shooting and "Pick a taker and a corner." or "Pick a keeper and a direction.") return end
    if shooting then send("penalty", {taker = draft.taker, aim = draft.dir}) else send("penalty", {keeper = draft.keeper, dive = draft.dir}) end
  end, ready)
end

local function endScreen()
  local p = panel(column)
  local won = state.winner == state.you
  local verdict = state.forfeit and (state.forfeit == state.you and "You left the match." or "They left. You win.") or (won and "You win!" or "You lose.")
  text(p, "FULL TIME", 12, C.lime, true)
  text(p, verdict, 40, won and C.lime or C.blue, true)
  if state.shootout and #state.shootout.history > 0 then text(p, "Penalties: " .. state.shootout.scores[state.you] .. " – " .. state.shootout.scores[3 - state.you], 16) end
  local goals = {}
  for _, h in ipairs(state.history) do table.insert(goals, h.goal and (h.attacker == state.you and "●" or "○") or "·") end
  if #goals > 0 then text(p, table.concat(goals, " "), 18, C.muted) end
  if state.reward then
    local rp = state.ranked and string.format("   %+d RP", state.reward.rp) or ""
    text(p, "+" .. state.reward.coins .. " coins" .. rp, 18, C.gold, true)
  end
  if state.vsBot then button(p, "Play again", function() send("new", {mode = mode, difficulty = difficulty}) end, true)
  elseif not state.table then
    local again = state.ranked and "ranked" or state.mode
    button(p, "Find another match", function() send("lobby", {}); send("queue", {mode = again}) end, true)
  end
  button(p, "Back to lobby", function() send("lobby", {}) end, false)
end

function render()
  if not state then return end
  clear()
  scoreboard()
  if state.stage == "ended" then endScreen()
  elseif state.stage == "shootout" then penaltyScreen()
  elseif state.phase == "select" then selectScreen()
  elseif state.phase == "marking" then markingScreen()
  elseif state.phase == "result" then resultScreen() end
end

gui.Parent = player:WaitForChild("PlayerGui")
lobby()
send("profile", {})
