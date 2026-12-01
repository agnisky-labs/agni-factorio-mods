local constants = require("__emergency-drone-kit__.constants")

--- Startup settings
local no_fuel = settings.startup[constants.setting_no_fuel].value
local craftable = settings.startup[constants.setting_craftable].value

--- Tint for the icons and the roboport's grid sprite, so they stand apart from the vanilla ones
local TINT = {r = 1, g = 0.65, b = 0.3}

--- Deep copy. Kept here rather than using util, so the tests can run this file outside the game.
local function copy(value)
    if type(value) ~= "table" then
        return value
    end

    local result = {}
    for key, item in pairs(value) do
        result[key] = copy(item)
    end
    return result
end

local function tinted_icons(prototype)
    if prototype.icons then
        local icons = copy(prototype.icons)
        for _, layer in pairs(icons) do
            layer.tint = TINT
        end
        return icons
    end

    return {{icon = prototype.icon, icon_size = prototype.icon_size, tint = TINT}}
end

--- Everything is copied from vanilla prototypes. If another mod removed them, the mod adds nothing.
local light_armor = data.raw["armor"]["light-armor"]
local roboport_equipment = data.raw["roboport-equipment"]["personal-roboport-equipment"]
local roboport_item = data.raw["item"]["personal-roboport-equipment"]

if not (light_armor and roboport_equipment and roboport_item) then
    log("Emergency Drone Kit: the vanilla light armor or personal roboport is missing, so the kit is not added")
    return
end

--- Drone Harness: armor with no protection, whose grid only takes the Harness Roboport
local harness = copy(light_armor)
harness.name = constants.harness
harness.icon = nil
harness.icon_size = nil
harness.icons = tinted_icons(light_armor)
harness.resistances = nil
harness.inventory_size_bonus = nil
harness.equipment_grid = constants.grid
harness.factoriopedia_simulation = nil
harness.order = (light_armor.order or "") .. "-z[" .. constants.harness .. "]"

--- Harness Roboport: burns fuel instead of using grid power, and charges like a personal roboport on a fission reactor
local roboport = copy(roboport_equipment)
roboport.name = constants.roboport
roboport.take_result = constants.roboport
roboport.categories = {constants.equipment_category}
roboport.sprite.tint = TINT

-- No auto_refuel: the player chooses the fuel, and control.lua tops it up with the same fuel.
-- Fuel gives a quarter of its energy, so it burns four times as fast as in a vanilla burner.
roboport.burner = {
    type = "burner",
    fuel_categories = {"chemical"},
    fuel_inventory_size = 1,
    auto_refuel = false,
    effectivity = 0.25,
}
if no_fuel then
    roboport.burner.render_no_power_icon = false
end

roboport.power = string.format("%dkW", constants.burner_power / 1000)
roboport.energy_source.buffer_capacity = "35MJ"
roboport.spawn_minimum = "1MJ"
roboport.robot_limit = 50
roboport.charging_station_count = 4
roboport.charging_energy = "500kW"
roboport.construction_radius = 10

local roboport_as_item = copy(roboport_item)
roboport_as_item.name = constants.roboport
roboport_as_item.icon = nil
roboport_as_item.icon_size = nil
roboport_as_item.icons = tinted_icons(roboport_item)
roboport_as_item.place_as_equipment_result = constants.roboport
roboport_as_item.order = (roboport_item.order or "") .. "-z[" .. constants.roboport .. "]"
if no_fuel then
    roboport_as_item.localised_description = {"item-description.edk-harness-roboport-no-fuel"}
else
    roboport_as_item.localised_description = nil
end

data:extend({
    {type = "equipment-category", name = constants.equipment_category},
    {
        type = "equipment-grid",
        name = constants.grid,
        width = 2,
        height = 2,
        equipment_categories = {constants.equipment_category},
    },
    harness,
    roboport,
    roboport_as_item,
})

--- Recipes, only with the "craftable" setting. Early materials, available from the start.
if craftable then
    data:extend({
        {
            type = "recipe",
            name = constants.harness,
            enabled = true,
            energy_required = 3,
            ingredients = {{type = "item", name = "iron-plate", amount = 40}},
            results = {{type = "item", name = constants.harness, amount = 1}},
        },
        {
            type = "recipe",
            name = constants.roboport,
            enabled = true,
            energy_required = 10,
            ingredients = {
                {type = "item", name = "electronic-circuit", amount = 20},
                {type = "item", name = "iron-gear-wheel", amount = 20},
                {type = "item", name = "iron-plate", amount = 10},
            },
            results = {{type = "item", name = constants.roboport, amount = 1}},
        },
    })
end

--- Crashed Supply Crate: the vanilla "Chest capsule", which freeplay doesn't use. control.lua places it by the ship.
local chest = data.raw["container"]["crash-site-chest-1"]

if chest then
    local crate = copy(chest)
    crate.name = constants.crate
    crate.localised_name = nil
    crate.localised_description = nil
    crate.inventory_size = 6
    crate.inventory_type = "normal"
    crate.fast_replaceable_group = nil
    crate.factoriopedia_simulation = nil
    data:extend({crate})
else
    log("Emergency Drone Kit: the vanilla crash-site-chest-1 is missing, so the kit goes to the first player")
end
