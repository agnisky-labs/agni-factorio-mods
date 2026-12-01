local constants = require("__emergency-drone-kit__.constants")

--- Startup settings
local no_fuel = settings.startup["edk-no-fuel"].value

--- The kit: a ready-to-wear harness (roboport fitted, coal in its fuel slot) and 50 construction robots
local ROBOTS = {name = "construction-robot", count = 50}
local FUEL = {name = "coal", count = 10}

--- The first player's kit goes in a crate below the crashed ship
local SHIP = "crash-site-spaceship"
local CRATE_OFFSET = {x = 0, y = 7}
local CRATE_SEARCH_RADIUS = 10

--- The fuel slot is topped up to this many pieces of the fuel already in it
local REFILL_TO = 5

-- What the mod keeps in storage. A later version that adds a field also sets it in on_configuration_changed.
--   kits                  this game gives kits (a new freeplay game)
--   first_player_pending  the next player created is the first one
--   place_crate_for       the player whose crate is placed on the next tick
--   fuel_seen             per player, the fuel slot at the last check (created when first needed)


-- Freeplay ----------------------------------------------------------------------------------------------------------

local FREEPLAY_FUNCTIONS = {"get_init_ran", "get_disable_crashsite"}

--- remote.call errors on a missing interface or function, so check them all first
local function has_freeplay()
    local interface = remote.interfaces["freeplay"]
    if not interface then
        return false
    end

    for _, name in pairs(FREEPLAY_FUNCTIONS) do
        if not interface[name] then
            return false
        end
    end
    return true
end


-- Kit ---------------------------------------------------------------------------------------------------------------

--- False when another mod removed one of the kit's items
local function kit_available()
    for _, name in pairs({constants.harness, constants.roboport, ROBOTS.name}) do
        if not prototypes.item[name] then
            log("Emergency Drone Kit: no item " .. name .. ", so no kit is given")
            return false
        end
    end
    return true
end

--- Inserts the stack into a player or the crate, and drops whatever doesn't fit at its feet
local function give(entity, stack)
    local count = stack.count or 1
    local inserted = entity.insert(stack)
    if inserted >= count then
        return
    end

    local spill = stack
    if inserted > 0 then
        spill = {name = stack.name, count = count - inserted}
    end
    entity.surface.spill_item_stack{position = entity.position, stack = spill}
end

--- Puts the harness together as an item in a script inventory: the roboport in its grid, coal in the roboport.
--- Returns the item stack, and whether the roboport fitted.
local function build_harness(assembly)
    assembly.insert{name = constants.harness}
    local harness = assembly[1]

    local roboport = harness.grid and harness.grid.put{name = constants.roboport}
    if roboport and roboport.burner and not no_fuel and prototypes.item[FUEL.name] then
        roboport.burner.inventory.insert(FUEL)
    end

    return harness, roboport ~= nil
end

local function give_kit(entity)
    local assembly = game.create_inventory(1)
    local harness, roboport_fitted = build_harness(assembly)
    give(entity, harness)
    assembly.destroy()

    -- Another mod changed the grid: the roboport comes as its own item
    if not roboport_fitted then
        give(entity, {name = constants.roboport, count = 1})
    end

    give(entity, ROBOTS)
end


-- Crate -------------------------------------------------------------------------------------------------------------

--- The crate below the crashed ship, or nil when there is no ship or no room
local function place_crate(surface)
    if not prototypes.entity[constants.crate] then
        return nil
    end

    local ship = surface.find_entities_filtered{name = SHIP, limit = 1}[1]
    if not ship then
        return nil
    end

    local near = {x = ship.position.x + CRATE_OFFSET.x, y = ship.position.y + CRATE_OFFSET.y}
    local position = surface.find_non_colliding_position(constants.crate, near, CRATE_SEARCH_RADIUS, 0.5, true)
    if not position then
        return nil
    end

    -- Neutral like freeplay's wrecks (create_entity defaults to the enemy force)
    return surface.create_entity{name = constants.crate, position = position, force = "neutral"}
end

local on_tick

--- on_tick is only registered while a crate is waiting, so on_load registers it again
local function watch_ticks(on)
    script.on_event(defines.events.on_tick, on and on_tick or nil)
end

--- The tick after the first player is created, freeplay has made the crash site
on_tick = function()
    watch_ticks(false)
    local player = game.get_player(storage.place_crate_for)
    storage.place_crate_for = nil

    if not (kit_available() and player) then
        return
    end

    local crate = place_crate(player.surface)
    if crate then
        give_kit(crate)
    else
        log("Emergency Drone Kit: no room for the crate by the crashed ship, so the kit goes to the first player")
        give_kit(player)
    end
end


-- Fuel --------------------------------------------------------------------------------------------------------------

--- The fuel slot is empty: did the player take the fuel out, or did the burner take the last piece to burn it?
--- The burner takes one piece at a time, when the one burning runs out. So it took the last piece if the slot held one
--- at the last check (or was never checked) and the piece burning started within the last second.
--- Returns the answer, and the energy left in the piece burning.
local function fuel_taken_out(burner, seen)
    local burning = burner.currently_burning
    local remaining = burning and burner.remaining_burning_fuel or 0
    local just_started = burning ~= nil and remaining >= burning.name.fuel_value - constants.burner_power

    -- Once stopped, it stays stopped until a new piece is burning: a new piece starts full
    if seen and seen.stopped then
        return not (just_started and remaining > seen.stopped), remaining
    end

    return (seen and seen.count > 1) or not just_started, remaining
end

--- Tops the fuel slot up with the fuel already in it, from the player's inventory. Never takes any other fuel.
local function refuel(player_index, character, burner)
    storage.fuel_seen = storage.fuel_seen or {}
    local slot = burner.inventory[1]
    local fuel

    if slot.valid_for_read then
        fuel = {name = slot.name, quality = slot.quality.name}
    else
        local taken_out, remaining = fuel_taken_out(burner, storage.fuel_seen[player_index])
        if taken_out then
            storage.fuel_seen[player_index] = {stopped = remaining}
            return
        end

        local burning = burner.currently_burning
        fuel = {name = burning.name.name, quality = burning.quality.name}
    end

    local count = slot.valid_for_read and slot.count or 0
    local inventory = character.get_main_inventory()
    if inventory and count < REFILL_TO then
        local taken = inventory.remove{name = fuel.name, quality = fuel.quality, count = REFILL_TO - count}
        if taken > 0 then
            count = count + burner.inventory.insert{name = fuel.name, quality = fuel.quality, count = taken}
        end
    end

    storage.fuel_seen[player_index] = {count = count}
end

--- The Harness Roboport the player is wearing, and their character
local function worn_roboport(player)
    local character = player.character
    if not character then
        return nil
    end

    local armor = character.get_inventory(defines.inventory.character_armor)
    local stack = armor and armor[1]
    if not (stack and stack.valid_for_read and stack.grid) then
        return nil
    end

    return stack.grid.find(constants.roboport), character
end

--- Every second: refuel each worn roboport, or with "needs no fuel", charge it as its burner would
local function update_harnesses()
    for _, player in pairs(game.players) do
        local roboport, character = worn_roboport(player)

        if roboport and no_fuel then
            roboport.energy = math.min(roboport.max_energy, roboport.energy + constants.burner_power)
        elseif roboport and roboport.burner then
            refuel(player.index, character, roboport.burner)
        end
    end
end


-- /edk-kit [player] -------------------------------------------------------------------------------------------------

local function find_player(name)
    for _, player in pairs(game.players) do
        if player.name == name then
            return player
        end
    end
    return nil
end

--- An admin, or the server console, gives a kit to themselves or to the named player
local function on_kit_command(event)
    local caller = event.player_index and game.get_player(event.player_index)

    local function reply(message)
        if caller then
            caller.print(message)
        else
            localised_print(message)
        end
    end

    if caller and not caller.admin then
        reply({"edk.command-not-admin"})
        return
    end

    local name = event.parameter and event.parameter:match("^%s*(.-)%s*$")
    local target = caller
    if name and name ~= "" then
        target = find_player(name)
        if not target then
            reply({"edk.command-no-player", name})
            return
        end
    elseif not caller then
        reply({"edk.command-name-a-player"})
        return
    end

    if not (target.connected and target.character) then
        reply({"edk.command-not-here", target.name})
        return
    end
    if not kit_available() then
        reply({"edk.command-no-kit"})
        return
    end

    give_kit(target)
    reply({"edk.command-given", target.name})
end


-- Events ------------------------------------------------------------------------------------------------------------

script.on_init(function()
    storage.kits = false
    storage.first_player_pending = false

    -- Only a new freeplay game gives kits: freeplay sets init_ran when its first player is created
    if not has_freeplay() then
        return
    end
    if remote.call("freeplay", "get_init_ran") or #game.players > 0 then
        return
    end
    if not kit_available() then
        return
    end

    storage.kits = true
    storage.first_player_pending = true
end)

script.on_load(function()
    if storage.place_crate_for then
        watch_ticks(true)
    end
end)

--- A save from an earlier version gets defaults for any field it lacks. Never turns kits on.
script.on_configuration_changed(function()
    if storage.kits == nil then
        storage.kits = false
    end
    if storage.first_player_pending == nil then
        storage.first_player_pending = false
    end
    storage.fuel_seen = storage.fuel_seen or {}
end)

--- The first player's kit goes in the crate (placed next tick), everyone else's in their inventory
script.on_event(defines.events.on_player_created, function(event)
    if not storage.kits then
        return
    end

    local player = game.get_player(event.player_index)
    if not (kit_available() and player) then
        return
    end

    local first = storage.first_player_pending
    storage.first_player_pending = false

    -- The crash site can be turned off after on_init, so it is checked here
    if first and has_freeplay() and not remote.call("freeplay", "get_disable_crashsite") then
        storage.place_crate_for = event.player_index
        watch_ticks(true)
        return
    end

    give_kit(player)
end)

script.on_nth_tick(60, update_harnesses)

-- Commands aren't saved, so this runs on every load
commands.add_command("edk-kit", {"edk.command-help"}, on_kit_command)
