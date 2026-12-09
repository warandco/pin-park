import fs from 'fs';
import * as topojson from 'topojson-client';
import { presimplify, simplify } from 'topojson-simplify';
import { geoPath, geoAlbersUsa, geoDistance } from 'd3-geo';
const usA = simplify(presimplify(JSON.parse(fs.readFileSync('node_modules/us-atlas/states-albers-10m.json'))), 0.6);
const path = geoPath();
const round = s => s.replace(/(\d+)\.\d+/g, (m) => String(Math.round(parseFloat(m))));
const NAMES = {Alabama:'AL',Alaska:'AK',Arizona:'AZ',Arkansas:'AR',California:'CA',Colorado:'CO',Connecticut:'CT',Delaware:'DE','District of Columbia':'DC',Florida:'FL',Georgia:'GA',Hawaii:'HI',Idaho:'ID',Illinois:'IL',Indiana:'IN',Iowa:'IA',Kansas:'KS',Kentucky:'KY',Louisiana:'LA',Maine:'ME',Maryland:'MD',Massachusetts:'MA',Michigan:'MI',Minnesota:'MN',Mississippi:'MS',Missouri:'MO',Montana:'MT',Nebraska:'NE',Nevada:'NV','New Hampshire':'NH','New Jersey':'NJ','New Mexico':'NM','New York':'NY','North Carolina':'NC','North Dakota':'ND',Ohio:'OH',Oklahoma:'OK',Oregon:'OR',Pennsylvania:'PA','Rhode Island':'RI','South Carolina':'SC','South Dakota':'SD',Tennessee:'TN',Texas:'TX',Utah:'UT',Vermont:'VT',Virginia:'VA',Washington:'WA','West Virginia':'WV',Wisconsin:'WI',Wyoming:'WY'};
const states = topojson.feature(usA, usA.objects.states).features.map(f => [NAMES[f.properties.name] || f.properties.name, round(path(f))]);
const borders = round(path(topojson.mesh(usA, usA.objects.states, (a, b) => a !== b)));
const nation = round(path(topojson.feature(usA, usA.objects.nation)));
const places = JSON.parse(fs.readFileSync('places.json'));

// Deterministic schedule: 5 places/day, distinct groups, >=150 mi apart, no repeat within 30 days,
// and a fixed mix of 3 easy (tier 1), 1 tricky (tier 2), 1 hard (tier 3), ordered easiest first.
const MIX = { 1: 3, 2: 1, 3: 1 };
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rand = rng(20261207);
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const miles = (a, b) => geoDistance([places[a][4], places[a][3]], [places[b][4], places[b][3]]) * 3958.8;
const DAYS = 730, lastUsed = {}; let queue = [];
const days = [];
// Keep every day already published (through tomorrow) so adding places never changes past or current puzzles.
const LAUNCH = new Date(2026, 11, 7);
const keepThrough = process.env.KEEP_DAYS ? +process.env.KEEP_DAYS : Math.max(0, Math.round((new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) - LAUNCH) / 86400000)) + 2;
const PUBLISHED = '../data.js';
if (fs.existsSync(PUBLISHED)) {
  const old = JSON.parse(fs.readFileSync(PUBLISHED, 'utf8').replace(/^window\.PARKPIN_DATA=/, '').replace(/;\s*$/, ''));
  const oldIndex = new Map(old.places.map((p, i) => [p[0], i]));
  const newIndex = new Map(places.map((p, i) => [p[0], i]));
  for (let d = 0; d < Math.min(keepThrough, old.days.length); d++) {
    const mapped = old.days[d].map(i => newIndex.get(old.places[i][0]));
    if (mapped.some(i => i === undefined)) throw new Error('A place used on published day ' + (d + 1) + ' was removed or renamed. Keep it in places.json.');
    days.push(mapped); mapped.forEach(i => lastUsed[i] = d);
  }
  console.log('kept', days.length, 'published days');
}
const used = new Set(days.flat());
// Retired places stay in the data (published puzzles and replays use them) but are never scheduled again.
const retired = new Set((fs.existsSync('retired.json') ? JSON.parse(fs.readFileSync('retired.json')) : []).map(n => places.findIndex(p => p[0] === n)).filter(i => i >= 0));
const tierOf = i => places[i][7] || 2;
// One queue per tier; places not yet used go first.
const queues = {};
for (const t of [1, 2, 3]) {
  const all = [...places.keys()].filter(i => tierOf(i) === t && !retired.has(i));
  queues[t] = shuffle(all.filter(i => !used.has(i))).concat(shuffle(all.filter(i => used.has(i))));
}
const GAP = { 1: 20, 2: 30, 3: 30 }; // easy places repeat sooner: there are ~70 of them and 3 are used every day
for (let d = days.length; d < DAYS; d++) {
  const pick = [];
  for (const t of [1, 2, 3]) {
    let need = MIX[t];
    const q = queues[t];
    if (q.length < 60) q.push(...shuffle([...places.keys()].filter(i => tierOf(i) === t && !retired.has(i))));
    for (let i = 0; i < q.length && need > 0; i++) {
      const c = q[i];
      if (pick.includes(c)) continue;
      if (lastUsed[c] !== undefined && d - lastUsed[c] < GAP[t]) continue;
      if (pick.some(p => places[p][6] === places[c][6] || miles(p, c) < 150)) continue;
      // At most one state park a day: most players only know the ones in their own state.
      if (places[c][1] === 'State Park' && pick.some(p => places[p][1] === 'State Park')) continue;
      // Pin Park: at least one of the easy places each day is a park, trail or monument, not just a landmark.
      if (t === 1 && need === 1 && places[c][1] === 'Landmark' && pick.every(p => places[p][1] === 'Landmark')) continue;
      pick.push(c); q.splice(i, 1); i--; need--;
    }
    if (need > 0) throw new Error('schedule stuck on day ' + (d + 1) + ' tier ' + t);
  }
  pick.forEach(p => lastUsed[p] = d);
  days.push(pick);
}
const slug = x => x.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-');
const photos = fs.existsSync('photos.json') ? JSON.parse(fs.readFileSync('photos.json')) : {};
// Tidy Commons author strings for the credit line: the person or agency, without Flickr hometowns,
// wiki user prefixes or talk-page links. Exact fixes first for strings no rule reads well.
const ARTIST_FIX = {
  'Athleticamps derivative work': 'Athleticamps, edited by Maps and stuff',
  'Bubba73 (talk), (Jud McCranie)': 'Jud McCranie',
  'Eric Guinther, User:Marshman': 'Eric Guinther',
  'Mariordo (Mario Roberto Durán Ortiz)': 'Mario Roberto Durán Ortiz',
  'Mr. David Sinson, NOAA, Office of Coast Survey': 'David Sinson, NOAA',
  'National Park Service of the United States of America': 'National Park Service',
  'Everglades NPS from Homestead, Florida, United States': 'National Park Service',
  'Shenandoah National Park from Virginia': 'National Park Service',
  'Kelvin Kay -- Kkmd at English Wikipedia': 'Kelvin Kay',
  'Chuck Homler d/b/a Focus On Wildlife': 'Chuck Homler',
  'Work permit Original author=Cliff': 'Cliff',
  'Lionello DelPiccolo liodp': 'Lionello DelPiccolo',
};
const US_PLACE = /,|\b(USA|United States|United Kingdom|UK)\b/;
function cleanArtist(a) {
  let s = String(a || '').trim();
  for (const k in ARTIST_FIX) if (s.startsWith(k)) return ARTIST_FIX[k];
  let m = s.match(/No machine-readable author provided\.\s*(.+?) assumed/i); if (m) s = m[1];
  m = s.match(/The original uploader was (.+?) at /i); if (m) s = m[1];
  s = s.replace(/\s*derivative work:.*$/i, '').replace(/\s*\((talk|@)[^)]*\)/gi, '').replace(/Flickr user:\s*/i, '')
      .replace(/\b(en:|w:)?User:/gi, '').replace(/^(en|w):/i, '')
      .replace(/https?:\/\/\S+/g, '').replace(/\s*\([^)]*on Flickr\)/i, '')
      .replace(/\s+(at English Wikipedia|on en)$/i, '')
      .replace(/\s+-\s+.*$/, '').replace(/,\s*(www\.\S+|PD Photo\.?)$/i, '');
  m = s.match(/^(.+?) from (.+)$/); if (m && US_PLACE.test(m[2])) s = m[1];
  s = s.replace(/^Peter Rivera Stamford.*$/, 'Peter Rivera').replace(/^NPS Photo$/i, 'NPS').replace(/^Mr\.\s+/, '')
       .replace(/[.,]\s*$/, '').replace(/\s+/g, ' ').trim();
  if (/^unknown/i.test(s) || !s) return 'Unknown author';
  if (s.length > 48) s = s.slice(0, 48).replace(/[\s,]+\S*$/, '') + '…';
  return s;
}
const photo = n => { const c = photos[slug(n)]; return c && fs.existsSync('../photos/' + slug(n) + '.webp') ? [slug(n), cleanArtist(c.artist), c.license, c.page] : 0; };
const clues = JSON.parse(fs.readFileSync("clues.json"));
const data = { places: places.map(([n, t, s, lat, lon, fact, , tier]) => [n, t, s, lat, lon, fact, tier || 2, photo(n), clues[n] || ""]), days, retired: [...retired] };
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/data.js', 'window.PARKPIN_DATA=' + JSON.stringify(data) + ';');
fs.writeFileSync('out/map.js', 'window.PARKPIN_MAP=' + JSON.stringify({ states, borders, nation }) + ';');
const stat = f => (fs.statSync(f).size / 1024).toFixed(0) + 'KB';
console.log('data', stat('out/data.js'), 'map', stat('out/map.js'), 'days', days.length);
const uses = {}; days.slice(0, 38).flat().forEach(p => uses[p] = (uses[p] || 0) + 1);
console.log('first 38 days distinct places:', Object.keys(uses).length, 'of', places.length);
console.log('day 1:', days[0].map(i => places[i][0]).join(' | '));
