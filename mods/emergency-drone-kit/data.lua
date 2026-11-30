-- The Drone Harness (armor) and the Harness Roboport (equipment and its item), copied from the vanilla light armor and
-- personal roboport, and the Crashed Supply Crate that holds them at the crash site, copied from a vanilla crash-site
-- chest, so all of it uses the vanilla graphics and sounds.
--   https://lua-api.factorio.com/latest/prototypes/ArmorPrototype.html
--   https://lua-api.factorio.com/latest/prototypes/EquipmentGridPrototype.html
--   https://lua-api.factorio.com/latest/prototypes/RoboportEquipmentPrototype.html
--   https://lua-api.factorio.com/latest/prototypes/ContainerPrototype.html
local HARNESS = "edk-drone-harness"
local ROBOPORT = "edk-harness-roboport"
local CATEGORY = "edk-harness"
local GRID = "edk-harness-grid"
local CRATE = "edk-supply-crate"

-- "Harness Roboport needs no fuel": control.lua charges the roboport as its burner would, with no fuel.
local NO_FUEL = settings.startup["edk-no-fuel"].value

-- Icons and the roboport's sprite in the grid are tinted, so they can be told from the vanilla ones (IconData.tint,
-- SpriteParameters.tint).
local TINT = {r = 1, g = 0.65, b = 0.3}

local function copy(value)
  if type(value) ~= "table" then return value end
  local result = {}
  for key, item in pairs(value) do result[key] = copy(item) end
  return result
end

local function tinted_icons(prototype)
  if prototype.icons then
    local icons = copy(prototype.icons)
    for _, layer in pairs(icons) do layer.tint = TINT end
    return icons
  end
  return {{icon = prototype.icon, icon_size = prototype.icon_size, tint = TINT}}
end

-- Another mod may have removed the vanilla prototypes; then this mod adds nothing, and control.lua gives nothing.
local light_armor = data.raw["armor"]["light-armor"]
local roboport_equipment = data.raw["roboport-equipment"]["personal-roboport-equipment"]
local roboport_item = data.raw["item"]["personal-roboport-equipment"]
if not (light_armor and roboport_equipment and roboport_item) then
  log("Emergency Drone Kit: the vanilla light armor or personal roboport is missing, so the kit is not added")
  return
end

-- Armor with no protection: no resistances and no inventory bonus. Its grid only takes the Harness Roboport.
local harness = copy(light_armor)
harness.name = HARNESS
harness.icon = nil
harness.icon_size = nil
harness.icons = tinted_icons(light_armor)
harness.resistances = nil
harness.inventory_size_bonus = nil
harness.equipment_grid = GRID
harness.factoriopedia_simulation = nil
harness.order = (light_armor.order or "") .. "-z[" .. HARNESS .. "]"

-- Fuelled directly instead of from the grid (RoboportEquipmentPrototype.burner); `power` is then mandatory, and is the
-- most energy the burner gives: it refills the store at 750kW, as a personal roboport gets from a portable fission
-- reactor (750kW). energy_source stays required on every equipment, and sets the 35MJ store, as the personal roboport's.
-- Robots launch once the store holds 1MJ (spawn_minimum, by default 20% of the store).
-- Against the personal roboport: more robots and charging spots, a shorter range, the same 2MW of charging at most
-- (4 x 500kW, against 2 x 1000kW). The MK2 charges at 4MW and builds within 20 tiles.
local roboport = copy(roboport_equipment)
roboport.name = ROBOPORT
roboport.take_result = ROBOPORT
roboport.categories = {CATEGORY}
roboport.sprite.tint = TINT
-- The burner never takes fuel from the inventory by itself (BurnerEnergySource.auto_refuel, default true): the player
-- puts the fuel they choose in its slot, and control.lua tops it up with the same fuel.
roboport.burner = {type = "burner", fuel_categories = {"chemical"}, fuel_inventory_size = 1, auto_refuel = false}
-- With "needs no fuel" the burner never has fuel, so it doesn't show the "no fuel" icon (BaseEnergySource
-- .render_no_power_icon: "Also applies to the 'no fuel' icon when using burner energy sources", default true).
if NO_FUEL then roboport.burner.render_no_power_icon = false end
roboport.power = "750kW"
roboport.energy_source.buffer_capacity = "35MJ"
roboport.spawn_minimum = "1MJ"
roboport.robot_limit = 50
roboport.charging_station_count = 4
roboport.charging_energy = "500kW"
roboport.construction_radius = 10

local item = copy(roboport_item)
item.name = ROBOPORT
item.icon = nil
item.icon_size = nil
item.icons = tinted_icons(roboport_item)
item.place_as_equipment_result = ROBOPORT
-- With "needs no fuel", it burns nothing, so it is described by its own locale key.
item.localised_description = NO_FUEL and {"item-description.edk-harness-roboport-no-fuel"} or nil
item.order = (roboport_item.order or "") .. "-z[" .. ROBOPORT .. "]"

data:extend({
  {type = "equipment-category", name = CATEGORY},
  {type = "equipment-grid", name = GRID, width = 2, height = 2, equipment_categories = {CATEGORY}},
  harness,
  roboport,
  item,
})

-- The crate: the vanilla "Chest capsule" (crash-site-chest-1), which freeplay doesn't use. control.lua places it by the
-- ship, so freeplay's debris never goes in it. 6 slots: the kit takes 4, with room if another mod makes stacks smaller.
-- No limiter bar (inventory_type "normal", as on the wrecks), and no fast-replacing with chests.
local chest = data.raw["container"]["crash-site-chest-1"]
if chest then
  local crate = copy(chest)
  crate.name = CRATE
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
