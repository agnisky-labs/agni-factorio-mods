// Run by `npm run smoke` against the real game: the kit compared with the game's own personal roboports.
import assert from 'node:assert/strict';

const UNITS = { '': 1, k: 1e3, M: 1e6, G: 1e9 };
/** "500kW" or "10MJ" in watts or joules. */
function energy(text) {
  const match = /^([\d.]+)\s*([kMG]?)[WJ]$/.exec(text);
  assert.ok(match, `can't read the energy '${text}'`);
  return Number(match[1]) * UNITS[match[2]];
}

export function check({ after }) {
  const harness = after.armor['edk-drone-harness'];
  const grid = after['equipment-grid']['edk-harness-grid'];
  const kit = after['roboport-equipment']['edk-harness-roboport'];
  const mk1 = after['roboport-equipment']['personal-roboport-equipment'];
  const mk2 = after['roboport-equipment']['personal-roboport-mk2-equipment'];
  assert.ok(harness && grid && kit, 'the kit is in the game');

  assert.equal(harness.resistances, undefined, 'the harness has no resistances');
  assert.equal(harness.inventory_size_bonus, undefined, 'the harness has no inventory bonus');
  assert.deepEqual(Object.values(grid.equipment_categories), ['edk-harness'], 'the grid only takes the harness category');

  // Stronger than the MK1 in robots and charging spots, weaker in range and charging power: the armor is what's limited.
  assert.ok(kit.construction_radius < mk1.construction_radius, 'a shorter build range than the personal roboport');
  assert.ok(energy(kit.charging_energy) < energy(mk1.charging_energy), 'slower charging than the personal roboport');
  assert.ok(kit.charging_station_count <= mk2.charging_station_count, 'no more charging spots than the MK2');
  assert.ok(kit.burner, 'burns fuel');
}
