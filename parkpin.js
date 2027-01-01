/* Pin Park: a daily map game. Self-contained: needs data.js, map.js, d3-array, d3-geo. */
(function () {
  'use strict';
  var DATA = window.PARKPIN_DATA, MAP = window.PARKPIN_MAP, d3 = window.d3;
  var STORE = 'parkpin-v1';
  var LAUNCH = new Date(2026, 11, 7); // Dec 7, 2026 = puzzle #1 (local time)
  var ROUNDS = 5;
  var STATE_NAMES = {AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaiʻi',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',DC:'Washington, D.C.'};
  var proj = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);
  var SVGNS = 'http://www.w3.org/2000/svg';
  var $ = function (id) { return document.getElementById(id); };
  function track(name, params) { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); }

  // ── Day + puzzle ─────────────────────────────────────────────
  function dayIndex(d) {
    var a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((a - LAUNCH) / 86400000);
  }
  var today = new Date();
  var todayNo = Math.max(0, dayIndex(today)) + 1;
  // Modes: daily (default), archive (?p=N, a past puzzle), practice (?practice, add &clue for clue mode).
  var params = new URLSearchParams(location.search);
  var mode = 'daily', puzzleNo = todayNo;
  var askedNo = parseInt(params.get('p'), 10);
  if (askedNo >= 1 && askedNo < todayNo) { mode = 'archive'; puzzleNo = askedNo; }
  else if (params.has('practice')) mode = 'practice';
  var clue = mode === 'practice' && params.has('clue');
  function place(i, no) {
    var p = DATA.places[i];
    return { name: p[0], type: p[1], states: p[2].split(','), lat: p[3], lon: p[4], fact: p[5], photo: p[7] || null, clue: p[8] || '', tier: no === 1 ? 1 : (p[6] || 2) };
  }
  function practicePicks() {
    var byTier = { 1: [], 2: [], 3: [] };
    var retired = DATA.retired || [];
    DATA.places.forEach(function (p, i) { if (retired.indexOf(i) < 0) (byTier[p[6] || 2] || byTier[2]).push(i); });
    for (var tries = 0; tries < 200; tries++) {
      var out = [], ok = true;
      [[1, 2], [2, 2], [3, 1]].forEach(function (tn) {
        for (var k = 0; k < tn[1]; k++) {
          var pool = byTier[tn[0]], c = pool[Math.floor(Math.random() * pool.length)];
          if (out.indexOf(c) >= 0) { ok = false; return; }
          out.push(c);
        }
      });
      for (var a = 0; ok && a < out.length; a++) for (var b = a + 1; b < out.length; b++) {
        var A = DATA.places[out[a]], B = DATA.places[out[b]];
        if (d3.geoDistance([A[4], A[3]], [B[4], B[3]]) * 3958.8 < 150) ok = false;
      }
      if (ok) return out;
    }
    return out;
  }
  var dayIdx = puzzleNo - 1;
  var picks = (mode === 'practice' ? practicePicks() : DATA.days[dayIdx % DATA.days.length]).map(function (i) { return place(i, mode === 'practice' ? 0 : puzzleNo); });

  // ── Storage ──────────────────────────────────────────────────
  function load() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; } }
  // Another tab may have saved newer games since this one loaded. Start from what is stored now and add only
  // what this tab changed, so an old tab can never erase newer days.
  function save() {
    var s = load();
    s.games = s.games || {}; s.archive = s.archive || {};
    if (mode === 'daily') s.games[puzzleNo] = further(s.games[puzzleNo], game);
    if (mode === 'archive') s.archive[puzzleNo] = further(s.archive[puzzleNo], game);
    if (store.seenHelp) s.seenHelp = true;
    s.stats = statsFrom(s.games, s.stats);
    store = s;
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) {}
  }
  // Two tabs on the same puzzle: the first finished game counts, otherwise the one with more places answered.
  function further(stored, mine) {
    if (!stored || stored === mine || !stored.rounds) return mine;
    if (stored.done) return stored;
    return mine.done || mine.rounds.length >= stored.rounds.length ? mine : stored;
  }
  // Stats come from the finished daily games themselves, so a wrong streak repairs itself.
  function statsFrom(games, old) {
    var days = Object.keys(games).filter(function (n) { return games[n] && games[n].done; }).map(Number).sort(function (a, b) { return a - b; });
    if (!days.length) return old;
    var last = days[days.length - 1], before = old && old.played > days.length ? old : null; // older games are missing: keep their totals
    if (before && before.last >= last) return before;
    var s = { played: days.length, best: 0, sum: 0, streak: 0, maxStreak: old && old.maxStreak || 0, last: null };
    days.forEach(function (n) {
      var pts = games[n].rounds.reduce(function (a, x) { return a + x.pts; }, 0);
      s.sum += pts; s.best = Math.max(s.best, pts);
      s.streak = s.last === n - 1 ? s.streak + 1 : 1; s.last = n;
      s.maxStreak = Math.max(s.maxStreak, s.streak);
    });
    if (before) {
      s.played = before.played + 1; s.sum = before.sum + games[last].rounds.reduce(function (a, x) { return a + x.pts; }, 0);
      s.best = Math.max(s.best, before.best);
      if (before.last === last - 1) s.streak = Math.max(s.streak, before.streak + 1);
      s.maxStreak = Math.max(s.maxStreak, s.streak);
    }
    return s;
  }
  function showStreak() {
    var s = store.stats, n = s && s.last >= todayNo - 1 ? s.streak : 0;
    $('ppStreakChip').textContent = '🔥 ' + n; $('ppStreakChip').hidden = !n; // nothing to show until there is a streak
  }
  var store = load();
  store.games = store.games || {};
  store.archive = store.archive || {};
  store.stats = statsFrom(store.games, store.stats);
  var game;
  if (mode === 'daily') { game = store.games[puzzleNo] || { rounds: [], done: false }; store.games[puzzleNo] = game; }
  else if (mode === 'archive') { game = store.archive[puzzleNo] || { rounds: [], done: false }; store.archive[puzzleNo] = game; }
  else game = { rounds: [], done: false }; // practice is never saved

  // ── Scoring ──────────────────────────────────────────────────
  function miles(a, b) { return d3.geoDistance(a, b) * 3958.8; }
  // Harder places are more forgiving: wider full-points radius, slower falloff. Max stays 100.
  // Puzzle #1 was played before tiers existed, so it scores every place as easy.
  var TIERS = { 1: { full: 20, decay: 350, label: '' }, 2: { full: 40, decay: 500, label: '🥾 Tricky' }, 3: { full: 75, decay: 700, label: '⛰️ Hard' } };
  // Hint: a hinted place scores on the strict Easy curve (no tier forgiveness, since you now know
  // the state) and keeps 20%, so it maxes at 20. Already-played rounds keep their stored points.
  // Hint = a written clue about the area (not the state). It keeps half of what the answer would score.
  var HINT_KEEP = 0.5;
  function points(mi, hinted, tier) {
    var T = TIERS[tier] || TIERS[1];
    var p = mi <= T.full ? 100 : 100 * Math.exp(-(mi - T.full) / T.decay);
    // Taper: near misses barely change, but a far miss falls to 0 by 1,500 miles, so blind taps don't pay.
    p = Math.round(p * Math.max(0, 1 - Math.pow(mi / 1500, 2)));
    if (!hinted) return p;
    return Math.round(p * HINT_KEEP);
  }
  function square(p, hint) { return hint ? '💡' : p >= 85 ? '🟩' : p >= 55 ? '🟨' : p >= 25 ? '🟧' : '⬜'; }
  function rank(t) {
    return t >= 450 ? 'Trail Legend' : t >= 375 ? 'Summit Seeker' : t >= 275 ? 'Park Ranger' : t >= 175 ? 'Weekend Explorer' : 'Took the Scenic Route';
  }
  function total() { return game.rounds.reduce(function (s, r) { return s + r.pts; }, 0); }

  // ── Map ──────────────────────────────────────────────────────
  var svg = $('ppMap'), layer, stateEls = {};
  function el(tag, attrs, parent) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  var terrainG, waterG, hlG, terrain = null, tileEls = {}, detailT = 0;
  function drawMap() {
    var defs = el('defs', {}, svg);
    el('path', { d: MAP.nation }, el('clipPath', { id: 'ppClip' }, defs));
    el('path', { d: MAP.nation, 'class': 'lift', transform: 'translate(0.6,1.8)' }, svg); // land sits slightly raised
    var g = el('g', {}, svg);
    MAP.states.forEach(function (s) { stateEls[s[0]] = el('path', { d: s[1], 'class': 'land' }, g); });
    terrainG = el('g', { 'class': 'terrain', 'clip-path': 'url(#ppClip)' }, svg);
    waterG = el('g', { 'class': 'water', 'clip-path': 'url(#ppClip)' }, svg);
    el('path', { d: MAP.borders, 'class': 'borders' }, svg);
    hlG = el('g', { 'class': 'hls' }, svg);
    el('path', { d: MAP.nation, 'class': 'nation' }, svg);
    layer = el('g', {}, svg);
    loadTerrain();
  }
  // Terrain shading and water load after the game is playable; detail tiles load only where you zoom.
  // Terrain images fade in when they arrive instead of popping in.
  function texImage(attrs, parent) {
    var im = el('image', attrs, parent);
    im.setAttribute('class', 'tex');
    im.addEventListener('load', function () { im.setAttribute('class', 'tex in'); });
    im.addEventListener('error', function () { im.setAttribute('class', 'tex in'); });
    return im;
  }
  function loadTerrain() {
    if (!window.fetch) return;
    // The base texture is preloaded from the page head, so draw it right away instead of waiting for the manifest.
    texImage({ href: '/terrain/base.webp?v=' + TERRAIN_V, x: 0, y: 0, width: VBW, height: VBH, preserveAspectRatio: 'none' }, terrainG);
    fetch('/terrain/manifest.json?v=' + TERRAIN_V).then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
      if (!m) return;
      terrain = m;
      updateDetail();
    }).catch(function () {});
    fetch('/terrain/water.json?v=' + TERRAIN_V).then(function (r) { return r.ok ? r.json() : null; }).then(function (w) {
      if (!w) return;
      el('path', { d: w.lakes, 'class': 'lake' }, waterG);
      minorEl = el('path', { 'class': 'river minor' }, waterG);
      el('path', { d: w.major, 'class': 'river' }, waterG);
      if (w.minor) minorEl.setAttribute('d', w.minor); // older single-file format
      else if (ppu() > 1.7) loadMinorRivers();
    }).catch(function () {});
  }
  // Detail tiles load only where you look, and only once the screen shows more pixels than the layer below.
  // Level 'd' (medium zoom) and, if built, 'd2' (deep zoom, 3x sharper) each draw in their own group so deeper detail stays on top.
  var levelGs = [];
  var minorEl = null, minorLoading = false;
  function loadMinorRivers() {
    if (minorLoading || !minorEl || !window.fetch) return;
    minorLoading = true;
    fetch('/terrain/water-minor.json?v=' + TERRAIN_V).then(function (r) { return r.ok ? r.json() : null; }).then(function (w) {
      if (w && w.minor) minorEl.setAttribute('d', w.minor);
    }).catch(function () { minorLoading = false; });
  }
  function updateDetail() {
    if (!terrain || vb.w > home.w * 0.7) return;
    var dens = ppu() * (window.devicePixelRatio || 1);
    var levels = terrain.levels || [{ dir: 'd', cols: terrain.cols, rows: terrain.rows, res: 5, tiles: terrain.tiles }];
    var below = 1.6 / 1.3;
    levels.forEach(function (L, li) {
      var show = dens >= below * 1.3; below = L.res;
      if (!show) return;
      if (!levelGs[li]) levelGs[li] = el('g', {}, terrainG);
      var tw = VBW / L.cols, th = VBH / L.rows;
      L.tiles.forEach(function (t) {
        var k = L.dir + '/' + t;
        if (tileEls[k]) return;
        var cr = t.split('-'), x = cr[0] * tw, y = cr[1] * th;
        if (x > vb.x + vb.w || x + tw < vb.x || y > vb.y + vb.h || y + th < vb.y) return;
        tileEls[k] = texImage({ href: '/terrain/' + L.dir + '/' + t + '.webp?v=' + terrain.v, x: x, y: y, width: tw + 0.3, height: th + 0.3, preserveAspectRatio: 'none' }, levelGs[li]);
      });
    });
  }
  function svgPoint(evt) {
    var pt = svg.createSVGPoint();
    var t = evt.changedTouches ? evt.changedTouches[0] : evt;
    pt.x = t.clientX; pt.y = t.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }
  // ── Zoom (pinch/spread, double-tap, wheel, buttons) ─────────
  var VBW = 975, VBH = 610, MINW = 50, TERRAIN_V = 3; // MINW: deepest zoom shows ~50 map units (~150 miles) across
  // The map fills whatever box it's given: 'home' is the US (with Alaska/Hawaii) fitted into that box,
  // padded with water on the long side. Zoom and pan stay inside home.
  var CX = 0, CY = 0, CW = 975, CH = 610;
  var home = { x: 0, y: 0, w: VBW, h: VBH }, vb = { x: 0, y: 0, w: VBW, h: VBH }, markers = [], boxW = 0, boxH = 0;
  var sheet = 0;      // phones: how many pixels of the map the result covers
  var result = null;  // after a guess: { g, a, labels }, so the view can be redone when the map changes size
  function computeHome() {
    var r = svg.getBoundingClientRect(); boxW = r.width || boxW || 360;
    var A = r.width && r.height ? r.width / r.height : CW / CH, w = CW, h = CH;
    if (A < CW / CH) h = CW / A; else w = CH * A;
    boxH = r.height || boxH;
    if (sheet && boxH) { // the result covers the bottom of the map: center the country in what is left
      w = Math.max(w, CH * boxW / (boxH - sheet)); h = w / A;
      home = { x: CX + CW / 2 - w / 2, y: CY + CH / 2 - ((boxH - sheet) / 2 + 16) * w / boxW, w: w, h: h };
      return;
    }
    home = { x: CX + CW / 2 - w / 2, y: CY + CH / 2 - h / 2, w: w, h: h };
  }
  function ppu() { return boxW / vb.w; } // screen pixels per map unit
  // Markers keep the same on-screen size whatever the zoom or map size (~24px pin).
  function zs() { return 0.7 / ppu(); }
  function mark(g, x, y) { markers.push({ g: g, x: x, y: y }); g.setAttribute('transform', 'translate(' + x + ',' + y + ') scale(' + zs() + ')'); return g; }
  function applyVB() {
    svg.setAttribute('viewBox', vb.x + ' ' + vb.y + ' ' + vb.w + ' ' + vb.h);
    markers.forEach(function (m) { m.g.setAttribute('transform', 'translate(' + m.x + ',' + m.y + ') scale(' + zs() + ')'); });
    var z = vb.w < home.w - 0.5;
    svg.classList.toggle('zoomed', z);
    svg.classList.toggle('z2', ppu() > 1.7);
    if (ppu() > 1.7) loadMinorRivers();
    clearTimeout(detailT); detailT = setTimeout(updateDetail, 180); // load tiles once the view settles
    if ($('ppZoomOut')) { $('ppZoomOut').disabled = !z; $('ppZoomReset').style.display = z ? '' : 'none'; $('ppZoomIn').disabled = vb.w <= MINW + 0.5; }
  }
  function clampTo(o) {
    o.w = Math.max(Math.min(MINW, home.w), Math.min(home.w, o.w)); o.h = o.w * home.h / home.w;
    o.x = Math.max(home.x, Math.min(home.x + home.w - o.w, o.x)); o.y = Math.max(home.y, Math.min(home.y + home.h - o.h, o.y));
    return o;
  }
  function clampVB() { clampTo(vb); }
  // When the map box changes size (rotation, layout), keep the same center and zoom.
  function onResize() {
    if (result) layoutReveal();
    var zoomed = vb.w < home.w - 0.5, f = vb.w / home.w, cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2;
    computeHome();
    if (result && result.shown && (Math.abs(boxW - result.w) > 1 || Math.abs(boxH - sheet - result.seen) > 1)) { zoomToResult(true); return; }
    if (!zoomed) { vb = { x: home.x, y: home.y, w: home.w, h: home.h }; }
    else { vb.w = home.w * f; vb.h = vb.w * home.h / home.w; vb.x = cx - vb.w / 2; vb.y = cy - vb.h / 2; clampVB(); }
    applyVB();
  }
  function zoomAt(px, py, f, anim) {
    var nw = Math.max(MINW, Math.min(home.w, vb.w / f)), k = nw / vb.w;
    var t = clampTo({ x: px - (px - vb.x) * k, y: py - (py - vb.y) * k, w: nw });
    if (anim) animateVB(t); else { stopAnim(); vb = t; applyVB(); }
  }
  // Smooth zoom: glide the view to a target over ~280ms.
  var animId = 0;
  function stopAnim() { if (animId) cancelAnimationFrame(animId); animId = 0; }
  function animateVB(t, dur) {
    stopAnim();
    var f = { x: vb.x, y: vb.y, w: vb.w }, t0 = performance.now(), D = dur || 280;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) D = 1;
    (function step(now) {
      var u = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - u, 3);
      vb.w = f.w * Math.pow(t.w / f.w, e); vb.h = vb.w * home.h / home.w;
      vb.x = f.x + (t.x - f.x) * e; vb.y = f.y + (t.y - f.y) * e;
      applyVB();
      animId = u < 1 ? requestAnimationFrame(step) : 0;
    })(t0);
  }
  // After an answer: glide in so the pin and the real spot both fill the part of the map you can see,
  // with room above for the answer's pin and name.
  function zoomToResult(now) {
    var g = result.g, a = result.a, top = 108, side = 46, low = 42, seen = boxH - sheet;
    var x0 = Math.min(g[0], a[0]), x1 = Math.max(g[0], a[0]), y0 = Math.min(g[1], a[1]), y1 = Math.max(g[1], a[1]);
    var w = Math.max((x1 - x0) * boxW / Math.max(60, boxW - side * 2), (y1 - y0) * boxW / Math.max(40, seen - top - low), 60);
    w = Math.min(w, home.w * 1.35);
    var t = { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - (top + (seen - top - low) / 2) * w / boxW, w: w, h: w * boxH / boxW };
    result.w = boxW; result.seen = seen;
    placeLabels(t);
    if (now) { stopAnim(); vb = t; applyVB(); } else animateVB(t, 750);
  }
  function resetZoom(anim) { var t = { x: home.x, y: home.y, w: home.w, h: home.h }; if (anim) animateVB(t); else { stopAnim(); vb = t; applyVB(); } }
  function clientToSvg(cx, cy) {
    var pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }
  var ptrs = {}, nPtr = 0, drag = null, pinch = null, moved = false, lastTap = null, vel = null;
  function setupZoom() {
    svg.addEventListener('pointerdown', function (e) {
      stopAnim(); vel = null;
      // A new touch sequence starts with a primary pointer. If an earlier finger's lift was never
      // delivered (Safari can drop it), its stale entry would turn one finger into a phantom pinch.
      if (e.isPrimary) { ptrs = {}; nPtr = 0; pinch = null; drag = null; }
      try { svg.setPointerCapture(e.pointerId); } catch (err) {}
      if (!ptrs[e.pointerId]) nPtr++;
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (nPtr === 1) { drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y }; moved = false; }
      if (nPtr === 2) {
        var a = Object.keys(ptrs).map(function (k) { return ptrs[k]; });
        var c = clientToSvg((a[0].x + a[1].x) / 2, (a[0].y + a[1].y) / 2);
        pinch = { d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1, w: vb.w, cx: c.x, cy: c.y };
        moved = true; vel = null;
      }
    });
    svg.addEventListener('pointermove', function (e) {
      if (!ptrs[e.pointerId]) return;
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      var rect = svg.getBoundingClientRect();
      if (pinch && nPtr >= 2) {
        var a = Object.keys(ptrs).map(function (k) { return ptrs[k]; });
        var d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1;
        var nw = Math.max(MINW, Math.min(home.w, pinch.w * pinch.d / d));
        var mx = ((a[0].x + a[1].x) / 2 - rect.left) / rect.width, my = ((a[0].y + a[1].y) / 2 - rect.top) / rect.height;
        vb.w = nw; vb.h = nw * home.h / home.w;
        vb.x = pinch.cx - mx * vb.w; vb.y = pinch.cy - my * vb.h;
        clampVB(); applyVB(); e.preventDefault();
      } else if (drag && nPtr === 1 && vb.w < home.w - 0.5) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
        if (moved) {
          var nx = drag.vx - dx * vb.w / rect.width, ny = drag.vy - dy * vb.h / rect.height, now = performance.now();
          if (vel && now > vel.t) { var dt = now - vel.t; vel = { vx: 0.7 * (nx - vel.x) / dt + 0.3 * vel.vx, vy: 0.7 * (ny - vel.y) / dt + 0.3 * vel.vy, x: nx, y: ny, t: now }; }
          else vel = { vx: 0, vy: 0, x: nx, y: ny, t: now };
          vb.x = nx; vb.y = ny; clampVB(); applyVB(); e.preventDefault();
        }
      }
    });
    function up(e) {
      if (ptrs[e.pointerId]) { delete ptrs[e.pointerId]; nPtr--; }
      if (pinch && nPtr < 2) {
        pinch = null; vel = null;
        // One finger still down after a pinch: restart the drag from where it is now and from the
        // current view. Without this, the drag reuses its pre-pinch start and the map jumps back.
        var rest = Object.keys(ptrs).map(function (k) { return ptrs[k]; })[0];
        drag = rest ? { x: rest.x, y: rest.y, vx: vb.x, vy: vb.y } : null;
      }
      if (nPtr === 0) {
        // Flick to pan: keep gliding briefly after the finger lifts.
        if (drag && moved && vel && performance.now() - vel.t < 60 && Math.hypot(vel.vx, vel.vy) > 0.02) glide(vel.vx, vel.vy);
        drag = null; vel = null;
      }
    }
    function glide(vx, vy) {
      stopAnim();
      var last = performance.now();
      (function step(now) {
        var dt = Math.min(32, now - last); last = now;
        vb.x += vx * dt; vb.y += vy * dt; clampVB(); applyVB();
        var k = Math.pow(0.994, dt); vx *= k; vy *= k;
        animId = Math.hypot(vx, vy) > 0.004 ? requestAnimationFrame(step) : 0;
      })(last);
    }
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up); svg.addEventListener('pointerleave', up);
    svg.addEventListener('lostpointercapture', up);
    function clearPtrs() { ptrs = {}; nPtr = 0; pinch = null; drag = null; vel = null; }
    window.addEventListener('blur', clearPtrs);
    document.addEventListener('visibilitychange', clearPtrs);
    svg.addEventListener('wheel', function (e) {
      // Trackpad pinch arrives as ctrl+wheel; plain wheel scrolls the page as usual.
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      var c = clientToSvg(e.clientX, e.clientY);
      zoomAt(c.x, c.y, Math.exp(-e.deltaY * 0.0025), false);
    }, { passive: false });
    function btnZoom(f) { zoomAt(vb.x + vb.w / 2, vb.y + vb.h / 2, f, true); }
    $('ppZoomIn').addEventListener('click', function () { btnZoom(2); });
    $('ppZoomOut').addEventListener('click', function () { btnZoom(0.5); });
    $('ppZoomReset').addEventListener('click', function () { resetZoom(true); });
    computeHome(); vb = { x: home.x, y: home.y, w: home.w, h: home.h }; applyVB();
    if (window.ResizeObserver) new ResizeObserver(function () { onResize(); }).observe(svg);
    else window.addEventListener('resize', onResize);
    window.addEventListener('resize', fitMap);
    fitMap();
  }

  function pinIcon(x, y, color, cls, drop) {
    var g = mark(el('g', { 'class': cls || '' }, layer), x, y);
    if (drop) el('circle', { cx: 0, cy: 0, r: 10, 'class': 'ripple' }, g);
    var b = el('g', { 'class': drop ? 'drop' : '' }, g);
    el('ellipse', { cx: 0, cy: 0, rx: 5, ry: 2, fill: 'rgba(0,0,0,.25)' }, b);
    el('path', { d: 'M0 0 C-9 -12 -12 -17 -12 -23 A12 12 0 1 1 12 -23 C12 -17 9 -12 0 0Z', fill: color, stroke: '#fff', 'stroke-width': 2.5 }, b);
    el('circle', { cx: 0, cy: -23, r: 4.5, fill: '#fff' }, b);
    return g;
  }
  // The real spot: a big pin in a color the map never uses. K undoes the marker scale, so sizes here are screen pixels.
  var K = 1 / 0.7;
  function answerIcon(x, y) {
    var g = mark(el('g', { 'class': 'answer' }, layer), x, y), b = el('g', { transform: 'scale(' + K + ')' }, g);
    el('ellipse', { cx: 0, cy: 0, rx: 13, ry: 5, fill: 'rgba(27,38,32,.3)' }, b);
    var d = el('g', { 'class': 'drop' }, b);
    el('path', { d: 'M0 0 C-15 -20 -20 -28 -20 -38 A20 20 0 1 1 20 -38 C20 -28 15 -20 0 0Z', fill: '#c2185b', stroke: '#fff', 'stroke-width': 3.5 }, d);
    el('path', { d: 'M-5 -28 V-49 L10 -43.5 L-5 -38', fill: '#fff', stroke: '#fff', 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, d);
  }
  function plate(x, y, text, cls) {
    var g = mark(el('g', { 'class': 'plate ' + cls }, layer), x, y), b = el('g', {}, g);
    var box = el('rect', { rx: 8 }, b), tx = el('text', { 'text-anchor': 'middle', y: 0 }, b);
    tx.textContent = text;
    var w = tx.getBBox().width + 20, h = cls === 'you' ? 24 : 30;
    box.setAttribute('x', -w / 2); box.setAttribute('y', -h / 2); box.setAttribute('width', w); box.setAttribute('height', h);
    tx.setAttribute('y', cls === 'you' ? 4.5 : 5.5);
    return { x: x, y: y, w: w, h: h, put: function (dx, dy) { b.setAttribute('transform', 'scale(' + K + ') translate(' + dx.toFixed(1) + ',' + dy.toFixed(1) + ')'); } };
  }
  // Put both labels where they fit in view t: try each side of the pin and keep the spot that covers the least.
  function placeLabels(t) {
    var s = boxW / t.w, n = result.name, y = result.you, bottom = boxH - sheet;
    var nx = (n.x - t.x) * s, ny = (n.y - t.y) * s, yx = (y.x - t.x) * s, yy = (y.y - t.y) * s;
    var zoomBtns = [boxW - 50, 6, boxW, 138], guess = [yx - 11, yy - 27, yx + 11, yy + 2], answer = [nx - 23, ny - 62, nx + 23, ny + 4];
    function over(b, c) { return Math.max(0, Math.min(b[2], c[2]) - Math.max(b[0], c[0])) * Math.max(0, Math.min(b[3], c[3]) - Math.max(b[1], c[1])); }
    function best(l, px, py, spots, avoid) {
      var pick = null, low = Infinity;
      spots.forEach(function (o) {
        var cx = Math.max(l.w / 2 + 5, Math.min(boxW - l.w / 2 - 5, px + o[0])), cy = py + o[1];
        var b = [cx - l.w / 2, cy - l.h / 2, cx + l.w / 2, cy + l.h / 2];
        var cost = Math.max(0, 4 - b[1]) * l.w + Math.max(0, b[3] - bottom + 4) * l.w;
        avoid.forEach(function (c) { cost += over(b, c); });
        if (cost < low - 0.5) { low = cost; pick = b; l.put(cx - px, cy - py); }
      });
      return pick;
    }
    var nb = best(n, nx, ny, [[0, -81], [28 + n.w / 2, -38], [-28 - n.w / 2, -38], [0, 24], [0, -96]], [zoomBtns, guess, answer]);
    var d = yx >= nx ? 1 : -1, out = 16 + y.w / 2;
    best(y, yx, yy, [[d * out, -14], [-d * out, -14], [0, 18], [0, -42], [d * out, 12], [-d * out, 12]], [zoomBtns, answer, nb, guess]);
  }
  // Short name for the map. The full name stays in the card above it.
  function shortName(n) {
    var s = n.replace(/ (National|State) .*$/, '').replace(/ \(.*\)$/, '');
    var unclear = s === 'Gulf' || Object.keys(STATE_NAMES).some(function (k) { return STATE_NAMES[k] === s; }); // Colorado National Monument
    return !s || unclear ? n : s;
  }

  // A small original boxy adventure-SUV icon (no logos), pointing right.
  function suvIcon() {
    var g = el('g', {}, layer);
    var body = el('g', { transform: 'translate(-17,-13)' }, g);
    el('rect', { x: 2, y: 5, width: 32, height: 10, rx: 3, fill: '#e7a83c', stroke: '#1b2620', 'stroke-width': 1.5 }, body);
    el('path', { d: 'M6 5 L9 0 H27 L31 5 Z', fill: '#e7a83c', stroke: '#1b2620', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, body);
    el('path', { d: 'M11 1.8 H18 V5 H10 Z M20 1.8 H26.5 L28.5 5 H20 Z', fill: '#cfe0dc' }, body);
    el('ellipse', { cx: 32.4, cy: 9, rx: 1.3, ry: 2.4, fill: '#fffaf0', stroke: '#1b2620', 'stroke-width': .8 }, body);
    el('circle', { cx: 9, cy: 15.5, r: 3.6, fill: '#1b2620' }, body);
    el('circle', { cx: 27, cy: 15.5, r: 3.6, fill: '#1b2620' }, body);
    return g;
  }

  // ── UI state ─────────────────────────────────────────────────
  var current = null, guessPin = null, hinted = false, locked = false;

  function setDots() {
    var dots = $('ppDots'); dots.innerHTML = '';
    var cur = game.rounds.length - (locked ? 1 : 0); // stays on this place until you move to the next one
    for (var i = 0; i < ROUNDS; i++) {
      var d = document.createElement('i');
      d.className = i < cur ? 'done' : (i === cur ? 'on' : '');
      dots.appendChild(d);
    }
  }
  // The colored terrain covers the state fills, so a highlighted state is drawn as a tinted outline above it.
  function clearHighlight() { if (hlG) hlG.innerHTML = ''; }
  function hlState(s) { if (stateEls[s]) el('path', { d: stateEls[s].getAttribute('d'), 'class': 'hl' }, hlG); }

  // Clue mode: blank out words from the place's own name and its state names so the fact doesn't give it away.
  var GENERIC = /^(national|park|parks|state|trail|monument|lake|mount|falls|canyon|river|island|islands|rock|point|the|area|recreation|seashore|lakeshore|memorial|preserve|natural|valley|bridge|creek|glen|hills|dunes|wilderness|springs|military)$/;
  // Photo thumbnail beside the place name: a free look at the landscape before pinning. Tap to enlarge.
  // Hidden in clue mode, where the photo would give the name away.
  var thumbPlace = null;
  function setThumb(p) {
    var t = $('ppThumb');
    thumbPlace = (p.photo && !clue) ? p : null;
    if (!thumbPlace) { t.hidden = true; return; }
    $('ppThumbImg').src = '/photos/' + p.photo[0] + '.webp';
    t.hidden = false;
  }
  function openPhoto() {
    if (!thumbPlace) return;
    var p = thumbPlace, lb = $('ppLightbox');
    $('ppLightboxImg').src = '/photos/' + p.photo[0] + '.webp'; $('ppLightboxImg').alt = 'Photo of ' + p.name;
    credit($('ppLightboxCredit'), p);
    lb.hidden = false; lb.focus && lb.focus();
    track('parkpin_photo', { puzzle: puzzleNo, round: game.rounds.length + (locked ? 0 : 1), mode: clue ? 'clue' : mode });
  }
  // Credit line: "Photo: <author>, <license>". The author links to the photo's Commons page,
  // the license to its Creative Commons deed (public domain photos have no deed link).
  function licenseUrl(l) {
    var m = /^CC (BY(?:-SA)?) (\d\.\d)(?: (igo|[a-z]{2}))?$/i.exec(l);
    if (m) return 'https://creativecommons.org/licenses/' + m[1].toLowerCase() + '/' + m[2] + '/' + (m[3] ? m[3].toLowerCase() + '/' : '');
    if (/^CC0/i.test(l)) return 'https://creativecommons.org/publicdomain/zero/1.0/';
    return '';
  }
  function link(text, href) {
    var a = document.createElement('a'); a.textContent = text; a.href = href; a.target = '_blank'; a.rel = 'noopener';
    a.addEventListener('click', function (e) { e.stopPropagation(); });
    return a;
  }
  function credit(box, p) {
    var lic = p.photo[2], url = licenseUrl(lic);
    box.textContent = 'Photo: ';
    box.appendChild(link(p.photo[1], p.photo[3]));
    box.appendChild(document.createTextNode(', '));
    if (url) box.appendChild(link(lic, url)); else box.appendChild(document.createTextNode(lic.toLowerCase()));
  }
  function closePhoto() { $('ppLightbox').hidden = true; }
  function maskClue(p) {
    var words = p.name.replace(/[^A-Za-zÀ-ÿʻ'\s-]/g, ' ').split(/[\s-]+/).filter(function (w) { return w.length >= 4 && !GENERIC.test(w.toLowerCase()); });
    p.states.forEach(function (s) { if (STATE_NAMES[s]) words.push(STATE_NAMES[s]); });
    var out = p.fact;
    words.forEach(function (w) {
      var stem = w.replace(/ʻ/g, '.?').replace(/(es|s)$/i, '');
      out = out.replace(new RegExp('\\b' + stem + '[a-zʻ]*(\'s)?\\b', 'gi'), '_____');
    });
    return out;
  }

  // While answering, the map takes all the height left on screen above the Submit bar.
  // Wide screens: after a guess the map keeps its full height and the result sits in a panel beside it,
  // so the score and the right answer are both visible without scrolling.
  function wide() { return window.matchMedia('(min-width: 900px)').matches; }
  // Wide screens: the result sits beside the map. Smaller screens: it slides up over the bottom of the map,
  // so the map never changes size and the Next button lands where Submit was.
  function layoutReveal() {
    var r = $('ppReveal'), card = document.querySelector('.pp-mapcard');
    r.style.top = ''; r.style.height = ''; r.style.marginTop = ''; sheet = 0;
    if (!$('ppPlay').classList.contains('revealed') || !card) return;
    if (wide()) { r.style.top = card.offsetTop + 'px'; r.style.height = card.offsetHeight + 'px'; return; }
    sheet = Math.max(0, Math.min(r.offsetHeight, card.offsetHeight - 170));
    r.style.marginTop = -sheet + 'px';
  }
  function fitMap() {
    var card = document.querySelector('.pp-mapcard'); if (!card) return;
    var play = $('ppPlay'), answering = play.classList.contains('answering');
    var w = card.getBoundingClientRect().width, natural = Math.round(w * CH / CW);
    var h = natural;
    if (answering) {
      var top = card.getBoundingClientRect().top + window.scrollY, act = document.querySelector('.pp-actions');
      var avail = window.innerHeight - top - (act ? act.offsetHeight : 76);
      h = Math.max(240, Math.min(avail, w * 2.2, natural * 1.9));
    }
    card.style.height = h + 'px';
    layoutReveal();
  }
  function startRound() {
    var r = game.rounds.length;
    if (r >= ROUNDS) return showResults(false);
    var p = picks[r];
    current = null; hinted = false; locked = false;
    layer.innerHTML = ''; markers = [];
    // Grow the map back to full size in one step, then glide out to the whole country (no snap).
    var card = document.querySelector('.pp-mapcard'), wasZoomed = vb.w < home.w - 0.5 || sheet > 0;
    result = null; document.querySelector('.pp-round').style.minHeight = '';
    if (card) card.style.transition = 'none';
    $('ppPlay').classList.remove('revealed');
    $('ppReveal').classList.remove('show');
    $('ppPlay').classList.add('answering'); fitMap();
    var cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2;
    computeHome();
    if (card) { void card.offsetHeight; card.style.transition = ''; }
    if (wasZoomed && r > 0) {
      vb.h = vb.w * home.h / home.w; vb.x = cx - vb.w / 2; vb.y = cy - vb.h / 2; clampVB(); applyVB();
      animateVB({ x: home.x, y: home.y, w: home.w, h: home.h }, 650);
    } else resetZoom();
    clearHighlight();
    $('ppStep').textContent = 'Place ' + (r + 1) + ' of ' + ROUNDS;
    $('ppType').textContent = p.type; $('ppType').setAttribute('data-t', p.type);
    var tl = (TIERS[p.tier] || TIERS[1]).label; $('ppDiff').textContent = tl; $('ppDiff').style.display = tl ? '' : 'none'; $('ppDiff').setAttribute('data-tier', p.tier);
    $('ppName').textContent = clue ? maskClue(p) : p.name;
    $('ppName').classList.toggle('clue', clue);
    $('ppHintLine').textContent = '';
    setThumb(p);
    $('ppHint').innerHTML = '💡 Hint<small>half points</small>'; $('ppHint').classList.remove('used');
    $('ppHint').title = 'Gives a clue about the area. That place then scores half.';
    $('ppHint').disabled = false; $('ppHint').style.display = '';
    if (game.rounds.length) $('ppPlay').classList.remove('first');
    $('ppLock').disabled = true; $('ppLock').textContent = 'Tap the map to answer';
    $('ppLock').style.display = ''; $('ppNextBtn').style.display = 'none';
    $('ppReveal').classList.remove('show');
    $('ppTip').classList.remove('hide');
    $('ppTip').textContent = 'Tap the map where you think it is';
    setDots();
    // A hint used before a reload still counts for this round.
    if (game.hintRound === r) { hinted = true; showHint(p); }
  }

  function onTap(evt) {
    if (moved) { moved = false; return; }
    if (locked || game.done) return;
    var p = svgPoint(evt);
    var now = Date.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(evt.clientX - lastTap.x, evt.clientY - lastTap.y) < 30) {
      zoomAt(p.x, p.y, 2.5, true); lastTap = null;
    } else lastTap = { t: now, x: evt.clientX, y: evt.clientY };
    var ll = proj.invert([p.x, p.y]);
    if (!ll) return;
    current = ll;
    if (guessPin) guessPin.remove();
    guessPin = pinIcon(p.x, p.y, '#e7a83c', '', true);
    if (navigator.vibrate) try { navigator.vibrate(8); } catch (e) {}
    $('ppLock').disabled = false; $('ppLock').textContent = 'Submit answer';
    $('ppTip').classList.add('hide');
  }

  function stateList(p) { return p.states.map(function (s) { return STATE_NAMES[s] || s; }).join(' / '); }
  function useHint() {
    if (locked) return;
    var p = picks[game.rounds.length];
    hinted = true;
    if (mode !== 'practice') { game.hintRound = game.rounds.length; save(); }
    showHint(p);
    track('parkpin_hint', { puzzle: puzzleNo, round: game.rounds.length + 1, mode: clue ? 'clue' : mode });
  }
  function showHint(p) {
    $('ppHint').disabled = true;
    var c = document.createElement('span'); c.textContent = p.clue || ('It’s in ' + stateList(p) + '.');
    $('ppHintLine').textContent = ''; $('ppHintLine').appendChild(c);
    $('ppHint').textContent = '½ points'; $('ppHint').classList.add('used');
    $('ppHint').title = 'Hint used. This place scores half.';
  }

  function animateDrive(from, to, done) {
    var line = el('line', { x1: from[0], y1: from[1], x2: from[0], y2: from[1], stroke: '#1b2620', 'stroke-width': 2.5, 'stroke-dasharray': '6 6', 'stroke-linecap': 'round', opacity: .75 }, layer);
    layer.insertBefore(line, layer.firstChild);
    var suv = suvIcon();
    var dx = to[0] - from[0], dy = to[1] - from[1];
    var flip = dx < 0 ? -1 : 1;
    var angle = Math.atan2(dy, Math.abs(dx)) * 180 / Math.PI * flip;
    var dur = Math.min(1400, 500 + Math.hypot(dx, dy) * 2.2), t0 = null;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function frame(ts) {
      if (!t0) t0 = ts;
      var k = reduce ? 1 : Math.min(1, (ts - t0) / dur);
      var e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      var x = from[0] + dx * e, y = from[1] + dy * e;
      line.setAttribute('x2', x); line.setAttribute('y2', y);
      suv.setAttribute('transform', 'translate(' + x + ',' + y + ') scale(' + (flip * zs()) + ',' + zs() + ') rotate(' + (angle * flip) + ')');
      if (k < 1) requestAnimationFrame(frame); else { suv.remove(); done && done(); }
    }
    requestAnimationFrame(frame);
  }

  function lockIn() {
    if (!current || locked) return;
    locked = true;
    var p = picks[game.rounds.length];
    var answer = [p.lon, p.lat];
    var mi = miles(current, answer);
    var pts = points(mi, hinted, p.tier);
    var sideBySide = wide();
    var rc = document.querySelector('.pp-round'); if (clue) rc.style.minHeight = rc.offsetHeight + 'px'; // the name replaces the longer clue: keep the map still
    resetZoom();
    var g = proj(current), a = proj(answer);
    game.rounds.push({ g: [+current[0].toFixed(3), +current[1].toFixed(3)], mi: Math.round(mi), pts: pts, hint: hinted });
    delete game.hintRound;
    // Analytics: 'start' = first guess locked in (not page load); 'round' = every lock-in, to see where people quit.
    var md = clue ? 'clue' : mode;
    if (game.rounds.length === 1) track('parkpin_start', { puzzle: puzzleNo, mode: md });
    track('parkpin_round', { puzzle: puzzleNo, round: game.rounds.length, points: pts, mode: md });
    var last = game.rounds.length === ROUNDS;
    if (last) { game.done = true; recordFinish(); }
    store.seenHelp = true; // they have played a place: no more first-visit line
    save();
    $('ppLock').style.display = 'none'; $('ppHint').disabled = true;
    animateDrive(g, a, function () {
      var v = verdict(mi, p, game.rounds.length);
      $('ppDist').textContent = v;
      $('ppPts').textContent = pts; $('ppPts').className = 'pp-pts' + (pts < 55 ? ' low' : '');
      var unit = document.createElement('small'); unit.textContent = pts === 1 ? 'point' : 'points'; $('ppPts').appendChild(unit);
      $('ppWhere').textContent = offBy(mi) + ' ' + inStates(p) + (hinted ? ' Hint used, so half points.' : '');
      $('ppName').textContent = p.name; $('ppName').classList.remove('clue');
      $('ppFact').textContent = p.fact;
      var ph = $('ppPhoto');
      if (p.photo) {
        $('ppPhotoImg').src = '/photos/' + p.photo[0] + '.webp'; $('ppPhotoImg').alt = p.name;
        credit($('ppCredit'), p);
        ph.style.display = ''; thumbPlace = p;
      } else { ph.style.display = 'none'; }
      $('ppReport').href = 'mailto:rivianresource@gmail.com?subject=' + encodeURIComponent('Pin Park mistake: ' + p.name) + '&body=' + encodeURIComponent('Puzzle #' + puzzleNo + ', ' + p.name + '\n\nWhat looks wrong:\n');
      $('ppReveal').classList.add('show');
      var nb = $('ppNextBtn');
      nb.textContent = last ? 'See my score' : 'Next place →';
      nb.style.display = '';
      setDots();
      answerIcon(a[0], a[1]);
      if (guessPin) layer.appendChild(guessPin); // your pin stays on top when the two nearly touch
      result = { g: g, a: a, name: plate(a[0], a[1], shortName(p.name), 'place'), you: plate(g[0], g[1], 'You', 'you') };
      $('ppPlay').classList.add('revealed'); layoutReveal();
      if (sideBySide) setTimeout(function () { if (result) { onResize(); zoomToResult(); result.shown = true; } }, 330); // after the map narrows
      else { computeHome(); zoomToResult(); result.shown = true; }
    });
  }

  // ── What the result says ─────────────────────────────────────
  function offBy(mi) {
    var n = Math.round(mi);
    return mi < 1 ? 'Less than a mile off.' : n.toLocaleString() + (n === 1 ? ' mile off.' : ' miles off.');
  }
  function inStates(p) {
    var s = p.states.map(function (x) { return STATE_NAMES[x] || x; });
    var list = s.length > 1 ? s.slice(0, -1).join(', ') + ' and ' + s[s.length - 1] : s[0];
    return 'It’s in ' + list + (/\.$/.test(list) ? '' : '.');
  }
  // Battlefields, memorials and cemeteries get plain wording, never a joke.
  var SOLEMN = /Pearl Harbor|Arlington|Gettysburg|Vicksburg|Little Bighorn|Fort Sumter|Alamo|Salem|Harpers Ferry|Lincoln Memorial|Crazy Horse|Mount Rushmore|Canyon de Chelly/;
  // A line of their own for a few places, when the pin lands within 25 miles.
  var SPECIAL = [
    [/Muir Woods|Redwood/, 'So close you can smell the redwoods'],
    [/Niagara|Multnomah/, 'Close enough to feel the mist'],
    [/Old Faithful/, 'Right on schedule'],
    [/Meteor Crater/, 'Direct hit'],
    [/Kennedy Space/, 'Perfect landing'],
    [/Las Vegas Sign/, 'Jackpot'],
    [/Hollywood Sign/, 'Ready for your close-up'],
    [/UFO Museum/, 'Something guided you here'],
    [/Field of Dreams/, 'Home run'],
    [/Liberty Bell/, 'Clear as a bell'],
    [/Carhenge/, 'Perfectly parked']
  ];
  // Distance bands: up to this many miles, one of these lines.
  var LINES = [
    [25, ['Pin-perfect', 'You know this one']],
    [75, ['So close', 'Just down the road']],
    [150, ['In the neighborhood', 'A short drive away']],
    [300, ['Right part of the map', 'Close, but not quite']],
    [600, ['You’ll need a full tank', 'That’s a day’s drive']],
    [1000, ['Pack snacks for this one', 'That’s a long detour']],
    [1500, ['That’s a multi-day road trip', 'Wrong part of the map']],
    [Infinity, ['You’d better fly', 'Clear across the map']]
  ];
  function verdict(mi, p, round) {
    var i;
    if (SOLEMN.test(p.name)) return mi <= 25 ? 'Very close' : mi <= 150 ? 'Close' : mi <= 600 ? 'Some way off' : 'A long way off';
    if (mi < 1) return 'Right on it!';
    if (mi <= 25) for (i = 0; i < SPECIAL.length; i++) if (SPECIAL[i][0].test(p.name)) return SPECIAL[i][1];
    var gx = current[0], gy = current[1], far = function (lon) { return lon < -128; }; // Alaska and Hawaii
    if (mi > 300) {
      if (p.states[0] === 'HI' && !(far(gx) && gy < 30)) return 'You’ll need a boat';
      if (p.states[0] === 'AK' && !(far(gx) && gy > 50)) return 'Think much farther north';
      if (far(gx) && !far(p.lon)) return 'Try the lower 48';
      if (!far(gx)) {
        var west = Math.min(gx, p.lon), east = Math.max(gx, p.lon);
        if (west < -116 && east > -82) return 'Wrong coast';
        if (mi > 500 && gy > 33 && p.lat > 33 && west < -111 && east > -103 && east < -90) return 'Wrong side of the Rockies';
        if (west < -96 && east > -87) return 'Wrong side of the Mississippi';
      }
    }
    for (i = 0; mi > LINES[i][0]; i++);
    return LINES[i][1][round % 2];
  }

  function recordFinish() {
    var t = total();
    if (mode !== 'daily') { track('parkpin_complete', { puzzle: puzzleNo, score: t, hints: game.rounds.filter(function (r) { return r.hint; }).length, mode: clue ? 'clue' : mode }); return; }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); // ask the browser to keep the history
    track('parkpin_complete', { puzzle: puzzleNo, score: t, hints: game.rounds.filter(function (r) { return r.hint; }).length, mode: 'daily' });
  }

  function shareText() {
    var t = total();
    return 'Pin Park #' + puzzleNo + (mode === 'archive' ? ' (replay)' : '') + ' 🌲 ' + t + '/500\n' +
      game.rounds.map(function (r) { return square(r.pts, r.hint); }).join('') + '\n' +
      rank(t) + '\nhttps://playpinpark.com';
  }

  function showResults(animated) {
    $('ppPlay').style.display = 'none'; $('ppPlay').classList.remove('revealed'); layoutReveal();
    var t = total();
    $('ppScore').innerHTML = t + '<small>/500</small>';
    $('ppRank').textContent = rank(t);
    $('ppEmoji').textContent = game.rounds.map(function (r) { return square(r.pts, r.hint); }).join('');
    var list = $('ppRoundList'); list.innerHTML = '';
    game.rounds.forEach(function (r, i) {
      var row = document.createElement('div');
      var a = document.createElement('span'); a.textContent = square(r.pts, r.hint) + ' ';
      var wl = document.createElement('a'); wl.className = 'pp-wiki'; wl.textContent = picks[i].name;
      wl.href = 'https://en.wikipedia.org/wiki/Special:Search?go=Go&search=' + encodeURIComponent(picks[i].name);
      wl.target = '_blank'; wl.rel = 'noopener'; wl.title = 'Learn more about ' + picks[i].name + ' on Wikipedia';
      wl.addEventListener('click', function () { track('parkpin_learn_more', { place: picks[i].name }); });
      a.appendChild(wl);
      var b = document.createElement('span'); b.textContent = r.mi.toLocaleString() + ' mi · ' + r.pts + (r.hint ? ' (hint)' : '');
      row.appendChild(a); row.appendChild(b); list.appendChild(row);
    });
    var daily = mode === 'daily';
    $('ppScoreLabel').textContent = daily ? "Today's score" : mode === 'archive' ? 'Pin Park #' + puzzleNo + ' score' : (clue ? 'Clue mode score' : 'Practice score');
    $('ppStats').style.display = daily ? '' : 'none';
    $('ppNextLine').style.display = daily ? '' : 'none';
    $('ppShare').style.display = mode === 'practice' ? 'none' : '';
    $('ppAgain').style.display = mode === 'practice' ? '' : 'none';
    var s = store.stats || { played: 1, best: t, sum: t, streak: 1 };
    $('ppStPlayed').textContent = s.played;
    $('ppStStreak').textContent = s.streak;
    $('ppStBest').textContent = s.best;
    $('ppStAvg').textContent = Math.round(s.sum / Math.max(1, s.played));
    showStreak();
    $('ppResults').classList.add('show');
    if (daily) countdown();
    if (animated !== false) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // A tab left open (or restored from Safari's back/forward cache) past midnight would still show
  // yesterday's puzzle. Reload into today's when the page comes back on a new day.
  function staleDay() { return mode === 'daily' && dayIndex(new Date()) !== dayIndex(today); }
  window.addEventListener('pageshow', function () { if (staleDay()) location.reload(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && staleDay()) location.reload(); });
  function countdown() {
    function tick() {
      var now = new Date(), next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      var s = Math.max(0, Math.floor((next - now) / 1000));
      var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
      $('ppCountdown').textContent = h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
      if (s === 0) location.reload();
    }
    tick(); setInterval(tick, 1000);
  }

  function share() {
    var text = shareText();
    track('parkpin_share', { puzzle: puzzleNo, score: total(), method: navigator.share ? 'native' : 'copy' });
    if (navigator.share && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
      navigator.share({ text: text }).catch(function () {});
      return;
    }
    var done = function () { $('ppCopied').textContent = 'Copied! Paste it anywhere.'; setTimeout(function () { $('ppCopied').textContent = ''; }, 3000); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, done); else done();
  }

  // ── Boot ─────────────────────────────────────────────────────
  function boot() {
    drawMap();
    setupZoom();
    var d = today.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    if (mode === 'daily') $('ppSub').textContent = 'Daily #' + puzzleNo + ', ' + d;
    else {
      var pd = new Date(LAUNCH); pd.setDate(pd.getDate() + puzzleNo - 1);
      $('ppSub').textContent = mode === 'archive' ? 'Past puzzle #' + puzzleNo + ', ' + pd.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : (clue ? 'Clue mode practice' : 'Practice round');
      $('ppModeBar').style.display = '';
      $('ppModeText').textContent = mode === 'archive' ? 'Replaying a past puzzle. It doesn’t affect your streak.' : (clue ? 'Clue mode: you get the fact, not the name. Just for fun, not counted.' : 'Practice: five random places, just for fun. Not counted.');
    }
    $('ppAgain').addEventListener('click', function () { location.reload(); });
    showStreak();
    svg.addEventListener('click', onTap);
    $('ppLock').addEventListener('click', lockIn);
    $('ppHint').addEventListener('click', useHint);
    $('ppThumb').addEventListener('click', openPhoto);
    $('ppPhotoBtn').addEventListener('click', openPhoto);
    $('ppLightbox').addEventListener('click', closePhoto);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('ppLightbox').hidden) closePhoto(); });
    $('ppNextBtn').addEventListener('click', function () {
      if (game.done) showResults(); else startRound();
    });
    $('ppShare').addEventListener('click', share);
    $('ppHelp').addEventListener('click', function () { $('ppModal').classList.add('show'); });
    $('ppModalClose').addEventListener('click', function () { $('ppModal').classList.remove('show'); store.seenHelp = true; save(); });
    $('ppModal').addEventListener('click', function (e) { if (e.target === this) { this.classList.remove('show'); store.seenHelp = true; save(); } });
    if (game.done) { showResults(false); return; }
    if (!store.seenHelp && !game.rounds.length) $('ppPlay').classList.add('first'); // first visit: one line in place of the rules
    startRound();
  }
  boot();
})();
