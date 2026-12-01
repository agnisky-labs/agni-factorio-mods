// npm run thumbnail -- <mod>
// Builds mods/<mod>/thumbnail.png from art/<mod>/icon.svg (and art/<mod>/thumbnail.json) in the house style. A thumbnail
// already there that looks different is kept first as art/<mod>/rounds/round-<n>.png.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { requireMod } from './lib/mods.mjs';
import { artDir, difference, readConfig, thumbnailPng } from './lib/thumbnail.mjs';

const mod = process.argv[2];
try {
  const dir = requireMod(mod);
  if (!existsSync(join(artDir(mod), 'icon.svg'))) throw new Error(`No art/${mod}/icon.svg: put the mod's icon there first.`);

  const png = await thumbnailPng(mod);
  const out = join(dir, 'thumbnail.png');
  if (existsSync(out) && (await difference(out, png)) > 0) {
    const rounds = join(artDir(mod), 'rounds');
    mkdirSync(rounds, { recursive: true });
    // One past the highest round kept, so a deleted round never makes the next one overwrite another
    const numbers = readdirSync(rounds).map((f) => /^round-(\d+)\.png$/.exec(f)?.[1]).filter(Boolean).map(Number);
    const n = Math.max(0, ...numbers) + 1;
    copyFileSync(out, join(rounds, `round-${n}.png`));
    console.log(`Kept the previous thumbnail as art/${mod}/rounds/round-${n}.png`);
  }
  writeFileSync(out, png);
  console.log(`Wrote mods/${mod}/thumbnail.png (${JSON.stringify(readConfig(mod))})`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
