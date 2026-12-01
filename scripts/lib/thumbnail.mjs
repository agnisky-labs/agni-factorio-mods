// The house style for mod thumbnails, 144x144 (the mod portal's size): the mod's icon (art/<mod>/icon.svg) as an
// orange silhouette on a dark background, with the Agni Sky mark (art/brand/) in the bottom-right corner.
// The icon's shapes go in as a mask, so only its shape is used, not its colours. It goes in as markup, not as an <image>:
// the renderer draws an SVG <image> as a low-resolution bitmap, which blurs it. So that nothing in the icon can reach the
// rest of the picture, an icon with a <style> or <script> element, or an id starting thumb-, is refused.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT } from './mods.mjs';

export const ART_DIR = join(ROOT, 'art');
export const MARK_FILE = join(ART_DIR, 'brand', 'agnisky-mark-on-dark.svg');
export const SIZE = 144;

// Per-mod adjustments in art/<mod>/thumbnail.json: the icon's longer side in px, and a nudge in px.
export const DEFAULTS = { size: 96, offsetX: 0, offsetY: 0 };
const CENTRE = { x: 72, y: 71 };
// 20 px is above the mark's 16 px minimum (brand.agnisky.com); at the default size the icon leaves this corner clear.
const MARK = { x: 118, y: 118, size: 20 };

export function artDir(mod) {
  return join(ART_DIR, mod);
}

/** The folder names under art/ that hold an icon.svg. */
export function listArt() {
  if (!existsSync(ART_DIR)) return [];
  return readdirSync(ART_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(ART_DIR, entry.name, 'icon.svg')))
    .map((entry) => entry.name)
    .sort();
}

export function readConfig(mod) {
  const path = join(artDir(mod), 'thumbnail.json');
  const config = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  for (const key of Object.keys(config)) {
    if (!(key in DEFAULTS)) throw new Error(`${path}: '${key}' isn't one of ${Object.keys(DEFAULTS).join(', ')}`);
    if (typeof config[key] !== 'number') throw new Error(`${path}: '${key}' must be a number`);
  }
  return { ...DEFAULTS, ...config };
}

/** The viewBox of an SVG's root element, as [x, y, width, height]. */
function viewBox(svg, what) {
  const root = svg.match(/<svg\b[^>]*>/)?.[0];
  const values = root?.match(/\bviewBox="([^"]+)"/)?.[1].trim().split(/[\s,]+/).map(Number);
  if (!values || values.length !== 4 || !values.every(Number.isFinite) || values[2] <= 0 || values[3] <= 0) {
    throw new Error(`${what}: the <svg> element needs a viewBox`);
  }
  return values;
}

/** The icon's content (everything inside its root <svg>), after checking it can't affect the rest of the thumbnail. */
function iconContent(svg, what) {
  if (/<style\b/i.test(svg)) throw new Error(`${what}: has a <style> element; set colours as attributes instead`);
  if (/<script\b/i.test(svg)) throw new Error(`${what}: has a <script> element`);
  if (/\bid\s*=\s*["']thumb-/.test(svg)) throw new Error(`${what}: uses an id starting thumb-, which the thumbnail's own ids use`);
  const start = svg.match(/<svg\b[^>]*>/);
  const end = svg.lastIndexOf('</svg>');
  if (!start || end < 0) throw new Error(`${what}: not an SVG`);
  return svg.slice(start.index + start[0].length, end).trim();
}

/** The icon placed at x, y in a box of width x height. */
const placed = (content, box, x, y, width, height) =>
  `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${box.join(' ')}" preserveAspectRatio="none">
${content}
</svg>`;

/** The box the icon's visible shape takes, in its own viewBox units: { x, y, width, height }. */
async function measure(content, box) {
  const [vx, vy, vw, vh] = box;
  const scale = 1024 / Math.max(vw, vh);
  const width = Math.round(vw * scale);
  const height = Math.round(vh * scale);
  const probe = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${placed(content, box, 0, 0, width, height)}
</svg>`;
  const { data, info } = await sharp(Buffer.from(probe), { density: 72 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let left = info.width, top = info.height, right = -1, bottom = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] > 8) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) throw new Error('the icon draws nothing');
  return { x: vx + left / scale, y: vy + top / scale, width: (right + 1 - left) / scale, height: (bottom + 1 - top) / scale };
}

function readMark() {
  const svg = readFileSync(MARK_FILE, 'utf8');
  const path = svg.match(/<path\b[^>]*\bd="([^"]+)"/)?.[1];
  const colour = svg.match(/fill:\s*(#[0-9a-fA-F]{3,8})/)?.[1];
  if (!path || !colour) throw new Error(`${MARK_FILE}: expected one <path d> and a fill colour`);
  return { box: viewBox(svg, MARK_FILE), path, colour };
}

/** The thumbnail of a mod as SVG text, from art/<mod>/icon.svg and art/<mod>/thumbnail.json. */
export async function thumbnailSvg(mod) {
  const iconFile = join(artDir(mod), 'icon.svg');
  const icon = readFileSync(iconFile, 'utf8');
  const box = viewBox(icon, iconFile);
  const content = iconContent(icon, iconFile);
  const shape = await measure(content, box);
  const { size, offsetX, offsetY } = readConfig(mod);

  // Scale the visible shape so its longer side is `size`, and centre it.
  const scale = size / Math.max(shape.width, shape.height);
  const cx = CENTRE.x + offsetX;
  const cy = CENTRE.y + offsetY;
  const x = cx - (shape.x - box[0] + shape.width / 2) * scale;
  const y = cy - (shape.y - box[1] + shape.height / 2) * scale;
  const top = cy - (shape.height * scale) / 2;
  const bottom = cy + (shape.height * scale) / 2;
  const mark = readMark();
  const n = (value) => Number(value.toFixed(3));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs>
    <radialGradient id="thumb-background" cx="0.5" cy="0.42" r="0.75">
      <stop offset="0" stop-color="#4a4644"/>
      <stop offset="1" stop-color="#1f1e1e"/>
    </radialGradient>
    <!-- One gradient over the whole icon: darker orange at the top, slightly lighter at the bottom. -->
    <linearGradient id="thumb-ink" gradientUnits="userSpaceOnUse" x1="0" y1="${n(top)}" x2="0" y2="${n(bottom)}">
      <stop offset="0" stop-color="#e07a0a"/>
      <stop offset="1" stop-color="#f7a336"/>
    </linearGradient>
    <mask id="thumb-icon" mask-type="alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="${SIZE}" height="${SIZE}">
      ${placed(content, box, n(x), n(y), n(box[2] * scale), n(box[3] * scale))}
    </mask>
    <filter id="thumb-shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.7"/>
    </filter>
  </defs>
  <rect width="${SIZE}" height="${SIZE}" fill="url(#thumb-background)"/>
  <g filter="url(#thumb-shadow)">
    <rect width="${SIZE}" height="${SIZE}" fill="url(#thumb-ink)" mask="url(#thumb-icon)"/>
  </g>
  <svg x="${MARK.x}" y="${MARK.y}" width="${MARK.size}" height="${MARK.size}" viewBox="${mark.box.join(' ')}">
    <path fill-rule="evenodd" fill="${mark.colour}" d="${mark.path}"/>
  </svg>
</svg>
`;
}

/** The thumbnail of a mod as a 144x144 PNG. */
export async function thumbnailPng(mod) {
  return sharp(Buffer.from(await thumbnailSvg(mod)), { density: 72 }).png().toBuffer();
}

/** How far two images are apart: the share of pixels where any channel differs by more than 16 of 255. */
export async function difference(a, b) {
  const raw = (image) => sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [x, y] = await Promise.all([raw(a), raw(b)]);
  if (x.info.width !== y.info.width || x.info.height !== y.info.height) return 1;
  let off = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    for (let c = 0; c < 4; c++) {
      if (Math.abs(x.data[i + c] - y.data[i + c]) > 16) {
        off++;
        break;
      }
    }
  }
  return off / (x.data.length / 4);
}
