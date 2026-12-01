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

test('an empty fuel slot with nothing burning is left empty', () => {
  const pockets = [{ name: 'coal', count: 50 }];
  const { world } = runControl(DIR, { world: newGame({ players: [wearing({ pockets })] }), events: [second, second] });
  assert.equal(roboport(world).burner.slot, undefined);
  assert.equal(pocket(world, 'coal'), 50);
});

// The burner of player 1, changed between seconds: an empty slot and what is burning (remaining of 2MJ wood).
const burnerPath = ['players', 1, 'character', 'armor', 'grid', 1, 'burner'];
const setBurner = (burning) => ['set', { path: burnerPath, value: { burning } }];
const woodBurning = (remaining) => ({ name: 'wood', remaining });
const WOOD = 2e6;
// Player 1's first pocket stack (the list itself is kept, as the mock's inventory holds it).
const setPockets = (stack) => ['set', { path: ['players', 1, 'character', 'pockets', 1], value: stack }];

test('a single piece put in an idle burner is taken at once to burn: the slot is still refilled with it', () => {
  const players = [wearing({ pockets: [{ name: 'wood', count: 20 }, { name: 'coal', count: 50 }] })];
  const events = [setBurner(woodBurning(WOOD - 100e3)), second];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot.name, 'wood');
  assert.equal(roboport(world).burner.slot.count, 5);
  assert.equal(pocket(world, 'wood'), 15);
  assert.equal(pocket(world, 'coal'), 50);
});

test('the burner taking the last piece (one in the slot at the last check, a piece just started): refilled', () => {
  const players = [wearing({ slot: { name: 'wood', count: 1 } })];
  const events = [
    second, // the slot holds 1 and the pockets have no wood: nothing to top up, and 1 is recorded
    setBurner(woodBurning(WOOD - 200e3)), // the burner took it within the last second
    setPockets({ name: 'wood', count: 20 }),
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot.count, 5);
  assert.equal(pocket(world, 'wood'), 15);
});

for (const [why, lastCount, remaining] of [
  ['the player took several pieces out (5 at the last check), with an older piece burning', 5, WOOD / 2],
  ['the player took several pieces out, the burner having just started a piece too', 5, WOOD - 100e3],
  ['the player took the single piece out, with an older piece burning', 1, WOOD / 2],
]) {
  test(`taking the fuel out stops the refuelling, for good: ${why}`, () => {
    // The piece burning at the last check is still the one burning: no new piece was taken
    const players = [wearing({ slot: { name: 'wood', count: lastCount }, burning: woodBurning(remaining) })];
    const events = [
      second, // no wood in the pockets yet: the slot is seen holding lastCount
      setBurner(woodBurning(remaining)), // the slot is now empty
      setPockets({ name: 'wood', count: 20 }),
      second,
      second,
      second, // the piece still looks the same (a paused burner): still stopped
    ];
    const { world } = runControl(DIR, { world: newGame({ players }), events });
    assert.equal(roboport(world).burner.slot, undefined);
    assert.equal(pocket(world, 'wood'), 20);
  });
}

test('after the fuel was taken out, a new piece put in the slot (burning at once) starts the topping up again', () => {
  const players = [wearing({ slot: { name: 'wood', count: 5 } })];
  const events = [
    second,
    setBurner(woodBurning(WOOD / 2)), // the player took the 5 out: stopped
    setPockets({ name: 'coal', count: 20 }),
    second,
    setBurner({ name: 'coal', remaining: 4e6 - 50e3 }), // a piece of coal put in and taken at once by the burner
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.deepEqual(roboport(world).burner.slot, { name: 'coal', quality: 'normal', count: 5 });
  assert.equal(pocket(world, 'coal'), 15);
});

test('a fuel that stacks to 1 (nuclear fuel): nothing is taken that the slot can\'t hold, so nothing is lost', () => {
  const pockets = [{ name: 'nuclear-fuel', count: 5 }];
  const players = [wearing({ slot: { name: 'nuclear-fuel', count: 1 }, pockets })];
  const world = { ...newGame({ players }), stack_sizes: { 'nuclear-fuel': 1 }, items: [...ITEMS, 'nuclear-fuel'] };
  const result = runControl(DIR, { world, events: [second, second, second] });
  assert.equal(roboport(result.world).burner.slot.count, 1);
  assert.equal(pocket(result.world, 'nuclear-fuel'), 5);
});

test('the slot ran dry with none in the pockets: it is topped up again once the player has some', () => {
  const players = [wearing({ slot: { name: 'coal', count: 1 } })];
  const events = [
    second, // 1 in the slot, none in the pockets
    setBurner({ name: 'coal', remaining: 4e6 - 100e3 }), // the burner took it
    second,
    setBurner({ name: 'coal', remaining: 2e6 }), // the piece burns down: no longer new, the slot still empty
    second,
    setPockets({ name: 'coal', count: 20 }), // the player mines some coal
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot.count, 5);
  assert.equal(pocket(world, 'coal'), 15);
});

test('a paused burner (robots idle): taking out the single piece left still stops the refuelling', () => {
  // The piece burning looks just started, as a paused burner doesn't burn it down
  const nearlyFull = { name: 'coal', remaining: 4e6 - 10e3 };
  const players = [wearing({ slot: { name: 'coal', count: 1 }, burning: nearlyFull })];
  const events = [
    second,
    setBurner(nearlyFull), // the player took the piece out of the slot
    setPockets({ name: 'coal', count: 1 }), // into their pockets
    second,
    second,
  ];
  const { world } = runControl(DIR, { world: newGame({ players }), events });
  assert.equal(roboport(world).burner.slot, undefined);
  assert.equal(pocket(world, 'coal'), 1);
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
  assert.deepEqual(result.storage, { kits: false, first_player_pending: false, fuel_seen: {} });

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
