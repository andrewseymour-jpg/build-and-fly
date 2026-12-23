// The flat map (My spot, and the M key in flight): satellite photos, a road map or our own chart, with zoom buttons and
// an address search. Drawn on one 2D canvas, so it opens at once and needs no second 3D view next to the game's.
//   makeMap(host, o) → { setSpot(lon, lat, name), esc(), close() }
//   o: { spot, plane: {lon, lat, hdg}, route: [[lon, lat]…], airports: [{lon, lat, name, code}], towns: [{lon, lat, name}],
//        bounds: {w, e, s, n}, style, onStyle(id), sat(): Promise<{tile(z, x, y), max}>, satWhy(), roadTiles, chart(ctx, proj, W, H, zoom),
//        lookup(text): Promise<[…]> (a second address service), onPick(lon, lat, name) }
globalThis.makeMap = function (host, o) {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
  // Web Mercator, the projection every web map uses: the world is a 1 × 1 square, and zoom z shows it 256 · 2^z pixels wide
  const mx = lon => (lon + 180) / 360, my = lat => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const toLon = x => x * 360 - 180, toLat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
  const B = o.bounds, ZMAX = 19;
  const inside = (lon, lat) => lon > B.w + 0.5 && lon < B.e - 0.5 && lat > B.s + 0.3 && lat < B.n - 0.3;

  // ---------- The page around the map ----------
  host.innerHTML = '';
  const I = d => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const cv = el('canvas', 'mpCv'); cv.tabIndex = 0; cv.setAttribute('role', 'application'); cv.setAttribute('aria-label', 'Map. Drag or use the arrow keys to move, plus and minus to zoom, click to drop your pin.');
  const find = el('form', 'mpFind', `<span class="mpIco">${I('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>')}</span><input type="text" id="mpQ" placeholder="Search an address or place" aria-label="Search an address or place" autocomplete="off" spellcheck="false" maxlength="120" role="combobox" aria-expanded="false" aria-controls="mpList"><button type="button" class="mpClr" aria-label="Clear the search" hidden>✕</button><button class="mpGo">Search</button><ul id="mpList" class="mpList" role="listbox" hidden></ul>`);
  const styles = el('div', 'mpStyles', [['sat', 'Satellite'], ['road', 'Road'], ['chart', 'Chart']].map(([k, n]) => `<button type="button" data-ms="${k}">${n}</button>`).join('')); styles.setAttribute('role', 'group'); styles.setAttribute('aria-label', 'Map style');
  const side = el('div', 'mpSide', `<button type="button" data-mz="1" aria-label="Zoom in" title="Zoom in">${I('<path d="M12 5v14M5 12h14"/>')}</button><button type="button" data-mz="-1" aria-label="Zoom out" title="Zoom out">${I('<path d="M5 12h14"/>')}</button>
    ${o.plane ? `<button type="button" data-mgo="plane" class="gap" aria-label="Go to my plane" title="Go to my plane">${I('<path d="M12 3v18M4 13l8-4 8 4M9 20l3-1.5L15 20"/>')}</button>` : ''}<button type="button" data-mgo="spot" class="${o.plane ? '' : 'gap'}" aria-label="Go to my spot" title="Go to my spot">${I('<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.2"/>')}</button><button type="button" data-mgo="all" aria-label="Show the whole flying area" title="Show the whole flying area">${I('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}</button>`);
  const card = el('div', 'mpCard'); card.hidden = true; card.setAttribute('role', 'status');
  const msg = el('div', 'mpMsg'); msg.hidden = true; msg.setAttribute('role', 'status');
  const foot = el('div', 'mpFoot', '<span class="mpScale"><i></i><b></b></span><span class="mpCred"></span>');
  host.append(cv, find, styles, side, msg, card, foot);
  const inp = find.querySelector('input'), list = find.querySelector('ul'), clr = find.querySelector('.mpClr');

  // ---------- Where we are looking ----------
  const mid = my((B.s + B.n) / 2);
  let W = 0, H = 0, x = mx((B.w + B.e) / 2), y = mid, z = 6, raf = 0, dead = false, anim = null;
  let spot = o.spot ? { lon: o.spot.lon, lat: o.spot.lat, name: o.spot.name } : null, found = null;
  const px = () => 256 * 2 ** z, fitZ = () => Math.log2(Math.min(W / 256 / (mx(B.e) - mx(B.w)), H / 256 / (my(B.s) - my(B.n))));
  const zMin = () => clamp(fitZ() - 0.4, 2, 7);
  const keepIn = () => { z = clamp(z, zMin(), ZMAX); x = clamp(x, mx(B.w), mx(B.e)); y = clamp(y, my(B.n), my(B.s)); };
  const scr = (lon, lat) => [W / 2 + (mx(lon) - x) * px(), H / 2 + (my(lat) - y) * px()];
  const at = (sx, sy) => [toLon(x + (sx - W / 2) / px()), toLat(y + (sy - H / 2) / px())];
  const redraw = () => { if (!raf && !dead) raf = requestAnimationFrame(draw); };
  // zoom keeping the point under (sx, sy) where it is
  function zoomTo(nz, sx, sy) { const wx = x + (sx - W / 2) / px(), wy = y + (sy - H / 2) / px(); z = clamp(nz, zMin(), ZMAX); x = wx - (sx - W / 2) / px(); y = wy - (sy - H / 2) / px(); keepIn(); redraw(); }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function smooth(dz, sx, sy) { const to = clamp((anim && anim.k === 'z' ? anim.to : z) + dz, zMin(), ZMAX); if (calm) return zoomTo(to, sx, sy); anim = { k: 'z', to, sx, sy }; redraw(); }
  function goTo(lon, lat, nz) {
    const a = { x, y, z }, b = { x: mx(lon), y: my(lat), z: clamp(nz, zMin(), ZMAX) };
    if (calm) { x = b.x; y = b.y; z = b.z; keepIn(); return redraw(); }
    // far away: rise first so both ends are in view, then come down
    const far = Math.hypot(b.x - a.x, b.y - a.y), top = Math.min(a.z, b.z, Math.max(zMin(), Math.log2(Math.min(W, H) / 256 / Math.max(far, 1e-9)) - 0.3));
    anim = { k: 'go', a, b, top, t0: performance.now(), ms: clamp(500 + Math.abs(a.z - top) * 90 + Math.abs(b.z - top) * 90, 500, 1700) }; redraw();
  }
  function step(now) {
    if (!anim) return;
    if (anim.k === 'z') { const d = anim.to - z; if (Math.abs(d) < 0.01) { zoomTo(anim.to, anim.sx, anim.sy); anim = null; } else zoomTo(z + d * 0.28, anim.sx, anim.sy); return; }
    const { a, b, top, t0, ms } = anim, t = clamp((now - t0) / ms, 0, 1), e = t * t * (3 - 2 * t);
    const lin = a.z + (b.z - a.z) * e, dip = Math.min(a.z, b.z) - top; z = lin - dip * Math.sin(Math.PI * e);
    // move across mostly while zoomed out
    const m = clamp((e - 0.15) / 0.7, 0, 1), k = m * m * (3 - 2 * m); x = a.x + (b.x - a.x) * k; y = a.y + (b.y - a.y) * k;
    if (t >= 1) { x = b.x; y = b.y; z = b.z; anim = null; } keepIn(); redraw();
  }

  // ---------- Tiles ----------
  const ROAD = o.roadTiles || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const LAYERS = {
    road: { max: 19, cred: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>', get: (z, x, y) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = ROAD.replace('{z}', z).replace('{x}', x).replace('{y}', y); }) },
    sat: { max: 19, cred: 'Imagery © Microsoft Bing and its suppliers, by <a href="https://cesium.com/platform/cesium-ion/" target="_blank" rel="noopener">Cesium ion</a>', get: null },
    chart: { cred: 'Game chart' },
  };
  const tiles = new Map(); let style = o.style, busy = 0, want = [], okN = 0, badN = 0;
  function pump() {
    while (busy < 6 && want.length) {
      const w = want.shift(), t = tiles.get(w.key); if (!t || t.st) continue;
      const L = LAYERS[w.s]; if (!L.get) return; t.st = 1; busy++;
      const done = img => { busy--; if (dead) return; if (img) { t.img = img; t.st = 2; if (w.s === style) okN++; } else { t.st = 3; t.at = Date.now(); if (w.s === style) badN++; } note(); redraw(); };
      Promise.resolve().then(() => L.get(w.z, w.x, w.y)).then(done, () => done(null));
    }
  }
  const NAME = { sat: 'satellite map', road: 'road map' };
  function note() { // nothing arrives at all (no internet, or a school filter): say so; the chart is already showing
    if (style !== 'chart' && !okN && badN >= 3) say('The ' + NAME[style] + ' can\'t be reached from here, so you see the game\'s own chart.');
    else if (msg.dataset.k === 'tiles' && okN) { msg.hidden = true; msg.dataset.k = ''; }
  }
  function say(t) { msg.textContent = t; msg.dataset.k = 'tiles'; msg.hidden = false; }
  function drawTiles(ctx, s) {
    const L = LAYERS[s], dz = (devicePixelRatio || 1) > 1.4 ? 0.5 : 0, tz = clamp(Math.round(z + dz), 3, L.max), n = 2 ** tz, sz = px() / n;
    const x0 = Math.floor((x - W / 2 / px()) * n), x1 = Math.floor((x + W / 2 / px()) * n), y0 = Math.max(0, Math.floor((y - H / 2 / px()) * n)), y1 = Math.min(n - 1, Math.floor((y + H / 2 / px()) * n));
    const now = Date.now(); want = [];
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const key = s + tz + '/' + tx + '/' + ty; let t = tiles.get(key);
      if (!t || (t.st === 3 && now - t.at > 15000)) tiles.set(key, t = { st: 0 });
      t.used = now;
      const X = Math.round(W / 2 + (tx / n - x) * px()), Y = Math.round(H / 2 + (ty / n - y) * px()), X2 = Math.round(W / 2 + ((tx + 1) / n - x) * px()), Y2 = Math.round(H / 2 + ((ty + 1) / n - y) * px());
      if (t.st === 2) { ctx.drawImage(t.img, X, Y, X2 - X, Y2 - Y); continue; }
      if (t.st === 0) want.push({ s, key, z: tz, x: tx, y: ty, d: Math.hypot(X + sz / 2 - W / 2, Y + sz / 2 - H / 2) });
      for (let up = 1; up <= 6 && tz - up >= 0; up++) { // meanwhile, the matching piece of a wider tile, enlarged
        const p = tiles.get(s + (tz - up) + '/' + (tx >> up) + '/' + (ty >> up)); if (!p || p.st !== 2) continue;
        const f = 2 ** up, w = p.img.width / f, h = p.img.height / f; p.used = now;
        ctx.drawImage(p.img, (tx - ((tx >> up) << up)) * w, (ty - ((ty >> up) << up)) * h, w, h, X, Y, X2 - X, Y2 - Y); break;
      }
    }
    if (anim && anim.k === 'go' && performance.now() - anim.t0 < anim.ms * 0.8) want = []; // flying across the map: load only where it ends up
    want.sort((a, b) => a.d - b.d);
    if (tiles.size > 500) for (const [k] of [...tiles].filter(([, t]) => t.st !== 1).sort((a, b) => a[1].used - b[1].used).slice(0, 200)) tiles.delete(k);
    pump();
  }

  // ---------- Drawing ----------
  const taken = [];
  function tag(ctx, text, X, Y, bg, fg, must) { // a small sign; skipped when it would cover another one
    ctx.font = '700 13px B612, sans-serif'; const w = ctx.measureText(text).width + 14, h = 22, spots = [[X + 13, Y - h / 2], [X - 13 - w, Y - h / 2], [X - w / 2, Y + 13], [X - w / 2, Y - 13 - h]];
    const free = ([a, b]) => !taken.some(r => a < r[0] + r[2] + 3 && a + w > r[0] - 3 && b < r[1] + r[3] + 3 && b + h > r[1] - 3);
    const p = spots.find(free) || (must ? spots[0] : null); if (!p) return; taken.push([p[0], p[1], w, h]);
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(p[0], p[1], w, h, 3) : ctx.rect(p[0], p[1], w, h); ctx.fill();
    ctx.fillStyle = fg; ctx.textBaseline = 'middle'; ctx.fillText(text, p[0] + 7, p[1] + h / 2 + 0.5);
  }
  function pin(ctx, X, Y, col, dot) {
    ctx.fillStyle = '#0004'; ctx.beginPath(); ctx.ellipse(X, Y, 7, 3, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(X, Y); ctx.bezierCurveTo(X - 5, Y - 9, X - 13, Y - 15, X - 13, Y - 25); ctx.arc(X, Y - 25, 13, Math.PI, 0); ctx.bezierCurveTo(X + 13, Y - 15, X + 5, Y - 9, X, Y); ctx.closePath();
    ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.fill(); ctx.stroke();
    ctx.fillStyle = dot; ctx.beginPath(); ctx.arc(X, Y - 25, 5, 0, 7); ctx.fill();
  }
  function plane(ctx, X, Y, hdg, s, fill, line) {
    ctx.save(); ctx.translate(X, Y); ctx.rotate(hdg || 0); ctx.scale(s, s); ctx.beginPath();
    for (const [i, p] of [[0, -11], [1.8, -7], [1.8, -2.5], [11, 2.5], [11, 5], [1.8, 2.8], [1.4, 8], [4.2, 10], [4.2, 11.6], [0, 10.6], [-4.2, 11.6], [-4.2, 10], [-1.4, 8], [-1.8, 2.8], [-11, 5], [-11, 2.5], [-1.8, -2.5], [-1.8, -7]].entries()) i ? ctx.lineTo(...p) : ctx.moveTo(...p);
    ctx.closePath(); if (line) { ctx.lineWidth = 3 / s; ctx.lineJoin = 'round'; ctx.strokeStyle = line; ctx.stroke(); } ctx.fillStyle = fill; ctx.fill(); ctx.restore();
  }
  function draw(now) {
    raf = 0; if (dead) return;
    const dpr = Math.min(2, devicePixelRatio || 1), w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    if (w !== W || h !== H || cv.width !== Math.round(w * dpr)) { const first = !W; W = w; H = h; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); if (first) home(true); keepIn(); }
    step(now);
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.imageSmoothingQuality = 'high'; taken.length = 0;
    const L = LAYERS[style], covered = style !== 'chart' && L.get;
    o.chart(ctx, scr, W, H, z, style === 'chart' || !okN);
    if (covered) drawTiles(ctx, style);
    if (style === 'road') { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = '#f7f0dd'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; } // on the game's paper colour
    if (o.route && o.route.length > 1) for (const [c, lw] of [['#fff', 6], ['#c2187f', 3]]) { ctx.beginPath(); o.route.forEach((q, i) => { const p = scr(q[0], q[1]); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
    const on = (X, Y) => X > -40 && Y > -10 && X < W + 40 && Y < H + 50, A = (o.airports || []).map(a => ({ a, p: scr(a.lon, a.lat) })).filter(q => on(q.p[0], q.p[1]));
    for (const { p } of A) { ctx.fillStyle = '#141414'; ctx.strokeStyle = '#f5c400'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p[0], p[1], 10, 0, 7); ctx.fill(); ctx.stroke(); plane(ctx, p[0], p[1], 0.8, 0.55, '#f5c400'); taken.push([p[0] - 10, p[1] - 10, 20, 20]); }
    if (o.plane) { const p = scr(o.plane.lon, o.plane.lat); plane(ctx, p[0], p[1], o.plane.hdg, 1.7, '#f5c400', '#141414'); tag(ctx, 'You are here', p[0] + 6, p[1], '#141414', '#f5c400', true); }
    if (found) { const p = scr(found.lon, found.lat); pin(ctx, p[0], p[1], '#1d5d95', '#fff'); }
    if (spot) { const p = scr(spot.lon, spot.lat); pin(ctx, p[0], p[1], '#c2187f', '#fff'); if (on(p[0], p[1])) tag(ctx, spot.name || 'My spot', p[0] + 4, p[1] - 25, '#c2187f', '#fff', true); }
    for (const { a, p } of A) tag(ctx, z < 6.5 ? a.code : a.name, p[0], p[1], '#141414', '#f5c400');
    // scale
    const mpp = 40075017 * Math.cos(toLat(y) * Math.PI / 180) / px(), max = mpp * 110, pow = 10 ** Math.floor(Math.log10(max)), d = max / pow >= 5 ? 5 * pow : max / pow >= 2 ? 2 * pow : pow;
    foot.querySelector('i').style.width = d / mpp + 'px'; foot.querySelector('b').textContent = d >= 1000 ? d / 1000 + ' km' : d + ' m';
    side.children[0].disabled = z >= ZMAX - 0.01; side.children[1].disabled = z <= zMin() + 0.01;
  }
  function home(first) {
    const f = spot || (o.plane && first ? o.plane : null); anim = null;
    if (first && f) { x = mx(f.lon); y = my(f.lat); z = spot && !o.plane ? 15 : 9; if (o.plane) { x = mx(o.plane.lon); y = my(o.plane.lat); } return; }
    if (first) { x = mx(-63.2); y = my(45.3); z = Math.max(zMin(), Math.min(7.4, fitZ() + 1.4)); return; }
    goTo((B.w + B.e) / 2, toLat((my(B.n) + my(B.s)) / 2), fitZ());
  }

  // ---------- Map style ----------
  async function setStyle(s, keep) {
    if (!LAYERS[s]) s = 'road'; style = s; okN = badN = 0; want = []; msg.hidden = true; msg.dataset.k = '';
    for (const b of styles.children) b.setAttribute('aria-pressed', b.dataset.ms === s);
    foot.querySelector('.mpCred').innerHTML = LAYERS[s].cred; if (keep) o.onStyle && o.onStyle(s);
    if (s === 'sat' && !LAYERS.sat.get) {
      say('Loading the satellite map…');
      try { const p = await o.sat(); LAYERS.sat.get = p.tile; LAYERS.sat.max = Math.min(19, p.max || 19); if (style === 'sat') { msg.hidden = true; msg.dataset.k = ''; } }
      catch (e) { if (dead || style !== 'sat') return; if (!keep) return setStyle('road'); say(e && e.message || 'The satellite map isn\'t available here.'); }
    }
    for (const [k, t] of tiles) if (t.st === 3) tiles.delete(k);
    redraw();
  }
  styles.addEventListener('click', e => { const b = e.target.closest('[data-ms]'); if (b) setStyle(b.dataset.ms, true); });
  side.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mz) return smooth(+b.dataset.mz, W / 2, H / 2);
    if (b.dataset.mgo === 'plane') goTo(o.plane.lon, o.plane.lat, Math.max(z, 10));
    if (b.dataset.mgo === 'all') home();
    if (b.dataset.mgo === 'spot') { if (spot) goTo(spot.lon, spot.lat, Math.max(z, 15)); else tell('You have no spot yet. Search for a place, or click the map to drop your pin.'); }
  });

  // ---------- Moving, zooming and dropping the pin ----------
  const P = new Map(); let grab = null;
  const spread = () => { const [a, b] = [...P.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  const hold = () => { if (P.size === 1) { const q = [...P.values()][0]; grab = Object.assign({ one: true }, q, { wx: x, wy: y, moved: grab ? 99 : 0 }); } else if (P.size === 2) grab = Object.assign({ z, moved: 99 }, spread()); else grab = null; };
  cv.addEventListener('pointerdown', e => { if (e.button > 0) return; anim = null; close_(); P.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); cv.setPointerCapture(e.pointerId); hold(); });
  cv.addEventListener('pointermove', e => {
    if (!P.has(e.pointerId) || !grab) return; P.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (grab.one) { const dx = e.offsetX - grab.x, dy = e.offsetY - grab.y; grab.moved = Math.max(grab.moved, Math.hypot(dx, dy)); if (grab.moved < 5) return; cv.classList.add('drag'); x = grab.wx - dx / px(); y = grab.wy - dy / px(); keepIn(); redraw(); }
    else if (P.size === 2) { const s = spread(); x -= (s.x - grab.x) / px(); y -= (s.y - grab.y) / px(); zoomTo(grab.z + Math.log2(s.d / grab.d), s.x, s.y); grab.x = s.x; grab.y = s.y; }
  });
  const up = (e, tap) => { if (!P.delete(e.pointerId)) return; const g = grab; cv.classList.remove('drag'); if (tap && g && g.one && g.moved < 5) { grab = null; const [lon, lat] = at(e.offsetX, e.offsetY); drop(lon, lat); } if (P.size) hold(); else grab = null; };
  cv.addEventListener('pointerup', e => up(e, true)); cv.addEventListener('pointercancel', e => up(e));
  cv.addEventListener('wheel', e => { e.preventDefault(); const d = e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode ? 300 : 1); smooth(clamp(-d / 220, -0.8, 0.8), e.offsetX, e.offsetY); }, { passive: false });
  cv.addEventListener('keydown', e => {
    const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (m) { e.preventDefault(); anim = null; x += m[0] * 90 / px(); y += m[1] * 90 / px(); keepIn(); redraw(); }
    else if (e.key === '+' || e.key === '=') smooth(1, W / 2, H / 2); else if (e.key === '-' || e.key === '_') smooth(-1, W / 2, H / 2);
    else if (e.key === 'Enter') { e.preventDefault(); drop(toLon(x), toLat(y)); }
  });
  function drop(lon, lat, name) {
    if (!inside(lon, lat)) return tell('That is outside the area you can fly in (eastern Canada, Toronto to Cape Breton).');
    found = null; card.hidden = true; o.onPick(lon, lat, name); redraw();
  }

  // ---------- Search: airports and towns as you type; addresses when you press Search ----------
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const places = (o.airports || []).map(a => ({ name: a.name + ' airport', sub: a.code, lon: a.lon, lat: a.lat, z: 13, key: plain(a.name + ' airport ' + a.code) })).concat((o.towns || []).map(t => ({ name: t.name, sub: 'Town or city', lon: t.lon, lat: t.lat, z: 12, key: plain(t.name) })));
  let rows = [], sel = -1, ask = 0;
  const near = q => { const p = plain(q); return p.length < 2 ? [] : places.filter(r => r.key.split(' ').some((_, i, a) => a.slice(i).join(' ').startsWith(p))).slice(0, 5); };
  function show(r, tail) {
    rows = r; sel = -1; list.innerHTML = r.map((q, i) => `<li role="option" id="mpR${i}" data-r="${i}"><b>${esc(q.name)}</b>${q.sub ? `<small>${esc(q.sub)}</small>` : ''}</li>`).join('') + (tail ? `<li class="mpTail">${tail}</li>` : '');
    list.hidden = !(r.length || tail); inp.setAttribute('aria-expanded', !list.hidden); inp.removeAttribute('aria-activedescendant');
  }
  function close_() { ask++; list.hidden = true; inp.setAttribute('aria-expanded', 'false'); }
  function tell(t) { card.innerHTML = `<p>${esc(t)}</p><button type="button" data-c="x" aria-label="Close">✕</button>`; card.hidden = false; }
  function open_(r) {
    close_(); inp.value = r.name; clr.hidden = false; found = r; goTo(r.lon, r.lat, r.z || 16);
    card.innerHTML = `<div><b>${esc(r.name)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</div><button type="button" class="go" data-c="use">Make this my spot</button><button type="button" data-c="x" aria-label="Close">✕</button>`; card.hidden = false; cv.focus({ preventScroll: true });
  }
  // The Government of Canada's address and place name search. Answers differ a little by source, so read them loosely.
  async function geolocator(q) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await fetch('https://geolocator.api.geo.ca/?lang=en&keys=nominatim,locate,geonames&q=' + encodeURIComponent(q), { signal: ctl.signal }); if (!r.ok) throw new Error('search ' + r.status);
      const j = await r.json(), l = Array.isArray(j) ? j : j.results || j.items || [];
      // a postal code is known by its first half only; the rest of such an answer is look-alike names
      const post = /^[a-z]\d[a-z]\s*(\d[a-z]\d)?$/i.test(q);
      return (post ? l.filter(a => String(a.category) === 'PostalCode') : l).map(a => {
        const g = (a.geometry && a.geometry.coordinates) || [], lon = +(a.lng ?? a.lon ?? a.longitude ?? g[0]), lat = +(a.lat ?? a.latitude ?? g[1]);
        const full = String(a.name || a.title || a.display_name || '').trim(), prov = a.province && typeof a.province === 'object' ? a.province.name || a.province.code || '' : a.province || '', cat = Array.isArray(a.category) ? a.category[0] : a.category;
        const cut = full.indexOf(',', /^\d+[A-Za-z]?,/.test(full) ? full.indexOf(',') + 1 : 0), rest = (cut > 0 ? full.slice(cut + 1).trim() : '').replace(/^(\d+[A-Za-z]?), */, '$1 ');
        const b = Array.isArray(a.bbox) && a.bbox.length === 4 ? Math.max(Math.abs(a.bbox[2] - a.bbox[0]), Math.abs(a.bbox[3] - a.bbox[1])) : 0;
        return { name: (cut > 0 ? full.slice(0, cut) : full).replace(/^(\d+[A-Za-z]?), */, '$1 '), sub: [rest, prov && !rest.includes(prov) ? prov : '', !rest && typeof cat === 'string' ? (cat === 'PostalCode' ? 'Postal code area (the first three characters)' : cat) : ''].filter(Boolean).join(' · '), lon, lat, z: b > 0 ? clamp(Math.log2(360 / b) - 0.5, 9, 17) : 16 };
      });
    } finally { clearTimeout(t); }
  }
  async function search(q) {
    q = q.trim(); if (!q) return;
    const ll = q.match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/); if (ll) { const r = { name: q, sub: 'Coordinates', lat: +ll[1], lon: +ll[2], z: 15 }; return inside(r.lon, r.lat) ? open_(r) : show([], 'Those coordinates are outside the area you can fly in.'); }
    show(near(q), 'Searching…'); const me = ask = ask + 1; let l = [], down = 0, any = 0;
    for (const f of [geolocator, o.lookup]) {
      if (!f || l.length) continue;
      try { const r = await f(q), good = r.filter(a => a.name && isFinite(a.lon) && isFinite(a.lat)); any += good.length; l = good.filter(a => inside(a.lon, a.lat)); } catch (e) { down++; console.warn('Address search:', e && e.message); }
    }
    if (dead || me !== ask) return;
    const seen = new Set(); l = near(q).concat(l).filter(a => { const k = plain(a.name + '|' + (a.sub || '')); return !seen.has(k) && seen.add(k); }).slice(0, 7);
    show(l, l.length ? '' : any ? 'Only found outside the area you can fly in. Add the town, for example “12 Main St, Truro”.' : down ? 'The address search can\'t be reached right now. Move and zoom the map instead.' : 'Nothing found. Try the street and the town, for example “12 Main St, Truro”.');
    if (l.length === 1) open_(l[0]);
  }
  find.addEventListener('submit', e => { e.preventDefault(); sel >= 0 && !list.hidden && rows[sel] ? open_(rows[sel]) : search(inp.value); });
  inp.addEventListener('input', () => { ask++; clr.hidden = !inp.value; const n = near(inp.value); show(n, inp.value.trim().length >= 3 ? 'Press Search to look up an address' : ''); });
  inp.addEventListener('keydown', e => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !list.hidden && rows.length) { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + rows.length + (sel < 0 && e.key === 'ArrowUp' ? 1 : 0)) % rows.length; [...list.children].forEach((c, i) => c.setAttribute('aria-selected', i === sel)); inp.setAttribute('aria-activedescendant', 'mpR' + sel); } });
  list.addEventListener('pointerdown', e => e.preventDefault()); // keep the cursor in the box
  list.addEventListener('click', e => { const r = e.target.closest('[data-r]'); if (r) open_(rows[+r.dataset.r]); });
  clr.addEventListener('click', () => { inp.value = ''; clr.hidden = true; found = null; card.hidden = true; close_(); inp.focus(); redraw(); });
  card.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; if (b.dataset.c === 'use' && found) drop(found.lon, found.lat, found.name); else { found = null; card.hidden = true; redraw(); } });

  const ro = new ResizeObserver(redraw); ro.observe(host);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
  setStyle(o.style); redraw();
  if (matchMedia('(pointer: fine)').matches) inp.focus({ preventScroll: true });
  return {
    setSpot(lon, lat, name) { spot = typeof lon === 'number' ? { lon, lat, name } : null; redraw(); },
    esc() { if (list.hidden) return false; close_(); return true; }, // Esc closes the list first, then the map
    close() { dead = true; ro.disconnect(); cancelAnimationFrame(raf); tiles.clear(); host.innerHTML = ''; },
    get view() { const [lon, lat] = [toLon(x), toLat(y)]; return { lon, lat, z, style, tiles: okN, found }; },
  };
};
