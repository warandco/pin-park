// Builds label-free terrain shading for the map, in the map's own projection.
// Runs on GitHub Actions (needs internet): .github/workflows/terrain.yml
// Elevation: AWS Terrain Tiles (terrarium PNGs; open data, built from SRTM, USGS 3DEP/NED, ETOPO1 and others).
// Output: ../terrain/base.webp (whole map, 1.6 px per map unit) and ../terrain/d/C-R.webp
// (16x10 detail tiles, 5 px per unit, loaded only when zoomed in), plus ../terrain/manifest.json.
// FAKE_DEM=1 uses a synthetic surface so the pipeline can be tested offline.
import fs from 'fs';
import sharp from 'sharp';
import { geoAlbersUsa } from 'd3-geo';

const VBW = 975, VBH = 610, COLS = 16, ROWS = 10;
const proj = geoAlbersUsa().scale(1300).translate([487.5, 305]);
global.window = {}; await import('../map.js'); const NATION = window.PARKPIN_MAP.nation;
const FAKE = !!process.env.FAKE_DEM;
const UNIT_KM = 6371 / 1300; // one map unit in km (lower 48 and Hawaii); Alaska is drawn at 0.35x

// ── Elevation tiles ──────────────────────────────────────────────
const cache = new Map();
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchTile(z, x, y) {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  for (let a = 0; a < 5; a++) {
    try {
      const r = await fetch(url);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const { data } = await sharp(Buffer.from(await r.arrayBuffer())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const e = new Float32Array(256 * 256);
      for (let i = 0; i < e.length; i++) e[i] = data[i * 3] * 256 + data[i * 3 + 1] + data[i * 3 + 2] / 256 - 32768;
      return e;
    } catch (err) { await sleep(500 * (a + 1)); }
  }
  throw new Error('failed ' + url);
}
function gxy(lon, lat, z) {
  const n = 256 * 2 ** z, s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}
function zoomFor(lon, lat, res) { // match tile pixel size to output pixel size
  const ak = lon < -129 && lat > 50;
  return (res >= 12 ? 9 : res >= 4 ? 8 : 6) - (ak ? 2 : 0);
}
function key(z, tx, ty) { return z + '/' + tx + '/' + ty; }
function px(z, X, Y) {
  const n = 2 ** z, tx = ((Math.floor(X / 256) % n) + n) % n, ty = Math.floor(Y / 256);
  const t = cache.get(key(z, tx, ty)); if (!t) return 0;
  return t[(Y - ty * 256) * 256 + (((X % 256) + 256) % 256)];
}
function sample(lon, lat, z) {
  if (FAKE) return Math.max(0, 1500 * Math.sin(lon / 2) * Math.cos(lat / 1.3) + 800 * Math.sin(lon * 1.7 + lat));
  const [x, y] = gxy(lon, lat, z), X = Math.floor(x - 0.5), Y = Math.floor(y - 0.5), fx = x - 0.5 - X, fy = y - 0.5 - Y;
  return (px(z, X, Y) * (1 - fx) + px(z, X + 1, Y) * fx) * (1 - fy) + (px(z, X, Y + 1) * (1 - fx) + px(z, X + 1, Y + 1) * fx) * fy;
}

// ── One raster: W x H pixels covering map units [ux, ux+uw] x [uy, uy+uh] ──
async function geo(W, H, ux, uy, uw, uh, res) {
  const lon = new Float32Array(W * H).fill(NaN), lat = new Float32Array(W * H).fill(NaN);
  const need = new Set();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const p = proj.invert([ux + (i + 0.5) / W * uw, uy + (j + 0.5) / H * uh]);
    if (!p) continue;
    const k = j * W + i; lon[k] = p[0]; lat[k] = p[1];
    if (!FAKE && (i % 4 === 0 && j % 4 === 0)) {
      const z = zoomFor(p[0], p[1], res), [x, y] = gxy(p[0], p[1], z);
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        const tx = Math.floor(x / 256) + dx, ty = Math.floor(y / 256) + dy, n = 2 ** z;
        if (ty >= 0 && ty < n) need.add(key(z, (tx + n) % n, ty));
      }
    }
  }
  const todo = [...need].filter(k => !cache.has(k));
  console.log(`  ${W}x${H}: fetching ${todo.length} elevation tiles (${cache.size} cached)`);
  let idx = 0;
  await Promise.all(Array.from({ length: 24 }, async () => {
    while (idx < todo.length) { const k = todo[idx++]; const [z, x, y] = k.split('/').map(Number); cache.set(k, await fetchTile(z, x, y)); }
  }));
  const elev = new Float32Array(W * H);
  for (let k = 0; k < W * H; k++) if (!isNaN(lon[k])) elev[k] = Math.max(0, sample(lon[k], lat[k], zoomFor(lon[k], lat[k], res)));
  return { elev, lon, lat };
}

// Colored relief: an elevation color ramp (green lowlands → tan plains → brown mountains → pale peaks),
// lit from the northwest so slopes read as 3D. Opaque inside the U.S.; the mask cuts the coastline.
const RAMP = [[0, [150, 196, 128]], [120, [172, 207, 140]], [350, [204, 218, 160]], [700, [226, 219, 166]],
  [1200, [222, 200, 150]], [1800, [204, 173, 126]], [2500, [184, 150, 115]], [3200, [176, 150, 132]], [4000, [236, 233, 228]]];
function ramp(e) {
  if (e <= RAMP[0][0]) return RAMP[0][1];
  for (let i = 1; i < RAMP.length; i++) if (e < RAMP[i][0]) {
    const [e0, c0] = RAMP[i - 1], [e1, c1] = RAMP[i], t = (e - e0) / (e1 - e0);
    return [0, 1, 2].map(k => c0[k] + (c1[k] - c0[k]) * t);
  }
  return RAMP[RAMP.length - 1][1];
}
function shade(W, H, g, res, zf) {
  const { elev, lon, lat } = g, out = Buffer.alloc(W * H * 4);
  const az = 315 * Math.PI / 180, alt = 45 * Math.PI / 180, flat = Math.sin(alt);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i; if (isNaN(lon[k])) continue;
    const ak = lon[k] < -129 && lat[k] > 50;
    const cell = UNIT_KM * 1000 / res / (ak ? 0.35 : 1);
    const e = (a, b) => { const ii = Math.min(W - 1, Math.max(0, i + a)), jj = Math.min(H - 1, Math.max(0, j + b)), kk = jj * W + ii; return isNaN(lon[kk]) ? elev[k] : elev[kk]; };
    const dzdx = ((e(1, -1) + 2 * e(1, 0) + e(1, 1)) - (e(-1, -1) + 2 * e(-1, 0) + e(-1, 1))) / (8 * cell) * zf;
    const dzdy = ((e(-1, 1) + 2 * e(0, 1) + e(1, 1)) - (e(-1, -1) + 2 * e(0, -1) + e(1, -1))) / (8 * cell) * zf;
    // Surface normal (x east, y north; dzdy above is southward) dotted with the light from the northwest.
    const nx = -dzdx, ny = dzdy, nn = Math.hypot(nx, ny, 1);
    const s = (nx * Math.sin(az) * Math.cos(alt) + ny * Math.cos(az) * Math.cos(alt) + Math.sin(alt)) / nn;
    const f = Math.max(0.38, Math.min(1.3, 1 + (s - flat) * 1.7));
    const c = ramp(elev[k]), o = k * 4;
    for (let q = 0; q < 3; q++) out[o + q] = Math.round(f <= 1 ? c[q] * f : c[q] + (255 - c[q]) * Math.min(1, (f - 1) * 1.6));
    out[o + 3] = 255;
  }
  return out;
}
async function mask(W, H, ux, uy, uw, uh) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${ux} ${uy} ${uw} ${uh}" preserveAspectRatio="none"><path d="${NATION}" fill="#fff"/></svg>`;
  const { data } = await sharp(Buffer.from(svg)).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  return data;
}
async function render(file, W, H, ux, uy, uw, uh, res, zf) {
  const g = await geo(W, H, ux, uy, uw, uh, res);
  const rgba = shade(W, H, g, res, zf), m = await mask(W, H, ux, uy, uw, uh);
  let any = 0;
  for (let k = 0; k < W * H; k++) { rgba[k * 4 + 3] = Math.round(rgba[k * 4 + 3] * m[k] / 255); any |= rgba[k * 4 + 3]; }
  if (!any) return false;
  await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 60, alphaQuality: 70, effort: 6 }).toFile(file);
  return true;
}

const ZF_BASE = +process.env.ZF_BASE || 10, ZF_DETAIL = +process.env.ZF_DETAIL || 4, ZF_DEEP = +process.env.ZF_DEEP || 2.5;
fs.mkdirSync('../terrain', { recursive: true });
console.log('base');
await render('../terrain/base.webp', Math.round(VBW * 1.6), Math.round(VBH * 1.6), 0, 0, VBW, VBH, 1.6, ZF_BASE);
// Two detail levels: 'd' for medium zoom, 'd2' (3x sharper, smaller tiles) for deep zoom. Each loads only where you look.
const LEVELS = [{ dir: 'd', cols: COLS, rows: ROWS, res: 5, zf: ZF_DETAIL }, { dir: 'd2', cols: COLS * 2, rows: ROWS * 2, res: 15, zf: ZF_DEEP }];
for (const L of LEVELS) {
  fs.mkdirSync('../terrain/' + L.dir, { recursive: true });
  L.tiles = [];
  const tw = VBW / L.cols, th = VBH / L.rows;
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
    if (await render(`../terrain/${L.dir}/${c}-${r}.webp`, Math.round(tw * L.res), Math.round(th * L.res), c * tw, r * th, tw, th, L.res, L.zf)) L.tiles.push(c + '-' + r);
    if (cache.size > 2500) cache.clear();
  }
  console.log(L.dir, L.tiles.length, 'tiles');
}
const levels = LEVELS.map(({ dir, cols, rows, res, tiles }) => ({ dir, cols, rows, res, tiles }));
fs.writeFileSync('../terrain/manifest.json', JSON.stringify({ v: Date.now(), cols: COLS, rows: ROWS, tiles: levels[0].tiles, levels, src: 'Elevation: AWS Terrain Tiles (SRTM, USGS 3DEP, ETOPO1 and others)' }));
// Preview for review: base shading over the map's land color.
const base = await sharp('../terrain/base.webp').toBuffer();
await sharp({ create: { width: Math.round(VBW * 1.6), height: Math.round(VBH * 1.6), channels: 4, background: '#bcd9e2' } }).composite([{ input: base }]).jpeg({ quality: 70 }).toFile('terrain-preview.jpg');
console.log('done');
