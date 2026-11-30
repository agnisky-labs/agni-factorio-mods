// The data stage of Emergency Drone Kit, base only and with Space Age.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ALL_DLC, runDataStage } from '../../../scripts/lib/lua.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODS = { base: { base: '2.0.0' }, spaceAge: ALL_DLC };

for (const [variant, mods] of Object.entries(MODS)) {
  test(`the data stage runs (${variant})`, () => {
    const { raw } = runDataStage(DIR, { raw: {}, mods });
    assert.ok(raw);
  });
}
