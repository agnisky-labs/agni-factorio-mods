-- Puts the kit in a Crashed Supply Crate at the crash site of a new freeplay game. Freeplay's remote interface
-- (data/base/script/freeplay/freeplay.lua) chooses which wreck pieces it scatters around the ship, so the crate is added
-- to that list; the mod fills it, the tick after freeplay has made the crash site. With the crash site turned off, or no
-- crate to be found, the first player gets the kit instead. Existing saves and other scenarios get nothing.
--   https://lua-api.factorio.com/latest/classes/LuaBootstrap.html (on_init, on_load, on_event)
--   https://lua-api.factorio.com/latest/classes/LuaRemote.html
local CRATE = "edk-supply-crate"
local KIT = {
  {name = "edk-drone-harness", count = 1},
  {name = "edk-harness-roboport", count = 1},
  {name = "construction-robot", count = 50},
  {name = "coal", count = 10},
}

-- As freeplay places its big wrecks (core/lualib/crash-site.lua, default_ship_parts).
local CRATE_PART = {name = CRATE, angle_deviation = 0.1, max_distance = 25, min_separation = 2, explosion_count = 1, fire_count = 1}

local FREEPLAY_FUNCTIONS = {"get_ship_parts", "set_ship_parts", "get_init_ran", "get_disable_crashsite"}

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

local on_tick

-- A handler registered only sometimes must be registered again when a save loads, or multiplayer desyncs (on_load).
local function watch_ticks(on)
  script.on_event(defines.events.on_tick, on and on_tick or nil)
end

-- The tick after the first player was created: freeplay has made the crash site by now, whichever script ran first.
on_tick = function()
  watch_ticks(false)
  local player = game.get_player(storage.fill_crate_for)
  storage.fill_crate_for = nil
  local items = kit()
  if not (items and player) then return end
  local crate = player.surface.find_entities_filtered{name = CRATE, limit = 1}[1]
  if crate then
    give(crate, items)
  else
    log("Emergency Drone Kit: no Crashed Supply Crate at the crash site, so the kit goes to the first player")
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

  -- Freeplay's on_init has already set its list, and other mods may have changed it: add to it.
  if prototypes.entity[CRATE] then
    local parts = remote.call("freeplay", "get_ship_parts") or {}
    parts[#parts + 1] = CRATE_PART
    remote.call("freeplay", "set_ship_parts", parts)
  end
  storage.first_player_pending = true
end)

script.on_load(function()
  if storage.fill_crate_for then watch_ticks(true) end
end)

-- The crash site can be turned off after on_init, by the scenario or another mod, so it is checked here.
script.on_event(defines.events.on_player_created, function(event)
  if not storage.first_player_pending then return end
  storage.first_player_pending = false
  if not has_freeplay() then return end
  if remote.call("freeplay", "get_disable_crashsite") or not prototypes.entity[CRATE] then
    local items = kit()
    local player = game.get_player(event.player_index)
    if items and player then give(player, items) end
    return
  end
  storage.fill_crate_for = event.player_index
  watch_ticks(true)
end)
