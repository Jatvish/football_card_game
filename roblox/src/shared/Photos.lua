-- Roblox decal ids for the player photos, written by scripts/upload-roblox-photos.py after it uploads
-- public/players/*.webp to your Roblox account. Cards without an id show initials.
local Photos = {}
Photos.ids = {
}
-- The image to show for a card, or nil.
function Photos.image(id)
  local asset = Photos.ids[id]
  if not asset then return nil end
  return "rbxthumb://type=Asset&id=" .. tostring(asset) .. "&w=420&h=420"
end
return Photos
