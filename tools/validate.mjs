import fs from 'fs';
import * as topojson from 'topojson-client';
import { geoContains, geoAlbersUsa } from 'd3-geo';
const us = JSON.parse(fs.readFileSync('node_modules/us-atlas/states-10m.json'));
const states = topojson.feature(us, us.objects.states).features;
const AB = {AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',DC:'District of Columbia'};
const proj = geoAlbersUsa().scale(1300).translate([487.5, 305]);
const places = JSON.parse(fs.readFileSync('places.json'));
let bad = 0; const names = new Set();
for (const [name, type, st, lat, lon] of places) {
  if (names.has(name)) { console.log('DUP', name); bad++; } names.add(name);
  const pt = [lon, lat];
  const inState = states.find(f => geoContains(f, pt));
  const allowed = st.split(',').map(s => AB[s]);
  const xy = proj(pt);
  // coastal/island points can sit just offshore at this map resolution: accept if within ~6 miles of an allowed state
  let ok = inState && allowed.includes(inState.properties.name);
  let note = inState ? inState.properties.name : 'water/outside';
  if (!ok && !inState) {
    for (const d of [0.03,0.06,0.09]) for (const [dx,dy] of [[d,0],[-d,0],[0,d],[0,-d],[d,d],[-d,-d],[d,-d],[-d,d]]) {
      const f = states.find(f => geoContains(f, [lon+dx, lat+dy]));
      if (f && allowed.includes(f.properties.name)) { ok = true; note = 'near-coast ' + f.properties.name; }
    }
  }
  if (!ok || !xy) { console.log('BAD', name, st, lat, lon, '->', note, xy ? '' : '(off map)'); bad++; }
}
console.log(places.length, 'places;', bad, 'problems');
const types = {}; places.forEach(p => types[p[1]] = (types[p[1]]||0)+1); console.log(types);
