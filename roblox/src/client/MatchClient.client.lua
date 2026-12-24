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
local Photos = require(shared:WaitForChild("Photos"))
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

-- Card tiers, as on the website: border colour and the tint behind the portrait.
local TIERS = {
  {min = 97, name = "ICON", color = Color3.fromRGB(255, 241, 196), bg = Color3.fromRGB(74, 58, 24)},
  {min = 96, name = "LEGEND", color = Color3.fromRGB(199, 155, 255), bg = Color3.fromRGB(46, 31, 74)},
  {min = 94, name = "ELITE", color = Color3.fromRGB(111, 224, 208), bg = Color3.fromRGB(22, 58, 56)},
  {min = 0, name = "GOLD", color = Color3.fromRGB(233, 200, 128), bg = Color3.fromRGB(58, 48, 21)},
}
local function tierOf(c) for _, t in ipairs(TIERS) do if c.ovr >= t.min then return t end end return TIERS[#TIERS] end
local CARD_BG = Color3.fromRGB(15, 25, 18)
local function gradient(parent, from, to, rotation)
  return make("UIGradient", {Parent = parent, Rotation = rotation or 160, Color = ColorSequence.new(from, to)})
end
local function statsFor(c)
  local s = c.stats
  if c.category == "G" then return {{"REF", s.reflexes}, {"POS", s.gk_positioning}, {"1V1", s.one_on_one}, {"HAN", s.handling}, {"PAC", s.pace}, {"PAS", s.passing}} end
  if c.category == "D" then return {{"PAC", s.pace}, {"TAC", s.tackling}, {"MAR", s.marking}, {"AWR", s.awareness}, {"STR", s.strength}, {"AIR", s.aerial}} end
  return {{"FIN", s.finishing}, {"PAC", s.pace}, {"DRI", s.dribbling}, {"PAS", s.passing}, {"VIS", s.vision}, {"COM", s.composure}}
end

-- The portrait: the uploaded photo, or the player's initials on their tier colour.
local function portrait(parent, c, size, position, textSize)
  local t = tierOf(c)
  local holder = make("Frame", {Parent = parent, Size = size, Position = position or UDim2.new(0, 0, 0, 0), BackgroundColor3 = t.bg, ClipsDescendants = true, BorderSizePixel = 0}, {corner(10)})
  gradient(holder, t.bg:Lerp(Color3.fromRGB(255, 255, 255), .08), Color3.fromRGB(20, 30, 24), 160)
  local image = Photos.image(c.id)
  if image then
    make("ImageLabel", {Parent = holder, Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Image = image, ScaleType = Enum.ScaleType.Crop})
  else
    make("TextLabel", {Parent = holder, Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Text = initials(c.name), TextSize = textSize or 34, Font = Enum.Font.GothamBlack,
      TextColor3 = t.color, TextTransparency = .15})
  end
  return holder
end

-- One card, laid out like the website's: portrait with rating, name, nation and peak season,
-- six key stats, uses left and the ability. opts: onClick, picked, disabled, order, required, armed.
local function card(parent, id, opts)
  opts = opts or {}
  local c = Cards.byId[id]
  local t = tierOf(c)
  local f = make(opts.onClick and "TextButton" or "Frame", {Parent = parent, LayoutOrder = opts.order or nextOrder(), Size = UDim2.fromOffset(156, 236),
    BackgroundColor3 = Color3.fromRGB(255, 255, 255), BorderSizePixel = 0}, {corner(12), stroke(opts.picked and C.lime or opts.armed and C.blue or t.color, opts.picked and 3 or 2)})
  gradient(f, t.bg, CARD_BG, 160)
  if opts.onClick then f.Text = ""; f.AutoButtonColor = false; f.Active = not opts.disabled; f.Activated:Connect(function() if not opts.disabled and not busy then opts.onClick() end end) end
  local pic = portrait(f, c, UDim2.new(1, -8, 0, 104), UDim2.fromOffset(4, 4), 40)
  make("TextLabel", {Parent = pic, BackgroundTransparency = 1, Position = UDim2.fromOffset(8, 4), Size = UDim2.fromOffset(60, 28), Text = tostring(c.ovr), TextSize = 26, Font = Enum.Font.GothamBlack,
    TextColor3 = t.color, TextXAlignment = Enum.TextXAlignment.Left, TextStrokeTransparency = .55, ZIndex = 2})
  make("TextLabel", {Parent = pic, BackgroundTransparency = 1, Position = UDim2.fromOffset(9, 31), Size = UDim2.fromOffset(60, 12), Text = c.position, TextSize = 11, Font = Enum.Font.GothamBold,
    TextColor3 = C.text, TextXAlignment = Enum.TextXAlignment.Left, TextStrokeTransparency = .6, ZIndex = 2})
  if opts.required then
    make("TextLabel", {Parent = pic, AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -6, 0, 6), Size = UDim2.fromOffset(74, 16), BackgroundColor3 = C.gold, Text = "PLAY NOW",
      TextSize = 9, Font = Enum.Font.GothamBlack, TextColor3 = C.dark, ZIndex = 2}, {corner(8)})
  end
  local body = make("Frame", {Parent = f, BackgroundTransparency = 1, Position = UDim2.fromOffset(10, 112), Size = UDim2.new(1, -20, 1, -116)})
  make("TextLabel", {Parent = body, BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 17), Text = c.name, TextSize = 14, Font = Enum.Font.GothamBold, TextColor3 = C.text,
    TextXAlignment = Enum.TextXAlignment.Left, TextTruncate = Enum.TextTruncate.AtEnd})
  make("TextLabel", {Parent = body, BackgroundTransparency = 1, Position = UDim2.fromOffset(0, 18), Size = UDim2.new(1, 0, 0, 12), Text = c.nation .. (c.peak ~= "" and (" / " .. c.peak) or ""),
    TextSize = 10, Font = Enum.Font.Gotham, TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left, TextTruncate = Enum.TextTruncate.AtEnd})
  local grid = make("Frame", {Parent = body, BackgroundTransparency = 1, Position = UDim2.fromOffset(0, 36), Size = UDim2.new(1, 0, 0, 34)},
    {make("UIGridLayout", {CellSize = UDim2.new(1 / 3, -2, 0, 16), CellPadding = UDim2.fromOffset(2, 2), SortOrder = Enum.SortOrder.LayoutOrder})})
  for i, st in ipairs(statsFor(c)) do
    local cell = make("Frame", {Parent = grid, LayoutOrder = i, BackgroundTransparency = 1})
    make("TextLabel", {Parent = cell, BackgroundTransparency = 1, Size = UDim2.new(0, 20, 1, 0), Text = tostring(st[2]), TextSize = 12, Font = Enum.Font.GothamBlack, TextColor3 = C.text, TextXAlignment = Enum.TextXAlignment.Left})
    make("TextLabel", {Parent = cell, BackgroundTransparency = 1, Position = UDim2.fromOffset(21, 1), Size = UDim2.new(1, -21, 1, 0), Text = st[1], TextSize = 9, Font = Enum.Font.GothamBold, TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left})
  end
  if opts.uses then
    local cap, left = opts.uses[2], opts.uses[1]
    for i = 1, cap do
      make("Frame", {Parent = body, Position = UDim2.fromOffset((i - 1) * 18, 76), Size = UDim2.fromOffset(14, 4), BackgroundColor3 = i <= left and C.lime or C.line, BorderSizePixel = 0}, {corner(2)})
    end
    make("TextLabel", {Parent = body, BackgroundTransparency = 1, Position = UDim2.fromOffset(cap * 18 + 4, 71), Size = UDim2.fromOffset(70, 14), Text = left .. "/" .. cap .. " uses",
      TextSize = 9, Font = Enum.Font.GothamBold, TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left})
  end
  local ab = Engine.ABILITIES[c.ability]
  if ab then
    make("Frame", {Parent = body, Position = UDim2.new(0, -10, 1, -22), Size = UDim2.new(1, 20, 0, 1), BackgroundColor3 = C.line, BorderSizePixel = 0})
    make("TextLabel", {Parent = body, BackgroundTransparency = 1, Position = UDim2.new(0, 0, 1, -18), Size = UDim2.new(.58, 0, 0, 16), Text = ab.name, TextSize = 9, Font = Enum.Font.GothamBold,
      TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left, TextTruncate = Enum.TextTruncate.AtEnd})
    local status = opts.abilityStatus or "✦ READY"
    make("TextLabel", {Parent = body, BackgroundTransparency = 1, Position = UDim2.new(.58, 0, 1, -18), Size = UDim2.new(.42, 0, 0, 16), Text = status, TextSize = 10, Font = Enum.Font.GothamBlack,
      TextColor3 = status == "USED" and C.muted or opts.armed and C.blue or t.color, TextXAlignment = Enum.TextXAlignment.Right})
  end
  if opts.disabled then
    make("Frame", {Parent = f, Size = UDim2.fromScale(1, 1), BackgroundColor3 = C.bg, BackgroundTransparency = .35, ZIndex = 3}, {corner(12)})
  end
  return f
end

-- A compact card for lineups, results and penalties: portrait, rating, name and a label.
local function miniCard(parent, id, label, opts)
  opts = opts or {}
  local c = Cards.byId[id]
  local t = tierOf(c)
  local f = make(opts.onClick and "TextButton" or "Frame", {Parent = parent, LayoutOrder = opts.order or nextOrder(), Size = UDim2.fromOffset(opts.width or 108, opts.height or 150),
    BackgroundColor3 = Color3.fromRGB(255, 255, 255), BorderSizePixel = 0}, {corner(12), stroke(opts.picked and C.lime or opts.color or t.color, opts.picked and 3 or 2)})
  gradient(f, t.bg, CARD_BG, 160)
  if opts.onClick then f.Text = ""; f.AutoButtonColor = false; f.Activated:Connect(function() if not busy then opts.onClick() end end) end
  local pic = portrait(f, c, UDim2.new(1, -8, .62, -4), UDim2.fromOffset(4, 4), 28)
  make("TextLabel", {Parent = pic, BackgroundTransparency = 1, Position = UDim2.fromOffset(6, 2), Size = UDim2.fromOffset(40, 22), Text = tostring(c.ovr), TextSize = 20, Font = Enum.Font.GothamBlack,
    TextColor3 = t.color, TextXAlignment = Enum.TextXAlignment.Left, TextStrokeTransparency = .55, ZIndex = 2})
  make("TextLabel", {Parent = pic, BackgroundTransparency = 1, Position = UDim2.fromOffset(7, 23), Size = UDim2.fromOffset(40, 11), Text = c.position, TextSize = 10, Font = Enum.Font.GothamBold,
    TextColor3 = C.text, TextXAlignment = Enum.TextXAlignment.Left, TextStrokeTransparency = .6, ZIndex = 2})
  make("TextLabel", {Parent = f, BackgroundTransparency = 1, Position = UDim2.new(0, 6, .62, 4), Size = UDim2.new(1, -12, 0, 16), Text = c.name, TextSize = 12, Font = Enum.Font.GothamBold,
    TextColor3 = C.text, TextTruncate = Enum.TextTruncate.AtEnd})
  if label then make("TextLabel", {Parent = f, BackgroundTransparency = 1, Position = UDim2.new(0, 6, 1, -22), Size = UDim2.new(1, -12, 0, 14), Text = string.upper(label), TextSize = 9,
    Font = Enum.Font.GothamBlack, TextColor3 = opts.labelColor or C.lime, TextTruncate = Enum.TextTruncate.AtEnd}) end
  return f
end

-- Cards fly in one after another, like the website's deal.
local function dealIn(frames)
  for i, f in ipairs(frames) do
    local scale = make("UIScale", {Parent = f, Scale = .7})
    f.Rotation = (i % 2 == 0) and 6 or -6
    TweenService:Create(scale, TweenInfo.new(.35, Enum.EasingStyle.Back, Enum.EasingDirection.Out, 0, false, (i - 1) * .04), {Scale = 1}):Play()
    TweenService:Create(f, TweenInfo.new(.35, Enum.EasingStyle.Quad, Enum.EasingDirection.Out, 0, false, (i - 1) * .04), {Rotation = 0}):Play()
  end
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

-- Photo credits: the licences ask for the photographer and licence wherever a photo is shown.
local function creditsScreen()
  clear()
  text(column, "PHOTO CREDITS", 30, C.lime, true)
  local p = panel(column)
  local n = 0
  for _, c in ipairs(Cards.list) do
    if Photos.ids[c.id] and c.credit ~= "" then n = n + 1; text(p, c.name .. ": " .. c.credit, 13, C.muted) end
  end
  if n == 0 then text(p, "Player photos haven't been uploaded to Roblox yet, so cards show initials.", 14, C.muted) end
  button(column, "Close", lobby, false)
end

local OPEN = {
  quick = function() queueFor("quick") end, ranked = function() queueFor("ranked") end,
  coach = function() show(practiceScreen) end, shop = function() show(shopScreen) end, credits = function() show(creditsScreen) end,
}
ProximityPromptService.PromptTriggered:Connect(function(prompt)
  local open = OPEN[prompt:GetAttribute("Open")]
  if open and not state and not busy then open() end
end)
for _, b in ipairs({{"Quick Match", "quick"}, {"Ranked", "ranked"}, {"Coach AI", "coach"}, {"Shop", "shop"}, {"Credits", "credits"}}) do button(hudMenu, b[1], OPEN[b[2]], b[2] == "quick") end
hudCancel.Activated:Connect(function() send("unqueue", {}) end)

-- Small pieces shared by the match screens.
local function eyebrow(parent, str, color) local l = text(parent, string.upper(str), 11, color or C.lime, true) l.Font = Enum.Font.GothamBold return l end
local function badge(parent, str, color)
  local b = make("TextLabel", {Parent = parent, LayoutOrder = nextOrder(), AutomaticSize = Enum.AutomaticSize.X, Size = UDim2.fromOffset(0, 24), BackgroundTransparency = 1, Text = "  " .. str .. "  ",
    TextSize = 11, Font = Enum.Font.GothamBold, TextColor3 = color}, {corner(5), stroke(color)})
  return b
end
local function crest(parent, name, side, position)
  local letters = initials(name ~= "" and name or "?")
  local f = make("Frame", {Parent = parent, AnchorPoint = Vector2.new(.5, 0), Position = position, Size = UDim2.fromOffset(46, 52), BackgroundColor3 = side == 1 and C.lime or C.blue}, {corner(10)})
  gradient(f, Color3.fromRGB(255, 255, 255), Color3.fromRGB(170, 170, 170), 90)
  make("TextLabel", {Parent = f, Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Text = letters, TextSize = 17, Font = Enum.Font.GothamBlack, TextColor3 = Color3.fromRGB(16, 32, 20)})
end
-- A row of label and value, like the website's strength lines.
local function statLine(parent, label, value, color)
  local r = make("Frame", {Parent = parent, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 30)})
  make("TextLabel", {Parent = r, BackgroundTransparency = 1, Size = UDim2.new(.7, 0, 1, 0), Text = label, TextSize = 14, Font = Enum.Font.Gotham, TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left})
  make("TextLabel", {Parent = r, BackgroundTransparency = 1, Position = UDim2.fromScale(.7, 0), Size = UDim2.new(.3, 0, 1, 0), Text = value, TextSize = 15, Font = Enum.Font.GothamBlack, TextColor3 = color or C.text, TextXAlignment = Enum.TextXAlignment.Right})
  make("Frame", {Parent = r, Position = UDim2.new(0, 0, 1, -1), Size = UDim2.new(1, 0, 0, 1), BackgroundColor3 = C.line, BorderSizePixel = 0})
end

local lastScore, scorePopFor = nil, nil
local function scoreboard()
  local you, them = state.you, 3 - state.you
  local meta = make("Frame", {Parent = column, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 30)})
  local modeName = state.ranked and "RANKED" or state.vsBot and "COACH AI" or "1V1"
  modeName = modeName .. " / " .. (state.mode == "full" and "TACTICAL MATCH" or state.mode == "penalties" and "PENALTIES" or "QUICK MATCH")
  make("TextLabel", {Parent = meta, BackgroundTransparency = 1, Size = UDim2.new(.4, 0, 1, 0), Text = modeName, TextSize = 12, Font = Enum.Font.GothamBold, TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left})
  local status
  if state.stage == "ended" then status = "FULL TIME"
  elseif state.stage == "shootout" then status = "PENALTIES"
  else status = "POSSESSION " .. math.min(state.turn + (state.phase == "result" and 0 or 1), state.turnLimit) .. " / " .. state.turnLimit end
  make("TextLabel", {Parent = meta, BackgroundTransparency = 1, Position = UDim2.fromScale(.3, 0), Size = UDim2.new(.4, 0, 1, 0), Text = status, TextSize = 12, Font = Enum.Font.GothamBold, TextColor3 = C.muted})
  if state.stage ~= "ended" then
    local leave = make("TextButton", {Parent = meta, AnchorPoint = Vector2.new(1, 0), Position = UDim2.fromScale(1, 0), Size = UDim2.new(.3, 0, 1, 0), BackgroundTransparency = 1, Text = "Leave match ↗",
      TextSize = 14, Font = Enum.Font.GothamBold, TextColor3 = C.text, TextXAlignment = Enum.TextXAlignment.Right})
    leave.Activated:Connect(function() if not busy then send("leave", {}) end end)
  end
  local board = make("Frame", {Parent = column, LayoutOrder = nextOrder(), Size = UDim2.new(1, 0, 0, 150), BackgroundColor3 = Color3.fromRGB(255, 255, 255)}, {corner(14), stroke(C.line)})
  gradient(board, Color3.fromRGB(30, 46, 34), Color3.fromRGB(18, 26, 21), 90)
  for side, idx in ipairs({you, them}) do
    local x = side == 1 and .2 or .8
    crest(board, state.names[idx], side, UDim2.new(x, 0, 0, 18))
    make("TextLabel", {Parent = board, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(x, 0, 0, 78), Size = UDim2.new(.36, 0, 0, 24), BackgroundTransparency = 1, Text = state.names[idx],
      TextSize = 20, Font = Enum.Font.GothamBlack, TextColor3 = C.text, TextTruncate = Enum.TextTruncate.AtEnd})
    make("TextLabel", {Parent = board, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(x, 0, 0, 106), Size = UDim2.new(.36, 0, 0, 14), BackgroundTransparency = 1,
      Text = side == 1 and "YOU" or (state.vsBot and "COACH AI" or "RIVAL"), TextSize = 11, Font = Enum.Font.GothamBold, TextColor3 = C.muted})
  end
  local scores = state.stage == "shootout" and state.shootout and state.shootout.scores or state.scores
  local key = scores[you] .. ":" .. scores[them]
  local score = make("TextLabel", {Parent = board, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(.5, 0, 0, 34), Size = UDim2.fromOffset(220, 56), BackgroundTransparency = 1,
    Text = scores[you] .. " : " .. scores[them], TextSize = 48, Font = Enum.Font.GothamBlack, TextColor3 = C.text})
  make("TextLabel", {Parent = board, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(.5, 0, 0, 92), Size = UDim2.fromOffset(260, 14), BackgroundTransparency = 1,
    Text = state.stage == "shootout" and "PENALTY SHOOTOUT" or (state.attacker == you and "YOU HAVE THE BALL" or state.attacker and "THEY HAVE THE BALL" or ""), TextSize = 10, Font = Enum.Font.GothamBold, TextColor3 = C.muted})
  -- Bar along the bottom in each side's colour.
  make("Frame", {Parent = board, Position = UDim2.new(0, 0, 1, -3), Size = UDim2.new(.5, 0, 0, 3), BackgroundColor3 = C.lime, BorderSizePixel = 0})
  make("Frame", {Parent = board, Position = UDim2.new(.5, 0, 1, -3), Size = UDim2.new(.5, 0, 0, 3), BackgroundColor3 = C.blue, BorderSizePixel = 0})
  -- A new goal pops the score once the replay has played.
  if lastScore and lastScore ~= key and scorePopFor ~= key then
    scorePopFor = key
    local scale = make("UIScale", {Parent = score, Scale = 1})
    TweenService:Create(scale, TweenInfo.new(.25, Enum.EasingStyle.Back, Enum.EasingDirection.Out, 1, true, state.phase == "result" and 2.4 or .1), {Scale = 1.35}):Play()
  end
  lastScore = key
  -- Possession progress, one segment per possession.
  if state.stage ~= "shootout" and state.turnLimit > 0 then
    local bar = make("Frame", {Parent = column, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 4)}, {list(4, true, false)})
    for i = 1, state.turnLimit do
      local h = state.history[i]
      local color = C.line
      if h then color = h.goal and (h.attacker == you and C.lime or C.red) or C.muted end
      make("Frame", {Parent = bar, LayoutOrder = i, Size = UDim2.new(1 / state.turnLimit, -4, 1, 0), BackgroundColor3 = color, BorderSizePixel = 0}, {corner(2)})
    end
  end
end

local function usesLeft(id) return state.cap - (state.uses[id] or 0) end
local function cardsByIds(ids) local out = {} for i, id in ipairs(ids) do out[i] = Cards.byId[id] end return out end
local function title(parent, str, sub, tag, tagColor)
  local head = make("Frame", {Parent = parent, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 34)})
  make("TextLabel", {Parent = head, BackgroundTransparency = 1, Size = UDim2.new(.75, 0, 1, 0), Text = str, TextSize = 26, Font = Enum.Font.GothamBlack, TextColor3 = C.text, TextXAlignment = Enum.TextXAlignment.Left})
  if tag then
    local b = make("TextLabel", {Parent = head, AnchorPoint = Vector2.new(1, .5), Position = UDim2.new(1, 0, .5, 0), Size = UDim2.fromOffset(104, 26), BackgroundTransparency = 1, Text = tag,
      TextSize = 11, Font = Enum.Font.GothamBold, TextColor3 = tagColor}, {corner(5), stroke(tagColor)})
  end
  if sub then text(parent, sub, 14, C.muted) end
end
-- Striped pitch background, used behind the role slots and the replay.
local function stripes(parent, count)
  for i = 0, count - 1 do
    make("Frame", {Parent = parent, Position = UDim2.fromScale(i / count, 0), Size = UDim2.fromScale(1 / count, 1), BorderSizePixel = 0,
      BackgroundColor3 = i % 2 == 0 and Color3.fromRGB(35, 74, 46) or Color3.fromRGB(40, 82, 52)})
  end
end

local function selectScreen()
  local p = panel(column)
  local attacking = state.kind == "attack"
  if state.submitted then
    title(p, "Locked in.", "Waiting for " .. rivalName() .. " to choose. Lineups stay hidden until both managers lock in.", attacking and "ATTACKING" or "DEFENDING", attacking and C.lime or C.blue)
    return
  end
  title(p, attacking and "Build your attack." or "Set your defence.",
    attacking and "Choose your three roles, then add players below. Tap a chosen player to take them out." or "Pick two defenders and a keeper. You choose who to mark after both lineups are shown.",
    attacking and "ATTACKING" or "DEFENDING", attacking and C.lime or C.blue)
  if #state.required > 0 then
    local names = {}
    for _, id in ipairs(state.required) do table.insert(names, Cards.byId[id].name) end
    text(p, "Play now so every card finishes its uses: " .. table.concat(names, ", "), 13, C.gold, true)
  end
  local roles = attacking and ATTACK_ROLES or DEFENSE_ROLES
  -- Role slots on a strip of pitch.
  local strip = make("Frame", {Parent = p, LayoutOrder = nextOrder(), Size = UDim2.new(1, 0, 0, 160), BackgroundColor3 = C.panel, ClipsDescendants = true}, {corner(12), stroke(C.line)})
  stripes(strip, 8)
  local slotRow = make("Frame", {Parent = strip, BackgroundTransparency = 1, Position = UDim2.fromOffset(12, 12), Size = UDim2.new(1, -24, 1, -24)}, {list(10, true, true)})
  for i = 1, 3 do
    local id = draft.slots[i]
    local slot = make("TextButton", {Parent = slotRow, LayoutOrder = i, Size = UDim2.new(1 / 3, -7, 1, 0), BackgroundColor3 = Color3.fromRGB(16, 32, 22), BackgroundTransparency = .1, Text = "", AutoButtonColor = false},
      {corner(10), stroke(id and C.lime or C.line, id and 2 or 1)})
    make("TextLabel", {Parent = slot, BackgroundTransparency = 1, Position = UDim2.fromOffset(12, 10), Size = UDim2.new(1, -24, 0, 12), Text = i .. " / " .. string.upper(roles[i]), TextSize = 10,
      Font = Enum.Font.GothamBold, TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left})
    if id then
      local c = Cards.byId[id]
      local score = (attacking and Engine.roleScore(c, i)) or (i == 3 and Engine.gScore(c) or Engine.dScore(c))
      make("TextLabel", {Parent = slot, BackgroundTransparency = 1, Position = UDim2.fromOffset(12, 30), Size = UDim2.new(1, -24, 0, 20), Text = c.name, TextSize = 16, Font = Enum.Font.GothamBlack,
        TextColor3 = C.text, TextXAlignment = Enum.TextXAlignment.Left, TextTruncate = Enum.TextTruncate.AtEnd})
      make("TextLabel", {Parent = slot, BackgroundTransparency = 1, Position = UDim2.fromOffset(12, 54), Size = UDim2.new(1, -24, 0, 14), Text = string.format("%.1f role score", score), TextSize = 12,
        Font = Enum.Font.GothamBold, TextColor3 = C.lime, TextXAlignment = Enum.TextXAlignment.Left})
      if c.ability and not Engine.contains(state.spent, id) then
        local full = {}
        for k = 1, 3 do full[k] = draft.slots[k] and Cards.byId[draft.slots[k]] or nil end
        local outlook = Engine.abilityOutlook(c, i, state.kind, (full[1] and full[2] and full[3]) and full or {})
        local armed = draft.armed[id]
        local chip = make("TextButton", {Parent = slot, Position = UDim2.new(0, 10, 1, -36), Size = UDim2.new(1, -20, 0, 26), BackgroundColor3 = armed and Color3.fromRGB(23, 60, 90) or Color3.fromRGB(42, 36, 18),
          Text = (armed and "✦ ARMED · " or "✦ ") .. Engine.ABILITIES[c.ability].name, TextSize = 10, Font = Enum.Font.GothamBold, TextColor3 = armed and C.blue or C.gold, TextTruncate = Enum.TextTruncate.AtEnd},
          {corner(13), stroke(armed and C.blue or Color3.fromRGB(120, 96, 40))})
        chip.Activated:Connect(function() if not busy then draft.armed[id] = not draft.armed[id] or nil; render() end end)
        make("TextLabel", {Parent = slot, BackgroundTransparency = 1, Position = UDim2.fromOffset(12, 76), Size = UDim2.new(1, -24, 0, 12),
          Text = outlook == "ready" and "WILL TRIGGER" or outlook == "never" and "CAN'T TRIGGER HERE" or "DEPENDS ON OPPONENT", TextSize = 9, Font = Enum.Font.GothamBold,
          TextColor3 = outlook == "ready" and C.lime or outlook == "never" and C.red or C.muted, TextXAlignment = Enum.TextXAlignment.Left})
      end
      slot.Activated:Connect(function() if not busy then draft.slots[i] = nil; draft.armed[id] = nil; render() end end)
    else
      make("TextLabel", {Parent = slot, BackgroundTransparency = 1, Position = UDim2.fromOffset(12, 34), Size = UDim2.new(1, -24, 0, 18), Text = "Tap a card below", TextSize = 14, Font = Enum.Font.Gotham,
        TextColor3 = C.muted, TextXAlignment = Enum.TextXAlignment.Left})
    end
  end
  local full = draft.slots[1] and draft.slots[2] and draft.slots[3]
  if full then
    local chosen = cardsByIds({draft.slots[1], draft.slots[2], draft.slots[3]})
    local v = (attacking and Engine.attack or Engine.defense)(chosen, Cards.chemistry)
    statLine(p, "Lineup strength before matchups and abilities", string.format("%.1f", v.value), C.text)
    statLine(p, "Weighted stats + chemistry + shape" .. (attacking and "" or " + baseline"), string.format("%.1f + %d %+.1f", v.base, v.chemistry, v.shape + (v.baseline or 0)), C.text)
  end
  local armed = {}
  for id in pairs(draft.armed) do table.insert(armed, id) end
  button(p, full and "Lock in lineup" or "Pick three cards", function()
    if full then send("select", {ids = {draft.slots[1], draft.slots[2], draft.slots[3]}, activated = armed}) end
  end, full)
  local pool = panel(column)
  eyebrow(pool, attacking and "Your attacking pool" or "Your defensive pool", C.text)
  local hand = make("Frame", {Parent = pool, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 0), AutomaticSize = Enum.AutomaticSize.Y},
    {make("UIGridLayout", {CellSize = UDim2.fromOffset(156, 236), CellPadding = UDim2.fromOffset(10, 10), SortOrder = Enum.SortOrder.LayoutOrder})})
  local n, dealt = 0, {}
  for _, id in ipairs(state.cards) do
    local c = Cards.byId[id]
    local fits = attacking and (c.category == "F" or c.category == "M") or (not attacking and (c.category == "D" or c.category == "G"))
    if fits then
      n = n + 1
      local left = usesLeft(id)
      local inSlot = draft.slots[1] == id or draft.slots[2] == id or draft.slots[3] == id
      local f = card(hand, id, {order = n, picked = inSlot, disabled = left <= 0, required = Engine.contains(state.required, id), uses = {left, state.cap}, armed = draft.armed[id],
        abilityStatus = Engine.contains(state.spent, id) and "USED" or (draft.armed[id] and "✦ ARMED" or "✦ READY"), onClick = function()
          for i = 1, 3 do if draft.slots[i] == id then draft.slots[i] = nil; draft.armed[id] = nil; render() return end end
          local target
          for i = 1, 3 do
            local ok = attacking or (i == 3 and c.category == "G") or (i < 3 and c.category == "D")
            if ok and not draft.slots[i] then target = i break end
          end
          if not target then showToast("That role is full. Tap a chosen player to take them out.") return end
          draft.slots[target] = id; render()
        end})
      table.insert(dealt, f)
    end
  end
  -- Deal the hand in once per possession.
  local dealKey = (state.match or "") .. ":" .. state.turn .. ":" .. state.kind
  if ui.dealtFor ~= dealKey then ui.dealtFor = dealKey; dealIn(dealt) end
end

local function markingScreen()
  local p = panel(column)
  local rv = state.revealed
  if state.kind == "attack" then
    title(p, "Lineups revealed.", rivalName() .. " is choosing who to mark.", "ATTACKING", C.lime)
    local row1 = row(p)
    for i, id in ipairs(rv.attack) do miniCard(row1, id, ATTACK_ROLES[i]) end
    return
  end
  title(p, "Who marks who?", "Each defender marks one attacker. The attacker you leave free gets an open run.", "DEFENDING", C.blue)
  eyebrow(p, "They attack with", C.red)
  local att = row(p)
  local shown = {}
  for i, id in ipairs(rv.attack) do table.insert(shown, miniCard(att, id, ATTACK_ROLES[i], {labelColor = C.red, color = C.red})) end
  dealIn(shown)
  for d = 1, 2 do
    local r = row(p)
    miniCard(r, rv.defense[d], DEFENSE_ROLES[d], {labelColor = C.blue, color = C.blue, height = 120, width = 96})
    local opts = make("Frame", {Parent = r, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, -110, 0, 0), AutomaticSize = Enum.AutomaticSize.Y}, {list(6)})
    text(opts, Cards.byId[rv.defense[d]].name .. " marks…", 14, C.text, true)
    for a = 1, 3 do
      local picked = draft.marks[d] == a
      local b = button(opts, (picked and "✓  " or "") .. ATTACK_ROLES[a] .. " · " .. Cards.byId[rv.attack[a]].name, function()
        draft.marks[d] = a
        if draft.marks[3 - d] == a then for k = 1, 3 do if k ~= a then draft.marks[3 - d] = k break end end end
        render()
      end, picked, nil)
      b.Size = UDim2.new(1, 0, 0, 34); b.TextSize = 13
    end
  end
  local free
  for a = 1, 3 do if draft.marks[1] ~= a and draft.marks[2] ~= a then free = a end end
  if free then text(p, "Left free: " .. Cards.byId[rv.attack[free]].name .. " (" .. ATTACK_ROLES[free] .. ")", 14, C.gold, true) end
  if #rv.activated > 0 then
    local names = {}
    for _, id in ipairs(rv.activated) do table.insert(names, Cards.byId[id].name .. " · " .. Engine.ABILITIES[Cards.byId[id].ability].name) end
    text(p, "Abilities armed: " .. table.concat(names, ", "), 13, C.muted)
  end
  button(p, "Confirm marking", function() send("mark", {marks = {draft.marks[1], draft.marks[2]}}) end, true)
end

-- How long the replay runs before the result is announced, in seconds.
local LANDS = 3.7
local function fadeIn(obj, delay, prop)
  prop = prop or "TextTransparency"
  obj[prop] = 1
  TweenService:Create(obj, TweenInfo.new(.35, Enum.EasingStyle.Quad, Enum.EasingDirection.Out, 0, false, delay), {[prop] = 0}):Play()
end
local function reveal(label, delay) fadeIn(label, delay or LANDS) end

-- Full-screen GOAL! or BLOCKED! burst, shown once when the replay's ball lands.
local celebratedFor = nil
local function celebrate(key, word, sub, good, delay)
  if celebratedFor == key then return end
  celebratedFor = key
  task.delay(delay or LANDS, function()
    if not root.Visible then return end
    local holder = make("Frame", {Parent = gui, Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, ZIndex = 20})
    local color = good and C.lime or C.red
    for i = 1, 16 do
      local a = i / 16 * math.pi * 2
      local spark = make("Frame", {Parent = holder, AnchorPoint = Vector2.new(.5, .5), Position = UDim2.fromScale(.5, .45), Size = UDim2.fromOffset(10, 10), Rotation = 45,
        BackgroundColor3 = i % 2 == 0 and color or C.gold, BorderSizePixel = 0, ZIndex = 20})
      TweenService:Create(spark, TweenInfo.new(.9, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {Position = UDim2.new(.5, math.cos(a) * 260, .45, math.sin(a) * 160), BackgroundTransparency = 1, Rotation = 225}):Play()
    end
    local big = make("TextLabel", {Parent = holder, AnchorPoint = Vector2.new(.5, .5), Position = UDim2.fromScale(.5, .45), Size = UDim2.fromOffset(700, 130), BackgroundTransparency = 1, Text = word,
      TextSize = 110, Font = Enum.Font.GothamBlack, TextColor3 = color, TextStrokeTransparency = .2, TextStrokeColor3 = Color3.fromRGB(10, 20, 12), ZIndex = 21})
    local small = make("TextLabel", {Parent = holder, AnchorPoint = Vector2.new(.5, 0), Position = UDim2.new(.5, 0, .45, 64), Size = UDim2.fromOffset(500, 30), BackgroundTransparency = 1, Text = sub,
      TextSize = 20, Font = Enum.Font.GothamBold, TextColor3 = C.text, TextStrokeTransparency = .4, ZIndex = 21})
    local scale = make("UIScale", {Parent = big, Scale = .3})
    big.Rotation = -8
    TweenService:Create(scale, TweenInfo.new(.45, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {Scale = 1}):Play()
    TweenService:Create(big, TweenInfo.new(.45, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {Rotation = 0}):Play()
    task.delay(1.4, function()
      TweenService:Create(big, TweenInfo.new(.4), {TextTransparency = 1, TextStrokeTransparency = 1}):Play()
      TweenService:Create(small, TweenInfo.new(.4), {TextTransparency = 1, TextStrokeTransparency = 1}):Play()
      task.delay(.45, function() holder:Destroy() end)
    end)
  end)
end

-- The match highlight, drawn like the website's: the Creator plays it to the Runner, the Runner
-- to the Finisher, and the shot goes in or is stopped by the defender who won their duel or the keeper.
local function replayModel(h)
  local blocked = not h.goal and false
  if not h.goal then for _, d in ipairs(h.duels) do if d.value < 0 then blocked = true end end end
  local blocker = 3
  if blocked then
    blocker = 1
    for i, d in ipairs(h.duels) do if d.value < h.duels[blocker].value then blocker = i end end
  end
  return {blocked = blocked, blocker = blocker, label = h.goal and "GOAL" or blocked and "BLOCKED" or "SAVED"}
end
local function replay(parent, h, animate)
  local m = replayModel(h)
  local box = make("Frame", {Parent = parent, LayoutOrder = nextOrder(), Size = UDim2.new(1, 0, 0, 300), BackgroundColor3 = C.panel}, {corner(14), stroke(C.line)})
  local head = make("Frame", {Parent = box, BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 40)})
  make("TextLabel", {Parent = head, BackgroundTransparency = 1, Position = UDim2.fromOffset(16, 0), Size = UDim2.new(.6, 0, 1, 0), Text = "MATCH HIGHLIGHT", TextSize = 12, Font = Enum.Font.GothamBold,
    TextColor3 = C.lime, TextXAlignment = Enum.TextXAlignment.Left})
  local again = make("TextButton", {Parent = head, AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -14, 0, 0), Size = UDim2.fromOffset(90, 40), BackgroundTransparency = 1, Text = "Replay ↻",
    TextSize = 14, Font = Enum.Font.GothamBold, TextColor3 = C.text, TextXAlignment = Enum.TextXAlignment.Right})
  local pitch = make("Frame", {Parent = box, Position = UDim2.fromOffset(0, 40), Size = UDim2.new(1, 0, 1, -40), BackgroundColor3 = Color3.fromRGB(35, 74, 46), ClipsDescendants = true, BorderSizePixel = 0})
  stripes(pitch, 8)
  local lines = Color3.fromRGB(190, 220, 190)
  make("Frame", {Parent = pitch, Position = UDim2.fromOffset(10, 10), Size = UDim2.new(1, -20, 1, -20), BackgroundTransparency = 1}, {stroke(lines, 1)})
  make("Frame", {Parent = pitch, AnchorPoint = Vector2.new(.5, .5), Position = UDim2.fromScale(0, .5), Size = UDim2.fromOffset(150, 150), BackgroundTransparency = 1}, {corner(75), stroke(lines, 1)})
  make("Frame", {Parent = pitch, AnchorPoint = Vector2.new(1, .5), Position = UDim2.new(1, -10, .5, 0), Size = UDim2.new(.2, 0, .6, 0), BackgroundTransparency = 1}, {stroke(lines, 1)})
  local net = make("Frame", {Parent = pitch, AnchorPoint = Vector2.new(1, .5), Position = UDim2.new(1, -2, .5, 0), Size = UDim2.new(0, 18, .32, 0), BackgroundColor3 = Color3.fromRGB(230, 240, 230),
    BackgroundTransparency = .7}, {stroke(C.text, 2)})
  local SPOTS = {
    attack = {UDim2.fromScale(.5, .5), UDim2.fromScale(.32, .72), UDim2.fromScale(.21, .32)},
    defense = {UDim2.fromScale(.69, .34), UDim2.fromScale(.69, .66), UDim2.fromScale(.86, .5)},
  }
  local events = {}
  for _, e in ipairs(h.abilities or {}) do if e.triggered then events[e.id] = e end end
  local tokens = {}
  local function token(id, pos, role, color)
    local c = Cards.byId[id]
    local f = make("Frame", {Parent = pitch, AnchorPoint = Vector2.new(.5, .5), Position = pos, Size = UDim2.fromOffset(64, 76), BackgroundColor3 = Color3.fromRGB(21, 39, 31), ZIndex = 2}, {corner(10), stroke(color, 1.5)})
    portrait(f, c, UDim2.new(1, -10, 0, 40), UDim2.fromOffset(5, 5), 16).ZIndex = 2
    make("TextLabel", {Parent = f, BackgroundTransparency = 1, Position = UDim2.new(0, 3, 0, 47), Size = UDim2.new(1, -6, 0, 12), Text = c.name, TextSize = 9, Font = Enum.Font.GothamBold,
      TextColor3 = C.text, TextTruncate = Enum.TextTruncate.AtEnd, ZIndex = 2})
    make("TextLabel", {Parent = f, BackgroundTransparency = 1, Position = UDim2.new(0, 3, 0, 60), Size = UDim2.new(1, -6, 0, 10), Text = string.upper(role), TextSize = 7, Font = Enum.Font.GothamBlack,
      TextColor3 = color, ZIndex = 2})
    local e = events[id]
    if e then
      make("TextLabel", {Parent = f, AnchorPoint = Vector2.new(.5, 1), Position = UDim2.new(.5, 0, 0, -3), Size = UDim2.fromOffset(84, 16), BackgroundColor3 = C.lime, Text = "+" .. e.value .. " " .. string.upper(e.target),
        TextSize = 9, Font = Enum.Font.GothamBlack, TextColor3 = C.dark, ZIndex = 3}, {corner(8)})
    end
    return f
  end
  for i, id in ipairs(h.attackIds) do tokens["a" .. i] = token(id, SPOTS.attack[i], ATTACK_ROLES[i], C.lime) end
  for i, id in ipairs(h.defenseIds) do tokens["d" .. i] = token(id, SPOTS.defense[i], i == 3 and "GK" or "DEFENDER", C.blue) end
  local finish = h.goal and UDim2.fromScale(.96, .46) or (m.blocked and SPOTS.defense[m.blocker] or SPOTS.defense[3])
  local ball = make("TextLabel", {Parent = pitch, AnchorPoint = Vector2.new(.5, .5), Position = SPOTS.attack[2], Size = UDim2.fromOffset(24, 24), BackgroundTransparency = 1, Text = "⚽", TextSize = 22, ZIndex = 4})
  local verdict = make("TextLabel", {Parent = pitch, AnchorPoint = Vector2.new(.5, 1), Position = UDim2.new(.5, 0, 1, -14), Size = UDim2.fromOffset(190, 44), BackgroundColor3 = Color3.fromRGB(11, 28, 19),
    Text = m.label, TextSize = 22, Font = Enum.Font.GothamBlack, TextColor3 = C.lime, ZIndex = 5}, {corner(22), stroke(C.lime, 1.5)})
  local function play()
    ball.Position = SPOTS.attack[2]
    local legs = {{SPOTS.attack[3], .55, .5}, {SPOTS.attack[1], .55, .45}, {finish, .7, .6}}
    local t = 0
    for _, leg in ipairs(legs) do
      t = t + leg[3]
      TweenService:Create(ball, TweenInfo.new(leg[2], Enum.EasingStyle.Quad, Enum.EasingDirection.InOut, 0, false, t), {Position = leg[1]}):Play()
      t = t + leg[2]
    end
    -- The finisher leans into the shot; the stopper tilts as they block it.
    local shooter = tokens.a1
    TweenService:Create(shooter, TweenInfo.new(.25, Enum.EasingStyle.Quad, Enum.EasingDirection.Out, 1, true, t - .9), {Rotation = -8}):Play()
    if not h.goal then
      local stopper = tokens["d" .. (m.blocked and m.blocker or 3)]
      TweenService:Create(stopper, TweenInfo.new(.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out, 0, false, t - .2), {Rotation = -7}):Play()
    end
    verdict.BackgroundTransparency = 1; verdict.TextTransparency = 1
    TweenService:Create(verdict, TweenInfo.new(.35, Enum.EasingStyle.Back, Enum.EasingDirection.Out, 0, false, t), {BackgroundTransparency = 0, TextTransparency = 0}):Play()
  end
  if animate then play() else ball.Position = finish end
  again.Activated:Connect(function() for _, f in pairs(tokens) do f.Rotation = 0 end play() end)
  return m
end

local function resultScreen()
  local h = state.last
  local mine = h.attacker == state.you
  local key = (state.match or "") .. ":p" .. h.number
  local fresh = ui.replayed ~= key
  ui.replayed = key
  local p = panel(column)
  eyebrow(p, "Possession " .. h.number .. " / " .. state.turnLimit .. " · resolved")
  local head = text(p, h.goal and "Back of the net." or "Defence holds.", 30, h.goal and C.lime or C.gold, true)
  local sub = text(p, state.names[h.attacker] .. (h.goal and " scores. A positive margin wins the attack." or " is denied. A zero or negative margin favours the defence."), 14, C.muted)
  if fresh then reveal(head); reveal(sub) end
  local m = replay(p, h, fresh)
  if fresh then
    local good = h.goal == mine
    celebrate(key, h.goal and "GOAL!" or (m.label .. "!"), h.goal and (mine and "You score" or state.names[h.attacker] .. " scores") or (mine and "Kept out" or "Great defending"), good)
  end
  eyebrow(p, "Attackers", C.text)
  local att = row(p)
  for i, id in ipairs(h.attackIds) do miniCard(att, id, ATTACK_ROLES[i]) end
  eyebrow(p, "Defence", C.text)
  local def = row(p)
  for i, id in ipairs(h.defenseIds) do miniCard(def, id, DEFENSE_ROLES[i], {labelColor = C.blue}) end
  local a = panel(column)
  eyebrow(a, "Match analysis")
  statLine(a, "Attack", string.format("%.1f", h.attack), C.lime)
  statLine(a, "Defence", string.format("%.1f", h.defense), C.blue)
  for _, d in ipairs(h.duels) do statLine(a, d.defender .. " on " .. d.attacker .. " (" .. d.role .. ")", string.format("%+.1f", d.value)) end
  statLine(a, "Keeper duel", string.format("%+.1f", h.keeperMatchup))
  for _, e in ipairs(h.abilities) do statLine(a, e.player .. " · " .. e.name, e.triggered and string.format("+%d %s", e.value, string.upper(e.target)) or "missed", e.triggered and C.lime or C.muted) end
  statLine(a, "Margin", string.format("%+.1f", h.margin), h.goal and C.lime or C.red)
  if state.ready[state.you] then text(p, "Waiting for " .. rivalName() .. "…", 15, C.muted) return end
  local b = button(p, state.turn >= state.turnLimit and "To full time →" or "Next possession →", function() send("next", {}) end, true)
  if fresh then fadeIn(b, LANDS, "TextTransparency") end
end

local function penaltyScreen()
  local s = state.shootout
  local p = panel(column)
  if state.phase == "penalty-result" then
    local last = s.history[#s.history]
    local mine = last.player == state.you
    local key = (state.match or "") .. ":k" .. #s.history
    local fresh = ui.replayed ~= key
    ui.replayed = key
    eyebrow(p, "Penalty " .. #s.history .. " · resolved")
    local head = text(p, last.goal and "Goal." or "Saved.", 30, last.goal and C.lime or C.gold, true)
    -- Goal mouth: three corners, the shot and the dive.
    local mouth = make("Frame", {Parent = p, LayoutOrder = nextOrder(), Size = UDim2.new(1, 0, 0, 150), BackgroundColor3 = Color3.fromRGB(35, 74, 46), ClipsDescendants = true}, {corner(12)})
    local frameG = make("Frame", {Parent = mouth, AnchorPoint = Vector2.new(.5, 1), Position = UDim2.new(.5, 0, 1, 0), Size = UDim2.new(.8, 0, .8, 0), BackgroundColor3 = Color3.fromRGB(230, 240, 230), BackgroundTransparency = .85}, {stroke(C.text, 4)})
    local x = {left = .2, center = .5, right = .8}
    local keeper = make("TextLabel", {Parent = frameG, AnchorPoint = Vector2.new(.5, 1), Position = UDim2.fromScale(.5, 1), Size = UDim2.fromOffset(54, 60), BackgroundColor3 = C.blue, Text = initials(last.keeper),
      TextSize = 14, Font = Enum.Font.GothamBlack, TextColor3 = C.dark}, {corner(10)})
    local ball = make("TextLabel", {Parent = mouth, AnchorPoint = Vector2.new(.5, .5), Position = UDim2.fromScale(.5, 1.1), Size = UDim2.fromOffset(26, 26), BackgroundTransparency = 1, Text = "⚽", TextSize = 22, ZIndex = 3})
    local target = UDim2.new(.1 + .8 * x[last.aim], 0, .45, 0)
    local dive = UDim2.fromScale(x[last.dive], 1)
    if fresh then
      TweenService:Create(keeper, TweenInfo.new(.45, Enum.EasingStyle.Quad, Enum.EasingDirection.Out, 0, false, .5), {Position = dive, Rotation = last.dive == "left" and -40 or last.dive == "right" and 40 or 0}):Play()
      TweenService:Create(ball, TweenInfo.new(.55, Enum.EasingStyle.Quad, Enum.EasingDirection.Out, 0, false, .45), {Position = target}):Play()
      reveal(head, 1.1)
      celebrate(key, last.goal and "GOAL!" or "SAVED!", last.taker .. " aimed " .. last.aim .. ", " .. last.keeper .. " dived " .. last.dive, last.goal == mine, 1.1)
    else
      keeper.Position = dive; ball.Position = target
    end
    text(p, last.taker .. " aimed " .. last.aim .. ", " .. last.keeper .. " dived " .. last.dive .. ".", 14, C.muted)
    if state.ready[state.you] then text(p, "Waiting for " .. rivalName() .. "…", 15, C.muted) return end
    button(p, "Next kick →", function() send("next", {}) end, true)
    return
  end
  local shooting = s.shooter == state.you
  if s.submitted then title(p, "Locked in.", "Waiting for " .. rivalName() .. ".", "PENALTIES", C.lime) return end
  title(p, shooting and "Pick your taker." or "Pick your keeper.", shooting and "Choose who shoots, then a corner. If the keeper guesses it, only a much better shooter still scores."
    or "Choose your keeper, then a direction to dive. Guess the corner to save it.", "PENALTIES", C.lime)
  local r = row(p)
  for _, id in ipairs(state.cards) do
    local c = Cards.byId[id]
    local ok = shooting and (c.category == "F" or c.category == "M") and not Engine.contains(s.used, id) or (not shooting and c.category == "G")
    if ok then
      local picked = shooting and draft.taker == id or (not shooting and draft.keeper == id)
      miniCard(r, id, shooting and ("FIN " .. c.stats.finishing) or ("REF " .. c.stats.reflexes), {picked = picked, onClick = function() if shooting then draft.taker = id else draft.keeper = id end render() end})
    end
  end
  eyebrow(p, shooting and "Corner" or "Dive", C.text)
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
  eyebrow(p, "Full time")
  local v = text(p, verdict, 46, won and C.lime or C.blue, true)
  local scale = make("UIScale", {Parent = v, Scale = .6})
  TweenService:Create(scale, TweenInfo.new(.5, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {Scale = 1}):Play()
  if state.shootout and #state.shootout.history > 0 then text(p, "Penalties: " .. state.shootout.scores[state.you] .. " – " .. state.shootout.scores[3 - state.you], 16) end
  if #state.history > 0 then
    local tl = make("Frame", {Parent = p, LayoutOrder = nextOrder(), BackgroundTransparency = 1, Size = UDim2.new(1, 0, 0, 26)}, {list(6, true, false)})
    for i, h in ipairs(state.history) do
      local mine = h.attacker == state.you
      make("TextLabel", {Parent = tl, LayoutOrder = i, Size = UDim2.fromOffset(26, 26), BackgroundColor3 = h.goal and (mine and C.lime or C.red) or C.panel, Text = h.goal and "●" or "·", TextSize = 14,
        Font = Enum.Font.GothamBlack, TextColor3 = h.goal and C.dark or C.muted}, {corner(6), stroke(mine and C.lime or C.red, 1)})
    end
  end
  if state.reward then
    local rp = state.ranked and string.format("   %+d RP", state.reward.rp) or ""
    text(p, "+" .. state.reward.coins .. " coins" .. rp, 20, C.gold, true)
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
