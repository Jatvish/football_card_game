-- Minimal Roblox mock: enough of Instance, UDim2, Enum and services to run the scripts headlessly.
local Signal = {}
Signal.__index = Signal
function Signal.new() return setmetatable({handlers = {}}, Signal) end
function Signal:Connect(fn) table.insert(self.handlers, {fn = fn, player = CURRENT_PLAYER}) return {Disconnect = function() end} end
function Signal:Fire(...) for _, h in ipairs(self.handlers) do h.fn(...) end end
-- RemoteEvent:FireClient runs only the handlers that player's client connected.
function Signal:FireFor(player, ...)
  local before = CURRENT_PLAYER
  for _, h in ipairs(self.handlers) do if h.player == player then CURRENT_PLAYER = player; h.fn(...) end end
  CURRENT_PLAYER = before
end

local Inst = {}
local function newInstance(class)
  local o = {ClassName = class, _props = {Name = class, Value = (class == "IntValue") and 0 or nil}, _children = {}, _signals = {}}
  return setmetatable(o, Inst)
end
local methods = {}
function methods:GetChildren() local out = {} for _, c in ipairs(self._children) do table.insert(out, c) end return out end
function methods:FindFirstChild(name) for _, c in ipairs(self._children) do if c._props.Name == name then return c end end return nil end
function methods:WaitForChild(name) local c = self:FindFirstChild(name) if not c then error("WaitForChild would hang: " .. name) end return c end
function methods:IsA(class) return self.ClassName == class end
function methods:Destroy() local p = rawget(self, "_parent") if p then for i, c in ipairs(p._children) do if c == self then table.remove(p._children, i) break end end end self._parent = nil self._destroyed = true end
function methods:ClearAllChildren() for _, c in ipairs(self:GetChildren()) do c:Destroy() end end
function methods:InvokeServer(...) return self._props.OnServerInvoke(CURRENT_PLAYER, ...) end
function methods:FireClient(player, ...) self.OnClientEvent:FireFor(player, ...) end
function methods:FindFirstChildOfClass(class) for _, c in ipairs(self._children) do if c.ClassName == class then return c end end return nil end
function methods:GetPropertyChangedSignal(k)
  if not rawget(self, "_changed") then rawset(self, "_changed", {}) end
  self._changed[k] = self._changed[k] or Signal.new()
  return self._changed[k]
end
function methods:SetAttribute(k, v) self._props["attr_" .. k] = v end
function methods:GetAttribute(k) return self._props["attr_" .. k] end
function methods:BindToClose() end
function methods:GetPlayerFromCharacter(character) for _, p in ipairs(MOCK_PLAYERS) do if p.Character == character then return p end end return nil end
function methods:GetNameFromUserIdAsync(id) return "User" .. id end
-- DataStores live in memory. SetAsync copies nothing, which is enough for these checks.
STORES = {}
local function openStore(name)
  if STORE_DOWN then error("DataStore offline") end
  STORES[name] = STORES[name] or {data = {}, GetAsync = function(s, k) return s.data[k] end, SetAsync = function(s, k, v) s.data[k] = v end,
    GetSortedAsync = function(s, _, n)
      local rows = {}
      for k, v in pairs(s.data) do table.insert(rows, {key = k, value = v}) end
      table.sort(rows, function(a, b) return a.value > b.value end)
      return {GetCurrentPage = function() return rows end}
    end}
  return STORES[name]
end
function methods:GetDataStore(name) return openStore(name) end
function methods:GetOrderedDataStore(name) return openStore(name) end
function methods:GetPlayers() return MOCK_PLAYERS end
function methods:Play() local c = self._signals.Completed if c then c:Fire() end end
local SIGNALS = {Activated = true, MouseButton1Click = true, PlayerAdded = true, PlayerRemoving = true, Changed = true, OnClientEvent = true, Completed = true, CharacterAdded = true, PromptTriggered = true}
Inst.__index = function(o, k)
  if methods[k] then return methods[k] end
  if SIGNALS[k] then o._signals[k] = o._signals[k] or Signal.new() return o._signals[k] end
  if k == "Parent" then return rawget(o, "_parent") end
  if k == "LocalPlayer" and o.ClassName == "Players" then return CURRENT_PLAYER end
  local v = o._props[k]
  if v == nil then
    local c = methods.FindFirstChild(o, k)
    if c then return c end
  end
  return v
end
Inst.__newindex = function(o, k, v)
  if k == "Parent" then
    local old = rawget(o, "_parent")
    if old then for i, c in ipairs(old._children) do if c == o then table.remove(old._children, i) break end end end
    rawset(o, "_parent", v)
    if v then table.insert(v._children, o) end
    return
  end
  if SIGNALS[k] then error("cannot assign signal " .. k) end
  o._props[k] = v
  if o._changed and o._changed[k] then o._changed[k]:Fire() end
end
Instance = {new = function(class, parent) local o = newInstance(class) if parent then o.Parent = parent end return o end}

local function struct(name) return function(...) return {kind = name, args = {...}} end end
UDim = {new = struct("UDim")}
UDim2 = {new = struct("UDim2"), fromOffset = struct("UDim2"), fromScale = struct("UDim2")}
Vector2 = {new = struct("Vector2")}
Vector3 = {new = struct("Vector3")}
NumberSequence = {new = struct("NumberSequence")}
local cf = {}
cf.__mul = function(a, b) return setmetatable({kind = "CFrame"}, cf) end
CFrame = {new = function() return setmetatable({kind = "CFrame"}, cf) end, Angles = function() return setmetatable({kind = "CFrame"}, cf) end}
local function color(...) return {kind = "Color3", args = {...}, Lerp = function(self, other, t) return self end} end
Color3 = {fromRGB = color, new = color}
ColorSequence = {new = struct("ColorSequence")}
TweenInfo = {new = struct("TweenInfo")}
Enum = setmetatable({}, {__index = function(_, a) return setmetatable({}, {__index = function(_, b) return a .. "." .. b end}) end})
Random = {new = function() return {NextInteger = function(_, a, b) return math.random(a, b) end} end}
warn = function(...) print('WARN', ...) end
task = {delay = function(t, fn) end, wait = function() end, spawn = function(fn, ...) fn(...) end}
math.huge = math.huge

local services = {}
local function service(name) services[name] = services[name] or newInstance(name) return services[name] end
service("TweenService")._props.Create = function() local t = newInstance("Tween") return t end
game = {GetService = function(_, name) return service(name) end, BindToClose = function() end}
MOCK_PLAYERS = {}
local players = service("Players")
for i, name in ipairs({"Jat", "Friend"}) do
  local p = newInstance("Player")
  p.Name = name; p.DisplayName = name; p.UserId = i
  local pg = newInstance("PlayerGui"); pg.Name = "PlayerGui"; pg.Parent = p
  local character = newInstance("Model"); character.Name = name
  for _, part in ipairs({"Head", "HumanoidRootPart"}) do local b = newInstance("Part"); b.Name = part; b.Parent = character end
  local humanoid = newInstance("Humanoid"); humanoid.Name = "Humanoid"; humanoid.Parent = character
  p.Character = character
  p.Parent = players
  MOCK_PLAYERS[i] = p
end
MOCK_PLAYER = MOCK_PLAYERS[1]
CURRENT_PLAYER = MOCK_PLAYER
MOCK = {service = service, newInstance = newInstance}
