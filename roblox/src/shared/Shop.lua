-- Shop items, ranks and match rewards. Everything here is cosmetic: nothing changes a match.
local Shop = {}

Shop.items = {
  {id = "t_boss", kind = "title", name = "The Boss", price = 100, color = {198, 244, 93}},
  {id = "t_tactician", kind = "title", name = "Tactician", price = 250, color = {124, 196, 255}},
  {id = "t_spotkick", kind = "title", name = "Spot-Kick King", price = 400, color = {255, 138, 101}},
  {id = "t_whistle", kind = "title", name = "Final Whistler", price = 800, color = {246, 212, 107}},
  {id = "r_lime", kind = "trail", name = "Lime trail", price = 300, color = {198, 244, 93}},
  {id = "r_sky", kind = "trail", name = "Sky trail", price = 300, color = {124, 196, 255}},
  {id = "r_gold", kind = "trail", name = "Gold trail", price = 700, color = {246, 212, 107}},
}
Shop.byId = {}
for _, item in ipairs(Shop.items) do Shop.byId[item.id] = item end

Shop.ranks = {
  {name = "Bronze", rp = 0}, {name = "Silver", rp = 100}, {name = "Gold", rp = 250},
  {name = "Elite", rp = 500}, {name = "Legend", rp = 900},
}
function Shop.rankFor(rp)
  local best = Shop.ranks[1]
  for _, rank in ipairs(Shop.ranks) do if rp >= rank.rp then best = rank end end
  return best.name
end

-- Coins and rank points for one player. A match abandoned in its first moments pays nothing, so
-- two friends can't farm quick forfeits.
function Shop.reward(won, quit, played, vsBot, ranked, rp)
  local coins, points = 0, 0
  if played and not quit then
    if vsBot then coins = won and 25 or 10 else coins = won and 50 or 20 end
  end
  if ranked then
    if won then points = played and 25 or 0 else points = -math.min(15, rp) end
  end
  return {coins = coins, rp = points}
end

return Shop
