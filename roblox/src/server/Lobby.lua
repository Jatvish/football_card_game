-- Builds the lobby in code: a football-pitch plaza with match kiosks, 1v1 tables, a shop and two boards.
-- Returns {tables = {{label, mode, seats = {a, b}, setStatus = fn}}, setBoard = fn(which, lines)}.
local Lobby = {}

local LIME, BLUE = Color3.fromRGB(198, 244, 93), Color3.fromRGB(124, 196, 255)
local GOLD, RED = Color3.fromRGB(246, 212, 107), Color3.fromRGB(255, 138, 101)
local DARK, PANEL = Color3.fromRGB(13, 21, 16), Color3.fromRGB(22, 34, 27)
local WHITE, WOOD = Color3.fromRGB(238, 244, 232), Color3.fromRGB(110, 78, 52)

function Lobby.build(parent)
  local model = Instance.new("Folder")
  model.Name = "Lobby"

  local function part(name, size, cframe, color, material, props)
    local p = Instance.new("Part")
    p.Name = name; p.Size = size; p.CFrame = cframe; p.Color = color
    p.Material = material or Enum.Material.SmoothPlastic
    p.Anchored = true; p.TopSurface = Enum.SurfaceType.Smooth; p.BottomSurface = Enum.SurfaceType.Smooth
    for k, v in pairs(props or {}) do p[k] = v end
    p.Parent = model
    return p
  end
  local function label(parentGui, str, size, position, color, props)
    local t = Instance.new("TextLabel")
    t.BackgroundTransparency = 1; t.Size = size; t.Position = position; t.Text = str
    t.TextColor3 = color; t.TextScaled = true; t.Font = Enum.Font.GothamBlack
    for k, v in pairs(props or {}) do t[k] = v end
    t.Parent = parentGui
    return t
  end
  -- Floating sign that always faces the player.
  local function sign(adornee, title, color, height, sub)
    local g = Instance.new("BillboardGui")
    g.Size = UDim2.fromScale(12, 4); g.StudsOffsetWorldSpace = Vector3.new(0, height, 0); g.MaxDistance = 140; g.Adornee = adornee
    label(g, title, UDim2.fromScale(1, .6), UDim2.fromScale(0, 0), color, {TextStrokeTransparency = .4})
    local s = label(g, sub or "", UDim2.fromScale(1, .32), UDim2.fromScale(0, .64), WHITE, {TextStrokeTransparency = .4, Font = Enum.Font.GothamBold})
    g.Parent = adornee
    return s
  end
  local function prompt(target, action, object, open)
    local p = Instance.new("ProximityPrompt")
    p.ActionText = action; p.ObjectText = object; p.HoldDuration = 0; p.MaxActivationDistance = 12; p.RequiresLineOfSight = false
    p:SetAttribute("Open", open)
    p.Parent = target
  end

  -- Pitch: striped grass, white lines and a low wall that is too high to jump.
  for i = 0, 8 do
    part("Grass", Vector3.new(180, 2, 20), CFrame.new(0, -1, -80 + i * 20), i % 2 == 0 and Color3.fromRGB(58, 125, 68) or Color3.fromRGB(66, 140, 77), Enum.Material.Grass)
  end
  part("HalfwayLine", Vector3.new(172, .1, .8), CFrame.new(0, .05, 0), WHITE)
  for i = 0, 35 do
    local a = i / 36 * math.pi * 2
    part("CircleLine", Vector3.new(2.9, .1, .8), CFrame.new(math.sin(a) * 16, .06, math.cos(a) * 16) * CFrame.Angles(0, a, 0), WHITE)
  end
  for _, s in ipairs({-1, 1}) do
    part("Wall", Vector3.new(182, 14, 2), CFrame.new(0, 7, s * 91), PANEL)
    part("Wall", Vector3.new(2, 14, 182), CFrame.new(s * 91, 7, 0), PANEL)
    part("WallTrim", Vector3.new(182, .6, 2.2), CFrame.new(0, 14.2, s * 91), LIME, Enum.Material.Neon)
    part("WallTrim", Vector3.new(2.2, .6, 182), CFrame.new(s * 91, 14.2, 0), LIME, Enum.Material.Neon)
    for _, z in ipairs({-1, 1}) do
      part("FloodlightPole", Vector3.new(2, 44, 2), CFrame.new(s * 86, 22, z * 86), Color3.fromRGB(90, 100, 94), Enum.Material.Metal)
      local lamp = part("Floodlight", Vector3.new(9, 5, 9), CFrame.new(s * 86, 45, z * 86), WHITE, Enum.Material.Neon)
      local light = Instance.new("PointLight")
      light.Range = 60; light.Brightness = 1.2; light.Parent = lamp
    end
  end

  -- Centrepiece.
  part("Plinth", Vector3.new(9, 3, 9), CFrame.new(0, 1.5, 0), PANEL)
  local ball = part("BigBall", Vector3.new(8, 8, 8), CFrame.new(0, 7, 0), WHITE, Enum.Material.SmoothPlastic, {Shape = Enum.PartType.Ball})
  sign(ball, "FINAL WHISTLE", LIME, 8, "Outthink the other manager")

  local spawnPad = Instance.new("SpawnLocation")
  spawnPad.Name = "Spawn"; spawnPad.Size = Vector3.new(16, 1, 10); spawnPad.CFrame = CFrame.new(0, .5, 62)
  spawnPad.Anchored = true; spawnPad.Neutral = true; spawnPad.Duration = 0; spawnPad.Color = PANEL
  spawnPad.Parent = model

  -- Match kiosks near the spawn.
  local function kiosk(x, z, title, sub, color, action, open)
    part("KioskPad", Vector3.new(14, .4, 14), CFrame.new(x, .2, z), PANEL)
    part("KioskGlow", Vector3.new(11, .2, 11), CFrame.new(x, .5, z), color, Enum.Material.Neon, {Transparency = .45, CanCollide = false})
    local post = part("Kiosk", Vector3.new(4, 5, 2), CFrame.new(x, 2.9, z), DARK)
    sign(post, title, color, 6, sub)
    prompt(post, action, title, open)
  end
  kiosk(-24, 32, "QUICK MATCH", "1v1, any player here", LIME, "Find a match", "quick")
  kiosk(24, 32, "RANKED", "1v1 for rank points", GOLD, "Find a ranked match", "ranked")
  kiosk(0, -34, "COACH AI", "Practise solo", BLUE, "Choose a match", "coach")

  -- 1v1 tables: sit opposite another player and the match starts.
  local tables = {}
  local function matchTable(x, z, title, mode, color)
    part("TableRug", Vector3.new(16, .2, 18), CFrame.new(x, .1, z), PANEL, Enum.Material.Fabric)
    part("TableLeg", Vector3.new(2, 2.6, 2), CFrame.new(x, 1.3, z), DARK)
    local top = part("TableTop", Vector3.new(8, .5, 5), CFrame.new(x, 2.85, z), WOOD, Enum.Material.Wood)
    part("TableMat", Vector3.new(6.5, .1, 3.8), CFrame.new(x, 3.15, z), color)
    local seats = {}
    for i, side in ipairs({1, -1}) do
      -- A seat faces its own -Z, so the far one is turned to face the table.
      local at = CFrame.new(x, 1.5, z + side * 4.5) * CFrame.Angles(0, side == 1 and 0 or math.pi, 0)
      local seat = Instance.new("Seat")
      seat.Name = "Seat" .. i; seat.Size = Vector3.new(3, 1, 3); seat.CFrame = at; seat.Color = color; seat.Anchored = true
      seat.Parent = model
      part("SeatBack", Vector3.new(3, 3, .5), at * CFrame.new(0, 2, 1.5), color)
      part("SeatBase", Vector3.new(1.4, 1, 1.4), at * CFrame.new(0, -1, 0), DARK)
      seats[i] = seat
    end
    local status = sign(top, title, color, 6, "Sit down to play")
    table.insert(tables, {label = title, mode = mode, seats = seats, setStatus = function(s) status.Text = s end})
  end
  for i, x in ipairs({-72, -48}) do
    matchTable(x, 34, "QUICK 1v1", "quick", LIME)
    matchTable(x, 0, "TACTICAL 1v1", "full", BLUE)
    matchTable(x, -34, "PENALTIES 1v1", "penalties", RED)
  end

  -- Shop stall.
  part("ShopFloor", Vector3.new(26, .4, 34), CFrame.new(66, .2, 0), PANEL)
  part("ShopBack", Vector3.new(1, 14, 34), CFrame.new(79, 7, 0), DARK)
  part("ShopRoof", Vector3.new(27, 1, 36), CFrame.new(66, 14.5, 0), GOLD)
  for _, z in ipairs({-16, 16}) do part("ShopPost", Vector3.new(1, 14, 1), CFrame.new(54, 7, z), GOLD) end
  local counter = part("ShopCounter", Vector3.new(3, 4, 20), CFrame.new(66, 2.4, 0), WOOD, Enum.Material.Wood)
  for i, color in ipairs({LIME, BLUE, RED, GOLD}) do
    part("ShopDisplay", Vector3.new(2, 2, 2), CFrame.new(66, 5.4, -10 + i * 4), color, Enum.Material.Neon)
  end
  sign(counter, "SHOP", GOLD, 15, "Titles and trails")
  prompt(counter, "Browse", "Shop", "shop")

  -- Two big boards on the far wall. Their Back face (+Z) looks at the spawn.
  local boards = {}
  local function board(key, x, title, color)
    local screen = part("Board_" .. key, Vector3.new(38, 26, 1), CFrame.new(x, 17, -84), DARK)
    for _, dx in ipairs({-15, 15}) do part("BoardPost", Vector3.new(1.5, 5, 1.5), CFrame.new(x + dx, 2, -84), PANEL) end
    local g = Instance.new("SurfaceGui")
    g.Face = Enum.NormalId.Back; g.CanvasSize = Vector2.new(760, 520); g.LightInfluence = 0
    label(g, title, UDim2.fromOffset(720, 56), UDim2.fromOffset(20, 14), color)
    local rows = {}
    for i = 1, 10 do
      local y = 80 + (i - 1) * 43
      local left = label(g, "", UDim2.fromOffset(470, 34), UDim2.fromOffset(24, y), WHITE, {Font = Enum.Font.GothamBold, TextXAlignment = Enum.TextXAlignment.Left})
      local right = label(g, "", UDim2.fromOffset(230, 34), UDim2.fromOffset(506, y), color, {Font = Enum.Font.GothamBold, TextXAlignment = Enum.TextXAlignment.Right})
      rows[i] = {left, right}
    end
    g.Parent = screen
    boards[key] = rows
  end
  board("top", -24, "TOP MANAGERS", GOLD)
  board("server", 24, "IN THIS SERVER", LIME)

  model.Parent = parent
  return {tables = tables, setBoard = function(key, lines)
    for i, row in ipairs(boards[key]) do
      local line = lines[i]
      row[1].Text = line and line[1] or ""; row[2].Text = line and line[2] or ""
    end
  end}
end

return Lobby
