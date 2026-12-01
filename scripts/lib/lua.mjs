// Runs a mod's settings/data stage in fengari (Lua 5.3; Factorio uses 5.2) with mock `data`, `settings`, `mods` and `log`,
// and its control.lua against a mock of the runtime (runControl).
import fengari from 'fengari';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

const PRELUDE = `
data = { raw = __raw }
function data:extend(list)
  for _, prototype in ipairs(list) do
    assert(type(prototype.type) == "string", "data:extend: a prototype without a type")
    assert(type(prototype.name) == "string", "data:extend: a prototype without a name")
    self.raw[prototype.type] = self.raw[prototype.type] or {}
    self.raw[prototype.type][prototype.name] = prototype
  end
end
settings = { startup = {} }
for name, value in pairs(__settings) do settings.startup[name] = { value = value } end
mods = __mods
__logs = {}
function log(message) __logs[#__logs + 1] = tostring(message) end
__raw, __settings, __mods = nil, nil, nil
`;

// Replaces each data.raw[type] with a proxy that records every data.raw[type][name] read, found or not. Types that don't exist yet
// come back as empty proxies, as every type exists in the real game.
const TRACK = `
__lookups = {}
local backing = {}
local function proxy(type_name)
  local store = rawget(data.raw, type_name) or {}
  backing[type_name] = store
  return setmetatable({}, {
    __index = function(_, name)
      __lookups[#__lookups + 1] = { type = type_name, name = name }
      return store[name]
    end,
    __newindex = function(_, name, value) store[name] = value end,
    __pairs = function() return next, store, nil end,
    __len = function() return #store end,
  })
end
local raw = data.raw
for type_name in pairs(raw) do raw[type_name] = proxy(type_name) end
setmetatable(raw, { __index = function(t, type_name) local p = proxy(type_name); rawset(t, type_name, p); return p end })
function __untrack()
  setmetatable(raw, nil)
  for type_name, store in pairs(backing) do raw[type_name] = store end
end
`;

function push(L, value) {
  if (value === null || value === undefined) lua.lua_pushnil(L);
  else if (typeof value === 'boolean') lua.lua_pushboolean(L, value);
  // Always floats, like Lua 5.2.
  else if (typeof value === 'number') lua.lua_pushnumber(L, value);
  else if (typeof value === 'string') lua.lua_pushstring(L, to_luastring(value));
  else if (Array.isArray(value)) {
    lua.lua_createtable(L, value.length, 0);
    value.forEach((item, i) => {
      push(L, item);
      lua.lua_rawseti(L, -2, i + 1);
    });
  } else if (typeof value === 'object') {
    lua.lua_createtable(L, 0, 0);
    for (const [key, item] of Object.entries(value)) {
      push(L, item);
      lua.lua_setfield(L, -2, to_luastring(key));
    }
  } else throw new Error(`Can't pass a ${typeof value} to Lua`);
}

function read(L, index, depth = 0) {
  if (depth > 64) throw new Error('Lua table nested too deep (a cycle?)');
  index = lua.lua_absindex(L, index);
  switch (lua.lua_type(L, index)) {
    case lua.LUA_TNIL:
      return null;
    case lua.LUA_TBOOLEAN:
      return lua.lua_toboolean(L, index);
    case lua.LUA_TNUMBER:
      return lua.lua_tonumber(L, index);
    case lua.LUA_TSTRING:
      return to_jsstring(lua.lua_tostring(L, index));
    case lua.LUA_TTABLE: {
      const entries = [];
      lua.lua_pushnil(L);
      while (lua.lua_next(L, index) !== 0) {
        entries.push([read(L, -2, depth + 1), read(L, -1, depth + 1)]);
        lua.lua_pop(L, 1);
      }
      const keys = entries.map(([key]) => key);
      const isArray = keys.length > 0 && keys.every(Number.isInteger) && keys.every((key) => key >= 1 && key <= keys.length);
      if (isArray) return entries.sort(([a], [b]) => a - b).map(([, value]) => value);
      return Object.fromEntries(entries.map(([key, value]) => [String(key), value]));
    }
    default:
      return `<${to_jsstring(lua.lua_typename(L, lua.lua_type(L, index)))}>`;
  }
}

function check(L, status, what) {
  if (status !== lua.LUA_OK) {
    const message = to_jsstring(lua.lua_tostring(L, -1) ?? to_luastring('(no message)'));
    throw new Error(`${what}: ${message}`);
  }
}

function getGlobal(L, name) {
  lua.lua_settop(L, 0);
  lua.lua_getglobal(L, to_luastring(name));
  return read(L, -1);
}

/**
 * Runs the given files of a mod in order (missing ones are skipped).
 * Returns { raw, logs, lookups }: data.raw afterwards, log() output, and with `track` every data.raw[type][name] the mod read.
 */
/** require("file") from the mod root, and require("__<mod>__.file") for the mod's own files, as in the game. */
function setUpRequire(L, dir) {
  const root = dir.replace(/\\/g, '/');
  const infoPath = join(dir, 'info.json');
  const modName = existsSync(infoPath) ? JSON.parse(readFileSync(infoPath, 'utf8')).name : '';
  const searcher = `
    package.path = ${JSON.stringify(`${root}/?.lua`)}
    table.insert(package.searchers, 2, function(name)
      local mod, file = name:match("^__([%w%-_]+)__[%./](.+)$")
      if not mod then return nil end
      if mod ~= ${JSON.stringify(modName)} then return "\\n\\tno other mods in the test harness: " .. mod end
      local path = ${JSON.stringify(root)} .. "/" .. file:gsub("%.lua$", ""):gsub("%.", "/") .. ".lua"
      local chunk, err = loadfile(path)
      if not chunk then return "\\n\\t" .. err end
      return chunk
    end)`;
  check(L, lauxlib.luaL_dostring(L, to_luastring(searcher)), 'require setup');
}

export function runStage(dir, files, { raw = {}, settings = {}, mods = { base: '2.0.0' }, track = false } = {}) {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  setUpRequire(L, dir);

  push(L, structuredClone(raw));
  lua.lua_setglobal(L, to_luastring('__raw'));
  push(L, settings);
  lua.lua_setglobal(L, to_luastring('__settings'));
  push(L, mods);
  lua.lua_setglobal(L, to_luastring('__mods'));
  check(L, lauxlib.luaL_dostring(L, to_luastring(PRELUDE)), 'prelude');
  if (track) check(L, lauxlib.luaL_dostring(L, to_luastring(TRACK)), 'tracking');

  for (const file of files) {
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    const source = readFileSync(path);
    check(L, lauxlib.luaL_loadbuffer(L, source, source.length, to_luastring(`@${file}`)), `loading ${file}`);
    check(L, lua.lua_pcall(L, 0, 0, 0), `running ${file}`);
  }

  let lookups = [];
  if (track) {
    lookups = getGlobal(L, '__lookups') || [];
    if (!Array.isArray(lookups)) lookups = [];
    check(L, lauxlib.luaL_dostring(L, to_luastring('__untrack()')), 'untracking');
  }
  lua.lua_settop(L, 0);
  lua.lua_getglobal(L, to_luastring('data'));
  lua.lua_getfield(L, -1, to_luastring('raw'));
  const result = { raw: read(L, -1), lookups };
  result.logs = getGlobal(L, '__logs');
  if (!Array.isArray(result.logs)) result.logs = [];
  return result;
}

/** The value a mod file returns (for example a data table like items.lua), run with no stage globals. */
export function readReturn(dir, file) {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const source = readFileSync(join(dir, file));
  check(L, lauxlib.luaL_loadbuffer(L, source, source.length, to_luastring(`@${file}`)), `loading ${file}`);
  check(L, lua.lua_pcall(L, 0, 1, 0), `running ${file}`);
  return read(L, -1);
}

const SETTING_TYPES =['bool-setting', 'int-setting', 'double-setting', 'string-setting', 'color-setting'];

/** The mod's setting prototypes, from settings.lua, settings-updates.lua and settings-final-fixes.lua. */
export function readSettings(dir, options = {}) {
  const { raw } = runStage(dir, ['settings.lua', 'settings-updates.lua', 'settings-final-fixes.lua'], options);
  return SETTING_TYPES.flatMap((type) => Object.values(raw[type] ?? {}));
}

/** Startup setting defaults by name, with overrides. */
export function startupDefaults(settings, overrides = {}) {
  const values = Object.fromEntries(settings.filter((s) => s.setting_type === 'startup').map((s) => [s.name, s.default_value]));
  return { ...values, ...overrides };
}

export function runDataStage(dir, options = {}) {
  return runStage(dir, ['data.lua', 'data-updates.lua', 'data-final-fixes.lua'], options);
}

export const ALL_DLC = { base: '2.0.0', 'space-age': '2.0.0', quality: '2.0.0', 'elevated-rails': '2.0.0' };

// A mock of the runtime for control.lua: script (handlers kept to be fired; nil unregisters), defines.events (each name is
// its own value), storage, log, prototypes.item / .entity, game.players / game.get_player, players and containers
// ("crates", found with find_entities_filtered by name) that insert into a limited space, a surface that records spills,
// and remote with freeplay's interface (data/base/script/freeplay/freeplay.lua) when the world has one.
// remote.call errors on an unknown interface or function, as the game does (LuaRemote.call).
const CONTROL_PRELUDE = `
local world = __world
__world = world
__logs = {}
function log(message) __logs[#__logs + 1] = tostring(message) end
storage = {}
local by_name = { __index = function(_, name) return name end }
defines = { events = setmetatable({}, by_name), inventory = setmetatable({}, by_name), gui_type = setmetatable({}, by_name) }
settings = { startup = {} }
for name, value in pairs(world.settings or {}) do settings.startup[name] = { value = value } end

local handlers = {}
function __registered()
  local names = {}
  for name in pairs(handlers) do names[#names + 1] = name end
  table.sort(names)
  return names
end
script = {
  on_init = function(f) handlers.__init = f end,
  on_load = function(f) handlers.__load = f end,
  on_configuration_changed = function(f) handlers.__configuration_changed = f end,
  on_event = function(events, f)
    if type(events) ~= "table" then events = { events } end
    for _, event in pairs(events) do handlers[event] = f end
  end,
  -- Keyed by math.floor, which gives an integer: a tick passed in from JS is a float, and 60.0 would print as "60.0".
  on_nth_tick = function(tick, f) handlers["nth_tick " .. math.floor(tick)] = f end,
}

-- commands.add_command keeps each command by name; adding a name twice is an error, as in the game.
local commands_added = {}
commands = {
  add_command = function(name, help, f)
    if commands_added[name] then error("Command " .. name .. " is already added") end
    commands_added[name] = { help = help, run = f }
  end,
}
function __commands()
  local list = {}
  for name, added in pairs(commands_added) do list[name] = added.help end
  return list
end

prototypes = { item = {}, entity = {}, quality = {} }
for _, name in ipairs(world.qualities or { "normal", "uncommon", "rare", "epic", "legendary" }) do
  prototypes.quality[name] = { name = name }
end
for _, name in ipairs(world.items or {}) do
  prototypes.item[name] = {
    name = name,
    fuel_value = (world.fuel_values or {})[name] or 0,
    stack_size = (world.stack_sizes or {})[name] or 50,
  }
end
for _, name in ipairs(world.entities or {}) do prototypes.entity[name] = { name = name } end

world.spilled = world.spilled or {}
local surface = {}
function surface.spill_item_stack(params)
  world.spilled[#world.spilled + 1] = { name = params.stack.name, count = params.stack.count or 1 }
  return {}
end

-- What an item with an equipment grid holds, as recorded when it is inserted or spilled: { name, equipment = [{ name,
-- fuel = { name, count } }] }.
local function describe_grid(stack)
  local equipment = {}
  for _, piece in ipairs(stack.grid.contents) do
    equipment[#equipment + 1] = { name = piece.name, fuel = piece.fuel }
  end
  return { name = stack.name, equipment = equipment }
end

-- Something with a limited space for items: data.space (items, default 1000) and data.inventory. An item with a grid
-- (made in a script inventory, below) is also recorded in data.with_grid.
local function holder(data, fields)
  data.space = data.space or 1000
  data.inventory = data.inventory or {}
  fields.position = { x = 0, y = 0 }
  fields.surface = surface
  fields.insert = function(stack)
    local count = math.min(stack.count or 1, data.space)
    data.space = data.space - count
    if count > 0 then data.inventory[stack.name] = (data.inventory[stack.name] or 0) + count end
    if count > 0 and stack.grid then
      data.with_grid = data.with_grid or {}
      data.with_grid[#data.with_grid + 1] = describe_grid(stack)
    end
    return count
  end
  return fields
end

-- game.create_inventory: a script inventory. An item inserted in it gets an equipment grid when its name is in
-- world.grid_items; grid.put adds equipment (with a burner whose fuel slot records what is inserted), or returns nil
-- when world.grid_full is set. destroy() counts in world.script_inventories_destroyed.
local function script_inventory()
  local slots = {}
  local inventory = {}
  inventory.insert = function(item)
    local stack = { name = item.name, count = item.count or 1, valid_for_read = true }
    for _, name in ipairs(world.grid_items or {}) do
      if name == item.name then
        stack.grid = { contents = {} }
        stack.grid.put = function(equipment)
          if world.grid_full then return nil end
          local piece = { name = equipment.name }
          piece.burner = { inventory = { insert = function(fuel)
            piece.fuel = { name = fuel.name, count = fuel.count or 1 }
            return fuel.count or 1
          end } }
          stack.grid.contents[#stack.grid.contents + 1] = piece
          return piece
        end
      end
    end
    slots[1] = stack
    return stack.count
  end
  inventory.destroy = function()
    world.script_inventories_destroyed = (world.script_inventories_destroyed or 0) + 1
  end
  return setmetatable(inventory, { __index = function(_, i) return slots[i] end })
end

-- Entities on the surface: freeplay's crashed ship when world.ship is set, and containers made by create_entity
-- (world.crates, each { name, position, force, inventory }; their space is world.crate_space, default 1000).
-- find_non_colliding_position finds the centre it's given unless world.no_room is set.
world.crates = world.crates or {}
local crates = {}
local ship = world.ship and { name = "crash-site-spaceship", position = { x = -5, y = -6 } } or nil
function surface.find_entities_filtered(filter)
  local found = {}
  local candidates = { ship }
  for _, crate in ipairs(crates) do candidates[#candidates + 1] = crate end
  for _, entity in pairs(candidates) do
    if entity.name == filter.name and (not filter.limit or #found < filter.limit) then found[#found + 1] = entity end
  end
  return found
end
function surface.find_non_colliding_position(name, center, radius, precision, force_to_tile_center)
  if world.no_room then return nil end
  return { x = center.x or center[1], y = center.y or center[2] }
end
function surface.create_entity(params)
  local data = { name = params.name, position = params.position, force = params.force, space = world.crate_space }
  world.crates[#world.crates + 1] = data
  local crate = holder(data, { name = params.name })
  crate.position = params.position
  crates[#crates + 1] = crate
  return crate
end

-- Items as a list of { name, quality, count } (quality defaults to "normal"), with insert and remove as on LuaInventory.
local function items_inventory(list)
  local function find(name, quality)
    for _, item in ipairs(list) do
      if item.name == name and (item.quality or "normal") == (quality or "normal") then return item end
    end
  end
  return {
    insert = function(stack)
      local item = find(stack.name, stack.quality)
      if not item then
        item = { name = stack.name, quality = stack.quality or "normal", count = 0 }
        list[#list + 1] = item
      end
      item.count = item.count + (stack.count or 1)
      return stack.count or 1
    end,
    remove = function(stack)
      local item = find(stack.name, stack.quality)
      if not item then return 0 end
      local count = math.min(item.count, stack.count or 1)
      item.count = item.count - count
      return count
    end,
  }
end

-- A burner's one fuel slot: data.slot is { name, quality, count } or absent (empty). Slot [1] reads like a
-- LuaItemStack (valid_for_read, name, quality.name, count); insert adds to it.
local function fuel_inventory(data)
  local stack = setmetatable({}, { __index = function(_, key)
    local slot = data.slot
    if key == "valid_for_read" then return slot ~= nil and slot.count > 0 end
    if not slot then return nil end
    if key == "quality" then return { name = slot.quality or "normal" } end
    return slot[key]
  end })
  local fuel = {
    [1] = stack,
    -- One slot, holding at most a stack of the item (its prototype's stack_size)
    insert = function(item)
      if data.slot and (data.slot.name ~= item.name or (data.slot.quality or "normal") ~= (item.quality or "normal")) then return 0 end
      local stack_size = prototypes.item[item.name] and prototypes.item[item.name].stack_size or 50
      local room = stack_size - (data.slot and data.slot.count or 0)
      local count = math.min(item.count or 1, room)
      if count <= 0 then return 0 end
      data.slot = data.slot or { name = item.name, quality = item.quality or "normal", count = 0 }
      data.slot.count = data.slot.count + count
      return count
    end,
  }
  return fuel
end

-- A burner: its fuel slot (above), and data.burning, { name, quality, remaining } or absent, as currently_burning
-- ({ name = item prototype, quality = { name } }) and remaining_burning_fuel, read when asked so "set" can change them.
local function burner(data)
  local fuel = fuel_inventory(data)
  return setmetatable({}, { __index = function(_, key)
    local burning = data.burning
    if key == "inventory" then return fuel end
    if key == "currently_burning" then
      return burning and { name = prototypes.item[burning.name], quality = { name = burning.quality or "normal" } }
    end
    if key == "remaining_burning_fuel" then return burning and burning.remaining or 0 end
  end })
end

-- A player's character, when data.character is set: its armor slot holds data.character.armor, whose grid is a list
-- of equipment { name, energy, max_energy, burner? } (energy is written back to the list), and data.character.pockets
-- is its main inventory, as a list of { name, quality, count }.
local function character(data)
  local armor = data.armor
  local stack = { valid_for_read = armor ~= nil }
  -- One object per piece of equipment, so two lookups compare equal, as LuaEquipment does in the game
  local found = {}
  if armor then
    stack.grid = {
      find = function(name)
        for _, equipment in ipairs(armor.grid or {}) do
          if equipment.name == name then
            if not found[equipment] then
              -- The burner is made for whatever burner table the equipment holds when asked, so a test may replace it
              local burners = {}
              found[equipment] = setmetatable({ valid = true }, {
                __index = function(_, key)
                  if key ~= "burner" then return equipment[key] end
                  local data = equipment.burner
                  if not data then return nil end
                  burners[data] = burners[data] or burner(data)
                  return burners[data]
                end,
                __newindex = equipment,
              })
            end
            return found[equipment]
          end
        end
        return nil
      end,
    }
  end
  data.pockets = data.pockets or {}
  local main = items_inventory(data.pockets)
  return {
    get_inventory = function(inventory)
      if inventory ~= "character_armor" then return nil end
      return { stack }
    end,
    get_main_inventory = function() return main end,
  }
end

-- Chat and server output: player.print records { player = index, message } in world.printed, localised_print records
-- the message in world.console.
world.printed = world.printed or {}
world.console = world.console or {}
function localised_print(message) world.console[#world.console + 1] = message end

-- A player: data.name (default "player<index>"), data.admin, data.connected (default true), data.character (absent: no
-- character), data.opened_gui_type (read when asked, so a "set" step can change it).
local players = {}
local function add_player(index)
  world.players[index] = world.players[index] or (world.joining or {})[index] or {}
  local data = world.players[index]
  local live = { __index = function(_, key) if key == "opened_gui_type" then return data.opened_gui_type end end }
  players[index] = setmetatable(holder(data, {
    index = index,
    name = data.name or ("player" .. index),
    admin = data.admin == true,
    connected = data.connected ~= false,
    character = data.character and character(data.character) or nil,
    print = function(message) world.printed[#world.printed + 1] = { player = index, message = message } end,
  }), live)
end
world.players = world.players or {}
for index = 1, #world.players do add_player(index) end
game = { players = players, get_player = function(index) return players[index] end, create_inventory = script_inventory }

local implementations = {}
remote = { interfaces = {} }
if world.freeplay then
  local freeplay = world.freeplay
  implementations.freeplay = {
    get_ship_items = function() return freeplay.ship_items end,
    set_ship_items = function(map) freeplay.ship_items = map end,
    get_ship_parts = function() return freeplay.ship_parts end,
    set_ship_parts = function(parts) freeplay.ship_parts = parts end,
    get_init_ran = function() return freeplay.init_ran end,
    get_disable_crashsite = function() return freeplay.disable_crashsite end,
  }
  remote.interfaces.freeplay = {}
  for name in pairs(implementations.freeplay) do remote.interfaces.freeplay[name] = true end
end
function remote.call(interface, name, ...)
  if not (remote.interfaces[interface] and remote.interfaces[interface][name]) then
    error("Unknown interface or function: " .. tostring(interface) .. "." .. tostring(name))
  end
  return implementations[interface][name](...)
end

-- on_init, an event by name, "set freeplay" (not an event: changes freeplay's state between events, as a scenario or
-- another mod could), or "save and load" (control.lua runs again in a fresh state with storage kept, then on_load).
-- on_player_created adds the player first, as the game does.
function __fire(name, event)
  if name == "on_init" then
    if handlers.__init then handlers.__init() end
    return
  end
  if name == "save and load" then
    for key in pairs(handlers) do handlers[key] = nil end
    for key in pairs(commands_added) do commands_added[key] = nil end
    __control()
    if handlers.__load then handlers.__load() end
    return
  end
  if name == "on_configuration_changed" then
    if handlers.__configuration_changed then handlers.__configuration_changed(event or {}) end
    return
  end
  -- "command" with { name, player_index, parameter }: a console command, as CustomCommandData.
  if name == "command" then
    local added = commands_added[event.name]
    if not added then error("No command " .. tostring(event.name)) end
    added.run({ name = event.name, player_index = event.player_index and math.floor(event.player_index), parameter = event.parameter })
    return
  end
  if name == "set freeplay" then
    for key, value in pairs(event) do world.freeplay[key] = value end
    return
  end
  -- "set" with { path = { keys... }, value }: changes the world between events. Numbers are made integers, so
  -- 1 from JS (a float) indexes the array part.
  if name == "set" then
    local target = world
    local key = function(k) return type(k) == "number" and math.floor(k) or k end
    for i = 1, #event.path - 1 do target = target[key(event.path[i])] end
    target[key(event.path[#event.path])] = event.value
    return
  end
  event = event or {}
  if name == "on_nth_tick" then
    local handler = handlers["nth_tick " .. math.floor(event.nth_tick)]
    if handler then handler(event) end
    return
  end
  event.name = name
  if name == "on_player_created" then add_player(event.player_index) end
  -- GUI events can name the equipment worn by the player ({ worn_equipment = name }), or a piece they aren't wearing
  -- ({ other_equipment = { name, burner = { slot, burning } } }, as in a spare harness): either becomes event.equipment
  if event.worn_equipment then
    local character = players[math.floor(event.player_index)].character
    event.equipment = character.get_inventory("character_armor")[1].grid.find(event.worn_equipment)
  elseif event.other_equipment then
    local other = event.other_equipment
    event.equipment = { name = other.name, valid = true, burner = burner(other.burner or {}) }
  end
  if handlers[name] then handlers[name](event) end
end
`;

/**
 * Runs a mod's control.lua against the mock runtime, then fires `events` in order: [name, event?], where name is 'on_init',
 * an event name ('on_player_created' with { player_index }, 'on_tick', 'on_nth_tick' with { nth_tick }), 'set freeplay'
 * with fields to change in freeplay's state, 'set' with { path, value } to change anything in the world (path as Lua
 * keys, so arrays from 1), 'save and load', 'on_configuration_changed', or 'command' with { name, player_index,
 * parameter } (a console command; player_index left out for the server console). Players can have { name, admin,
 * connected, opened_gui_type }; their chat is world.printed, the server output world.console. A GUI event given
 * { worn_equipment = name } gets the player's worn equipment of that name as event.equipment. `world` sets the game: { settings: { startup setting:
 * value }, items: [item names], fuel_values: { item: joules }, stack_sizes: { item: n } (default 50), qualities:
 * [names] (default the five vanilla ones), entities: [entity
 * names], players: [{ space, character:
 * { pockets: [{ name, quality, count }], armor: { grid: [{ name, energy, max_energy, burner: { slot: { name, quality,
 * count }, burning: { name, quality, remaining } } }] } } }] (there from the start), joining: (the same, for players
 * on_player_created adds, by index), grid_items: [item names that get an equipment grid in a script inventory],
 * grid_full (grid.put fails), ship (freeplay's crashed ship
 * is on the surface), crate_space, no_room, freeplay: { ship_items, ship_parts, init_ran, disable_crashsite } or null }.
 * Returns { world, storage, logs, registered, commands }: the world afterwards (each player's inventory and with_grid,
 * world.crates the mod made with theirs, world.spilled, world.script_inventories_destroyed), the events with a handler
 * at the end, and the console commands added, with their help.
 */
export function runControl(dir, { world = {}, events = [] } = {}) {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  setUpRequire(L, dir);
  push(L, structuredClone(world));
  lua.lua_setglobal(L, to_luastring('__world'));
  check(L, lauxlib.luaL_dostring(L, to_luastring(CONTROL_PRELUDE)), 'control prelude');

  const source = readFileSync(join(dir, 'control.lua'));
  check(L, lauxlib.luaL_loadbuffer(L, source, source.length, to_luastring('@control.lua')), 'loading control.lua');
  lua.lua_setglobal(L, to_luastring('__control'));
  check(L, lauxlib.luaL_dostring(L, to_luastring('__control()')), 'running control.lua');

  for (const [name, event] of events) {
    lua.lua_settop(L, 0);
    lua.lua_getglobal(L, to_luastring('__fire'));
    push(L, name);
    push(L, event ?? null);
    check(L, lua.lua_pcall(L, 2, 0, 0), name);
  }

  const logs = getGlobal(L, '__logs');
  check(L, lauxlib.luaL_dostring(L, to_luastring('__names = __registered(); __command_list = __commands()')), 'listing handlers');
  const registered = getGlobal(L, '__names');
  return {
    world: getGlobal(L, '__world'),
    storage: getGlobal(L, 'storage'),
    logs: Array.isArray(logs) ? logs : [],
    registered: Array.isArray(registered) ? registered : [],
    commands: getGlobal(L, '__command_list') ?? {},
  };
}

/**
 * The prototypes a mod reads from data.raw, as unique { type, name }. Runs the data stage against an empty data.raw with all DLC
 * active and every bool startup setting on, so guarded branches run too. Names built from loops over data.raw itself aren't seen.
 */
export function prototypeLookups(dir) {
  const settings = readSettings(dir);
  const bools = Object.fromEntries(settings.filter((s) => s.type === 'bool-setting').map((s) => [s.name, true]));
  const { lookups } = runDataStage(dir, { settings: startupDefaults(settings, bools), mods: ALL_DLC, track: true });
  const seen = new Map();
  for (const lookup of lookups) seen.set(`${lookup.type}/${lookup.name}`, lookup);
  return [...seen.values()].sort((a, b) => `${a.type}/${a.name}`.localeCompare(`${b.type}/${b.name}`));
}
