// control.lua against a mock of the runtime and of freeplay's remote interface (scripts/lib/lua.mjs, runControl).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readLocale } from '../../../scripts/lib/locale.mjs';
import { runControl } from '../../../scripts/lib/lua.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const CRATE = 'edk-supply-crate';
const ITEMS = ['edk-drone-harness', 'edk-harness-roboport', 'construction-robot', 'coal', 'firearm-magazine', 'iron-plate'];
// The kit: the harness, ready to wear, and the robots.
const KIT = { 'edk-drone-harness': 1, 'construction-robot': 50 };
// What the harness holds: the roboport in its grid, with 10 coal in its fuel slot.
const READY = [{ name: 'edk-drone-harness', equipment: [{ name: 'edk-harness-roboport', fuel: { name: 'coal', count: 10 } }] }];
const VANILLA_SHIP = { 'firearm-magazine': 8 };
const VANILLA_PARTS = [{ name: 'crash-site-spaceship-wreck-big-1' }, { name: 'crash-site-spaceship-wreck-big-2' }];

/**
 * A new freeplay game, as it is when mods' on_init runs (freeplay's own on_init has already run). `ship` is the crashed
 * ship freeplay will have made by the time on_tick runs (the mock doesn't run freeplay itself).
 */
function newGame({ disable_crashsite = false, items = ITEMS, entities = [CRATE], ship = true, noFuel = false, ...rest } = {}) {
  return {
    settings: { 'edk-no-fuel': noFuel },
    fuel_values: { wood: 2e6, coal: 4e6, 'solid-fuel': 12e6 },
    items: [...items, 'wood', 'solid-fuel'],
    grid_items: ['edk-drone-harness'],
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
  assert.deepEqual(crate.with_grid, READY, 'the harness is ready to wear: roboport fitted, coal in its slot');
  assert.equal(world.script_inventories_destroyed, 1, 'the inventory it was put together in is destroyed');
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

test('a crate with less room than the kit (another mod changed stack sizes): the harness goes in first', () => {
  const { world } = runControl(DIR, { world: newGame({ crate_space: 40 }), events: start });
  assert.deepEqual(world.crates[0].inventory, { 'edk-drone-harness': 1, 'construction-robot': 39 });
  assert.deepEqual(world.crates[0].with_grid, READY);
  assert.deepEqual(world.spilled, [{ name: 'construction-robot', count: 11 }]);
});

test('"needs no fuel" on: the harness comes with the roboport fitted and its fuel slot empty', () => {
  const { world } = runControl(DIR, { world: newGame({ noFuel: true }), events: start });
  assert.deepEqual(world.crates[0].with_grid, [{ name: 'edk-drone-harness', equipment: [{ name: 'edk-harness-roboport' }] }]);
  assert.deepEqual(world.crates[0].inventory, KIT);
});

test('the roboport does not fit the harness (another mod changed the grid): it comes as a separate item', () => {
  const { world } = runControl(DIR, { world: newGame({ grid_full: true }), events: start });
  assert.deepEqual(world.crates[0].inventory, { ...KIT, 'edk-harness-roboport': 1 });
  // An empty Lua table comes back as {}.
  assert.deepEqual(world.crates[0].with_grid, [{ name: 'edk-drone-harness', equipment: {} }]);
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

test('multiplayer: the first player\'s kit is in the crate, every player who joins later gets one in their inventory', () => {
  const events = [...start, created(2), tick, created(3), tick];
  const { world } = runControl(DIR, { world: newGame(), events });
  assert.equal(world.crates.length, 1, 'one crate, for the first player');
  assert.deepEqual(world.crates[0].inventory, KIT);
  assert.deepEqual(world.players[0].inventory, {});
  assert.deepEqual(world.players[1].inventory, KIT);
  assert.deepEqual(world.players[1].with_grid, READY, 'a later player\'s harness is ready to wear too');
  assert.deepEqual(world.players[2].inventory, KIT);
});

test('a player joining in the same tick as the first still gets their own kit in their inventory', () => {
  const events = [['on_init'], created(1), created(2), tick];
  const { world } = runControl(DIR, { world: newGame(), events });
  assert.deepEqual(world.crates[0].inventory, KIT);
  assert.deepEqual(world.players[1].inventory, KIT);
});

test('respawning gives no second kit (and rejoining raises no on_player_created)', () => {
  const events = [...start, created(2), ['on_player_respawned', { player_index: 2 }], ['on_player_respawned', { player_index: 1 }]];
  const { world } = runControl(DIR, { world: newGame(), events });
  assert.deepEqual(world.players[1].inventory, KIT);
  assert.deepEqual(world.players[0].inventory, {});
});

test('a later player with a full inventory: what does not fit is spilled at their feet', () => {
  const world = newGame({ joining: [undefined, { space: 30 }] });
  const result = runControl(DIR, { world, events: [...start, created(2)] });
  assert.deepEqual(result.world.players[1].inventory, { 'edk-drone-harness': 1, 'construction-robot': 29 });
  assert.deepEqual(result.world.spilled, [{ name: 'construction-robot', count: 21 }]);
});

test('a later player with no room at all: the ready harness itself is spilled, not lost', () => {
  const world = newGame({ joining: [undefined, { space: 0 }] });
  const result = runControl(DIR, { world, events: [...start, created(2)] });
  assert.deepEqual(result.world.spilled, [{ name: 'edk-drone-harness', count: 1 }, { name: 'construction-robot', count: 50 }]);
});

test('crash site off: every player gets the kit in their inventory, and no crate is placed', () => {
  const events = [...start, created(2), tick, ['on_player_respawned', { player_index: 1 }]];
  const { world } = runControl(DIR, { world: newGame({ disable_crashsite: true }), events });
  assert.deepEqual(world.players[0].inventory, KIT);
  assert.deepEqual(world.players[1].inventory, KIT);
  assert.deepEqual(world.crates, {});
});

test('crash site turned off after on_init (by the scenario or another mod): the first player gets the kit', () => {
  const events = [['on_init'], ['set freeplay', { disable_crashsite: true }], created(1), tick];
  assert.deepEqual(runControl(DIR, { world: newGame(), events }).world.players[0].inventory, KIT);
});

test('crash site off with little room: the harness goes in first, the rest is spilled', () => {
  const world = newGame({ disable_crashsite: true, joining: [{ space: 30 }] });
  const result = runControl(DIR, { world, events: [['on_init'], created(1)] });
  assert.deepEqual(result.world.players[0].inventory, { 'edk-drone-harness': 1, 'construction-robot': 29 });
  assert.deepEqual(result.world.players[0].with_grid, READY);
  assert.deepEqual(result.world.spilled, [{ name: 'construction-robot', count: 21 }]);
});

test('added to a game that has started: nothing is given or placed, to anyone who joins later either', () => {
  for (const world of [newGame({ freeplay: { ...newGame().freeplay, init_ran: true } }), newGame({ players: [{}] })]) {
    const next = world.players.length + 1;
    const result = runControl(DIR, { world, events: [['on_init'], created(next), tick, created(next + 1), tick] });
    assert.deepEqual(result.world.crates, {});
    for (const player of result.world.players) assert.deepEqual(player.inventory, {});
  }
});

test('a scenario without freeplay: nothing happens and nothing errors, for any player', () => {
  const result = runControl(DIR, { world: newGame({ freeplay: null }), events: [...start, created(2), tick] });
  assert.deepEqual(result.world.players[0].inventory, {});
  assert.deepEqual(result.world.players[1].inventory, {});
  assert.deepEqual(result.world.crates, {});
  assert.ok(!result.registered.includes('on_tick'));
});

/**
 * A player wearing the harness with the roboport in it: its store at `energy` of 35MJ, its fuel slot (`slot`, or empty)
 * and pockets.
 */
const wearing = ({ energy = 0, slot, burning, pockets = [], name = 'edk-harness-roboport' } = {}) => ({
  character: { pockets, armor: { grid: [{ name, energy, max_energy: 35e6, burner: { slot, burning } }] } },
});
const second = ['on_nth_tick', { nth_tick: 60 }];
const roboport = (world, i = 0) => world.players[i].character.armor.grid[0];
const pocket = (world, item, i = 0) => world.players[i].character.pockets.find((p) => p.name === item)?.count ?? 0;

test('every second, the fuel slot is topped up to 5 with the fuel already in it, from the pockets', () => {
  const pockets = [{ name: 'wood', count: 20 }, { name: 'coal', count: 50 }, { name: 'solid-fuel', count: 10 }];
  const { world, registered } = runControl(DIR, {
    world: newGame({ players: [wearing({ slot: { name: 'wood', count: 2 }, pockets })] }),
    events: [second],
  });
  assert.ok(registered.includes('nth_tick 60'));
  assert.deepEqual(roboport(world).burner.slot, { name: 'wood', count: 5 });
  assert.equal(pocket(world, 'wood'), 17);
  assert.equal(pocket(world, 'coal'), 50, 'a fuel not in the slot is never taken');
  assert.equal(pocket(world, 'solid-fuel'), 10);
});

// Player 1's harness, changed between seconds: its fuel slot, and their first pocket stack (the lists themselves are
// kept, as the mock's inventories hold them).
const slotPath = ['players', 1, 'character', 'armor', 'grid', 1, 'burner', 'slot'];
const setSlot = (slot) => ['set', { path: slotPath, value: slot }];
const burningPath = ['players', 1, 'character', 'armor', 'grid', 1, 'burner', 'burning'];
const setBurning = (burning) => ['set', { path: burningPath, value: burning }];
const setPockets = (stack) => ['set', { path: ['players', 1, 'character', 'pockets', 1], value: stack }];
// The roboport's own window, opened and closed by player 1
const openWindow = [
  ['set', { path: ['players', 1, 'opened_gui_type'], value: 'equipment' }],
  ['on_gui_opened', { player_index: 1, gui_type: 'equipment', worn_equipment: 'edk-harness-roboport' }],
];
const closeWindow = [
  ['set', { path: ['players', 1, 'opened_gui_type'], value: null }],
  ['on_gui_closed', { player_index: 1, gui_type: 'equipment', worn_equipment: 'edk-harness-roboport' }],
];

test('a harness put on with an empty slot is left empty until the player puts fuel in', () => {
  const pockets = [{ name: 'coal', count: 50 }];
  const { world } = runControl(DIR, { world: newGame({ players: [wearing({ pockets })] }), events: [second, second] });
  assert.equal(roboport(world).burner.slot, undefined);
  assert.equal(pocket(world, 'coal'), 50);
});

test('the burner used the slot up (any number of pieces, as fast fuels burn several a second): refilled', () => {
  const pockets = [{ name: 'spoilage', count: 40 }];
  const players = [wearing({ slot: { name: 'spoilage', count: 5 }, pockets })];
  const events = [second, setSlot(null), second];
  const { world } = runControl(DIR, { world: newGame({ players, items: [...ITEMS, 'spoilage'] }), events });
  assert.deepEqual(roboport(world).burner.slot, { name: 'spoilage', quality: 'normal', count: 5 });
  assert.equal(pocket(world, 'spoilage'), 35, 'the slot started full, so only the refill took any');
});

test('the slot ran dry with none in the pockets: it is refilled once the player has some again', () => {
  const players = [wearing({ slot: { name: 'coal', count: 1 } })];
  const events = [second, setSlot(null), second, second, setPockets({ name: 'coal', count: 20 }), second];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot.count, 5);
  assert.equal(pocket(world, 'coal'), 15);
});

test('the player empties the slot in its window and closes it: it stays empty, for good', () => {
  const players = [wearing({ slot: { name: 'coal', count: 5 } })];
  const events = [
    second,
    ...openWindow,
    setSlot(null),
    setPockets({ name: 'coal', count: 5 }), // the coal went back to their pockets
    second, // still open: the empty slot waits
    ...closeWindow,
    second,
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot, undefined);
  assert.equal(pocket(world, 'coal'), 5);
});

test('the player puts a different fuel in its window: that fuel is topped up from then on', () => {
  const pockets = [{ name: 'wood', count: 20 }, { name: 'coal', count: 20 }];
  const players = [wearing({ slot: { name: 'coal', count: 5 }, pockets })];
  const events = [
    ...openWindow,
    setSlot({ name: 'wood', count: 1 }),
    ...closeWindow,
    setSlot(null), // the burner used it up
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.deepEqual(roboport(world).burner.slot, { name: 'wood', quality: 'normal', count: 5 });
  assert.equal(pocket(world, 'wood'), 15);
  assert.equal(pocket(world, 'coal'), 20);
});

test('one piece put in an empty, idle roboport is burned at once: it still counts as the fuel chosen', () => {
  const players = [wearing({ pockets: [{ name: 'coal', count: 20 }] })];
  const events = [
    ...openWindow, // empty slot, nothing burning
    setBurning({ name: 'coal', remaining: 4e6 - 10e3 }), // the piece put in went straight into the burner
    ...closeWindow,
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot.count, 5);
  assert.equal(pocket(world, 'coal'), 15);
});

test('switching to one piece of another fuel, burned at once: the new fuel is the one chosen', () => {
  const pockets = [{ name: 'wood', count: 20 }, { name: 'coal', count: 20 }];
  const players = [wearing({ slot: { name: 'coal', count: 5 }, burning: { name: 'coal', remaining: 2e6 }, pockets })];
  const events = [
    ...openWindow,
    setSlot(null), // the coal taken out, one wood put in, and the burner took the wood straight away
    setBurning({ name: 'wood', remaining: 2e6 - 10e3 }),
    ...closeWindow,
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot.name, 'wood');
  assert.equal(pocket(world, 'coal'), 20);
});

test('emptying the slot while the burner takes another piece of the same fuel: still stopped', () => {
  const players = [wearing({ slot: { name: 'coal', count: 5 }, burning: { name: 'coal', remaining: 1e6 } })];
  const events = [
    ...openWindow,
    setBurning({ name: 'coal', remaining: 4e6 - 10e3 }), // the burner took one of the 5
    setSlot(null), // and the player took the other 4 out
    setPockets({ name: 'coal', count: 4 }),
    ...closeWindow,
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot, undefined);
  assert.equal(pocket(world, 'coal'), 4);
});

test('opening and closing the window of a slot that ran dry only looks: the choice stays, and it refills later', () => {
  const players = [wearing({ slot: { name: 'coal', count: 1 } })];
  const events = [
    second, // coal is the choice
    setSlot(null), // the burner used the last piece, none in the pockets
    second,
    ...openWindow, // the player looks why the robots stopped
    ...closeWindow,
    setPockets({ name: 'coal', count: 20 }), // and mines some coal
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot.count, 5);
  assert.equal(pocket(world, 'coal'), 15);
});

test('the window of a spare harness\'s roboport changes nothing for the worn one', () => {
  const players = [wearing({ slot: { name: 'coal', count: 5 }, pockets: [{ name: 'coal', count: 20 }] })];
  const spare = { name: 'edk-harness-roboport', burner: {} }; // an empty slot
  const events = [
    second,
    ['on_gui_opened', { player_index: 1, gui_type: 'equipment', other_equipment: spare }],
    ['on_gui_closed', { player_index: 1, gui_type: 'equipment', other_equipment: spare }],
    setSlot(null), // the worn one's burner used its slot up
    second,
  ];
  const { world, storage } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot.count, 5, 'still refilled with coal');
  assert.deepEqual(storage.fuel_window, {});
});

test('dying or leaving with the window open settles it as if closed: an emptied slot stays empty', () => {
  for (const event of ['on_player_died', 'on_player_left_game']) {
    const players = [wearing({ slot: { name: 'coal', count: 5 }, pockets: [{ name: 'coal', count: 20 }] })];
    const events = [
      second, // coal is the choice
      ...openWindow,
      setSlot(null), // the player took the coal out
      [event, { player_index: 1 }], // and left (or died) with the window open
      second,
    ];
    const { world, storage } = runControl(DIR, { world: newGame({ players }), events });
    assert.deepEqual(storage.fuel_window, {}, event);
    assert.equal(roboport(world).burner.slot, undefined, `${event}: not refilled`);
    assert.equal(pocket(world, 'coal'), 20, event);
  }
});

test('dying or leaving with the window open and no harness left just forgets the window', () => {
  const players = [wearing({ slot: { name: 'coal', count: 5 } })];
  const events = [
    ...openWindow,
    ['set', { path: ['players', 1, 'character', 'armor'], value: null }],
    ['on_player_died', { player_index: 1 }],
  ];
  const { storage } = runControl(DIR, { world: newGame({ players }), events });
  assert.deepEqual(storage.fuel_window, {});
});

test('a player removed from the game leaves no fuel state behind', () => {
  const players = [wearing({ slot: { name: 'coal', count: 5 } })];
  const events = [second, ...openWindow, ['on_player_removed', { player_index: 1 }]];
  const { storage } = runControl(DIR, { world: newGame({ players }), events });
  assert.deepEqual(storage.fuel_choice, {});
  assert.deepEqual(storage.fuel_window, {});
});

test('the window closed without on_gui_closed (the player died or left): taken as closed at the next check', () => {
  const players = [wearing({ slot: { name: 'coal', count: 5 }, pockets: [{ name: 'coal', count: 20 }] })];
  const events = [
    ...openWindow,
    setSlot(null),
    ['set', { path: ['players', 1, 'opened_gui_type'], value: null }], // no on_gui_closed
    second,
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot, undefined, 'empty when it closed, so it stays empty');
});

test('another harness put on: its own slot decides, not the fuel chosen for the last one', () => {
  const players = [wearing({ slot: { name: 'coal', count: 5 }, pockets: [{ name: 'coal', count: 20 }] })];
  const events = [
    second, // coal is the choice for the first harness
    ['on_player_armor_inventory_changed', { player_index: 1 }],
    setSlot(null), // the harness now worn has an empty slot
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot, undefined);
  assert.equal(pocket(world, 'coal'), 20);
});

test('a chosen fuel whose mod was removed is dropped, not a crash', () => {
  const players = [wearing({ slot: { name: 'modded-fuel', count: 5 }, pockets: [{ name: 'modded-fuel', count: 20 }] })];
  const events = [second, setSlot(null), second];
  // The fuel isn't in the game (its mod was removed), though the slot and pockets still name it
  const world = newGame({ players, items: ITEMS.filter((name) => name !== 'modded-fuel') });
  const result = runControl(DIR, { world, events });
  assert.equal(roboport(result.world).burner.slot, undefined);
  assert.equal(pocket(result.world, 'modded-fuel'), 20);
});

test('a fuel that stacks to 1 (nuclear fuel): nothing is taken that the slot can\'t hold, so nothing is lost', () => {
  const pockets = [{ name: 'nuclear-fuel', count: 5 }];
  const players = [wearing({ slot: { name: 'nuclear-fuel', count: 1 }, pockets })];
  const world = { ...newGame({ players }), stack_sizes: { 'nuclear-fuel': 1 }, items: [...ITEMS, 'nuclear-fuel'] };
  const result = runControl(DIR, { world, events: [second, second, second] });
  assert.equal(roboport(result.world).burner.slot.count, 1);
  assert.equal(pocket(result.world, 'nuclear-fuel'), 5);
});

test('the same quality is topped up, not another one', () => {
  const pockets = [{ name: 'coal', quality: 'normal', count: 50 }, { name: 'coal', quality: 'rare', count: 3 }];
  const slot = { name: 'coal', quality: 'rare', count: 1 };
  const { world } = runControl(DIR, { world: newGame({ players: [wearing({ slot, pockets })] }), events: [second] });
  assert.deepEqual(roboport(world).burner.slot, { name: 'coal', quality: 'rare', count: 4 });
  assert.equal(world.players[0].character.pockets[0].count, 50);
});

test('a full slot, or none of that fuel left in the pockets, takes nothing', () => {
  const players = [
    wearing({ slot: { name: 'coal', count: 5 }, pockets: [{ name: 'coal', count: 50 }] }),
    wearing({ slot: { name: 'coal', count: 1 }, pockets: [{ name: 'wood', count: 50 }] }),
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events: [second] });
  assert.equal(roboport(world, 0).burner.slot.count, 5);
  assert.equal(pocket(world, 'coal', 0), 50);
  assert.equal(roboport(world, 1).burner.slot.count, 1);
  assert.equal(pocket(world, 'wood', 1), 50);
});

test('players without the harness or the roboport are skipped, and other roboports left alone', () => {
  const players = [{}, { character: {} }, wearing({ slot: { name: 'coal', count: 1 }, pockets: [{ name: 'coal', count: 9 }], name: 'personal-roboport-equipment' })];
  const { world } = runControl(DIR, { world: newGame({ players }), events: [second] });
  assert.equal(roboport(world, 2).burner.slot.count, 1);
});

test('"needs no fuel" on: each second the store gets what the burner would give (750kW), up to full, and no fuel is taken', () => {
  const pockets = [{ name: 'coal', count: 50 }];
  const players = [wearing({ energy: 2e6, slot: { name: 'coal', count: 1 }, pockets }), wearing({ energy: 34.9e6 })];
  const { world } = runControl(DIR, { world: newGame({ noFuel: true, players }), events: [second, second] });
  assert.equal(roboport(world, 0).energy, 3.5e6);
  assert.equal(roboport(world, 1).energy, 35e6);
  assert.equal(pocket(world, 'coal'), 50);
  assert.equal(roboport(world, 0).burner.slot.count, 1);
});

test('"needs no fuel" stays on after a save and load', () => {
  const events = [['save and load'], second];
  const { world } = runControl(DIR, { world: newGame({ noFuel: true, players: [wearing()] }), events });
  assert.equal(roboport(world).energy, 750e3);
});

// /edk-kit. Players with a character, so they can get a kit.
const admin = (name) => ({ name, admin: true, character: {} });
const member = (name) => ({ name, character: {} });
const kitCommand = (player_index, parameter) => ['command', { name: 'edk-kit', player_index, parameter }];
const printed = (world, i) => world.printed.filter((p) => p.player === i).map((p) => p.message);

test('/edk-kit: an admin gives themselves a kit, ready to wear', () => {
  const { world } = runControl(DIR, { world: newGame({ players: [admin('Ada')] }), events: [kitCommand(1)] });
  assert.deepEqual(world.players[0].inventory, KIT);
  assert.deepEqual(world.players[0].with_grid, READY);
  assert.deepEqual(printed(world, 1), [['edk.command-given', 'Ada']]);
});

test('/edk-kit <name>: an admin gives a kit to another player, found by name', () => {
  const players = [admin('Ada'), member('Bo')];
  const { world } = runControl(DIR, { world: newGame({ players }), events: [kitCommand(1, '  Bo ')] });
  assert.deepEqual(world.players[0].inventory, {});
  assert.deepEqual(world.players[1].inventory, KIT);
  assert.deepEqual(printed(world, 1), [['edk.command-given', 'Bo']]);
});

test('/edk-kit: a player who is not an admin is refused, and nothing is given', () => {
  const players = [member('Bo'), member('Cy')];
  const { world } = runControl(DIR, { world: newGame({ players }), events: [kitCommand(1), kitCommand(1, 'Cy')] });
  assert.deepEqual(world.players[0].inventory, {});
  assert.deepEqual(world.players[1].inventory, {});
  assert.deepEqual(printed(world, 1), [['edk.command-not-admin'], ['edk.command-not-admin']]);
});

test('/edk-kit from the server console: needs a name, and answers on the server output', () => {
  const { world } = runControl(DIR, { world: newGame({ players: [member('Bo')] }), events: [kitCommand(), kitCommand(undefined, 'Bo')] });
  assert.deepEqual(world.players[0].inventory, KIT);
  assert.deepEqual(world.console, [['edk.command-name-a-player'], ['edk.command-given', 'Bo']]);
});

test('/edk-kit: an unknown name, or a player who is offline or has no character, gets nothing and a message', () => {
  const players = [admin('Ada'), { name: 'Off', connected: false, character: {} }, { name: 'Ghost' }];
  const events = [kitCommand(1, 'Nobody'), kitCommand(1, 'Off'), kitCommand(1, 'Ghost')];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  for (const player of world.players) assert.deepEqual(player.inventory, {});
  assert.deepEqual(printed(world, 1), [
    ['edk.command-no-player', 'Nobody'],
    ['edk.command-not-here', 'Off'],
    ['edk.command-not-here', 'Ghost'],
  ]);
});

test('/edk-kit works in a save the mod was added to, and in another scenario', () => {
  for (const world of [newGame({ freeplay: { ...newGame().freeplay, init_ran: true }, players: [admin('Ada')] }), newGame({ freeplay: null, players: [admin('Ada')] })]) {
    const result = runControl(DIR, { world, events: [['on_init'], kitCommand(1)] });
    assert.deepEqual(result.world.players[0].inventory, KIT);
  }
});

test('/edk-kit with an item of the kit missing (removed by another mod): nothing is given, and the admin is told', () => {
  const items = ITEMS.filter((name) => name !== 'edk-harness-roboport');
  const { world } = runControl(DIR, { world: newGame({ items, players: [admin('Ada')] }), events: [kitCommand(1)] });
  assert.deepEqual(world.players[0].inventory, {});
  assert.deepEqual(printed(world, 1), [['edk.command-no-kit']]);
});

test('/edk-kit is still there after a save and load', () => {
  const { world } = runControl(DIR, { world: newGame({ players: [admin('Ada')] }), events: [['save and load'], kitCommand(1)] });
  assert.deepEqual(world.players[0].inventory, KIT);
});

test('/edk-kit is the one command added, with its help text, and the locale has every message it uses', () => {
  const { commands } = runControl(DIR, { world: newGame() });
  assert.deepEqual(commands, { 'edk-kit': ['edk.command-help'] });
  const edk = readLocale(DIR).en.edk;
  const keys = [...readFileSync(join(DIR, 'control.lua'), 'utf8').matchAll(/"edk\.([a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 7);
  for (const key of keys) assert.ok(edk[key], `[edk] ${key} is in locale/en`);
});

// Save upgrades.
test('on_configuration_changed: a save from an earlier version gets every missing field, and kits stay as they were', () => {
  const world = newGame({ players: [member('Bo')] });
  // An old save whose storage has none of today's fields: on_init doesn't run for it, only on_configuration_changed.
  const result = runControl(DIR, { world, events: [['on_configuration_changed']] });
  assert.deepEqual(result.storage, { kits: false, first_player_pending: false, fuel_choice: {}, fuel_window: {} });

  const kept = runControl(DIR, { world: newGame(), events: [['on_init'], ['on_configuration_changed']] });
  assert.equal(kept.storage.kits, true, 'a new game keeps its kits');
  assert.equal(kept.storage.first_player_pending, true);
});

test('added to a save: on_init then on_configuration_changed, and still nothing is given automatically', () => {
  const world = newGame({ freeplay: { ...newGame().freeplay, init_ran: true }, players: [member('Bo')] });
  const result = runControl(DIR, { world, events: [['on_init'], ['on_configuration_changed'], created(2), tick] });
  assert.equal(result.storage.kits, false);
  for (const player of result.world.players) assert.deepEqual(player.inventory, {});
});

test('an item missing from the game (removed by another mod): no kit, and a log line', () => {
  const items = ITEMS.filter((name) => name !== 'edk-harness-roboport');
  const result = runControl(DIR, { world: newGame({ items }), events: start });
  assert.deepEqual(result.world.crates, {});
  assert.deepEqual(result.world.players[0].inventory, {});
  assert.match(result.logs.join('\n'), /no item edk-harness-roboport/);
});
