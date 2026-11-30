-- Puts the kit in a Crashed Supply Crate by the crashed ship of a new freeplay game. Freeplay makes the crash site when
-- its first player is created (data/base/script/freeplay/freeplay.lua); the tick after, the mod places the crate next to
-- the ship and fills it. Freeplay never knows about the crate, so none of its debris goes in it. With the crash site turned
-- off, or no ship or room to be found, the first player gets the kit instead. Existing saves and other scenarios get
-- nothing.
--   https://lua-api.factorio.com/latest/classes/LuaBootstrap.html (on_init, on_load, on_event)
--   https://lua-api.factorio.com/latest/classes/LuaRemote.html
--   https://lua-api.factorio.com/latest/classes/LuaSurface.html (find_non_colliding_position, create_entity)
local CRATE = "edk-supply-crate"
local SHIP = "crash-site-spaceship"
local ROBOPORT = "edk-harness-roboport"
local NO_FUEL = settings.startup["edk-no-fuel"].value
local KIT = {
  {name = "edk-drone-harness", count = 1},
  {name = "edk-harness-roboport", count = 1},
  {name = "construction-robot", count = 50},
  {name = "coal", count = 10},
}

-- Where to look for room, from the ship's centre: below it (its collision box reaches 4.5 tiles down), within 10 tiles.
local CRATE_OFFSET = {x = 0, y = 7}
local SEARCH_RADIUS = 10

local FREEPLAY_FUNCTIONS = {"get_init_ran", "get_disable_crashsite"}

-- remote.call errors on an unknown interface or function (LuaRemote.call), so check every one first.
local function has_freeplay()
  local interface = remote.interfaces["freeplay"]
  if not interface then return false end
  for _, name in pairs(FREEPLAY_FUNCTIONS) do
    if not interface[name] then return false end
  end
  return true
end

-- The kit, or nil when another mod removed one of its items (data.lua then adds no harness or roboport).
local function kit()
  for _, stack in ipairs(KIT) do
    if not prototypes.item[stack.name] then
      log("Emergency Drone Kit: no item " .. stack.name .. ", so no kit is given")
      return nil
    end
  end
  return KIT
end

-- Into the entity (a player or the crate), in KIT's order so the harness and roboport get the room first. Whatever
-- doesn't fit is spilled beside it (LuaControl.insert returns how many went in; LuaSurface.spill_item_stack).
local function give(entity, items)
  for _, stack in ipairs(items) do
    local inserted = entity.insert{name = stack.name, count = stack.count}
    if inserted < stack.count then
      entity.surface.spill_item_stack{position = entity.position, stack = {name = stack.name, count = stack.count - inserted}}
    end
  end
end

-- The crate by the ship, or nil when there is no ship, no room, or the crate can't be made. Neutral like freeplay's
-- wrecks (create_entity's force defaults to enemy).
local function place_crate(surface)
  if not prototypes.entity[CRATE] then return nil end
  local ship = surface.find_entities_filtered{name = SHIP, limit = 1}[1]
  if not ship then return nil end
  local near = {x = ship.position.x + CRATE_OFFSET.x, y = ship.position.y + CRATE_OFFSET.y}
  local position = surface.find_non_colliding_position(CRATE, near, SEARCH_RADIUS, 0.5, true)
  if not position then return nil end
  return surface.create_entity{name = CRATE, position = position, force = "neutral"}
end

local on_tick

-- A handler registered only sometimes must be registered again when a save loads, or multiplayer desyncs (on_load).
local function watch_ticks(on)
  script.on_event(defines.events.on_tick, on and on_tick or nil)
end

-- The tick after the first player was created: freeplay has made the crash site by now, whichever script ran first.
on_tick = function()
  watch_ticks(false)
  local player = game.get_player(storage.place_crate_for)
  storage.place_crate_for = nil
  local items = kit()
  if not (items and player) then return end
  local crate = place_crate(player.surface)
  if crate then
    give(crate, items)
  else
    log("Emergency Drone Kit: no room for the crate by the crashed ship, so the kit goes to the first player")
    give(player, items)
  end
end

script.on_init(function()
  storage.first_player_pending = false
  if not has_freeplay() then return end
  -- Added to a game that has already started: freeplay sets init_ran when its first player is created, and checks
  -- #game.players the same way when it migrates an old save (freeplay.lua, on_configuration_changed).
  if remote.call("freeplay", "get_init_ran") or #game.players > 0 then return end
  if not kit() then return end
  storage.first_player_pending = true
end)

script.on_load(function()
  if storage.place_crate_for then watch_ticks(true) end
end)

-- "Harness Roboport needs no fuel": the roboport doesn't refuel itself (data.lua), so it is kept charged here, every
-- second, for each player wearing the harness (LuaEquipment.energy is writable). It charges robots at 2MW at most (4
-- spots at 500kW), so its 10MJ store doesn't run out in between. A startup setting is the same for every player and
-- every load, so registering on it needs nothing in on_load.
local function top_up()
  for _, player in pairs(game.players) do
    local character = player.character
    local armor = character and character.get_inventory(defines.inventory.character_armor)
    local stack = armor and armor[1]
    local grid = stack and stack.valid_for_read and stack.grid
    local roboport = grid and grid.find(ROBOPORT)
    if roboport then roboport.energy = roboport.max_energy end
  end
end
if NO_FUEL then script.on_nth_tick(60, top_up) end

-- The crash site can be turned off after on_init, by the scenario or another mod, so it is checked here.
script.on_event(defines.events.on_player_created, function(event)
  if not storage.first_player_pending then return end
  storage.first_player_pending = false
  if not has_freeplay() then return end
  if remote.call("freeplay", "get_disable_crashsite") then
    local items = kit()
    local player = game.get_player(event.player_index)
    if items and player then give(player, items) end
    return
  end
  storage.place_crate_for = event.player_index
  watch_ticks(true)
end)
