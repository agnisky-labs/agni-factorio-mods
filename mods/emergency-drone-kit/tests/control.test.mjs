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

/**
 * A new freeplay game, as it is when mods' on_init runs (freeplay's own on_init has already run). `ship` is the crashed
 * ship freeplay will have made by the time on_tick runs (the mock doesn't run freeplay itself).
 */
function newGame({ disable_crashsite = false, items = ITEMS, entities = [CRATE], ship = true, noFuel = false, ...rest } = {}) {
  return {
    settings: { 'edk-no-fuel': noFuel },
    items,
    entities,
    ship,
    players: [],
    freeplay: { ship_items: { ...VANILLA_SHIP }, ship_parts: [...VANILLA_PARTS], init_ran: false, disable_crashsite },
    ...rest,
  };
}

const created = (index) => ['on_player_created', { player_index: index }];
const tick = ['on_tick'];
const start = [['on_init'], created(1), tick];

test('a new game: a neutral crate by the ship holds the kit, and freeplay\'s ship and wreck pieces are untouched', () => {
  const { world, registered } = runControl(DIR, { world: newGame(), events: start });
  assert.equal(world.crates.length, 1);
  const [crate] = world.crates;
  assert.equal(crate.name, CRATE);
  assert.equal(crate.force, 'neutral');
  assert.deepEqual(crate.position, { x: -5, y: 1 }, '7 tiles below the ship');
  assert.deepEqual(crate.inventory, KIT);
  assert.deepEqual(world.freeplay.ship_items, VANILLA_SHIP);
  assert.deepEqual(world.freeplay.ship_parts, VANILLA_PARTS);
  assert.deepEqual(world.players[0].inventory, {});
  assert.ok(!registered.includes('on_tick'), 'the tick handler is gone once the crate is placed');
});

test('the crate is placed on the tick after the first player is created, not before', () => {
  const { world, registered } = runControl(DIR, { world: newGame(), events: [['on_init'], created(1)] });
  assert.deepEqual(world.crates, {});
  assert.ok(registered.includes('on_tick'));
});

test('a save and load between the player being created and the next tick still places the crate', () => {
  const { world, registered } = runControl(DIR, { world: newGame(), events: [['on_init'], created(1), ['save and load'], tick] });
  assert.deepEqual(world.crates[0].inventory, KIT);
  assert.ok(!registered.includes('on_tick'));
});

test('a save and load once the kit is given registers no tick handler', () => {
  assert.ok(!runControl(DIR, { world: newGame(), events: [...start, ['save and load']] }).registered.includes('on_tick'));
});

test('a crate with less room than the kit (another mod changed stack sizes): the harness and roboport go in first', () => {
  const { world } = runControl(DIR, { world: newGame({ crate_space: 40 }), events: start });
  assert.deepEqual(world.crates[0].inventory, { 'edk-drone-harness': 1, 'edk-harness-roboport': 1, 'construction-robot': 38 });
  assert.deepEqual(world.spilled, [
    { name: 'construction-robot', count: 12 },
    { name: 'coal', count: 10 },
  ]);
});

for (const [why, options, log] of [
  ['no crashed ship (another mod replaced the crash site)', { ship: false }, /no room for the crate/],
  ['no room by the ship', { no_room: true }, /no room for the crate/],
]) {
  test(`${why}: the first player gets the kit`, () => {
    const result = runControl(DIR, { world: newGame(options), events: start });
    assert.deepEqual(result.world.crates, {});
    assert.deepEqual(result.world.players[0].inventory, KIT);
    assert.match(result.logs.join('\n'), log);
  });
}

test('no crate prototype (the vanilla chest it copies is missing): the first player gets the kit', () => {
  const { world } = runControl(DIR, { world: newGame({ entities: [] }), events: start });
  assert.deepEqual(world.crates, {});
  assert.deepEqual(world.players[0].inventory, KIT);
});

test('crash site off: the first player gets the kit, a second player and a respawn get nothing', () => {
  const events = [...start, created(2), tick, ['on_player_respawned', { player_index: 1 }]];
  const { world } = runControl(DIR, { world: newGame({ disable_crashsite: true }), events });
  assert.deepEqual(world.players[0].inventory, KIT);
  assert.deepEqual(world.players[1].inventory, {});
  assert.deepEqual(world.crates, {});
});

test('crash site turned off after on_init (by the scenario or another mod): the first player gets the kit', () => {
  const events = [['on_init'], ['set freeplay', { disable_crashsite: true }], created(1), tick];
  assert.deepEqual(runControl(DIR, { world: newGame(), events }).world.players[0].inventory, KIT);
});

test('crash site off with little room: the harness and roboport go in first, the rest is spilled', () => {
  const world = newGame({ disable_crashsite: true, joining: [{ space: 30 }] });
  const result = runControl(DIR, { world, events: [['on_init'], created(1)] });
  assert.deepEqual(result.world.players[0].inventory, { 'edk-drone-harness': 1, 'edk-harness-roboport': 1, 'construction-robot': 28 });
  assert.deepEqual(result.world.spilled, [
    { name: 'construction-robot', count: 22 },
    { name: 'coal', count: 10 },
  ]);
});

test('added to a game that has started: nothing is given or placed', () => {
  for (const world of [newGame({ freeplay: { ...newGame().freeplay, init_ran: true } }), newGame({ players: [{}] })]) {
    const result = runControl(DIR, { world, events: [['on_init'], created(world.players.length + 1), tick] });
    assert.deepEqual(result.world.crates, {});
    for (const player of result.world.players) assert.deepEqual(player.inventory, {});
  }
});

test('a scenario without freeplay: nothing happens and nothing errors', () => {
  const result = runControl(DIR, { world: newGame({ freeplay: null }), events: start });
  assert.deepEqual(result.world.players[0].inventory, {});
  assert.deepEqual(result.world.crates, {});
  assert.ok(!result.registered.includes('on_tick'));
});

// A player wearing the harness with the roboport in it, its store at `energy` of 10MJ.
const wearing = (energy, name = 'edk-harness-roboport') => ({
  character: { armor: { grid: [{ name, energy, max_energy: 10e6 }] } },
});
const topUp = ['on_nth_tick', { nth_tick: 60 }];

test('"needs no fuel" on: every second, each player wearing the harness has the roboport charged full', () => {
  const players = [wearing(2e6), wearing(9.5e6), {}, { character: {} }, wearing(1e6, 'personal-roboport-equipment')];
  const { world, registered } = runControl(DIR, { world: newGame({ noFuel: true, players }), events: [topUp] });
  assert.ok(registered.includes('nth_tick 60'));
  assert.equal(world.players[0].character.armor.grid[0].energy, 10e6);
  assert.equal(world.players[1].character.armor.grid[0].energy, 10e6);
  assert.equal(world.players[4].character.armor.grid[0].energy, 1e6, 'other roboports are left alone');
});

test('"needs no fuel" off (the default): nothing is charged, and nothing runs every second', () => {
  const { world, registered } = runControl(DIR, { world: newGame({ players: [wearing(2e6)] }), events: [topUp] });
  assert.ok(!registered.some((name) => name.startsWith('nth_tick')));
  assert.equal(world.players[0].character.armor.grid[0].energy, 2e6);
});

test('"needs no fuel" stays on after a save and load', () => {
  const events = [['save and load'], topUp];
  const { world } = runControl(DIR, { world: newGame({ noFuel: true, players: [wearing(0)] }), events });
  assert.equal(world.players[0].character.armor.grid[0].energy, 10e6);
});

test('an item missing from the game (removed by another mod): no kit, and a log line', () => {
  const items = ITEMS.filter((name) => name !== 'edk-harness-roboport');
  const result = runControl(DIR, { world: newGame({ items }), events: start });
  assert.deepEqual(result.world.crates, {});
  assert.deepEqual(result.world.players[0].inventory, {});
  assert.match(result.logs.join('\n'), /no item edk-harness-roboport/);
});
