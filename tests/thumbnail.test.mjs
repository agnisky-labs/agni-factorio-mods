// Mod thumbnails: every thumbnail.png is 144x144, and one made from art/<mod>/ is what `npm run thumbnail` builds now,
// so it is never edited by hand or left behind after a change to the icon, its settings or the house style.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { listMods, modDir } from '../scripts/lib/mods.mjs';
import { SIZE, difference, listArt, readConfig, thumbnailPng } from '../scripts/lib/thumbnail.mjs';

for (const mod of listMods()) {
  const file = join(modDir(mod), 'thumbnail.png');
  if (!existsSync(file)) continue;
  test(`${mod}: thumbnail.png is ${SIZE}x${SIZE}`, async () => {
    const { width, height, format } = await sharp(file).metadata();
    assert.equal(format, 'png');
    assert.deepEqual([width, height], [SIZE, SIZE]);
  });
}

for (const mod of listArt()) {
  const mods = listMods();
  test(`${mod}: thumbnail.png is built from art/${mod}`, { skip: !mods.includes(mod) && `no mods/${mod} yet` }, async () => {
    readConfig(mod);
    const file = join(modDir(mod), 'thumbnail.png');
    assert.ok(existsSync(file), `no mods/${mod}/thumbnail.png: run npm run thumbnail -- ${mod}`);
    // A little room for the anti-aliasing of another platform's build of the renderer.
    const off = await difference(file, await thumbnailPng(mod));
    assert.ok(off < 0.01, `${(off * 100).toFixed(1)}% of the pixels differ: run npm run thumbnail -- ${mod}`);
  });
}
