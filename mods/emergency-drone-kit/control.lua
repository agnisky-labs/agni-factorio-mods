local constants = require("__emergency-drone-kit__.constants")

--- Startup settings
local no_fuel = settings.startup[constants.setting_no_fuel].value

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

--- The first player's kit, in the crate by the ship, or in their inventory when there is no room
local function give_first_player_kit(player_index)
    local player = game.get_player(player_index)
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

--- Energy left in the piece burning, or 0. A new piece starts full, so this goes up when the burner takes a piece.
local function burning_energy(burner)
    if burner.currently_burning then
        return burner.remaining_burning_fuel
    end
    return 0
end

local function burning_fuel(burner)
    local burning = burner.currently_burning
    return {name = burning.name.name, quality = burning.quality.name}
end

--- The fuel to keep in the slot, or nil to leave it empty. `seen` is what the last check found.
--- The burner only takes a piece from the slot when it starts a new one. So when the slot is empty, the burner took the
--- last piece if a new one started since the last check; otherwise the player took the fuel out.
local function fuel_to_keep(burner, seen)
    local slot = burner.inventory[1]
    if slot.valid_for_read then
        return {name = slot.name, quality = slot.quality.name}
    end

    local new_piece = burner.currently_burning ~= nil and burning_energy(burner) > (seen and seen.energy or 0)

    -- Never checked yet: a single piece put in an idle burner is burning at once
    if not seen then
        return burner.currently_burning and burning_fuel(burner) or nil
    end

    -- The player took the fuel out earlier: wait until they put a piece in again
    if seen.stopped then
        return new_piece and burning_fuel(burner) or nil
    end

    -- The slot ran dry with none left in the inventory: keep the same fuel for when there is some
    if seen.count == 0 then
        return seen.fuel
    end

    if seen.count == 1 and new_piece then
        return seen.fuel
    end
    return nil
end

--- Moves the fuel from the player's inventory into the slot, up to REFILL_TO or what a stack holds.
--- Whatever the slot doesn't take goes back. Returns how many the slot holds.
local function top_up(character, burner, fuel)
    local slot = burner.inventory[1]
    local count = slot.valid_for_read and slot.count or 0
    local wanted = math.min(REFILL_TO, prototypes.item[fuel.name].stack_size) - count
    local inventory = character.get_main_inventory()
    if not inventory or wanted <= 0 then
        return count
    end

    local taken = inventory.remove{name = fuel.name, quality = fuel.quality, count = wanted}
    if taken == 0 then
        return count
    end

    local inserted = burner.inventory.insert{name = fuel.name, quality = fuel.quality, count = taken}
    if inserted < taken then
        inventory.insert{name = fuel.name, quality = fuel.quality, count = taken - inserted}
    end
    return count + inserted
end

--- Keeps the slot topped up with the fuel the player chose. Never takes any other fuel.
local function refuel(player_index, character, burner)
    storage.fuel_seen = storage.fuel_seen or {}
    local fuel = fuel_to_keep(burner, storage.fuel_seen[player_index])
    local energy = burning_energy(burner)

    if not fuel then
        storage.fuel_seen[player_index] = {stopped = true, energy = energy}
        return
    end

    local count = top_up(character, burner, fuel)
    storage.fuel_seen[player_index] = {fuel = fuel, count = count, energy = energy}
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

--- The tick after the first player is created, freeplay has made the crash site and the crate can go next to it.
--- on_tick is only registered while a crate is waiting, so on_load registers it again.
local function on_tick()
    script.on_event(defines.events.on_tick, nil)
    local player_index = storage.place_crate_for
    storage.place_crate_for = nil
    give_first_player_kit(player_index)
end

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
        script.on_event(defines.events.on_tick, on_tick)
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

    local first = storage.first_player_pending
    storage.first_player_pending = false

    local player = game.get_player(event.player_index)
    if not (kit_available() and player) then
        return
    end

    -- The crash site can be turned off after on_init, so it is checked here
    if first and has_freeplay() and not remote.call("freeplay", "get_disable_crashsite") then
        storage.place_crate_for = event.player_index
        script.on_event(defines.events.on_tick, on_tick)
        return
    end

    give_kit(player)
end)

script.on_nth_tick(60, update_harnesses)

-- Commands aren't saved, so this runs on every load
commands.add_command("edk-kit", {"edk.command-help"}, on_kit_command)
