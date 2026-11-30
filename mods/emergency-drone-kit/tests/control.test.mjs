// control.lua against a mock of the runtime and of freeplay's remote interface (scripts/lib/lua.mjs, runControl).
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runControl } from '../../../scripts/lib/lua.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const CRATE = 'edk-supply-crate';
const ITEMS = ['edk-drone-harness', 'edk-harness-roboport', 'construction-robot', 'coal', 'firearm-magazine', 'iron-plate'];
const KIT = { 'edk-drone-harness': 1, 'edk-harness-roboport': 1, 'construction-robot': 50, coal: 10 };
const VANILLA_SHIP = { 'firearm-magazine': 8 };
const VANILLA_PARTS = [{ name: 'crash-site-spaceship-wreck-big-1' }, { name: 'crash-site-spaceship-wreck-big-2' }];
const CRATE_PART = { name: CRATE, angle_deviation: 0.1, max_distance: 25, min_separation: 2, explosion_count: 1, fire_count: 1 };

/**
 * A new freeplay game, as it is when mods' on_init runs (freeplay's own on_init has already run). `crate` is the crate
 * freeplay will have placed by the time on_tick runs (the mock doesn't run freeplay itself).
 */
function newGame({ disable_crashsite = false, items = ITEMS, entities = [CRATE], crate = { space: 1000 } } = {}) {
  return {
    items,
    entities,
    players: [],
    crates: crate ? [{ name: CRATE, ...crate }] : [],
    freeplay: { ship_items: { ...VANILLA_SHIP }, ship_parts: [...VANILLA_PARTS], init_ran: false, disable_crashsite },
  };
}

const created = (index) => ['on_player_created', { player_index: index }];
const tick = ['on_tick'];

test('a new game: the crate is added to the wreck pieces, the ship is left alone, and the crate gets the kit', () => {
  const { world, registered } = runControl(DIR, { world: newGame(), events: [['on_init'], created(1), tick] });
  assert.deepEqual(world.freeplay.ship_parts, [...VANILLA_PARTS, CRATE_PART]);
  assert.deepEqual(world.freeplay.ship_items, VANILLA_SHIP);
  assert.deepEqual(world.crates[0].inventory, KIT);
  assert.deepEqual(world.players[0].inventory, {});
  assert.ok(!registered.includes('on_tick'), 'the tick handler is gone once the crate is filled');
});

test('the crate is filled on the tick after the first player is created, not before', () => {
  const { world, registered } = runControl(DIR, { world: newGame(), events: [['on_init'], created(1)] });
  assert.deepEqual(world.crates[0].inventory, {});
  assert.ok(registered.includes('on_tick'));
});

test('a save and load between the player being created and the next tick still fills the crate', () => {
  const events = [['on_init'], created(1), ['save and load'], tick];
  const { world, registered } = runControl(DIR, { world: newGame(), events });
  assert.deepEqual(world.crates[0].inventory, KIT);
  assert.ok(!registered.includes('on_tick'));
});

test('a save and load once the kit is given registers no tick handler', () => {
  const events = [['on_init'], created(1), tick, ['save and load']];
  assert.ok(!runControl(DIR, { world: newGame(), events }).registered.includes('on_tick'));
});

test('wreck pieces another mod added are kept', () => {
  const world = newGame();
  world.freeplay.ship_parts.push({ name: 'other-mod-wreck' });
  const result = runControl(DIR, { world, events: [['on_init']] });
  assert.deepEqual(result.world.freeplay.ship_parts, [...VANILLA_PARTS, { name: 'other-mod-wreck' }, CRATE_PART]);
});

test('freeplay debris already in the crate: the harness and roboport go in first, the rest is spilled beside it', () => {
  // 40 items of room left: the harness, the roboport and 38 robots fit.
  const { world } = runControl(DIR, { world: newGame({ crate: { space: 40 } }), events: [['on_init'], created(1), tick] });
  assert.deepEqual(world.crates[0].inventory, { 'edk-drone-harness': 1, 'edk-harness-roboport': 1, 'construction-robot': 38 });
  assert.deepEqual(world.spilled, [
    { name: 'construction-robot', count: 12 },
    { name: 'coal', count: 10 },
  ]);
});

test('no crate at the crash site (another mod replaced the pieces): the first player gets the kit', () => {
  const { world, logs } = runControl(DIR, { world: newGame({ crate: null }), events: [['on_init'], created(1), tick] });
  assert.deepEqual(world.players[0].inventory, KIT);
  assert.match(logs.join('\n'), /no Crashed Supply Crate/);
});

test('crash site off: the first player gets the kit, a second player and a respawn get nothing', () => {
  const events = [['on_init'], created(1), tick, created(2), tick, ['on_player_respawned', { player_index: 1 }]];
  const { world } = runControl(DIR, { world: newGame({ disable_crashsite: true }), events });
  assert.deepEqual(world.players[0].inventory, KIT);
  assert.deepEqual(world.players[1].inventory, {});
  assert.deepEqual(world.crates[0].inventory, {});
});

test('crash site turned off after on_init (by the scenario or another mod): the first player gets the kit', () => {
  const events = [['on_init'], ['set freeplay', { disable_crashsite: true }], created(1), tick];
  const { world } = runControl(DIR, { world: newGame(), events });
  assert.deepEqual(world.players[0].inventory, KIT);
});

test('crash site off with little room: the harness and roboport go in first, the rest is spilled', () => {
  const world = { ...newGame({ disable_crashsite: true }), joining: [{ space: 30 }] };
  const result = runControl(DIR, { world, events: [['on_init'], created(1)] });
  assert.deepEqual(result.world.players[0].inventory, { 'edk-drone-harness': 1, 'edk-harness-roboport': 1, 'construction-robot': 28 });
  assert.deepEqual(result.world.spilled, [
    { name: 'construction-robot', count: 22 },
    { name: 'coal', count: 10 },
  ]);
});

test('no crate prototype (the vanilla wreck it copies is missing): the wreck pieces are unchanged, the player gets the kit', () => {
  const { world } = runControl(DIR, { world: newGame({ entities: [], crate: null }), events: [['on_init'], created(1), tick] });
  assert.deepEqual(world.freeplay.ship_parts, VANILLA_PARTS);
  assert.deepEqual(world.players[0].inventory, KIT);
});

test('added to a game that has started: nothing is given or changed', () => {
  for (const world of [
    { ...newGame(), freeplay: { ...newGame().freeplay, init_ran: true } },
    { ...newGame(), players: [{}] },
  ]) {
    const result = runControl(DIR, { world, events: [['on_init'], created(world.players.length + 1), tick] });
    assert.deepEqual(result.world.freeplay.ship_parts, VANILLA_PARTS);
    assert.deepEqual(result.world.crates[0].inventory, {});
    for (const player of result.world.players) assert.deepEqual(player.inventory, {});
  }
});

test('a scenario without freeplay: nothing happens and nothing errors', () => {
  const world = { ...newGame(), freeplay: null };
  const result = runControl(DIR, { world, events: [['on_init'], created(1), tick] });
  assert.deepEqual(result.world.players[0].inventory, {});
  assert.ok(!result.registered.includes('on_tick'));
});

test('an item missing from the game (removed by another mod): no kit, and a log line', () => {
  const items = ITEMS.filter((name) => name !== 'edk-harness-roboport');
  const result = runControl(DIR, { world: newGame({ items }), events: [['on_init'], created(1), tick] });
  assert.deepEqual(result.world.freeplay.ship_parts, VANILLA_PARTS);
  assert.deepEqual(result.world.crates[0].inventory, {});
  assert.match(result.logs.join('\n'), /no item edk-harness-roboport/);
});
