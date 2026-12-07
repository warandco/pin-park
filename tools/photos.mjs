// Fetch one freely licensed photo per place from Wikipedia/Wikimedia Commons.
// Output: ../photos/<slug>.webp (800x520), photos.json (credits), ../photos/review.html (contact sheet for review).
// Usage: node photos.mjs            (fetch missing only)
//        node photos.mjs --force    (refetch all)
// Overrides: photo-overrides.json maps place name -> Wikipedia title, or -> "File:Name.jpg" to pin a specific image, or -> null to skip.
import fs from 'fs';
import sharp from 'sharp';
const UA = 'ParkPinBot/1.0 (https://playparkpin.com)';
const places = JSON.parse(fs.readFileSync('places.json'));
const overrides = fs.existsSync('photo-overrides.json') ? JSON.parse(fs.readFileSync('photo-overrides.json')) : {};
const credits = fs.existsSync('photos.json') ? JSON.parse(fs.readFileSync('photos.json')) : {};
const force = process.argv.includes('--force');
fs.mkdirSync('../photos', { recursive: true }); fs.mkdirSync('out', { recursive: true });
const slug = s => s.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-');
const FREE = /^(cc0|public domain|pd|cc by(-sa)? ?[1-4]\.0|cc by(-sa)?)/i;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url) {
  for (let a = 0; a < 6; a++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (r.ok) return r;
    if (r.status === 429 || r.status >= 500) { await sleep(2000 * 2 ** a); continue; }
    throw new Error(r.status + ' ' + url);
  }
  throw new Error('gave up after retries: ' + url);
}
async function j(url) { return (await get(url)).json(); }
const strip = h => (h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

async function leadFile(title) {
  const u = 'https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages&piprop=name&titles=' + encodeURIComponent(title);
  const d = await j(u); const p = Object.values(d.query.pages)[0];
  return p && p.pageimage ? 'File:' + p.pageimage : null;
}
async function searchTitle(q) {
  const d = await j('https://en.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=1&srsearch=' + encodeURIComponent(q));
  return d.query.search[0] && d.query.search[0].title;
}
async function fileInfo(file) {
  const d = await j('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=1000&titles=' + encodeURIComponent(file));
  const p = Object.values(d.query.pages)[0]; const ii = p.imageinfo && p.imageinfo[0]; if (!ii) return null;
  const m = ii.extmetadata || {};
  return { thumb: ii.thumburl, page: ii.descriptionurl, mime: ii.mime, license: strip(m.LicenseShortName && m.LicenseShortName.value), artist: strip(m.Artist && m.Artist.value).slice(0, 80) || 'Unknown', nonfree: m.NonFree && m.NonFree.value === 'true' };
}
let ok = 0, skipped = [];
for (const p of places) {
  const name = p[0], id = slug(name);
  if (!force && credits[id] && fs.existsSync('../photos/' + id + '.webp')) { ok++; continue; }
  try {
    let o = overrides[name]; if (o === null) { skipped.push(name + ' (override null)'); continue; }
    let file = o && o.startsWith('File:') ? o : null;
    if (!file) { file = await leadFile(o || name); if (!file) { const t = await searchTitle(name + ' ' + p[2]); if (t) file = await leadFile(t); } }
    if (!file) { skipped.push(name + ' (no lead image)'); continue; }
    const info = await fileInfo(file);
    if (!info || info.nonfree || !FREE.test(info.license) || !/jpe?g|png|webp/.test(info.mime || '')) { skipped.push(name + ' (' + (info ? info.license || info.mime : 'no info') + ')'); continue; }
    const buf = Buffer.from(await (await get(info.thumb)).arrayBuffer());
    await sharp(buf).resize({ width: 800, height: 520, fit: 'cover', position: 'attention' }).webp({ quality: 72 }).toFile('../photos/' + id + '.webp');
    credits[id] = { name, file, page: info.page, artist: info.artist, license: info.license };
    ok++; console.log('ok', name, '|', info.license, '|', info.artist);
  } catch (e) { skipped.push(name + ' (' + e.message + ')'); }
  await sleep(600);
}
fs.writeFileSync('photos.json', JSON.stringify(credits, null, 1));
const cards = places.map(p => { const id = slug(p[0]), c = credits[id]; return '<figure>' + (c ? '<img src="' + id + '.webp" loading="lazy">' : '<div class="none">no photo</div>') + '<figcaption><b>' + p[0] + '</b><br>' + (c ? c.license + ' · ' + c.artist : '') + '</figcaption></figure>'; }).join('');
fs.writeFileSync('../photos/review.html', '<!doctype html><meta charset=utf-8><meta name=robots content=noindex><title>Park Pin photo review</title><style>body{font:13px system-ui;margin:16px;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}img,.none{width:100%;aspect-ratio:800/520;object-fit:cover;border-radius:8px;background:#eee;display:grid;place-items:center}figure{margin:0}</style>' + cards);
console.log('\n' + ok + ' of ' + places.length + ' have photos'); if (skipped.length) console.log('skipped:\n  ' + skipped.join('\n  '));
