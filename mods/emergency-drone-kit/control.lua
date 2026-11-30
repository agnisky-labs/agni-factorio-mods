-- Gives every player of a new freeplay game one kit, once, when they are created: a Drone Harness ready to wear (the
-- Harness Roboport fitted, coal in its fuel slot) and 50 construction robots. The first player's is in a Crashed Supply
-- Crate by the crashed ship: freeplay makes the crash site when its first player is created
-- (data/base/script/freeplay/freeplay.lua), and the tick after, the mod places the crate next to the ship and fills it.
-- Freeplay never knows about the crate, so none of its debris goes in it. With the crash site turned off, or no ship or
-- room to be found, the first player gets the kit in their inventory instead. Players created later get theirs in their
-- inventory, as freeplay gives every new player its starting items (inserting the harness into a player with an empty
-- armor slot puts it on). on_player_created fires once per player, so rejoining and respawning give nothing. A save the
-- mod is added to, and other scenarios, get nothing, for every player.
--   https://lua-api.factorio.com/latest/classes/LuaBootstrap.html (on_init, on_load, on_event)
--   https://lua-api.factorio.com/latest/classes/LuaRemote.html
--   https://lua-api.factorio.com/latest/classes/LuaSurface.html (find_non_colliding_position, create_entity)
local CRATE = "edk-supply-crate"
local SHIP = "crash-site-spaceship"
local HARNESS = "edk-drone-harness"
local ROBOPORT = "edk-harness-roboport"
local NO_FUEL = settings.startup["edk-no-fuel"].value
local ROBOTS = {name = "construction-robot", count = 50}
-- In the roboport's fuel slot, so the top-up (below) keeps it going with the coal the player carries. None with "needs
-- no fuel", which charges the roboport without it.
local FUEL = {name = "coal", count = 10}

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

-- Whether the kit can be given: false when another mod removed one of its items (data.lua then adds no harness or
-- roboport). Without coal, the harness comes unfuelled.
local function kit()
  for _, name in pairs({HARNESS, ROBOPORT, ROBOTS.name}) do
    if not prototypes.item[name] then
      log("Emergency Drone Kit: no item " .. name .. ", so no kit is given")
      return false
    end
  end
  return true
end

-- Into the entity (a player or the crate), the harness first so it gets the room. Whatever doesn't fit is spilled
-- beside it (LuaControl.insert returns how many went in; LuaSurface.spill_item_stack).
local function give_stack(entity, stack, count)
  local inserted = entity.insert(stack)
  if inserted < count then
    entity.surface.spill_item_stack{position = entity.position, stack = stack}
  end
end

-- The harness is put together in a script inventory (LuaGameScript.create_inventory), as an item with its equipment
-- grid: the roboport goes in the grid and the coal in the roboport's fuel slot. Inserting it copies it whole, grid and
-- fuel, and the script inventory is then destroyed. If the roboport doesn't fit (another mod changed the grid), it comes
-- as a separate item.
local function give_kit(entity)
  local assembly = game.create_inventory(1)
  assembly.insert{name = HARNESS}
  local harness = assembly[1]
  local roboport = harness.grid and harness.grid.put{name = ROBOPORT}
  if roboport and roboport.burner and not NO_FUEL and prototypes.item[FUEL.name] then
    roboport.burner.inventory.insert(FUEL)
  end
  give_stack(entity, harness, 1)
  assembly.destroy()
  if not roboport then give_stack(entity, {name = ROBOPORT, count = 1}, 1) end
  local inserted = entity.insert(ROBOTS)
  if inserted < ROBOTS.count then
    entity.surface.spill_item_stack{position = entity.position, stack = {name = ROBOTS.name, count = ROBOTS.count - inserted}}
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
  if not (kit() and player) then return end
  local crate = place_crate(player.surface)
  if crate then
    give_kit(crate)
  else
    log("Emergency Drone Kit: no room for the crate by the crashed ship, so the kit goes to the first player")
    give_kit(player)
  end
end

-- storage.kits: this game gives kits. storage.first_player_pending: the next player created is the first.
script.on_init(function()
  storage.kits = false
  storage.first_player_pending = false
  if not has_freeplay() then return end
  -- Added to a game that has already started: freeplay sets init_ran when its first player is created, and checks
  -- #game.players the same way when it migrates an old save (freeplay.lua, on_configuration_changed).
  if remote.call("freeplay", "get_init_ran") or #game.players > 0 then return end
  if not kit() then return end
  storage.kits = true
  storage.first_player_pending = true
end)

script.on_load(function()
  if storage.place_crate_for then watch_ticks(true) end
end)

-- Every second, for each player wearing the harness with the Harness Roboport in it:
-- - Normally, the fuel slot is topped up to REFILL_TO pieces of the fuel in it, from the character's inventory. The
--   burner takes no fuel by itself (data.lua), so the player chooses the fuel: a fuel the player didn't put in the slot is
--   never taken, and taking the fuel out of the slot stops it.
-- - With "Harness Roboport needs no fuel", the store gets what the burner would give in a second (POWER, data.lua's
--   `power`), so the charging is the same as with fuel (LuaEquipment.energy is writable).
local REFILL_TO = 5
local POWER = 750e3 -- W, as roboport.power in data.lua

-- The fuel to top up and what to remember for the next second, from the slot, the burner and what was remembered
-- (storage.fuel_seen[player], one harness per player): { count = n } after a check, or { stopped = energy } once the
-- player took the fuel out.
-- A slot with fuel in it is that fuel. An empty slot was emptied either by the burner taking the last piece to burn, or
-- by the player taking the fuel out. The burner takes one piece at a time, and only when the one burning runs out, so:
-- - The burner took the last piece when the slot held one at the last check, or was never seen with fuel (a single
--   piece put in an idle burner is taken at once), and the piece burning has no more than a second of POWER gone from
--   it (LuaBurner.currently_burning, .remaining_burning_fuel; LuaItemPrototype.fuel_value).
-- - Otherwise the player took the fuel out: stopped, remembering the energy left in the piece burning. A burner with a
--   full store pauses, so that piece can look just started for a long time; it stays stopped until a new piece is
--   burning (more energy left than remembered: a new piece starts full) or the player puts fuel in the slot.
local function chosen_fuel(burner, seen)
  local slot = burner.inventory[1]
  if slot.valid_for_read then return {name = slot.name, quality = slot.quality.name} end
  local burning = burner.currently_burning
  local remaining = burning and burner.remaining_burning_fuel or 0
  local just_started = burning and remaining >= burning.name.fuel_value - POWER
  local took_out
  if seen and seen.stopped then
    took_out = not (just_started and remaining > seen.stopped)
  else
    took_out = (seen and seen.count > 1) or not just_started
  end
  if took_out then return nil, {stopped = remaining} end
  return {name = burning.name.name, quality = burning.quality.name}
end

local function refuel(player_index, character, burner)
  storage.fuel_seen = storage.fuel_seen or {}
  local fuel, stopped = chosen_fuel(burner, storage.fuel_seen[player_index])
  if stopped then
    storage.fuel_seen[player_index] = stopped
    return
  end
  local slot = burner.inventory[1]
  local count = slot.valid_for_read and slot.count or 0
  local main = character.get_main_inventory()
  if main and count < REFILL_TO then
    local taken = main.remove{name = fuel.name, quality = fuel.quality, count = REFILL_TO - count}
    if taken > 0 then count = count + burner.inventory.insert{name = fuel.name, quality = fuel.quality, count = taken} end
  end
  storage.fuel_seen[player_index] = {count = count}
end

local function each_second()
  for _, player in pairs(game.players) do
    local character = player.character
    local armor = character and character.get_inventory(defines.inventory.character_armor)
    local stack = armor and armor[1]
    local grid = stack and stack.valid_for_read and stack.grid
    local roboport = grid and grid.find(ROBOPORT)
    if roboport then
      if NO_FUEL then
        roboport.energy = math.min(roboport.max_energy, roboport.energy + POWER)
      elseif roboport.burner then
        refuel(player.index, character, roboport.burner)
      end
    end
  end
end
script.on_nth_tick(60, each_second)

-- The crash site can be turned off after on_init, by the scenario or another mod, so it is checked here.
script.on_event(defines.events.on_player_created, function(event)
  if not storage.kits then return end
  local player = game.get_player(event.player_index)
  if not (kit() and player) then return end
  local first = storage.first_player_pending
  storage.first_player_pending = false
  if first and has_freeplay() and not remote.call("freeplay", "get_disable_crashsite") then
    storage.place_crate_for = event.player_index
    watch_ticks(true)
    return
  end
  give_kit(player)
end)
