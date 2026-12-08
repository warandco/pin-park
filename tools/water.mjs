// Builds /terrain/water.json (major rivers, lakes) and /terrain/water-minor.json (minor rivers) in the map's projection.
// Source: Natural Earth 10m (public domain). Usage: node water.mjs <dir with the four NE geojson files>
import fs from 'fs';
import { geoAlbersUsa, geoContains, geoPath } from 'd3-geo';
import * as topojson from 'topojson-client';
const dir = process.argv[2];
const read = f => JSON.parse(fs.readFileSync(dir + '/' + f + '.geojson'));
const proj = geoAlbersUsa().scale(1300).translate([487.5, 305]);
const us = JSON.parse(fs.readFileSync('node_modules/us-atlas/nation-10m.json'));
const nation = topojson.feature(us, us.objects.nation);
const inUS = g => { const pts = []; const walk = c => typeof c[0] === 'number' ? pts.push(c) : c.forEach(walk); walk(g.coordinates); for (let i = 0; i < pts.length; i += Math.max(1, pts.length >> 4)) if (geoContains(nation, pts[i])) return true; return false; };
// Project and thin a line to points >= tol units apart, rounded to 0.1.
function lines(feats, tol) {
  let d = '';
  for (const f of feats) {
    const g = f.geometry; if (!g) continue;
    const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : [];
    const closed = /Polygon/.test(g.type);
    for (const part of parts) {
      let out = [], last = null;
      for (const c of part) { const p = proj(c); if (!p) { if (out.length > 1) d += seg(out, closed); out = []; last = null; continue; }
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= tol) { out.push(p); last = p; } }
      const p = part.length && proj(part[part.length - 1]); if (p && last && (p[0] !== last[0] || p[1] !== last[1])) out.push(p);
      if (out.length > 1) d += seg(out, closed);
    }
  }
  return d;
}
const r1 = n => Math.round(n * 10) / 10;
function seg(pts, closed) { return 'M' + pts.map(p => r1(p[0]) + ',' + r1(p[1])).join('L') + (closed ? 'Z' : ''); }
const rivers = read('ne_10m_rivers_lake_centerlines').features.concat(read('ne_10m_rivers_north_america').features).filter(f => f.geometry && inUS(f.geometry));
const lakes = read('ne_10m_lakes').features.concat(read('ne_10m_lakes_north_america').features).filter(f => f.geometry && inUS(f.geometry));
const sr = f => +f.properties.scalerank;
const out = {
  src: 'Natural Earth (public domain)',
  major: lines(rivers.filter(f => sr(f) <= 6 && !/Lake Centerline/i.test(f.properties.featurecla)), 0.6),
  minor: lines(rivers.filter(f => sr(f) > 6 && sr(f) <= 10 && !/Lake Centerline/i.test(f.properties.featurecla)), 0.35),
  lakes: lines(lakes.filter(f => sr(f) <= 10), 0.35)
};
// Minor rivers only show when zoomed in, so they ship in their own file and load on first zoom.
const { minor, ...main } = out;
fs.writeFileSync('../terrain/water.json', JSON.stringify(main));
fs.writeFileSync('../terrain/water-minor.json', JSON.stringify({ src: out.src, minor }));
console.log('rivers', rivers.length, 'lakes', lakes.length, Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])));
