// Compare each place's pin with Wikipedia's coordinates for the same article.
// Writes coord-audit.json: places more than LIMIT miles off, or with no Wikipedia coordinates.
import fs from 'fs';
const UA = 'PinParkBot/1.0 (https://playpinpark.com)';
const LIMIT = 15;
const places = JSON.parse(fs.readFileSync('places.json'));
const overrides = fs.existsSync('photo-overrides.json') ? JSON.parse(fs.readFileSync('photo-overrides.json')) : {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function j(url) { for (let a = 0; a < 6; a++) { const r = await fetch(url, { headers: { 'User-Agent': UA } }); if (r.ok) return r.json(); await sleep(2000 * 2 ** a); } throw new Error('failed ' + url); }
const R = 3958.8, rad = x => x * Math.PI / 180;
const dist = (a, b, c, d) => 2 * R * Math.asin(Math.sqrt(Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2));
const out = [];
for (const p of places) {
  let title = overrides[p[0]]; if (!title || title.startsWith('File:')) title = p[0];
  try {
    const d = await j('https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=coordinates&titles=' + encodeURIComponent(title));
    const pg = Object.values(d.query.pages)[0];
    const c = pg && pg.coordinates && pg.coordinates[0];
    if (!c) out.push({ name: p[0], article: pg && pg.title, issue: 'no coordinates on Wikipedia' });
    else { const mi = Math.round(dist(p[3], p[4], c.lat, c.lon)); if (mi > LIMIT) out.push({ name: p[0], article: pg.title, ours: [p[3], p[4]], wiki: [c.lat, c.lon], miles: mi }); }
  } catch (e) { out.push({ name: p[0], issue: e.message }); }
  await sleep(300);
}
fs.writeFileSync('coord-audit.json', JSON.stringify(out, null, 1));
console.log(out.length, 'flagged of', places.length);
// re-run 2026-12-08
// re-run 08:10:15
