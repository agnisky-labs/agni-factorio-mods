// The data stage of Emergency Drone Kit against vanilla-like prototypes, base only and with Space Age.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readLocale } from '../../../scripts/lib/locale.mjs';
import { ALL_DLC, readSettings, runDataStage, startupDefaults } from '../../../scripts/lib/lua.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODS = { base: { base: '2.0.0' }, spaceAge: ALL_DLC };
const TINT = { r: 1, g: 0.65, b: 0.3 };
const SETTINGS = readSettings(DIR);

/** The data stage with the settings' defaults, or `settings` over them. */
const run = ({ settings = {}, ...options }) => runDataStage(DIR, { settings: startupDefaults(SETTINGS, settings), ...options });

test('"Harness Roboport needs no fuel" is a startup setting, off by default', () => {
  const setting = SETTINGS.find((s) => s.name === 'edk-no-fuel');
  assert.equal(setting.type, 'bool-setting');
  assert.equal(setting.setting_type, 'startup');
  assert.equal(setting.default_value, false);
});

test('"needs no fuel" off: the "no fuel" icon shows (render_no_power_icon left at its default, true)', () => {
  const { burner } = run({ raw: fixture() }).raw['roboport-equipment']['edk-harness-roboport'];
  assert.equal(burner.render_no_power_icon, undefined);
});

test('"Craftable Drone Harness and Harness Roboport" is a startup setting, off by default', () => {
  const setting = SETTINGS.find((s) => s.name === 'edk-craftable');
  assert.equal(setting.type, 'bool-setting');
  assert.equal(setting.setting_type, 'startup');
  assert.equal(setting.default_value, false);
});

test('"craftable" off (the default): no recipes for the harness or the roboport', () => {
  const { raw } = run({ raw: fixture() });
  assert.equal(raw.recipe?.['edk-drone-harness'], undefined);
  assert.equal(raw.recipe?.['edk-harness-roboport'], undefined);
});

test('"craftable" on: both recipes, from the start, with early materials only, and nothing else differs', () => {
  const off = run({ raw: fixture() }).raw;
  const on = run({ raw: fixture(), settings: { 'edk-craftable': true } }).raw;
  assert.deepEqual(on.recipe['edk-drone-harness'], {
    type: 'recipe',
    name: 'edk-drone-harness',
    enabled: true,
    energy_required: 3,
    ingredients: [{ type: 'item', name: 'iron-plate', amount: 40 }],
    results: [{ type: 'item', name: 'edk-drone-harness', amount: 1 }],
  });
  assert.deepEqual(on.recipe['edk-harness-roboport'], {
    type: 'recipe',
    name: 'edk-harness-roboport',
    enabled: true,
    energy_required: 10,
    ingredients: [
      { type: 'item', name: 'electronic-circuit', amount: 20 },
      { type: 'item', name: 'iron-gear-wheel', amount: 20 },
      { type: 'item', name: 'iron-plate', amount: 10 },
    ],
    results: [{ type: 'item', name: 'edk-harness-roboport', amount: 1 }],
  });
  const { recipe, ...rest } = on;
  assert.deepEqual(rest, off);
});

test('the Harness Roboport item is described by its own text with "needs no fuel" on, and the locale has both', () => {
  const off = run({ raw: fixture() }).raw.item['edk-harness-roboport'];
  const on = run({ raw: fixture(), settings: { 'edk-no-fuel': true } }).raw.item['edk-harness-roboport'];
  assert.equal(off.localised_description, undefined, 'its own [item-description] edk-harness-roboport');
  assert.deepEqual(on.localised_description, ['item-description.edk-harness-roboport-no-fuel']);
  const en = readLocale(DIR).en['item-description'];
  assert.ok(en['edk-harness-roboport'] && en['edk-harness-roboport-no-fuel']);
});

test('"needs no fuel" on: no "no fuel" icon, and otherwise the same', () => {
  const off = run({ raw: fixture() }).raw['roboport-equipment']['edk-harness-roboport'];
  const on = run({ raw: fixture(), settings: { 'edk-no-fuel': true } }).raw['roboport-equipment']['edk-harness-roboport'];
  assert.equal(on.burner.render_no_power_icon, false);
  const without = (r) => ({ ...r, burner: { ...r.burner, render_no_power_icon: undefined } });
  assert.deepEqual(without(on), without(off));
});

// The fields of the vanilla prototypes the mod copies or changes (values from data/base/prototypes/item.lua and
// equipment.lua, Factorio 2.1.25).
function fixture() {
  return {
    armor: {
      'light-armor': {
        type: 'armor',
        name: 'light-armor',
        icon: '__base__/graphics/icons/light-armor.png',
        resistances: [{ type: 'physical', decrease: 3, percent: 20 }],
        subgroup: 'armor',
        order: 'a[light-armor]',
        factoriopedia_simulation: { init: 'x' },
        stack_size: 1,
      },
    },
    'roboport-equipment': {
      'personal-roboport-equipment': {
        type: 'roboport-equipment',
        name: 'personal-roboport-equipment',
        take_result: 'personal-roboport-equipment',
        categories: ['armor'],
        sprite: { filename: '__base__/graphics/equipment/personal-roboport-equipment.png', width: 128, height: 128 },
        shape: { width: 2, height: 2, type: 'full' },
        energy_source: { type: 'electric', buffer_capacity: '35MJ', input_flow_limit: '3500kW', usage_priority: 'secondary-input' },
        charging_energy: '1000kW',
        robot_limit: 10,
        construction_radius: 15,
        charging_station_count: 2,
      },
    },
    container: {
      // The Chest capsule. Vanilla gives it no localised_name; one is set here, as the big wreck has, to check the crate
      // doesn't take another prototype's name (it showed as "Big spaceship wreck" when copied from that wreck).
      'crash-site-chest-1': {
        type: 'container',
        name: 'crash-site-chest-1',
        localised_name: ['entity-name.crash-site-chest-1'],
        icon: '__base__/graphics/icons/crash-site-chest.png',
        flags: ['placeable-neutral', 'player-creation'],
        hidden: true,
        max_health: 350,
        minable: { mining_time: 1 },
        fast_replaceable_group: 'container',
        inventory_size: 48,
      },
    },
    item: {
      'personal-roboport-equipment': {
        type: 'item',
        name: 'personal-roboport-equipment',
        icon: '__base__/graphics/icons/personal-roboport-equipment.png',
        place_as_equipment_result: 'personal-roboport-equipment',
        subgroup: 'utility-equipment',
        order: 'e[robotics]-a[personal-roboport-equipment]',
        stack_size: 20,
      },
    },
  };
}

for (const [variant, mods] of Object.entries(MODS)) {
  describe(variant, () => {
    const vanilla = fixture();
    const { raw } = run({ raw: fixture(), mods });
    const harness = raw.armor['edk-drone-harness'];
    const grid = raw['equipment-grid']?.['edk-harness-grid'];
    const roboport = raw['roboport-equipment']['edk-harness-roboport'];
    const item = raw.item['edk-harness-roboport'];

    test('the grid is 2x2 and only takes the harness category', () => {
      assert.ok(raw['equipment-category']['edk-harness']);
      assert.deepEqual([grid.width, grid.height], [2, 2]);
      assert.deepEqual(grid.equipment_categories, ['edk-harness']);
    });

    test('the Drone Harness has the grid, no resistances and no inventory bonus', () => {
      assert.equal(harness.equipment_grid, 'edk-harness-grid');
      assert.equal(harness.resistances, undefined);
      assert.equal(harness.inventory_size_bonus, undefined);
      assert.equal(harness.factoriopedia_simulation, undefined);
      assert.deepEqual(harness.icons, [{ icon: '__base__/graphics/icons/light-armor.png', tint: TINT }]);
      assert.equal(harness.icon, undefined);
    });

    test('the Harness Roboport fits only the harness grid, burns fuel, and holds 50 robots', () => {
      assert.deepEqual(roboport.categories, ['edk-harness']);
      assert.equal(roboport.take_result, 'edk-harness-roboport');
      // auto_refuel off: the burner never takes fuel by itself; control.lua tops up the fuel the player put in its slot.
      // A quarter of each fuel's energy: it burns four times as fast as in a vanilla burner
      assert.deepEqual(roboport.burner, {
        type: 'burner',
        fuel_categories: ['chemical'],
        fuel_inventory_size: 1,
        auto_refuel: false,
        effectivity: 0.25,
      });
      assert.equal(roboport.power, '750kW');
      assert.equal(roboport.energy_source.buffer_capacity, '35MJ');
      assert.equal(roboport.spawn_minimum, '1MJ');
      assert.equal(roboport.robot_limit, 50);
      assert.equal(roboport.charging_station_count, 4);
      assert.equal(roboport.charging_energy, '500kW');
      assert.equal(roboport.construction_radius, 10);
      assert.deepEqual(roboport.sprite.tint, TINT);
    });

    test('the Harness Roboport item places the equipment', () => {
      assert.equal(item.place_as_equipment_result, 'edk-harness-roboport');
      assert.deepEqual(item.icons, [{ icon: '__base__/graphics/icons/personal-roboport-equipment.png', tint: TINT }]);
    });

    test('the Crashed Supply Crate is the Chest capsule with its own name, 6 slots, no bar and no fast-replace', () => {
      const crate = raw.container['edk-supply-crate'];
      assert.equal(crate.localised_name, undefined, 'named by [entity-name] edk-supply-crate, not the copied prototype');
      assert.equal(crate.inventory_size, 6);
      assert.equal(crate.inventory_type, 'normal');
      assert.equal(crate.fast_replaceable_group, undefined);
      assert.equal(crate.icon, '__base__/graphics/icons/crash-site-chest.png');
      assert.deepEqual(crate.minable, { mining_time: 1 });
    });

    test('the vanilla prototypes are unchanged', () => {
      assert.deepEqual(raw.container['crash-site-chest-1'], vanilla.container['crash-site-chest-1']);
      assert.deepEqual(raw.armor['light-armor'], vanilla.armor['light-armor']);
      assert.deepEqual(raw['roboport-equipment']['personal-roboport-equipment'], vanilla['roboport-equipment']['personal-roboport-equipment']);
      assert.deepEqual(raw.item['personal-roboport-equipment'], vanilla.item['personal-roboport-equipment']);
    });
  });
}

test('an icons list is tinted layer by layer', () => {
  const raw = fixture();
  raw.armor['light-armor'].icons = [{ icon: 'a.png' }, { icon: 'b.png', icon_size: 32 }];
  const harness = run({ raw }).raw.armor['edk-drone-harness'];
  assert.deepEqual(harness.icons, [{ icon: 'a.png', tint: TINT }, { icon: 'b.png', icon_size: 32, tint: TINT }]);
});

for (const [type, name] of [
  ['armor', 'light-armor'],
  ['roboport-equipment', 'personal-roboport-equipment'],
  ['item', 'personal-roboport-equipment'],
]) {
  test(`without the vanilla ${type} ${name}, nothing is added`, () => {
    const raw = fixture();
    delete raw[type][name];
    const result = run({ raw });
    assert.equal(result.raw.armor?.['edk-drone-harness'], undefined);
    assert.equal(result.raw['roboport-equipment']?.['edk-harness-roboport'], undefined);
    assert.equal(result.raw['equipment-grid'], undefined);
    assert.match(result.logs.join('\n'), /not added/);
  });
}

test('without the vanilla Chest capsule, the kit is still added but the crate is not', () => {
  const raw = fixture();
  delete raw.container['crash-site-chest-1'];
  const result = run({ raw });
  assert.ok(result.raw.armor['edk-drone-harness']);
  assert.equal(result.raw.container?.['edk-supply-crate'], undefined);
  assert.match(result.logs.join('\n'), /goes to the first player/);
});

test('every prototype the mod adds has an English name', () => {
  const en = readLocale(DIR).en;
  assert.ok(en['entity-name']['edk-supply-crate']);
  assert.ok(en['item-name']['edk-drone-harness']);
  assert.ok(en['item-name']['edk-harness-roboport']);
  assert.ok(en['equipment-name']['edk-harness-roboport']);
});
