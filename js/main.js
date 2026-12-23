// Build and fly: Halifax to Toronto. Main game script.
{
const P = Phys, M = Models, QS = QUESTIONS, T = THREE;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(n).toLocaleString('en-CA');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const START = 600, MISSION_BONUS = 500, SET_BONUS = 5000, RING_PAY = 100, DAY_H = 15, PAY = { 1: 50, 2: 90, 3: 135 }, REPAIR = { crash: 0.12, stall: 0.12, fuel: 0.12, hypoxia: 0.12, field: 0.04, belly: 0.08, ditch: 0.08, flip: 0.12 };

// ---------- Geography (equirectangular metres around the middle of the route) ----------
const LON0 = -71.25, LAT0 = 45.5, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110574;
const toXY = (lon, lat) => [(lon - LON0) * KX, (lat - LAT0) * KY];
const fromXY = (x, y) => [x / KX + LON0, y / KY + LAT0];
const AIR = {
  HFX: { elev: 145, name: 'Halifax', code: 'CYHZ', lon: -63.51, lat: 44.88, rw: 0.40 },
  YZX: { elev: 28, name: 'Greenwood', code: 'CYZX', lon: -64.917, lat: 44.984, rw: 1.10, lx: -12, ly: -14, la: 'right' },
  YQI: { elev: 43, name: 'Yarmouth', code: 'CYQI', lon: -66.088, lat: 43.827, rw: 1.0, lx: -12, ly: 18, la: 'right' },
  YYG: { elev: 49, name: 'Charlottetown', code: 'CYYG', lon: -63.121, lat: 46.290, rw: 0.52, lx: 0, ly: -18, la: 'center' },
  BAD: { elev: 60, name: 'Baddeck', code: 'Baddeck', lon: -60.73, lat: 46.12, rw: 0.9, lx: 0, ly: 20, la: 'center' },
  YQM: { elev: 71, name: 'Moncton', code: 'CYQM', lon: -64.68, lat: 46.11, rw: 1.0, lx: -12, ly: -16, la: 'right' },
  YFC: { elev: 21, name: 'Fredericton', code: 'CYFC', lon: -66.54, lat: 45.87, rw: 1.6, lx: -12, ly: 20, la: 'right' },
  YQB: { elev: 74, name: 'Québec City', code: 'CYQB', lon: -71.39, lat: 46.79, rw: 0.5 },
  YOW: { elev: 114, name: 'Ottawa', code: 'CYOW', lon: -75.67, lat: 45.32, rw: 0.25 },
  YYZ: { elev: 173, name: 'Toronto', code: 'CYYZ', lon: -79.63, lat: 43.68, rw: 0.10 },
};
// Satellite terrain (Cesium). Falls back to the chart map when off, loading, or unavailable.
const TER = makeTerrain(globalThis.GAME_CONFIG);
const mapPref = () => { try { return localStorage.getItem('ept-map') || 'sat'; } catch (e) { return 'sat'; } };
const setMapPref = v => { try { localStorage.setItem('ept-map', v); } catch (e) { } };
const satOn = () => TER.ready && mapPref() !== 'chart';
function loadTerrain() {
  if (!TER.available) return;
  const pts = {}; for (const k in AIR) pts[k] = [AIR[k].lon, AIR[k].lat];
  TER.load($('cesium'), $('cesCredit'), pts).then(() => { for (const k in TER.elev) AIR[k].elev = TER.elev[k]; })
    .catch(e => console.warn('Satellite terrain unavailable:', e)).finally(() => { if (screen === 'missions') renderMissions(); if (screen === 'free') renderFree(); });
}
for (const k in AIR) { const [x, y] = toXY(AIR[k].lon, AIR[k].lat); AIR[k].x = x; AIR[k].y = y; AIR[k].id = k; }
const TOWNS = [['Saint John', -66.06, 45.27, 1], ['Charlottetown', -63.13, 46.24, 1], ['Montréal', -73.57, 45.50, 3], ['Sherbrooke', -71.89, 45.40, 1], ['Kingston', -76.48, 44.23, 1], ['Trois-Rivières', -72.55, 46.35, 1], ['Bangor', -68.77, 44.80, 1], ['Rimouski', -68.52, 48.45, 1], ['Peterborough', -78.32, 44.30, 1], ['Sydney', -60.19, 46.14, 1], ['Halifax', -63.57, 44.65, 2], ['Moncton', -64.78, 46.09, 1], ['Fredericton', -66.64, 45.96, 1], ['Québec City', -71.21, 46.81, 2], ['Ottawa', -75.70, 45.42, 2], ['Toronto', -79.38, 43.65, 3]];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// ---------- What is under the plane: runway, grass at an airport, open land, or water ----------
const inRing = (r, lo, la) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; };
const boxed = rings => rings.map(r => { let w = 180, e = -180, so = 90, n = -90; for (const [lo, la] of r) { w = Math.min(w, lo); e = Math.max(e, lo); so = Math.min(so, la); n = Math.max(n, la); } return { r, w, e, s: so, n }; });
let LAND_B = null, LAKE_B = null;
function onWater(x, y) {
  if (!LAND_B) { LAND_B = boxed(GEO.land); LAKE_B = boxed(GEO.lakes); }
  const [lo, la] = fromXY(x, y), hit = b => lo >= b.w && lo <= b.e && la >= b.s && la <= b.n && inRing(b.r, lo, la);
  let land = false; for (const b of LAND_B) if (hit(b)) land = !land; // even-odd, like the chart
  return !land || LAKE_B.some(hit);
}
// kind: 'runway' (on the strip), 'grass' (at an airport, off the strip), 'land' (a field anywhere else) or 'water'
function surfaceAt(x, y) {
  let best = null, bd = 1e12;
  for (const a of Object.values(AIR)) { const d = Math.hypot(x - a.x, y - a.y); if (d < bd) { bd = d; best = a; } }
  if (bd < 3000) {
    // satellite map: the real runways don't line up with our model, so anywhere on the airfield counts as the runway
    if (F && F.ces) return { kind: bd < 1800 ? 'runway' : 'grass', air: best };
    const dx = x - best.x, dy = y - best.y, along = dx * Math.sin(best.rw) + dy * Math.cos(best.rw), across = dx * Math.cos(best.rw) - dy * Math.sin(best.rw);
    return { kind: Math.abs(along) < 1450 && Math.abs(across) < 45 ? 'runway' : 'grass', air: best };
  }
  return { kind: onWater(x, y) ? 'water' : 'land', air: null };
}
const MISSIONS = [
  { id: 'm1', name: 'Moncton run', legs: ['HFX', 'YQM'], blurb: 'Your first cross-country flight, over the Cobequid Hills.' },
  { id: 'm2', name: 'Fredericton run', legs: ['HFX', 'YFC'], blurb: 'Across the Bay of Fundy to the New Brunswick capital.' },
  { id: 'm3', name: 'Québec City', legs: ['HFX', 'YQB'], blurb: 'Over the Appalachians to the St. Lawrence.' },
  { id: 'm4', name: 'Capital flight', legs: ['HFX', 'YOW'], blurb: 'Halifax to Ottawa. Fuel planning starts to matter.' },
  { id: 'm5', name: 'Toronto', legs: ['HFX', 'YYZ'], blurb: 'The big one: all the way to Pearson, usually into a westerly headwind.' },
  { id: 'm6', name: 'Toronto and back', legs: ['HFX', 'YYZ', 'HFX'], blurb: 'Nonstop round trip. Fly over Pearson and come home on one tank, inside one 15-hour working day. Headwind out, tailwind home.' },
];
// Short hops around the Maritimes: 20 to 60 minutes each, open from the start, with ghost races against classmates
const HOPS = [
  { id: 'h1', name: 'Valley hop', legs: ['HFX', 'YZX'], blurb: 'Halifax to Greenwood, over the hills into the Annapolis Valley.' },
  { id: 'h2', name: 'Island run', legs: ['YQM', 'YYG'], blurb: 'Moncton to Charlottetown, across the Northumberland Strait.' },
  { id: 'h3', name: 'Fundy shore', legs: ['YZX', 'YQI'], blurb: 'Greenwood to Yarmouth, down the Bay of Fundy coast.' },
  { id: 'h4', name: 'Halifax to the Island', legs: ['HFX', 'YYG'], blurb: 'Across Nova Scotia and the strait to Charlottetown.' },
  { id: 'h6', name: 'Island to island', legs: ['YYG', 'BAD'], blurb: 'Charlottetown to Baddeck, over open water and Cape Breton\'s hills.' },
  { id: 'h7', name: 'South Shore home', legs: ['YQI', 'HFX'], blurb: 'Yarmouth back to Halifax along the South Shore.' },
  { id: 'h5', name: 'Cape Breton', legs: ['HFX', 'BAD'], blurb: 'Halifax to Baddeck, on the Bras d\'Or Lake.' },
];
HOPS.forEach(h => h.hop = true);
// ---------- Pacing: questions come in rounds between flights, and flights open one step at a time ----------
// Ground school gives Q_BASE questions to start, Q_PER_FLIGHT more for each flight finished for the first time,
// and Q_PER_DAY more for each new day the student plays (so nobody is ever stuck for good).
// The teacher can turn pacing off (Class tab, teacher settings).
const Q_BASE = 12, Q_PER_FLIGHT = 8, Q_PER_DAY = 5, LONG_NEEDS_HOPS = 2;
const paced = () => !DEMO && !(CLS && CLS.pace === 'open');
const qUsed = () => Object.values(G.qs || {}).reduce((a, r) => a + (r.n || 0), 0);
const qAllow = () => Q_BASE + (G.qBonus || 0) + Q_PER_FLIGHT * (G.done || []).length + Q_PER_DAY * Math.max(0, (G.days || []).length - 1);
const qLeft = () => paced() && !G.allClear ? Math.max(0, qAllow() - qUsed()) : Infinity; // every question answered right: no more limit
const REVIEW_PAY = 0.25; // a review question (already answered right before) pays a quarter
function noteDay() { const d = localDate(); G.days = G.days || []; if (!G.days.includes(d)) { G.days.push(d); if (G.days.length > 400) G.days.shift(); save(); } }
// Short hops open two at a time: each one finished opens the next. The long missions start after LONG_NEEDS_HOPS hops
// and then go one at a time.
function flightOpen(m, done) {
  done = done || G.done;
  if (G.testOpen) return true;
  const hops = HOPS.filter(h => done.includes(h.id)).length;
  if (m.hop) return HOPS.indexOf(m) <= hops + 1;
  const i = MISSIONS.indexOf(m);
  return i === 0 ? hops >= LONG_NEEDS_HOPS : done.includes(MISSIONS[i - 1].id);
}
function lockReason(m) {
  if (m.hop) return 'Finish another short hop to open this one';
  const i = MISSIONS.indexOf(m);
  return i === 0 ? `Finish ${LONG_NEEDS_HOPS} short hops first` : 'Finish ' + MISSIONS[i - 1].name + ' first';
}
const nextFlight = () => HOPS.concat(MISSIONS).find(m => flightOpen(m) && !G.done.includes(m.id));
const ALLM = MISSIONS.concat(HOPS), missionOf = id => ALLM.find(m => m.id === id), HOP_BONUS = 100;
ALLM.forEach(m => { m.km = 0; m.legInfo = []; for (let i = 1; i < m.legs.length; i++) { const a = AIR[m.legs[i - 1]], b = AIR[m.legs[i]], km = dist(a, b) / 1000; m.km += km; m.legInfo.push({ km, brg: Math.atan2(b.x - a.x, b.y - a.y) }); } });

// ---------- Saved progress ----------
const KEY = 'ept-flight-v1';
const fresh = () => ({ v: 1, name: '', cls: '', earned: 0, qs: {}, seq: 0, streak: 0, build: { span: 6, chord: 0.8, inc: 2, nose: 0.5, tail: 1, sweep: 0, fus: 'pod', eng: 'putt', tank: 't30', ap: false, paint: 'white' }, done: [], flights: [], saved: [], proven: {}, updated: 0 });
let G = fresh();
let screen = 'hangar', selMission = 'h1';
// Class sign-in keeps one local copy per student (shared Chromebooks); other modes use one copy per browser.
let DEMO = false;
const localKey = () => NET.classLogin ? (NET.uid ? KEY + ':' + NET.uid : null) : KEY;
function loadLocal() { const k = localKey(); if (!k) return null; try { const s = JSON.parse(localStorage.getItem(k) || 'null'); if (s && s.v === 1) return s; } catch (e) { } return null; }
// Budget = start money + everything earned − bills (fuel and repairs). Bills never take it below the start money.
const budget = () => START + G.earned - (G.spent || 0);
// One-time bonus for finishing a whole set: every short hop, and every mission on the Road to Toronto. G.sets remembers what was paid.
const SETS = [{ id: 'hops', name: 'all the short hops', list: HOPS }, { id: 'road', name: 'the Road to Toronto', list: MISSIONS }];
function paySets() {
  G.sets = G.sets || {};
  const paid = SETS.filter(x => !G.sets[x.id] && x.list.every(m => (G.done || []).includes(m.id)));
  for (const x of paid) { G.sets[x.id] = true; earn(SET_BONUS, 'Finished ' + x.name); }
  return paid;
}
// students who finished a set before this bonus existed get it when they sign in
function backPaySets() { const p = paySets(); if (p.length) toast(p.map(x => 'Bonus for finishing ' + x.name + ': +' + money(SET_BONUS)).join('. ') + '!', 8); }
function charge(amount, why) { const room = Math.max(0, G.earned - (G.spent || 0)); const c = Math.min(Math.round(amount), room); G.spent = (G.spent || 0) + c; book(-c, why); return c; }
// Every dollar in or out goes through earn() or charge(), which also write a line in the student's money history on the
// class server (Ground school answers have their own log with the amount in it). The teacher view adds the lines up:
// they must match the money in the saved game. The first line is what the student had when the history began.
function earn(amount, why) { G.earned += amount; book(amount, why); }
function book(amount, why) { if (!DEMO && amount) NET.logEvent('money', { a: amount, w: why }); }
function openBook() { if (DEMO || !NET.classLogin || isTeacher() || G.booked) return; G.booked = true; NET.logEvent('money', { a: G.earned - (G.spent || 0), w: 'start' }); }

// ---------- Networking (see net.js): Supabase, claude.ai artifact, or offline ----------
const NET = makeNet();
const CFG = globalThis.GAME_CONFIG || {};
let netReady = false, saveTimer = 0, saving = false, saveAgain = false, peers = [];
const isTeacher = () => NET.isTeacher;
function save() {
  if (DEMO) return; // the demo never saves
  G.updated = Date.now();
  const k = localKey(); if (k) try { localStorage.setItem(k, JSON.stringify(G)); } catch (e) { }
  if (netReady && G.name) { clearTimeout(saveTimer); saveTimer = setTimeout(pushSave, 1500); }
}
let retryWait = 0;
async function pushSave() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (saving) { saveAgain = true; return; }
  saving = true; let ok = true;
  try { await NET.saveState(JSON.parse(JSON.stringify(G)), summary()); }
  catch (e) { ok = false; console.warn('save failed', e && (e.code || e.message)); if (e && e.signedOut && NET.onSignedOut) { saving = false; return NET.onSignedOut(); } }
  saving = false;
  if (ok) { retryWait = 0; if (saveAgain) { saveAgain = false; pushSave(); } return; }
  // no connection: this computer has a copy; keep trying the server after 5, 10, 20 … up to 60 seconds
  saveAgain = false; retryWait = Math.min(60, retryWait * 2 || 5);
  clearTimeout(saveTimer); saveTimer = setTimeout(pushSave, retryWait * 1000);
}
// closing or leaving the page: send what is waiting right away. Back online: the same.
const flushSave = () => { if (saveTimer && netReady && !DEMO) pushSave(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
addEventListener('online', flushSave);
// The same student in two tabs: take over the other tab's newer progress, so an old tab can't overwrite it.
addEventListener('storage', e => {
  if (DEMO || !e.newValue || e.key !== localKey() || (F && F.live)) return;
  let s = null; try { s = JSON.parse(e.newValue); } catch (er) { }
  if (!s || s.v !== 1 || (s.updated || 0) <= (G.updated || 0)) return;
  clearTimeout(saveTimer); saveTimer = 0; // the other tab saves it
  G = Object.assign(fresh(), s); G.build = sanitizeBuild(G.build);
  if (screen === 'hangar') { renderHangar(); rebuildStagePlane(); } else if (screen === 'missions') renderMissions(); else if (screen === 'free') renderFree(); else if (screen === 'class') renderClass(); else renderTop();
});
function summary() {
  const ans = Object.values(G.qs), tries = ans.reduce((a, q) => a + q.n, 0);
  const topics = {};
  for (const q of QS) { const r = G.qs[q.id]; if (!r) continue; const t = topics[q.topic] || (topics[q.topic] = { seen: 0, first: 0, ok: 0 }); t.seen++; if (r.first) t.first++; if (r.ok) t.ok++; }
  const crashes = {}; G.flights.forEach(f => { if (f.res !== 'success') crashes[f.res] = (crashes[f.res] || 0) + 1; });
  const top = MISSIONS.reduce((a, m, i) => G.done.includes(m.id) ? i + 1 : a, 0);
  const bills = G.flights.reduce((a, f) => { a.fuel += f.fuelBill || 0; a.repair += f.repair || 0; return a; }, { fuel: 0, repair: 0 });
  return { test: G.test ? 1 : undefined, name: G.name, cls: G.cls, seen: ans.length, ok: ans.filter(q => q.ok).length, first: ans.filter(q => q.first).length, tries, acc: tries ? Math.round(100 * ans.filter(q => q.ok).length / tries) : 0, earned: G.earned, spent: G.spent || 0, fuelBills: bills.fuel, repairBills: bills.repair, top, flights: G.flights.length, crashes, topics, best: Math.max(0, ...G.flights.map(f => f.km || 0)), rec: myRecords(), planes: (G.saved || []).length };
}
async function connect() {
  try { await NET.init(); } catch (e) { console.warn('network unavailable', e && e.message); return; }
  if (NET.classLogin) {
    NET.onSignedOut = () => { if (DEMO) return; netReady = false; showSignIn('You were signed out. Please sign in again.'); };
    if (NET.needsSignIn) { if (!DEMO) showSignIn(NET.error); return; }
    return afterClassLogin();
  }
  try {
    const remote = await NET.loadState();
    if (remote && (remote.updated || 0) > (G.updated || 0)) { G = Object.assign(fresh(), remote); G.build = sanitizeBuild(G.build); }
    netReady = true;
  } catch (e) { netReady = false; }
  if (!G.name && NET.profileName) G.name = String(NET.profileName).slice(0, 20);
  if (!DEMO) backPaySets();
  if (!G.name && !DEMO) showSignIn(); else if (!DEMO || !G.name) $('signin').classList.remove('on');
  renderAll();
  if (G.name) save();
  joinRoom();
}
// Signed in with a class code: take the newest of the server copy and this computer's copy.
async function afterClassLogin() {
  DEMO = false; document.body.classList.remove('demo'); if ($('demoBar')) $('demoBar').remove();
  const remote = await NET.loadState(), local = loadLocal();
  const best = [remote, local].filter(x => x && x.v === 1).sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
  G = Object.assign(fresh(), best || {}); G.build = sanitizeBuild(G.build);
  G.name = NET.profileName; G.cls = NET.classCode;
  resetSchool(); rankSeen = null; TP.lock();
  openBook(); backPaySets();
  try { localStorage.setItem('bf-lastcode', NET.classCode); } catch (e) { }
  netReady = true;
  $('signin').classList.remove('on');
  if (unBoard) { unBoard(); unBoard = null; } if (unStud) { unStud(); unStud = null; } boardRows = []; studRows = [];
  renderAll(); save(); joinRoom();
  TN.refresh();
  if (isTeacher()) show('class'); else maybeGuide();
}
async function signOut() {
  if (DEMO) return location.reload();
  clearTimeout(saveTimer); saveTimer = 0;
  let sent = false; try { if (netReady) { await NET.saveState(JSON.parse(JSON.stringify(G)), summary()); sent = true; } } catch (e) { }
  if (!sent && NET.classLogin && !confirm('Your newest progress could not be sent to the class server. It is kept on this computer: sign in here again to send it.\n\nSign out anyway?')) { save(); return; }
  const k = localKey(); if (k && NET.classLogin && sent) try { localStorage.removeItem(k); } catch (e) { }
  if (NET.signOut) await NET.signOut();
  location.reload();
}
async function joinRoom() {
  if (DEMO) return;
  await NET.joinClass(G.cls, list => {
    peers = list;
    // positions arrive many times a second: redraw the Class tab only when someone comes, goes or does something else
    const sig = JSON.stringify(list.map(p => { const q = p.presence || {}; return [p.peer, q.n, q.t, q.s, q.f ? q.f.m : 0]; }));
    if (sig !== peerSig) { peerSig = sig; if (screen === 'class') renderClass(); }
  });
  sendPresence(true);
}
let lastPres = 0, peerSig = '';
function sendPresence(force) {
  if (!NET.online) return;
  const now = performance.now(), gap = NET.mode === 'supabase' ? 100 : 400; // Supabase: net.js decides how often each kind of update really goes out
  if (!force && now - lastPres < gap) return; lastPres = now;
  const p = { n: G.name.slice(0, 40), b: G.build, s: screen }; if (isTeacher()) p.t = 1; // the teacher shows up to the class like everyone else, marked as the teacher
  if (F && F.live) { const st = F.st; p.f = { x: Math.round(st.x), y: Math.round(st.y), h: Math.round(st.h), p: +st.psi.toFixed(3), g: +st.gam.toFixed(3), k: +F.c.bank.toFixed(2), v: Math.round(st.v), gx: +((st.gx || 0)).toFixed(1), gy: +((st.gy || 0)).toFixed(1), m: F.m.id, th: +F.c.th.toFixed(2), gd: F.c.gear === false ? 0 : 1 }; }
  else p.f = null;
  NET.presence(p);
}

// ---------- Tabs ----------
let tabSince = Date.now();
function show(s) {
  if (s !== screen) { const secs = Math.round((Date.now() - tabSince) / 1000); if (secs >= 3 && !DEMO) NET.logEvent('tab', { tab: screen, secs }); tabSince = Date.now(); }
  screen = s; NET.eager = s === 'class';
  document.querySelectorAll('section.screen').forEach(e => e.classList.toggle('on', e.id === s));
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.s === s));
  if (s === 'hangar') { renderHangar(); mountStage(); }
  if (s === 'school') renderSchool();
  if (s === 'missions') { boardSeen = {}; renderMissions(); }
  if (s === 'free') renderFree();
  if (s === 'class') renderClass();
  if (s === 'tunnel') TN.mount($('tnView')); else { TN.unmount(); $('tnFrom').hidden = true; }
  sendPresence(true); if (guideOn) updateGuide();
}
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => {
  if (DEMO && b.dataset.s === 'class') return toast('The Class tab needs a class sign-in. The demo is just for trying things out.');
  show(b.dataset.s);
}));
// a short message at the top of the screen
function toast(msg, secs) {
  let t = $('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), (secs || 4) * 1000);
}
function renderTop() {
  applyWeather(); $('cash').textContent = money(budget()); $('who').textContent = G.name && !DEMO ? G.name + (G.cls ? ' · ' + G.cls : '') : ''; }

// ---------- Hangar ----------
let est = null, estKey = '', estTimer = 0;
function setBuild(patch) { Object.assign(G.build, patch); if (guideOn && !G.guideBuilt) { G.guideBuilt = true; setTimeout(updateGuide, 600); } save(); renderHangar(); rebuildStagePlane(); sendPresence(true); }
// Big parts unlock with success. The Airliner body and its fan: after 3 missions. Two turbines on a smaller body:
// after all 6 missions. Four: after all 6 missions and every hop. (On the Airliner, 2 or 4 come with the body.)
// The teacher, and test accounts, have everything.
function unlocks() {
  const done = G.done || [], m = MISSIONS.filter(x => done.includes(x.id)).length, h = HOPS.filter(x => done.includes(x.id)).length, all = isTeacher() || !!G.test;
  return { liner: all || m >= 3, twin: all || m >= MISSIONS.length, quad: all || (m >= MISSIONS.length && h >= HOPS.length), m, h };
}
const LOCK_TXT = { liner: 'Unlocks after you finish 3 missions', twin: 'Unlocks after you finish all 6 missions', quad: 'Unlocks after all 6 missions and every hop' };
function partLock(kind, id) { return ((kind === 'fus' && id === 'liner') || (kind === 'eng' && id === 'bigfan')) && !unlocks().liner ? LOCK_TXT.liner + ' (' + unlocks().m + ' of 3 so far)' : ''; }
function engChoiceOK(b, n) { if (n === 1) return true; if (!P.TURBINE(b.eng)) return false; if (b.fus === 'liner') return true; const u = unlocks(); return n === 2 ? u.twin : u.quad; }
function partCard(kind, p, sel, extra, disabled, reason) {
  const lock = partLock(kind, p.id); if (lock && !sel) { disabled = true; reason = lock; }
  return `<button class="card" data-k="${kind}" data-id="${p.id}" aria-pressed="${sel}" ${disabled ? 'disabled' : ''}><strong>${esc(p.name)}</strong><span class="price">${p.cost ? money(p.cost) : 'Free'}</span><small>${esc(extra)}</small>${reason ? `<small style="color:var(--bad)">${esc(reason)}</small>` : ''}</button>`;
}
// physics explanations fold away under "Why?" (and stay open once a student opens one)
const whyOpen = new Set();
const why = (k, html) => `<details class="whyF" data-why="${k}"${whyOpen.has(k) ? ' open' : ''}><summary>Why?</summary><div class="tip">${html}</div></details>`;
// light: the numbers changed but not the design (the range estimate is ready, new class settings), so the parts list,
// with whatever is being typed or dragged there, stays as it is.
let sliderHeld = false, partsStale = false;
function renderHangar(light) {
  renderTop();
  const b = G.build, s = P.stats(b);
  if (sliderHeld && !light) partsStale = true; else if (!light) renderParts(b, s);
  hangarNumbers(b, s);
}
// a slider is being dragged: redrawing it now would drop the drag, so the parts list waits for the release
$('parts').addEventListener('pointerdown', e => { if (e.target.type === 'range') sliderHeld = true; });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { if (!sliderHeld) return; sliderHeld = false; if (partsStale) { partsStale = false; renderParts(G.build, P.stats(G.build)); } });
function renderParts(b, s) {
  const F_ = s.F, w = P.wingStats(b.span, b.chord);
  // keep the plane name being typed, and the keyboard's place in the list
  const nm = $('saveName') ? $('saveName').value : '', a = document.activeElement, sel = !a || !$('parts').contains(a) ? '' : a.id ? '#' + a.id : a.dataset.k ? `[data-k="${a.dataset.k}"][data-id="${a.dataset.id}"]` : a.dataset.paint ? `[data-paint="${a.dataset.paint}"]` : a.dataset.nengines ? `[data-nengines="${a.dataset.nengines}"]` : '';
  const caret = sel === '#saveName' ? [a.selectionStart, a.selectionEnd] : null;
  $('parts').innerHTML = `
  <div class="group"><h3>Body <small>sets drag, fuel room and what engines fit</small></h3><div class="cards">${P.FUSELAGES.map(f => partCard('fus', f, f.id === b.fus, `${f.mass} kg · holds ${f.maxTank} L · ${f.ceil >= 15000 ? 'pressurized' : f.ceil > 4000 ? 'oxygen to ' + f.ceil + ' m' : 'no oxygen, stay under ' + f.ceil + ' m'}`)).join('')}</div></div>
  <div class="group"><h3>Wings <small>${w.S.toFixed(1)} m² · aspect ratio ${w.AR.toFixed(1)} · ${Math.round(w.mass)} kg · ${money(w.cost)}</small></h3>
    <div class="slider"><label for="span">Wingspan</label><input type="range" id="span" min="${P.WING.spanMin}" max="${P.WING.spanMax}" step="0.5" value="${b.span}"><output>${b.span} m</output></div>
    <div class="slider"><label for="chord">Chord (width)</label><input type="range" id="chord" min="${P.WING.chordMin}" max="${P.WING.chordMax}" step="0.1" value="${b.chord}"><output>${b.chord.toFixed(1)} m</output></div>
    <div class="slider"><label for="inc">Wing angle (incidence)</label><input type="range" id="inc" min="${P.WING.incMin}" max="${P.WING.incMax}" step="0.5" value="${s.inc}"><output>${fmtInc(s.inc)}</output></div>
    ${(() => { const wt = wingTip(s); return wt.startsWith('Lift =') ? why('wing', wt + ' ' + incTip(s)) : `<div class="tip">${wt}</div>` + why('wing', incTip(s)); })()}</div>
  <div class="group"><h3>Shape <small>nose, tail and wing sweep</small></h3>
    <div class="slider"><label for="nose">Nose cone</label><input type="range" id="nose" min="0" max="1" step="0.1" value="${s.nose}"><output>${noseTxt(s.nose)}</output></div>
    <div class="slider"><label for="tail">Tail size</label><input type="range" id="tail" min="${P.WING.tailMin}" max="${P.WING.tailMax}" step="0.1" value="${s.tailK}"><output>${Math.round(s.tailK * 100)} %</output></div>
    <div class="slider"><label for="sweep">Wing sweep</label><input type="range" id="sweep" min="0" max="${P.WING.sweepMax}" step="5" value="${s.sweep}"><output>${s.sweep}°</output></div>
    ${why('shape', shapeTip(s))}</div>
  <div class="group"><h3>Engine <small>thrust in, fuel out</small></h3><div class="cards">${P.ENGINES.map(e => partCard('eng', e, e.id === b.eng, `${e.kind === 'jet' ? (e.T / 1000) + ' kN jet' : (e.P / 1000) + ' kW propeller'} · ${e.mass} kg · ${e.blurb}`, false, e.cls > F_.cls ? 'Too big for this body: it will fly badly' : '')).join('')}</div></div>
  <div class="group"><h3>How many engines <small>turbines can be paired on the wings: more push, more weight, more fuel</small></h3><div class="chips">${[1, 2, 4].map(n => {
    const ok = engChoiceOK(b, n), turb = P.TURBINE(b.eng), u = unlocks();
    const note = n === 1 ? 'one engine' : !turb ? 'turbine engines only' : b.fus === 'liner' ? (n === 2 ? 'twin' : 'four') : ok ? (n === 2 ? 'twin' : 'four') : LOCK_TXT[n === 2 ? 'twin' : 'quad'] + ' (' + (n === 2 ? u.m + ' of 6 missions' : u.m + ' of 6 missions, ' + u.h + ' of ' + HOPS.length + ' hops') + ')';
    return `<button class="card" data-nengines="${n}" aria-pressed="${P.engCount(b) === n}" ${ok ? '' : 'disabled'}><strong>${n}×</strong><small>${esc(note)}</small></button>`; }).join('')}</div></div>
  <div class="group"><h3>Fuel tank <small>1 L of fuel weighs 0.8 kg</small></h3><div class="chips">${P.TANKS.map(t => `<button class="card" data-k="tank" data-id="${t.id}" aria-pressed="${t.id === b.tank}" ${t.L > F_.maxTank ? 'disabled title="Too big for this body"' : ''}><strong>${t.L} L</strong><span class="price">${money(t.cost)}</span></button>`).join('')}</div></div>
  <div class="group"><h3>Extras</h3><div class="cards"><button class="card" id="apCard" aria-pressed="${!!b.ap}"><strong>Autopilot</strong><span class="price">${money(P.AUTOPILOT.cost)}</span><small>Holds your altitude and steers to the next airport. Unlocks time speeds above 5×. You still run the throttle.</small></button></div></div>
  <div class="group"><h3>My planes <small>save up to ${MAX_SAVED} designs</small></h3><div id="saved"></div></div>
  <div class="group"><h3>Paint <small>free</small></h3><div class="swatches">${M.PAINTS.map(p => `<button data-paint="${p.id}" aria-pressed="${p.id === (b.paint || 'white')}" aria-label="${p.name}" title="${p.name}" style="background:#${p.main.toString(16).padStart(6, '0')}"></button>`).join('')}</div></div>`;
  renderSaved();
  if (nm) $('saveName').value = nm;
  const back = sel && $('parts').querySelector(sel); if (back) { back.focus({ preventScroll: true }); if (caret) back.setSelectionRange(caret[0], caret[1]); }
}
// Bills lower the budget, so a plane that takes nearly all of it can be out of reach after one flight.
function spareWarning(b, s) {
  const spare = budget() - s.cost, room = Math.max(0, G.earned - (G.spent || 0)); // bills never take the start money
  if (DEMO || spare < 0 || !room) return '';
  const m = nextFlight() || missionOf(selMission) || HOPS[0], r = est && estKey === keyOf(b) ? reachOf(m) : null;
  const fuel = r && r.bill ? Math.min(room, Math.ceil(r.bill)) : 0, crash = Math.min(room, fuel + Math.max(25, Math.round(s.cost * REPAIR.crash)));
  if (spare >= crash) return '';
  const left = spare ? 'Only ' + money(spare) + ' left after this plane.' : 'This plane takes your whole budget.';
  return left + (fuel > spare ? ` Fuel for ${m.name} is about ${money(fuel)}, so unless the flight pays you more than that, you can't afford this plane again until you earn more.`
    : ` A crash would cost about ${money(crash)} in fuel and repairs, and then you couldn't afford this plane until you earn more.`);
}
function hangarNumbers(b, s) {
  // cost / budget
  const over = s.cost > budget();
  $('costTxt').innerHTML = `<b style="color:${over ? 'var(--bad)' : 'var(--sun)'}">${money(s.cost)}</b> of ${money(budget())}`;
  const cb = $('costBar'); cb.style.width = clamp(100 * s.cost / budget(), 0, 100) + '%'; cb.classList.toggle('over', over);
  // Money is the only gate: any plane you can pay for may fly, however badly. Problems and notes are fair warnings.
  const probs = s.problems.concat(s.notes); if (over) probs.unshift('Over budget by ' + money(s.cost - budget()) + '. Earn more in Ground school, or pick cheaper parts.');
  const lp = lastProven();
  const thin = spareWarning(b, s);
  $('problems').innerHTML = (thin ? `<span class="spareWarn">${esc(thin)}</span>` : '') + probs.map(p => '⚠ ' + esc(p)).join('<br>') + (probs.length && lp && keyOf(lp.build) !== keyOf(b) ? `<br><button class="revertBtn" data-revert="${lp.m}">Put back the plane that flew ${esc((missionOf(lp.m) || { name: '' }).name)}</button>` : '')
    + (over ? '' : `<span class="readyRow"><span>${probs.length ? 'You can still fly it and see what happens.' : 'Ready to fly.'}</span><button class="go" data-goto="missions">Fly →</button></span>`);
  $('problems').style.color = probs.length ? 'var(--bad)' : 'var(--ok)';
  const roll = isFinite(s.roll) ? Math.round(s.roll) + ' m' : 'never';
  $('stats').innerHTML = [
    [Math.round(s.mtow).toLocaleString() + ' kg', 'Take-off weight'],
    [Math.round(s.vStall * 3.6) + ' km/h', 'Stall speed'],
    [s.LDmax.toFixed(1), 'Best lift ÷ drag'],
    [roll, 'Take-off run'],
    [est && estKey === keyOf(b) ? Math.round(est.cruise * 3.6) + ' km/h' : '…', 'Best-range speed'],
    [est && estKey === keyOf(b) ? Math.round(est.km).toLocaleString() + ' km' : '…', 'Range estimate'],
    ...(() => { const h = handling(s); return [
      [(s.LDmax * 0.93).toFixed(1) + ' km', 'Glide from 1,000 m', 'How far it glides if the engine stops at 1,000 m, in still air with the wheels up. Long, slender wings glide far. Short, swept wings sink fast, so keep the power on or keep your speed up.', s.LDmax >= 9 ? 'ok' : 'sun'],
      [h.roll[0], 'Roll rate', 'How fast it tips into a turn, at twice its stall speed. Short, narrow wings roll fast. Long, wide or swept wings and heavy planes roll slowly and take longer to start and stop.', h.roll[1]],
      [h.pull[0], '90° turn', `How long a quarter turn takes in Simple style. More wing area for the weight and a strong body turn tighter. This plane can pull ${s.hd.gMax.toFixed(1)} g.`, h.pull[1]],
      [h.pitch[0], 'Nose response', 'How quickly you can change the wing angle. A strong body, a big tail, a narrow chord and a short nose answer quickly. Heavy airliners answer slowly, so plan ahead.', h.pitch[1]],
      [h.eng[0], 'Throttle response', 'Pistons answer at once. Jet engines need time to spin up, and big fans take several seconds.', h.eng[1]],
      [h.ride[0], 'Ride in gusts', `About ${s.gustG.toFixed(2)} g bump per 1 m/s gust. Light planes with big wings feel gusts more.`, h.ride[1]]]; })(),
  ].map(([v, l, t, col]) => `<div class="stat"${t ? ` title="${esc(t)}"` : ''}><b${col ? ` style="color:var(--${col})"` : ''}>${v}</b><span>${l}</span></div>`).join('');
  renderReach();
  watchClassBoard();
  renderRecStrip();
  renderCompare();
  scheduleEstimate();
}
const noseTxt = n => n <= 0.15 ? 'Blunt' : n < 0.45 ? 'Short' : n <= 0.55 ? 'Standard' : n < 0.85 ? 'Long' : 'Pointed';
function shapeTip(s) {
  const t = [];
  t.push(s.nose >= 0.7 ? 'A long, pointed nose lets air slide around the body: less form drag, and shock waves near the speed of sound start later. It weighs and costs a bit more.' : s.nose <= 0.3 ? 'A blunt nose is light and cheap, but air piles up in front of it: more form drag.' : 'A standard nose: a middle ground between drag, weight and cost.');
  t.push(`Tail volume is ${s.Vh.toFixed(2)} (tail size × tail arm compared with the wing; about 0.55 is enough). ` + (s.Vh < 0.45 ? 'That is too small for these wings: the tail has to push hard to balance them, which adds trim drag, and the nose gets twitchy. Grow the tail, or use a narrower chord or a longer body.' : s.Vh > 0.75 ? 'That is more than these wings need: the nose is very steady, but the extra tail is drag and weight you carry the whole way.' : 'That is about right: steady without wasted drag.'));
  t.push(s.sweep >= 15 ? `Swept wings delay shock-wave drag (drag rise starts near Mach ${s.Mc.toFixed(2)}), which matters for fast jets. But sweep cuts lift (stall speed goes up), adds induced drag, and the wing is heavier. On a slow plane it is all cost.` : `Straight wings make the most lift for their size. Drag rise from shock waves starts near Mach ${s.Mc.toFixed(2)}.`);
  return t.join(' ');
}
function incTip(s) {
  const cr = est && estKey === keyOf(G.build) && est.aoa !== undefined ? est.aoa : null;
  const base = 'Incidence is the angle the wing is bolted on. The fuselage flies at (wing angle of attack − incidence), so when the two match at cruise the body slips through the air level and drag is lowest.';
  if (cr === null) return base;
  const d = s.inc - cr;
  return base + ` At its best-range cruise this wing needs about <b>${cr.toFixed(1)}°</b>, so your fuselage flies ${Math.abs(d) < 0.8 ? '<b>almost level</b>: nicely set.' : d > 0 ? `<b>${d.toFixed(1)}° nose-down</b>: less incidence would cut drag.` : `<b>${(-d).toFixed(1)}° nose-up</b>: more incidence would cut drag.`}`;
}
function handling(s) {
  const rr = P.rollRate(s, s.vStall * 2) * 180 / Math.PI, a = s.hd.aoaRate, sp = s.hd.spool;
  const pitch = [a.toFixed(a < 20 ? 1 : 0) + '°/s', a >= 22 || a < 9 ? 'sun' : 'ok'];
  const roll = [Math.round(rr) + '°/s', rr >= 120 ? 'sun' : rr >= 45 ? 'ok' : 'sun'];
  const tt = P.turnTime(s), pull = [tt.toFixed(1) + ' s', tt < 8 ? 'ok' : 'sun'];
  const eng = [sp < 0.5 ? 'Instant' : sp < 1.1 ? 'Quick' : sp < 2 ? 'Some lag' : 'Slow', sp < 1.1 ? 'ok' : 'sun'];
  const ride = s.gustG < 0.18 ? ['Smooth', 'ok'] : s.gustG < 0.27 ? ['Some bumps', 'sun'] : ['Bumpy', 'bad'];
  return { pitch, roll, pull, eng, ride };
}
function wingTip(s) {
  if (s.AR > 18) return 'Very long, skinny wings: tiny induced drag and a glider-like lift-to-drag ratio, but the spar is heavy and expensive.';
  if (s.vStall > 60) return 'Small wing for this weight: the stall speed is high, so take-off is long and slow flight is dangerous. More wing area lowers stall speed.';
  if (s.AR < 6) return 'Short, stubby wings: strong and cheap, but induced drag is high, so slow cruising burns more fuel.';
  return 'Lift = ½ × air density × speed² × wing area × lift coefficient. More area lifts more at low speed; more span (aspect ratio) cuts induced drag.';
}
const keyOf = b => JSON.stringify([b.span, b.chord, b.fus, b.eng, P.engCount(b), b.tank, !!b.ap, b.inc === undefined ? 2 : +b.inc, b.nose === undefined ? 0.5 : +b.nose, +b.tail || 1, +b.sweep || 0]);
// ---------- Saved planes and the class records board ----------
const MAX_SAVED = 6;
let boardRows = [], studRows = [], unBoard = null, unStud = null, classNote = '';
// the class board (everyone's records) is watched from both the Hangar and the Class tab
function watchClassBoard() {
  if (NET.mode === 'local' || !netReady) return false;
  NET.eager = screen === 'class'; if (NET.freshen) NET.freshen(); // the Class tab gets the newest lists
  if (unBoard && unBoard.cls === G.cls) return true;
  if (unBoard) unBoard();
  unBoard = NET.watchBoard(G.cls, rows => { boardRows = rows; if (screen === 'class') renderClass(); else if (screen === 'hangar') renderRecStrip(); });
  unBoard.cls = G.cls; return true;
}
// classmates' best value in each record (not mine), each recomputed from their saved design
function classLists() {
  const out = {};
  const cats = allCats();
  for (const c of cats) out[c.id] = [];
  for (const r of boardRows) {
    if (G.cls && r.cls !== G.cls) continue; if (r.n === G.name && r.cls === G.cls) continue; if (!r.rec) continue;
    for (const c of cats) { const x = r.rec[c.id]; if (!x || !x.b) continue; if (c.ok && !c.ok(x.b)) continue; const v = c.flown ? +x.v : (recOf(x.b) || {})[c.key]; if (v && (!c.flown || v > (c.min || 0))) out[c.id].push({ n: r.n, v }); }
  }
  return out;
}
// ---------- Compare two designs: a fair test changes one thing at a time ----------
let cmpSel = (() => { try { return localStorage.getItem('ept-cmp') || ''; } catch (e) { return ''; } })();
function cmpChoices() {
  const out = [{ id: 'starter', n: 'Starter plane', b: fresh().build }];
  (G.saved || []).forEach((x, i) => out.push({ id: 's:' + x.name, n: x.name, b: x.build }));
  for (const m of ALLM) { const pv = (G.proven || {})[m.id]; if (pv) out.push({ id: 'p:' + m.id, n: 'Flew ' + m.name, b: pv.build }); }
  return out;
}
const CMP_ROWS = [
  ['Cost', (s, r) => s.cost, v => money(v), -1],
  ['Take-off weight', (s, r) => s.mtow, v => Math.round(v).toLocaleString() + ' kg', -1],
  ['Wing area', (s, r) => s.S, v => v.toFixed(1) + ' m²', 0],
  ['Aspect ratio', (s, r) => s.AR, v => v.toFixed(1), 0],
  ['Stall speed', (s, r) => s.vStall * 3.6, v => Math.round(v) + ' km/h', -1],
  ['Best lift ÷ drag', (s, r) => s.LDmax, v => v.toFixed(1), 1],
  ['Take-off run', (s, r) => s.roll, v => isFinite(v) ? Math.round(v) + ' m' : 'never', -1],
  ['Top speed', (s, r) => r && r.speed, v => Math.round(v) + ' km/h', 1],
  ['Range', (s, r) => r && r.range, v => Math.round(v).toLocaleString() + ' km', 1],
  ['Highest altitude', (s, r) => r && r.alt, v => Math.round(v).toLocaleString() + ' m', 1],
  ['Fuel economy', (s, r) => r && r.econ, v => v.toFixed(1) + ' km/L', 1],
  ['Value', (s, r) => r && r.value, v => v.toFixed(1) + ' km/$100', 1],
  ['Roll rate', (s, r) => P.rollRate(s, s.vStall * 2) * 180 / Math.PI, v => Math.round(v) + '°/s', 0],
  ['90° turn', (s, r) => P.turnTime(s), v => v.toFixed(1) + ' s', -1],
  ['Strength', (s, r) => s.hd.gMax, v => v.toFixed(1) + ' g', 0],
  ['Nose steadiness', (s, r) => s.pitchStab, v => v.toFixed(2), 0],
  ['Tail volume', (s, r) => s.Vh, v => v.toFixed(2), 0],
  ['Gust bump', (s, r) => s.gustG, v => v.toFixed(2) + ' g', -1],
];
function buildDiffs(a, b) {
  const sa = P.stats(a), sb = P.stats(b), d = [];
  const nm = (list, id) => (list.find(x => x.id === id) || {}).name || id;
  if (a.fus !== b.fus) d.push(`Body ${nm(P.FUSELAGES, a.fus)} → ${nm(P.FUSELAGES, b.fus)}`);
  if (a.eng !== b.eng) d.push(`Engine ${nm(P.ENGINES, a.eng)} → ${nm(P.ENGINES, b.eng)}`);
  if (a.tank !== b.tank) d.push(`Tank ${sa.T.L} → ${sb.T.L} L`);
  if (a.span !== b.span) d.push(`Wingspan ${a.span} → ${b.span} m`);
  if (a.chord !== b.chord) d.push(`Chord ${a.chord} → ${b.chord} m`);
  if (sa.inc !== sb.inc) d.push(`Wing angle ${fmtInc(sa.inc)} → ${fmtInc(sb.inc)}`);
  if (sa.nose !== sb.nose) d.push(`Nose ${noseTxt(sa.nose)} → ${noseTxt(sb.nose)}`);
  if (sa.tailK !== sb.tailK) d.push(`Tail ${Math.round(sa.tailK * 100)} → ${Math.round(sb.tailK * 100)} %`);
  if (sa.sweep !== sb.sweep) d.push(`Sweep ${sa.sweep}° → ${sb.sweep}°`);
  if (!!a.ap !== !!b.ap) d.push(b.ap ? 'Autopilot added' : 'Autopilot removed');
  return d;
}
function renderCompare() {
  const box = $('compare'); if (!box) return;
  const ch = cmpChoices(), sel = ch.find(x => x.id === cmpSel);
  let h = `<div class="rsh"><h3>Compare designs</h3><small class="dim">a fair test changes one thing at a time</small></div>
    <label class="cmpPick">Compare this design with <select id="cmpSel"><option value="">choose a plane…</option>${ch.map(x => `<option value="${esc(x.id)}"${x.id === cmpSel ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</select></label>`;
  if (sel) {
    const A = sanitizeBuild(sel.b), B = G.build, sa = P.stats(A), sb = P.stats(B), ra = recOf(A), rb = sb.problems.length ? null : recOf(B);
    const diffs = buildDiffs(A, B);
    h += `<p class="cmpNote">${diffs.length === 0 ? 'These are the same design.' : diffs.length === 1 ? `You changed <b>one thing</b> (${esc(diffs[0])}), so every difference below comes from that change. A fair test!` : `You changed <b>${diffs.length} things</b>: ${esc(diffs.join('; '))}. With more than one change you can't tell which one caused each difference. Try changing just one.`}</p>`;
    h += `<div class="scroll"><table class="cmpT"><thead><tr><th></th><th class="num">${esc(sel.n)}</th><th class="num">This design</th><th class="num">Change</th></tr></thead><tbody>` + CMP_ROWS.map(([l, f, fmt, dir]) => {
      const va = f(sa, ra), vb = f(sb, rb);
      const ok = x => x != null && isFinite(x);
      let chg = '', col = '';
      if (ok(va) && ok(vb)) {
        const dv = vb - va, rel = Math.abs(dv) / Math.max(1e-9, Math.abs(va));
        if (rel > 0.005) { const pct = Math.round(100 * dv / Math.abs(va)); chg = (dv > 0 ? '+' : '−') + Math.abs(pct) + ' %'; col = dir === 0 ? '' : (dv * dir > 0 ? 'ok' : 'bad'); }
        else chg = 'same';
      }
      return `<tr><td>${esc(l)}</td><td class="num">${ok(va) ? esc(fmt(va)) : '–'}</td><td class="num">${ok(vb) ? esc(fmt(vb)) : '–'}</td><td class="num"${col ? ` style="color:var(--${col})"` : ''}>${chg}</td></tr>`;
    }).join('') + '</tbody></table></div><p class="dim" style="font-size:12.5px;margin:6px 0 0">Green is better, red is worse. Grey rows are neither: they are trade-offs.</p>';
  }
  box.innerHTML = h;
}
function renderRecStrip() {
  const box = $('recStrip'); if (!box) return;
  const b = G.build, s = P.stats(b), ready = est && estKey === keyOf(b), cur = ready ? est.rec : null;
  const live = NET.mode !== 'local' && netReady, lists = classLists(), mine = myRecords();
  const isSaved = myPlanes().some(pl => keyOf(sanitizeBuild(pl.b)) === keyOf(b));
  const claims = [];
  const row = c => {
    const better = (x, y) => c.low ? x < y : x > y;
    const fail = c.ch ? chFail(c.ch, b) : '';
    const vals = lists[c.id], best = vals.reduce((a, x) => !a || better(x.v, a.v) ? x : a, null);
    const myBest = mine[c.id] ? (c.flown ? +mine[c.id].v : (recOf(mine[c.id].b) || {})[c.key]) : null;
    const v = c.flown ? myBest : fail ? null : cur ? cur[c.key] : null;
    let val = v == null ? (c.flown ? 'not flown yet' : fail ? 'doesn\'t qualify' : s.problems.length ? '–' : '…') : c.fmt(v), tag = fail && !s.problems.length ? 'This design ' + fail : '', cls = '';
    if (v != null) {
      const rank = 1 + vals.filter(x => better(x.v, v)).length, n = vals.length + 1;
      const pb = !c.flown && myBest != null && better(v, myBest);
      const held = live && myBest != null && !vals.some(x => !better(myBest, x.v));
      let claim = false;
      if (c.flown) tag = live ? (held ? 'You hold the class record' : '#' + rank + ' of ' + n) : '';
      else if (live && rank === 1 && (pb || myBest == null)) { tag = 'Would set the class record'; claim = true; }
      else if (held) { tag = 'You hold the class record' + (pb ? ' · this beats it' : ''); claim = pb; }
      else if (live) { tag = 'Would be #' + rank + ' of ' + n + (pb ? ' · beats your best' : ''); claim = pb; }
      else if (pb) { tag = 'Beats your best'; claim = true; }
      else if (myBest == null) { tag = 'Fly it to set your first'; claim = true; }
      if (/class record/.test(tag) && !/^#/.test(tag)) cls = 'top'; else if (pb) cls = 'pb';
      if (claim && !isSaved) claims.push(c.name);
    }
    const bestTxt = live ? (best ? `Class best ${c.fmt(best.v)} (${esc(best.n)})` : 'No classmate has a record yet') : '';
    const myTxt = myBest != null ? `your best ${c.fmt(myBest)}` : c.flown ? '' : c.ch ? 'no entry yet' : 'not flown yet';
    return `<div class="rs ${cls}${c.ch ? ' ch' : ''}"><span class="ic">${c.icon}</span><div class="rsm"><div class="rst"><b>${esc(c.name)}</b><span class="v">${esc(val)}</span></div>
      <small>${[bestTxt, myTxt].filter(Boolean).join(' · ')}${tag ? ` · <em>${esc(tag)}</em>` : ''}</small><small class="how">${esc(c.how)}</small></div></div>`;
  };
  const cats = allCats(), chs = cats.filter(c => c.ch), recs = cats.filter(c => !c.ch);
  const chAuto = chs.length && chs[0].ch.auto;
  const rows = (chs.length ? `<h4 class="rsg">${ico('ch')} Design challenges <small class="dim">${chAuto ? 'new ones every Monday' : 'set by your teacher'}</small></h4>` + chs.map(row).join('') : '') + `<h4 class="rsg">Records</h4>` + recs.map(row).join('');
  const canSave = !s.problems.length && s.cost <= budget();
  let banner = '';
  if (s.problems.length) banner = '<p class="rsb dim">A plane that can take off and climb gets a place on the leaderboards. This one can\'t yet.</p>';
  else if (isSaved) banner = '<p class="rsb ok">This design has flown or is saved, so it already counts on the leaderboards.</p>';
  else if (claims.length && canSave) banner = `<p class="rsb claim">${live ? 'This design would set a class record or beat your own best in ' : 'This design would be your best yet in '}<b>${esc(claims.slice(0, 3).join(', '))}</b>${claims.length > 3 ? ' and more' : ''}. Fly it to claim: it counts as soon as it lifts off.</p>`;
  else if (!canSave) banner = '<p class="rsb dim">Records count once a plane flies, and you can only fly a plane you can afford.</p>';
  else banner = '<p class="rsb dim">Every plane you fly counts on the Class leaderboards as soon as it lifts off.</p>';
  const openNow = box.querySelector('.rsMore') ? box.querySelector('.rsMore').open : false;
  box.innerHTML = `<div class="rsh"><h3>Challenges and records</h3><small class="dim">${live ? 'where this design would rank in ' + esc(G.cls || 'your class') : 'how this design compares with your saved planes'}</small></div>${banner}<details class="rsMore"${openNow ? ' open' : ''}><summary>Show all ${cats.length} challenges and records</summary><div class="rsl">${rows}</div></details>`;
}
// Line icons (SVG) for the boards, notes and the departures board
const ICO_P = {
  overall: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>',
  ch: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  speed: '<path d="M4 7l6 5-6 5M12 7l6 5-6 5"/>',
  range: '<path d="M3 17c4-9 14-9 18 0"/><path d="M3 17h18"/><circle cx="3" cy="17" r="1"/><circle cx="21" cy="17" r="1"/>',
  alt: '<path d="M2 20l7-11 4 6 3-4 6 9z"/>',
  value: '<path d="M12 3v18M16 7c-1-1.5-2.5-2-4-2-2.5 0-4 1.3-4 3s2 2.5 4 3 4 1.4 4 3.5-1.7 3.5-4 3.5c-2 0-3.5-.8-4.5-2"/>',
  econ: '<path d="M12 3c-3 5-6 8-6 12a6 6 0 0012 0c0-4-3-7-6-12z"/>',
  course: '<ellipse cx="12" cy="12" rx="9" ry="5"/><ellipse cx="12" cy="12" rx="4" ry="2"/>',
  fspeed: '<circle cx="12" cy="12" r="8"/><path d="M12 12l5-4"/>',
  falt: '<path d="M12 21V5M7 10l5-5 5 5"/><path d="M4 21h16"/>',
  fdist: '<path d="M4 18c3-8 5-12 8-12s5 4 8 12"/><path d="M4 18h2M18 18h2"/>',
  roll: '<path d="M3 20h18M5 17l12-7"/><path d="M14 8l5 1-2 4"/>',
  cup: '<path d="M7 4h10v4a5 5 0 01-10 0zM7 5H4v2a3 3 0 003 3M17 5h3v2a3 3 0 01-3 3M12 13v4M8 20h8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  rain: '<path d="M7 15a4 4 0 010-8 5 5 0 019.6-1A4 4 0 0117 15z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
  storm: '<path d="M7 14a4 4 0 010-8 5 5 0 019.6-1A4 4 0 0117 14"/><path d="M13 11l-3 5h4l-3 5"/>',
  dawn: '<path d="M3 18h18M7 18a5 5 0 0110 0M12 5v4M9 7l3-3 3 3M4.5 12.5l1.5 1M19.5 12.5l-1.5 1"/>',
  dusk: '<path d="M3 18h18M7 18a5 5 0 0110 0M12 4v5M9 6l3 3 3-3M4.5 12.5l1.5 1M19.5 12.5l-1.5 1"/>',
  moon: '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
  clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M10 2h4"/>',
  chart: '<path d="M4 4v16h16"/><path d="M7 15l4-5 3 3 5-6"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 017.5-2"/>',
  plane: '<path d="M12 2v20M3 12l9-3 9 3M8 20l4-1 4 1"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 018 0v4"/>',
};
const ico = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICO_P[k] || ''}</svg>`;
const CATS = [
  { id: 'speed', how: 'More thrust, less drag: a big engine, short wings, a small tank, a pointed nose. Jets also gain from swept wings.', name: 'Top speed', icon: ico('speed'), fmt: v => Math.round(v).toLocaleString() + ' km/h', why: 'Fastest level flight at full throttle. Thrust has to beat drag, and drag grows with speed².' },
  { id: 'range', how: 'Lots of fuel, little drag: long narrow wings, a big tank, a tail sized just right and the wing angle matched to cruise.', name: 'Longest range', icon: ico('range'), fmt: v => Math.round(v).toLocaleString() + ' km', why: 'Furthest it can fly in still air on one tank, at its best altitude and speed.' },
  { id: 'alt', how: 'A body with oxygen or a pressurized cabin, an engine that keeps its power in thin air, and enough wing to hold you up there.', name: 'Highest altitude', icon: ico('alt'), fmt: v => Math.round(v).toLocaleString() + ' m', why: 'Highest it can still climb, limited by the cabin\'s oxygen. Thin air means less lift and less engine power.' },
  { id: 'value', how: 'Range for every dollar: cheap parts that go far, like a small engine with long wings and a big tank.', name: 'Best value', icon: ico('value'), fmt: v => v.toFixed(1) + ' km per $100', why: 'Range for the money: kilometres of range for every $100 the plane costs.' },
  { id: 'econ', how: 'Kilometres per litre: a light plane, a thrifty engine and long, efficient wings.', name: 'Fuel sipper', icon: ico('econ'), fmt: v => v.toFixed(1) + ' km/L', why: 'Most kilometres per litre of fuel at its most efficient cruise.' },
  { id: 'course', how: 'Fly the 12 rings in Free fly. You need a plane that turns and climbs well.', name: 'Ring course', icon: ico('course'), fmt: v => fmtT(v), low: true, flown: true, min: 20, why: 'Fastest time through all 12 rings in Free fly, in game time (time-warp doesn\'t help). Tight turns reward nimble planes.' },
  { id: 'fspeed', how: 'Fly it! Level off or climb gently at full throttle and hold it. A dive doesn\'t count. Thrust, low drag and thin air up high all help.', name: 'Fastest flown', icon: ico('fspeed'), fmt: v => Math.round(v).toLocaleString() + ' km/h', flown: true, min: 30, why: 'Fastest airspeed actually flown and held for 5 seconds without diving, in any flight.' },
  { id: 'falt', how: 'Fly it! Climb until the plane can\'t climb any more. You need oxygen or a pressurized cabin above 4,000 m.', name: 'Highest flown', icon: ico('falt'), fmt: v => Math.round(v).toLocaleString() + ' m', flown: true, min: 50, why: 'Highest altitude actually reached in flight, in any flight.' },
  { id: 'fdist', how: 'Fly it! The long missions and a plane that sips fuel. Free fly tops up your tank, so it doesn\'t count here.', name: 'Longest flight', icon: ico('fdist'), fmt: v => Math.round(v).toLocaleString() + ' km', flown: true, min: 1, why: 'Furthest flown in one mission or hop, on one tank of fuel you paid for.' },
  { id: 'roll', how: 'Lots of thrust for the weight and big wings, so it reaches lift-off speed quickly.', name: 'Shortest take-off', icon: ico('roll'), fmt: v => Math.round(v) + ' m', low: true, why: 'Shortest ground run to lift off. Big wings and lots of thrust for the weight win here.' },
];
// ---------- Class settings from the teacher: weather and design challenges ----------
let CLS = null, unCls = null, wxSig = '';
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = d => COMPASS[Math.round((((d % 360) + 360) % 360) / 45) % 8];
const localDate = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
function seeded(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; }
const TURB = { 0.4: 'Calm air', 1: 'Normal bumps', 1.7: 'Rough and gusty' };
const turbName = t => t <= 0.6 ? 'calm air' : t < 1.4 ? 'normal bumps' : 'rough and gusty';
// The automatic "weather of the day": the same for everyone on the same date. Mostly westerlies, like Nova Scotia.
const WX_TYPES = [
  { w: 3, name: 'Light westerly', from: [250, 290], kmh: [10, 20], turb: 0.8, sky: 'clear' },
  { w: 2, name: 'Breezy westerly', from: [240, 300], kmh: [25, 40], turb: 1.2, sky: 'clear' },
  { w: 1.5, name: 'Calm day', from: [0, 359], kmh: [0, 8], turb: 0.4, sky: 'clear' },
  { w: 1.2, name: 'Easterly with rain', from: [60, 120], kmh: [15, 30], turb: 1.3, sky: 'rain' },
  { w: 1, name: 'Gusty northwester', from: [300, 330], kmh: [25, 45], turb: 1.7, sky: 'clear' },
  { w: 1, name: 'Warm southwesterly', from: [200, 240], kmh: [15, 25], turb: 0.9, sky: 'clear' },
  { w: 1, name: 'Hot and humid: thunderstorms', from: [200, 250], kmh: [10, 25], turb: 1.2, sky: 'storm' },
];
const SKIES = { clear: 'clear skies', rain: 'rain and low cloud', storm: 'thunderstorms around' };
function autoWeather(date) {
  const rnd = seeded('wx' + date), tot = WX_TYPES.reduce((a, t) => a + t.w, 0);
  let r = rnd() * tot, T = WX_TYPES[0]; for (const t of WX_TYPES) { if ((r -= t.w) < 0) { T = t; break; } }
  return { name: T.name, from: Math.round(T.from[0] + rnd() * (T.from[1] - T.from[0])), kmh: Math.round(T.kmh[0] + rnd() * (T.kmh[1] - T.kmh[0])), turb: T.turb, sky: T.sky, auto: true };
}
function todayWeather() {
  const x = CLS && CLS.wx;
  if (x && x.mode === 'set') return { name: 'Set by your teacher', from: +x.from || 0, kmh: clamp(+x.kmh || 0, 0, 80), turb: +x.turb || 1, sky: SKIES[x.sky] ? x.sky : 'clear', note: x.note || '', auto: false };
  return autoWeather(localDate());
}
// Each hop and mission has its own weather and take-off time, set for it (not chosen by the student).
// They change every day and differ between flights; the teacher's set weather still overrides the wind and sky.
// The very first hop always leaves in the morning in daylight, so the first flight is a gentle one.
const DEP_W = { dawn: 1.4, day: 4, dusk: 1.6, night: 1.1 };
function missionWx(m) {
  if (!m || m.id === 'free') return todayWeather();
  const t = todayWeather(); if (!t.auto) return t;
  return autoWeather(localDate() + ':' + m.id);
}
function missionDepart(m) {
  if (m.id === 'h1') return DEPARTS.find(d => d.id === 'day');
  const rnd = seeded('tod' + localDate() + m.id), tot = DEPARTS.reduce((a, d) => a + DEP_W[d.id], 0);
  let x = rnd() * tot, d = DEPARTS[1]; for (const k of DEPARTS) if ((x -= DEP_W[k.id]) < 0) { d = k; break; }
  return Object.assign({}, d, { h: d.h + Math.round((rnd() - 0.5) * 8) * 5 / 60 }); // a few minutes either side, like a real timetable
}
// set the simulator's wind to a weather report
const wxIco = m => { const w = missionWx(m), d = missionDepart(m); return w.sky === 'storm' ? 'storm' : w.sky === 'rain' ? 'rain' : d.id === 'night' ? 'moon' : d.id === 'dawn' ? 'dawn' : d.id === 'dusk' ? 'dusk' : 'sun'; };
function setWind(w) { Object.assign(P.WIND, { on: true, from: w.from, base: w.kmh / 3.6, perKm: w.kmh < 1 ? 0.5 : 1.8 * clamp(w.kmh / 22, 0.4, 1.6), turb: w.turb }); }
function applyWeather() {
  if (F && F.live) return; // the weather holds still until you land
  const w = todayWeather(); setWind(w);
  const sig = JSON.stringify(w);
  if (sig !== wxSig) { const first = !wxSig; wxSig = sig; if (!first) { est = null; estKey = ''; } if (W3.built) windProps(); }
}
function wxEffect() {
  const a = P.windOn(1500, -Math.PI / 2).along * 3.6; // flying west, toward Toronto, at 1500 m
  if (Math.abs(a) < 5) return 'Today it barely helps or hurts on the way to Toronto: mostly a crosswind or calm.';
  return a < 0 ? `Flying west to Toronto it's a headwind of about ${Math.round(-a)} km/h at 1500 m, and a tailwind coming home.` : `Flying west to Toronto it's a tailwind of about ${Math.round(a)} km/h at 1500 m. Coming home it's a headwind.`;
}
const wxText = w => (w.kmh < 3 ? `${w.name}: almost no wind, ${turbName(w.turb)}` : `${w.name}: wind from the ${compass(w.from)} at ${w.kmh} km/h (stronger higher up), ${turbName(w.turb)}`) + (w.auto && w.sky !== 'rain' && w.sky !== 'storm' ? '' : ', ' + SKIES[w.sky || 'clear']);
// Design challenges. With none set by the teacher, two rotate in automatically each week.
const CH_POOL = [
  { metric: 'range', maxCost: 3000 }, { metric: 'speed', fus: 'pod' }, { metric: 'econ', maxCost: 2000 }, { metric: 'roll', fus: 'ranger' },
  { metric: 'speed', maxCost: 4000 }, { metric: 'value', eng: 'flat4' }, { metric: 'alt', maxCost: 6000 }, { metric: 'range', eng: 'putt' },
  { metric: 'speed', eng: 'turboprop' }, { metric: 'econ', fus: 'trainer' },
];
const weekNo = () => Math.floor((Date.now() / 864e5 + 3) / 7); // weeks start on Monday
function chTitle(c) {
  const cat = CATS.find(x => x.id === c.metric) || CATS[0], lim = [];
  if (c.fus) lim.push('with the ' + ((P.FUSELAGES.find(f => f.id === c.fus) || {}).name || c.fus) + ' body');
  if (c.eng) lim.push('with the ' + ((P.ENGINES.find(e => e.id === c.eng) || {}).name || c.eng));
  if (c.maxCost) lim.push('costing ' + money(c.maxCost) + ' or less');
  return c.title || (cat.name + ' ' + (lim.join(', ') || 'with any design'));
}
function challenges() {
  const set = CLS && Array.isArray(CLS.ch) ? CLS.ch : null;
  if (set) return set.filter(c => c && c.id && CATS.some(x => x.id === c.metric && !x.flown));
  const w = weekNo(), n = CH_POOL.length;
  return [CH_POOL[w % n], CH_POOL[(w + 4) % n]].map((c, i) => Object.assign({ id: 'w' + w + '-' + i, auto: true }, c));
}
// why a build can't enter a challenge ('' = it qualifies)
function chFail(c, b) {
  b = sanitizeBuild(b); const s = P.stats(b);
  if (s.problems.length) return 'it can\'t fly yet';
  if (c.fus && b.fus !== c.fus) return 'needs the ' + ((P.FUSELAGES.find(f => f.id === c.fus) || {}).name || c.fus) + ' body';
  if (c.eng && b.eng !== c.eng) return 'needs the ' + ((P.ENGINES.find(e => e.id === c.eng) || {}).name || c.eng);
  if (c.maxCost && s.cost > c.maxCost) return 'costs ' + money(s.cost - c.maxCost) + ' over the limit';
  return '';
}
// records and challenges as one list of categories; key is the number from P.records that ranks it
function allCats() {
  const ch = challenges().map(c => { const cat = CATS.find(x => x.id === c.metric); return { id: 'ch:' + c.id, key: c.metric, ch: c, icon: ico('ch'), name: chTitle(c), fmt: cat.fmt, low: cat.low, how: cat.how, why: cat.why, ok: b => !chFail(c, b) }; });
  return ch.concat(CATS.map(c => Object.assign({ key: c.id }, c)));
}
function watchClassSettings() {
  if (!netReady && NET.mode !== 'local') { applyWeather(); return; }
  if (unCls && unCls.cls === G.cls) return;
  if (unCls && unCls.stop) unCls.stop();
  unCls = { cls: G.cls, sig: '-' };
  unCls.stop = NET.watchSettings(G.cls, st => {
    const sig = JSON.stringify(st || null); if (sig === unCls.sig) return; unCls.sig = sig; // nothing new: leave the screen alone
    const before = JSON.stringify(challenges().map(c => c.id));
    CLS = st || null; applyWeather();
    if (JSON.stringify(challenges().map(c => c.id)) !== before && G.name) save(); // post my entries for new challenges
    if (screen === 'hangar') renderHangar(true); else if (screen === 'missions') renderMissions(); else if (screen === 'free') renderFree(); else if (screen === 'class') renderClass(); else if (screen === 'school' && !answered) renderSchool();
  });
}
const recCache = new Map();
function recOf(b) { b = sanitizeBuild(b); const k = keyOf(b); if (!recCache.has(k)) recCache.set(k, P.records(P.stats(b))); return recCache.get(k); }
const shortBuild = b => { return { span: b.span, chord: b.chord, inc: b.inc, nose: b.nose, tail: b.tail, sweep: b.sweep, fus: b.fus, eng: b.eng, n: P.engCount(b), tank: b.tank, ap: !!b.ap, paint: b.paint }; };
const buildLabel = b => { const s = P.stats(sanitizeBuild(b)); return `${s.F.name} · ${s.E.name} · ${b.span} m wings at ${fmtInc(s.inc)} · ${s.T.L} L`; };
const fmtInc = i => (i > 0 ? '+' : i < 0 ? '−' : '') + Math.abs(i).toFixed(1) + '°';
// every plane this student has saved or proven, by name
function myPlanes() {
  const out = (G.saved || []).map(x => ({ n: x.name, b: x.build }));
  for (const m of ALLM) { const pv = (G.proven || {})[m.id]; if (pv) out.push({ n: 'Flew ' + m.name, b: pv.build }); }
  for (const x of G.flownB || []) out.push({ n: x.n, b: x.b });
  return out;
}
function myRecords() {
  const out = {};
  if (G.course && G.course.t) out.course = { v: G.course.t, n: 'Ring course', b: shortBuild(sanitizeBuild(G.course.b)) };
  if (G.test) out._test = 1;
  for (const [id, x] of Object.entries(G.fly || {})) if (x && x.b) out[id] = { v: x.v, n: x.w ? ('Flown: ' + x.w).slice(0, 24) : 'Flown', b: x.b };
  for (const pl of myPlanes()) {
    const r = recOf(pl.b); if (!r) continue;
    for (const c of allCats()) { if (c.flown) continue; if (c.ok && !c.ok(pl.b)) continue; const v = r[c.key], cur = out[c.id]; if (!cur || (c.low ? v < cur.v : v > cur.v)) out[c.id] = { v, n: pl.n.slice(0, 24), b: shortBuild(sanitizeBuild(pl.b)) }; }
  }
  return out;
}
function savePlane(name) {
  const s = P.stats(G.build);
  if (s.problems.length || s.cost > budget()) return 'You can only save a plane that can take off and that you can afford.';
  name = (name || '').trim().slice(0, 24) || 'Plane ' + ((G.saved || []).length + 1);
  checkRanks(true);
  G.saved = G.saved || [];
  const i = G.saved.findIndex(x => x.name.toLowerCase() === name.toLowerCase());
  const entry = { name, build: Object.assign({}, G.build), at: Date.now() };
  if (i >= 0) G.saved[i] = entry; else { if (G.saved.length >= MAX_SAVED) return 'Your hangar holds ' + MAX_SAVED + ' saved planes. Delete one first.'; G.saved.push(entry); }
  save(); checkRanks(); return '';
}
function loadPlane(b) { G.build = sanitizeBuild(b); save(); renderHangar(); rebuildStagePlane(); }
function lastProven() { let best = null; for (const k in (G.proven || {})) { const pv = G.proven[k]; if (!best || pv.at > best.at) best = Object.assign({ m: k }, pv); } return best; }
function renderSaved() {
  const cur = keyOf(G.build), saved = G.saved || [], recs = r => r ? `${Math.round(r.speed)} km/h top · ${r.range.toLocaleString()} km range` : 'can\'t fly';
  const s = P.stats(G.build), canSave = !s.problems.length && s.cost <= budget();
  const row = (label, sub, b, btns, proven) => `<div class="slot${keyOf(sanitizeBuild(b)) === cur ? ' cur' : ''}${proven ? ' proven' : ''}"><div><b>${esc(label)}</b><small>${esc(buildLabel(b))} · ${money(P.stats(sanitizeBuild(b)).cost)}<br>${esc(sub)}</small></div><div class="slotb">${btns}</div></div>`;
  let h = `<div class="saverow"><input id="saveName" maxlength="24" placeholder="Name this plane, e.g. Long Glider" aria-label="Plane name"><button id="saveBtn" ${canSave ? '' : 'disabled title="Only planes that can take off and that you can afford"'}>Save this plane</button></div><div id="saveMsg" class="dim" style="font-size:14px;min-height:1.2em"></div>`;
  h += saved.length ? saved.map((x, i) => row(x.name, recs(recOf(x.build)), x.build, `<button data-load="${i}">${keyOf(sanitizeBuild(x.build)) === cur ? 'Loaded' : 'Load'}</button><button data-del="${i}" aria-label="Delete ${esc(x.name)}">✕</button>`)).join('') : '<p class="dim" style="margin:4px 0">No saved planes yet. Saved planes count on the class records board.</p>';
  const pv = ALLM.filter(m => (G.proven || {})[m.id]);
  if (pv.length) h += `<h4 style="margin:12px 0 6px">Proven planes <small class="dim">kept automatically each time you finish a mission</small></h4>` + pv.map(m => { const x = G.proven[m.id]; return row('✓ Flew ' + m.name, recs(recOf(x.build)), x.build, `<button data-revert="${m.id}">${keyOf(sanitizeBuild(x.build)) === cur ? 'Loaded' : 'Revert'}</button>`, true); }).join('');
  $('saved').innerHTML = h;
}

function scheduleEstimate() {
  const k = keyOf(G.build); if (k === estKey && est) return;
  clearTimeout(estTimer);
  estTimer = setTimeout(() => {
    if (F && F.live) return; // it tries every route's weather, which must not change around a plane in the air
    const s = P.stats(G.build); const r = P.rangeEstimate(s);
    const cr = P.cruise(s, r.h, s.empty + s.fuelKg / 2);
    est = { km: r.km, h: r.h, cruise: cr ? cr.v : 0, aoa: cr ? P.aoaFor(s, cr.CL) : undefined, plans: {}, rec: s.problems.length ? null : recOf(G.build) };
    for (const m of ALLM) { setWind(missionWx(m)); est.plans[m.id] = P.missionPlan(s, m.legInfo, DAY_H * 0.92); }
    setWind(todayWeather());
    estKey = k;
    if (screen === 'hangar') renderHangar(true); if (screen === 'missions') renderMissions();
  }, 120);
}
// Fuel prices: avgas for piston engines, jet fuel for turbines.
const fuelPrice = b => (b.eng === 'putt' || b.eng === 'flat4') ? 1.5 : 1.2;
function reachOf(m) {
  if (!est || !est.plans) return null;
  const p = est.plans[m.id], s = P.stats(G.build), KG = P.FUEL_KG_PER_L;
  if (!p || !isFinite(p.fuel)) return { ok: false, slow: true, ratio: 0, text: 'Can’t fly this' };
  const needL = p.fuel / KG, haveL = s.fuelKg * 0.93 / KG, bill = needL * fuelPrice(G.build);
  if (p.slow) return { ok: false, slow: true, ratio: 0.5, text: 'Too slow for one day (15 h)' };
  if (!p.fits) return { ok: false, ratio: haveL / needL, text: 'Needs ' + Math.ceil(needL - haveL) + ' L more fuel' };
  return { ok: true, ratio: 1, needL, bill, hours: p.hours, text: Math.round(haveL - needL) + ' L spare · fuel ≈ ' + money(bill) };
}
function renderReach() {
  const fresh_ = est && estKey === keyOf(G.build);
  $('reach').innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>Can it make it?</strong><small>engineer's estimate with today's wind, perfect flying, 7 % reserve</small></div>` + MISSIONS.map(m => {
    if (!fresh_) return `<div class="row"><span>${esc(m.name)}</span><div class="bar"></div><em class="dim">…</em></div>`;
    const r = reachOf(m);
    return `<div class="row"><span>${esc(m.name)}</span><div class="bar"><i class="${r.ok ? '' : 'short'}" style="width:${clamp(100 * r.ratio, 2, 100)}%"></i></div><em style="color:${r.ok ? 'var(--ok)' : 'var(--bad)'}">${esc(r.text)}</em></div>`;
  }).join('');
}
$('parts').addEventListener('click', e => {
  const c = e.target.closest('button'); if (!c || c.disabled) return;
  if (c.id === 'saveBtn') { const err = savePlane($('saveName').value); if (!err) $('saveName').value = ''; renderHangar(); if (err) { $('saveMsg').textContent = err; $('saveMsg').style.color = 'var(--bad)'; } else $('saveMsg').textContent = 'Saved.'; return; }
  if (c.dataset.load !== undefined) { const x = (G.saved || [])[+c.dataset.load]; if (x) loadPlane(x.build); return; }
  if (c.dataset.del !== undefined) { const x = (G.saved || [])[+c.dataset.del]; if (x && confirm('Delete the saved plane "' + x.name + '"?')) { G.saved.splice(+c.dataset.del, 1); save(); renderHangar(); } return; }
  if (c.dataset.revert) { const x = (G.proven || {})[c.dataset.revert]; if (x) loadPlane(x.build); return; }
  if (c.dataset.paint) return setBuild({ paint: c.dataset.paint });
  if (c.id === 'apCard') return setBuild({ ap: !G.build.ap });
  if (c.dataset.nengines) return setBuild({ n: +c.dataset.nengines });
  const k = c.dataset.k, id = c.dataset.id; if (!k) return;
  const patch = { [k]: id };
  if (k === 'fus') { const f = P.FUSELAGES.find(x => x.id === id); const tk = P.TANKS.find(t => t.id === G.build.tank); if (tk.L > f.maxTank) patch.tank = P.TANKS.filter(t => t.L <= f.maxTank).pop().id; }
  // (an engine too big for the body is allowed: the card and the warnings say how badly it will fly)
  // engine count follows the body and engine: an airliner starts as a twin, pistons stay single,
  // and a smaller body drops back to what this student has unlocked
  const nb = Object.assign({}, G.build, patch);
  if (k === 'fus' && id === 'liner' && !P.TURBINE(nb.eng)) { patch.eng = nb.eng = 'bigfan'; }
  if (nb.fus === 'liner' && P.TURBINE(nb.eng) && (+nb.n || 1) === 1 && (k === 'fus' || k === 'eng')) patch.n = 2;
  else if (!engChoiceOK(nb, +nb.n || 1)) patch.n = engChoiceOK(nb, 2) ? 2 : 1;
  setBuild(patch);
});
$('parts').addEventListener('keydown', e => { if (e.target.id === 'saveName' && e.key === 'Enter') { e.preventDefault(); $('saveBtn').click(); } });
$('compare').addEventListener('change', e => { if (e.target.id === 'cmpSel') { cmpSel = e.target.value; try { localStorage.setItem('ept-cmp', cmpSel); } catch (er) { } renderCompare(); } });
$('recStrip').addEventListener('click', e => { if (e.target.id === 'claimBtn') { const n = $('saveName'); n.scrollIntoView({ behavior: 'smooth', block: 'center' }); n.focus(); } });
$('parts').addEventListener('toggle', e => { const d = e.target; if (d.dataset && d.dataset.why) { if (d.open) whyOpen.add(d.dataset.why); else whyOpen.delete(d.dataset.why); } }, true);
$('problems').addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g) return show(g.dataset.goto); const c = e.target.closest('[data-revert]'); if (c) { const x = (G.proven || {})[c.dataset.revert]; if (x) loadPlane(x.build); } });
$('parts').addEventListener('input', e => {
  if (['span', 'chord', 'inc', 'nose', 'tail', 'sweep'].includes(e.target.id)) {
    const id0 = e.target.id; G.build[id0] = +e.target.value;
    if (guideOn && !G.guideBuilt) { G.guideBuilt = true; setTimeout(updateGuide, 900); }
    e.target.nextElementSibling.textContent = id0 === 'span' ? G.build.span + ' m' : id0 === 'inc' ? fmtInc(G.build.inc) : id0 === 'nose' ? noseTxt(G.build.nose) : id0 === 'tail' ? Math.round(G.build.tail * 100) + ' %' : id0 === 'sweep' ? G.build.sweep + '°' : G.build.chord.toFixed(1) + ' m';
    clearTimeout(e.target._t); e.target._t = setTimeout(() => { save(); renderHangar(); }, 160);
    rebuildStagePlane();
  }
});

// ---------- 3D: one renderer shared by the hangar and the flight ----------
let R3 = null;
function renderer() {
  if (R3) return R3;
  const r = new T.WebGLRenderer({ antialias: true, alpha: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
  r.setClearColor(0x000000, 0);
  let saved = 0; try { saved = +localStorage.getItem('bf-dpr') || 0; } catch (e) { }
  r.setPixelRatio(saved || Math.min(window.devicePixelRatio || 1, 1.5));
  R3 = r; return r;
}
// Automatic quality for slow computers (many school Chromebooks): if the frame rate stays under about 28 fps,
// draw fewer pixels. The lower setting is remembered on this computer.
const PERF = { avg: 1 / 60, slowT: 0, told: false, satTold: false };
function perfWatch(rdt, busy) {
  if (!busy || !R3 || rdt <= 0) { PERF.slowT = 0; return; }
  PERF.avg = PERF.avg * 0.95 + rdt * 0.05;
  if (PERF.avg > 1 / 28) PERF.slowT += rdt; else PERF.slowT = Math.max(0, PERF.slowT - rdt * 2);
  if (PERF.slowT < 4) return;
  PERF.slowT = 0; PERF.avg = 1 / 40;
  const pr = R3.getPixelRatio();
  if (pr > 0.76) {
    const next = Math.max(0.75, +(pr - 0.25).toFixed(2)); R3.setPixelRatio(next);
    try { localStorage.setItem('bf-dpr', String(next)); } catch (e) { }
    if (!PERF.told) { PERF.told = true; toast('This computer was running slowly, so the graphics were made a little simpler.', 5); }
  } else if (F && F.live && F.ces && !PERF.satTold) {
    PERF.satTold = true; showWarn('amb', 'Running slowly? In Missions, pick the "Chart (faster)" map for smoother flying.', 8);
  }
}
const stage = { scene: null, cam: null, plane: null, rot: 0.6, drag: null };
function mountStage() {
  const r = renderer(); const host = $('stage');
  if (r.domElement.parentNode !== host) host.prepend(r.domElement);
  if (!stage.scene) {
    const sc = new T.Scene();
    sc.add(new T.HemisphereLight(0xdff3ff, 0x5a6b3a, 0.85));
    const sun = new T.DirectionalLight(0xffffff, 0.9); sun.position.set(30, 50, 20); sc.add(sun);
    const floor = new T.Mesh(new T.CylinderGeometry(22, 24, 1.2, 8), M.mat(0x2b5d78)); floor.position.y = -3.4; sc.add(floor);
    const ring = new T.Mesh(new T.CylinderGeometry(14, 14, 1.3, 8), M.mat(0x3d7ea0)); ring.position.y = -3.35; sc.add(ring);
    stage.scene = sc; stage.cam = new T.PerspectiveCamera(38, 1, 0.5, 500);
    const el = r.domElement;
    el.addEventListener('pointerdown', e => { if (screen !== 'hangar') return; stage.drag = e.clientX; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e => { if (stage.drag !== null && screen === 'hangar') { stage.rot += (e.clientX - stage.drag) * 0.01; stage.drag = e.clientX; } });
    el.addEventListener('pointerup', () => stage.drag = null);
  }
  rebuildStagePlane();
}
function rebuildStagePlane() {
  if (!stage.scene) return;
  if (stage.plane) M.drop(stage.plane);
  stage.plane = M.plane(G.build); stage.plane.position.y = -2.8 + stage.plane.userData.lift; stage.scene.add(stage.plane);
}
// Wind tunnel (js/tunnel.js): shares the renderer with the hangar and the flight
const TN = makeTunnel({ THREE: T, Models: M, Phys: P, renderer: () => renderer(), sizeTo: el => sizeTo(el), els: { parts: $('tnParts'), info: $('tnInfo') },
  ch: {
    locked: () => DEMO, toast: m => toast(m),
    done: id => G.tn && G.tn[id],
    // the first try at each challenge pays: more for a right prediction, something for doing the test at all
    finish(c, pick, ok, answer, secs) {
      G.tn = G.tn || {}; const prev = G.tn[c.id], gain = prev ? 0 : (ok ? 150 : 50);
      G.tn[c.id] = { right: ok || !!(prev && prev.right), n: (prev ? prev.n : 0) + 1, first: prev ? prev.first : ok };
      if (gain) earn(gain, 'Wind tunnel test'); save(); renderTop();
      if (!DEMO) NET.logEvent('predict', { id: c.id, q: c.q, pick, right: ok, answer, secs, attempt: G.tn[c.id].n });
      if (gain) { const bo = $('bonus'); bo.textContent = '+' + money(gain); bo.classList.remove('pop'); void bo.offsetWidth; bo.classList.add('pop'); }
      return gain;
    },
    explain(c, why, ok, pick) { if (!DEMO) NET.logEvent('explain', { id: c.id, q: c.q, pick, right: ok, why: why.slice(0, 400) }); },
    usage(part, secs) { if (!DEMO) NET.logEvent('tunnel', { part, secs }); },
  } });
function sizeTo(el) {
  const r = renderer(), w = el.clientWidth, h = el.clientHeight;
  const c = r.domElement; if (c.width !== Math.floor(w * r.getPixelRatio()) || c.height !== Math.floor(h * r.getPixelRatio())) r.setSize(w, h, false);
  return w / Math.max(1, h);
}

// ---------- Ground school ----------
let curQ = null, qOrder = null, answered = false, qShownAt = 0, demoQs = 0;
// Question order:
// - new questions first, easier ones first (a little shuffled);
// - a question answered wrong comes back once 3 other questions have been answered since (sooner if no new ones are left);
// - a question answered right goes to the back of the line: it only comes up again once every question has been
//   answered right, as a review round (oldest first). A wrong answer in review sends it back into the cycle.
// Once every question has been answered right (G.allClear), Ground school has no round limit any more.
const WRONG_GAP = 3;
const allRight = () => QS.every(q => G.qs[q.id] && G.qs[q.id].ok);
let lastQ = null;
function pickQ() {
  const r = id => G.qs[id], notOk = QS.filter(q => !(r(q.id) && r(q.id).ok)), skip = lastQ;
  if (notOk.length) {
    const unseen = notOk.filter(q => !r(q.id)), wrong = notOk.filter(q => r(q.id)).sort((a, b) => r(a.id).seq - r(b.id).seq);
    const due = wrong.filter(q => (G.seq || 0) - r(q.id).seq >= WRONG_GAP);
    if (due.length) return due[0];
    if (unseen.length) { unseen.sort((a, b) => a.tier - b.tier + (Math.random() - 0.5) * 1.6); return unseen[0]; }
    // only missed ones left, none due yet: in review mode fill the gap with review questions, otherwise take the oldest miss
    if (!G.allClear) return wrong.find(q => q.id !== skip) || wrong[0];
  }
  // review: everything has been answered right, so start again from the one answered longest ago
  const all = QS.filter(q => r(q.id) && r(q.id).ok).sort((a, b) => r(a.id).seq - r(b.id).seq);
  if (!all.length) return notOk[0] || null;
  return all.find(q => q.id !== skip) || all[0];
}
function renderSchool() {
  renderTop(); noteDay();
  if (!curQ || (answered && !$('nextQ'))) { curQ = pickQ(); answered = false; qOrder = null; }
  const box = $('qbox');
  if (answered && curQ && $('nextQ')) $('nextQ').focus(); // back from another tab: the answered question is still here
  else if (DEMO && demoQs >= DEMO_Q_LIMIT) { box.innerHTML = `<div class="qcard"><h2>That's the end of the demo questions</h2><p>In the full game there are ${QS.length} questions, and your teacher sees what you learn. Ask your teacher for your class code to keep going.</p><button class="go" id="demoSign">Sign in</button></div>`; }
  else if (!answered && curQ && qLeft() <= 0) {
    const nf = nextFlight();
    box.innerHTML = `<div class="qcard qlock"><div class="meta"><span>Round done</span></div><h2>Time to fly!</h2>
      <p>You've used this round of questions. Put that money to work: build a plane and finish a flight.</p>
      <ul><li>Each flight you finish for the first time opens <b>${Q_PER_FLIGHT} more questions</b>.</li><li>Each new day you play adds <b>${Q_PER_DAY} more</b>.</li></ul>
      ${nf ? `<p>Next up: <b>${esc(nf.name)}</b> (${nf.legs.map(a => esc(AIR[a].name)).join(' → ')}, ${Math.round(nf.km)} km).</p>` : ''}
      <div class="row2"><button class="go" data-goto="missions">Go to Missions</button><button data-goto="hangar">Hangar</button></div></div>`;
  }
  else if (!curQ) { box.innerHTML = `<div class="qcard"><h2>No questions yet</h2></div>`; }
  else {
    if (!qOrder) { qOrder = curQ.a.map((_, i) => i).sort(() => Math.random() - 0.5); qShownAt = Date.now(); }
    const rec = G.qs[curQ.id];
    const review = !!(rec && rec.ok), pay = Math.round(PAY[curQ.tier] * (review ? REVIEW_PAY : rec ? 0.5 : 1) * mult());
    box.innerHTML = `<div class="qcard"><div class="meta"><span>${esc(curQ.topic)}</span><span>${['', 'Recall', 'Understand', 'Calculate'][curQ.tier]}</span><span class="pay">Pays ${money(pay)}</span>${review ? '<span>Review</span>' : rec ? '<span>Second chance</span>' : ''}</div>
      <h2>${esc(curQ.q)}</h2><div class="opts">${qOrder.map((i, k) => `<button data-i="${k}">${esc(curQ.a[i])}</button>`).join('')}</div><div id="why"></div></div>`;
  }
  $('streak').innerHTML = Array.from({ length: 5 }, (_, i) => `<i class="${i < G.streak ? 'on' : ''}"></i>`).join('');
  qRound();
  const tp = {};
  QS.forEach(q => { const t = tp[q.topic] || (tp[q.topic] = { n: 0, ok: 0 }); t.n++; if (G.qs[q.id] && G.qs[q.id].ok) t.ok++; });
  $('topics').innerHTML = Object.entries(tp).map(([k, v]) => `<div class="topic"><span>${esc(k)}</span><span class="dim" style="text-align:end">${v.ok}/${v.n}</span><div class="meter"><i style="width:${100 * v.ok / v.n}%"></i></div></div>`).join('');
}
// "Questions this round" on the Ground school side panel
function qRound() {
  const el = $('qRound'); if (!el) return;
  if (!paced() || G.allClear) { el.hidden = true; return; }
  el.hidden = false; const left = qLeft(), all = Math.max(1, Math.min(qAllow(), left + 12));
  el.innerHTML = `<h3>This round</h3><div class="meter"><i style="width:${100 * left / all}%"></i></div><p class="dim">${left ? `<b style="color:var(--ink)">${left}</b> question${left === 1 ? '' : 's'} left. ` : 'No questions left. '}Finish a new flight for ${Q_PER_FLIGHT} more.</p>`;
}
const mult = () => G.streak >= 5 ? 1.5 : G.streak >= 3 ? 1.25 : 1;
// Which wind tunnel part shows a question's idea: keywords in the question, its explanation and its answer first,
// then the topic. Topics about energy, electricity and navigation only link when a keyword clearly matches.
const TUNNEL_RULES = [
  [/variable pitch|propeller pitch|pitch of (the|a) prop/, 'thrust'], [/centre of gravity|center of gravity|\bcg\b/, 'tail'],
  [/aileron|\broll(s|ing)?\b|\bbank/, 'ail'], [/elevator|\bpitch(es|ing)?\b(?! of)/, 'elev'], [/rudder|\byaw/, 'rud'],
  [/stall|angle of attack|critical angle/, 'aoa'], [/incidence|wing angle/, 'inc'],
  [/wingtip|vortex|vortices|aspect ratio|induced drag|wingspan|\bspan\b|glider/, 'span'], [/swept|sweep/, 'sweep'], [/\bchord|wing area/, 'chord'],
  [/bernoulli|low pressure|high pressure|lower pressure|higher pressure|camber|curved (top|upper)|newton'?s third|downwash|deflect/, 'pressure'],
  [/streamlin|form drag|parasite|\bblunt|\bnose cone|pointed nose|teardrop/, 'nose'], [/landing gear|retract|\bwheels?\b/, 'gear'],
  [/\btail(plane)?\b|stabili[sz]er|\bstable|stability/, 'tail'],
  [/density|thin(ner)? air|altitude|\bhigh up|air pressure/, 'air'],
  [/propeller|\bprop\b|thrust|jet engine|turbofan|exhaust/, 'thrust'],
  [/\bweight|heavier|heavy|\bload|gravity/, 'weight'], [/speed.*(squared|twice|double)|(double|twice).*speed|airspeed/, 'speed'],
];
const TUNNEL_TOPIC = { 'Four forces': 'forces', 'Wings and lift': 'pressure', 'Drag': 'nose', 'Propulsion': 'thrust', 'Atmosphere': 'air' };
const STRONG = new Set(['ail', 'elev', 'rud', 'aoa', 'span', 'sweep', 'pressure', 'nose', 'air']);
// Hand-picked where keywords would pick the wrong part (null: no tunnel link for that question)
const TUNNEL_PICK = {"a14":null,"n11":null,"c12":null,"w_p18":null,"a4":null,"f11":"thrust","f9":"forces","d3":"speed","e8":"weight","f15":"weight","w24":"inc","w21":"speed","w5":"speed","w11":"weight","d16":"span","d15":"span","d12":"speed","d10":"sweep","d9":"gear","w_p17":"speed","p11":"thrust","p1":"thrust","a12":null,"f12":"forces","w12":"chord","w22":"sweep","e14":null,"e2":null,"f1":"forces","f5":"weight","d7":"forces","c16":"tail","c13":"ail"};
function tunnelPart(q) {
  if (q.id in TUNNEL_PICK) return TUNNEL_PICK[q.id];
  const txt = (q.q + ' ' + q.why + ' ' + q.a[0]).toLowerCase(), aero = q.topic in TUNNEL_TOPIC;
  for (const [re, id] of TUNNEL_RULES) if (re.test(txt) && (aero || STRONG.has(id))) return id;
  return TUNNEL_TOPIC[q.topic] || null;
}
// someone else is playing now (sign-in, demo, reset): start with a fresh question
function resetSchool() { curQ = qOrder = lastQ = null; answered = false; $('qbox').innerHTML = ''; }
function openTunnelFor(q) {
  const id = tunnelPart(q); if (!id) return;
  show('tunnel'); TN.select(id);
  const f = $('tnFrom'); f.hidden = false; f.querySelector('span').textContent = q.q;
}
$('tnFrom').addEventListener('click', e => { if (e.target.closest('button')) { $('tnFrom').hidden = true; show('school'); } });
$('qbox').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !curQ) return;
  if (b.id === 'nextQ') { lastQ = curQ && curQ.id; curQ = null; answered = false; renderSchool(); return; }
  if (b.id === 'seeTunnel') return openTunnelFor(curQ);
  if (b.id === 'demoSign') return showSignIn();
  if (b.dataset.goto) return show(b.dataset.goto);
  if (answered || b.dataset.i === undefined) return;
  answered = true; if (DEMO) demoQs++;
  const i = qOrder[+b.dataset.i], right = i === 0, // (data-i is the place on screen, so the page itself doesn't give the answer away)
     ms = qShownAt ? Math.min(600000, Date.now() - qShownAt) : 0;
  const rec = G.qs[curQ.id] || { n: 0, ok: false, first: false };
  const firstTime = rec.n === 0, review = rec.ok;
  rec.n++; rec.seq = ++G.seq; rec.at = Date.now();
  let gain = 0;
  if (right) { G.streak = Math.min(G.streak + 1, 99); gain = Math.round(PAY[curQ.tier] * (firstTime ? 1 : review ? REVIEW_PAY : 0.5) * mult()); rec.ok = true; if (firstTime) rec.first = true; G.earned += gain; }
  else { G.streak = 0; rec.wrong = (rec.wrong || 0) + 1; rec.ok = false; }
  G.qs[curQ.id] = rec; if (!G.allClear && right && allRight()) G.allClear = true; save(); qRound(); if (guideOn) setTimeout(updateGuide, 1500);
  NET.logAnswer({ id: curQ.id, topic: curQ.topic, tier: curQ.tier, correct: right, attempt: rec.n, earned: gain, chosen: curQ.a[i], ms });
  document.querySelectorAll('.opts button').forEach(x => { x.disabled = true; if (qOrder[+x.dataset.i] === 0) x.classList.add('right'); });
  if (!right) b.classList.add('wrong');
  $('why').innerHTML = `<div class="why"><strong>${right ? 'Correct! +' + money(gain) : 'Not quite.'}</strong> ${esc(curQ.why)}${right ? '' : ' <em>This one will come back later.</em>'}</div><div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap"><button class="go" id="nextQ">Next question</button>${tunnelPart(curQ) ? `<button id="seeTunnel">🌀 See it in the wind tunnel: ${esc(TN.partName(tunnelPart(curQ)))}</button>` : ''}</div>`;
  $('nextQ').focus();
  // a short pause after a wrong answer, longer after a quick guess, so clicking through for money doesn't pay
  if (!right) {
    const nq = $('nextQ'), wait = ms < 2500 ? 6 : 3; let t = wait;
    nq.disabled = true; nq.textContent = `Read why (${t})`;
    const h = setInterval(() => { t--; if (!nq.isConnected) return clearInterval(h); if (t <= 0) { clearInterval(h); nq.disabled = false; nq.textContent = 'Next question'; nq.focus(); } else nq.textContent = `Read why (${t})`; }, 1000);
  }
  if (right) { const bo = $('bonus'); bo.textContent = '+' + money(gain); bo.classList.remove('pop'); void bo.offsetWidth; bo.classList.add('pop'); }
  renderTop();
  $('streak').innerHTML = Array.from({ length: 5 }, (_, k) => `<i class="${k < G.streak ? 'on' : ''}"></i>`).join('');
});

// ---------- Chart (2D map): used for the missions screen, the radar and the 3D ground texture ----------
const BB = { w: -83, e: -57.5, s: 40.5, n: 50.5 };
function drawGeo(ctx, proj, o) {
  ctx.fillStyle = o.water; ctx.fillRect(0, 0, o.W, o.H);
  const path = ring => { ring.forEach(([lo, la], i) => { const [x, y] = proj(lo, la); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); };
  ctx.beginPath(); GEO.land.forEach(path); ctx.fillStyle = o.land; ctx.fill('evenodd');
  ctx.beginPath(); GEO.lakes.forEach(path); ctx.fillStyle = o.water; ctx.fill();
  ctx.lineJoin = 'round';
  if (o.rivers) { ctx.beginPath(); GEO.rivers.forEach(path); ctx.strokeStyle = o.water; ctx.lineWidth = o.rivers; ctx.stroke(); }
  if (o.border) { ctx.beginPath(); GEO.borders.forEach(path); ctx.strokeStyle = o.border; ctx.lineWidth = o.borderW || 1.5; ctx.setLineDash(o.dash || [6, 5]); ctx.stroke(); ctx.setLineDash([]); }
  if (o.coast) { ctx.beginPath(); GEO.land.forEach(path); ctx.strokeStyle = o.coast; ctx.lineWidth = o.coastW || 1; ctx.stroke(); }
}
let mTab = (() => { try { return localStorage.getItem('bf-mtab') || 'hops'; } catch (e) { return 'hops'; } })();
function mapRowHtml() {
  if (!TER.available) return '';
  const pref = mapPref(), mapState = TER.ready ? 'ready' : TER.failed ? 'could not load, so flights use the chart. <button data-retry-map>Try again</button><br><span class="maperr">Reason: ' + esc(TER.failed) + '</span>' : 'loading…';
  return `<div class="maprow"><span>Map</span><button data-map="sat" aria-pressed="${pref !== 'chart'}">Satellite</button><button data-map="chart" aria-pressed="${pref === 'chart'}">Chart (faster)</button><small>${pref === 'chart' ? 'Simple chart map: best for slow computers or weak Wi-Fi.' : 'Satellite photos and real hills: ' + mapState}</small></div>`;
}
// ---------- Pre-flight briefing: route, weather, whether the plane can make it, take-off time ----------
let briefId = null, briefR = null;
function openBrief(id) {
  const m = missionOf(id); if (!m) return;
  if (DEMO && !DEMO_MISSIONS.has(m.id)) return toast('The demo has two short hops. Sign in to fly them all.');
  if (!DEMO && !flightOpen(m)) return toast(lockReason(m) + '.');
  briefId = id; selMission = id; renderBrief(); $('brief').classList.add('on'); $('brGo').focus();
}
function closeBrief() { $('brief').classList.remove('on'); briefId = null; }
function renderBrief() {
  const m = missionOf(briefId); if (!m) return;
  const wx = missionWx(m), dp = missionDepart(m), a = AIR[m.legs[0]], b = AIR[m.legs[1]], brg = Math.atan2(b.x - a.x, b.y - a.y);
  setWind(wx); const along = P.windOn(1500, brg).along * 3.6; setWind(todayWeather());
  const windTxt = Math.abs(along) < 5 ? 'mostly a crosswind' : along < 0 ? `a <b style="color:var(--bad)">headwind</b> of about ${Math.round(-along)} km/h at 1,500 m` : `a <b style="color:var(--ok)">tailwind</b> of about ${Math.round(along)} km/h at 1,500 m`;
  const r = est && estKey === keyOf(G.build) ? reachOf(m) : null; briefR = r;
  const sky = wx.sky === 'storm' ? '⛈ Thunderstorms along the route: watch the radar and fly around the red cells.' : wx.sky === 'rain' ? '🌧 Rain and low cloud up to 4,000 m: you will not see far.' : '';
  const done = G.done.includes(m.id), pay = done ? 'Done before: no first-finish bonus, but you can beat your time.' : 'First finish pays <b style="color:var(--sun)">' + money(m.hop ? HOP_BONUS : MISSION_BONUS) + '</b>. Fuel and any repairs are billed.';
  $('brBox').innerHTML = `<div class="fevTop">Pre-flight briefing</div><h2>${esc(m.name)}</h2>
    <p class="brRoute">${m.legs.map(x => esc(AIR[x].name)).join(' → ')} · ${Math.round(m.km).toLocaleString()} km</p>
    <div class="brRows">
      <div><b>Take off</b><span>${dp.icon} <b>${hhmm(dp.h)}</b>, ${esc(dp.name.toLowerCase())}. ${esc(dp.note)}</span></div>
      <div><b>Weather</b><span>${esc(wxText(wx))}. ${m.legs.length > 2 ? 'On the first leg' : 'On this route'} it's ${windTxt}.${sky ? '<br>' + sky : ''}${wx.note ? '<br>' + esc(wx.note) : ''}</span></div>
      <div><b>Your plane</b><span>${r ? (r.ok ? '<b style="color:var(--ok)">Should make it</b> (' + esc(r.text) + ')' : '<b style="color:var(--bad)">Probably can\'t make it</b>: ' + esc(r.text) + '. Change it in the Hangar, or try anyway.') : 'Checking…'}</span></div>
      <div><b>Pay</b><span>${pay}</span></div>
    </div>
    ${flyModeRow()}${mapRowHtml()}
    <div class="row2"><button class="go" id="brGo">Take off</button><button id="brNo">Back</button></div>`;
}
$('brief').addEventListener('click', e => {
  if (e.target.id === 'brief' || e.target.id === 'brNo') return closeBrief();
  if (e.target.id === 'brGo') { const id = briefId; closeBrief(); return startFlight(id); }
  const dp = e.target.closest('[data-dep]'); if (dp) { departId = dp.dataset.dep; lsSet('bf-depart', departId); renderBrief(); return; }
  if (e.target.closest('[data-retry-map]')) { TER.failed = ''; loadTerrain(); renderBrief(); return; }
  const mp = e.target.closest('[data-map]'); if (mp) { setMapPref(mp.dataset.map); renderBrief(); }
});
addEventListener('keydown', e => { if (e.key === 'Escape' && $('brief').classList.contains('on')) { e.preventDefault(); e.stopImmediatePropagation(); closeBrief(); } }, true);
// Split-flap animation: each changed letter flips through the alphabet before it settles
let boardSeen = {}, flapRaf = 0;
const FLAP_ABC = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
function flapBoard() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, cells = [];
  document.querySelectorAll('#mlist .fl').forEach((el, row) => {
    const k = el.dataset.k, t = el.dataset.t, was = boardSeen[k];
    boardSeen[k] = t;
    if (was === t || reduce) return;
    [...el.children].forEach((c, i) => { const ch = t[i]; if (was && was[i] === ch) return; cells.push({ c, ch, n: 3 + ((i * 7 + row * 3) % 6), at: performance.now() + row * 22 + i * 14 }); });
  });
  if (!cells.length) return;
  cancelAnimationFrame(flapRaf);
  const step = now => {
    let busy = false;
    for (const x of cells) {
      if (x.n < 0 || now < x.at) { busy = busy || x.n >= 0; continue; }
      busy = true; x.at = now + 55;
      x.c.textContent = x.n ? FLAP_ABC[1 + Math.floor(Math.random() * (FLAP_ABC.length - 1))] : (x.ch === ' ' ? '\u00a0' : x.ch);
      x.c.classList.remove('f'); void x.c.offsetWidth; x.c.classList.add('f');
      x.n--;
    }
    if (busy) flapRaf = requestAnimationFrame(step);
  };
  flapRaf = requestAnimationFrame(step);
}
function renderMissions() {
  renderTop();
  const cv = $('chart'), ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
  // fit the region from Toronto to Cape Breton, or just the Maritimes for a short hop
  const hopSel = !!(missionOf(selMission) || {}).hop;
  const [lw, le, ls, ln] = hopSel ? [-67.6, -59.4, 43.2, 47.6] : [-81.5, -59, 42.3, 49.5];
  const sx = W / ((le - lw) * KX), sy = H / ((ln - ls) * KY), k = Math.min(sx, sy);
  const ox = (W - (le - lw) * KX * k) / 2, oy = (H - (ln - ls) * KY * k) / 2;
  const proj = (lo, la) => [ox + (lo - lw) * KX * k, H - oy - (la - ls) * KY * k];
  drawGeo(ctx, proj, { W, H, water: '#7fb8d8', land: '#efe6cc', border: '#8a7f6a', coast: '#5f8fa8', rivers: 3 });
  const pxm = KX * k / KX; // px per metre (x)
  const m = missionOf(selMission);
  // range ring from Halifax (for a one-way trip)
  const h = AIR.HFX, [hx, hy] = proj(h.lon, h.lat);
  if (est && estKey === keyOf(G.build)) {
    ctx.beginPath(); ctx.arc(hx, hy, est.km * 1000 * k, 0, 7); ctx.fillStyle = '#ffd23f22'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#e0a800'; ctx.setLineDash([14, 8]); ctx.stroke(); ctx.setLineDash([]);
  }
  // routes
  ALLM.forEach(mm => {
    ctx.beginPath(); mm.legs.forEach((a, i) => { const [x, y] = proj(AIR[a].lon, AIR[a].lat); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    const sel = mm.id === selMission, col = mm.hop ? '#0f7f8f' : '#c2187f';
    ctx.strokeStyle = sel ? col : col + (mm.hop ? '66' : '55'); ctx.lineWidth = sel ? 6 : mm.hop ? 2.5 : 3; ctx.stroke();
  });
  ctx.font = '700 26px B612, sans-serif'; ctx.textBaseline = 'middle';
  Object.values(AIR).forEach(a => { const [x, y] = proj(a.lon, a.lat); ctx.fillStyle = '#0b3d57'; ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill(); ctx.fillStyle = '#0b2533'; ctx.textAlign = a.la || 'left'; ctx.fillText(a.name, x + (a.lx || 12), y + (a.ly || -14)); ctx.textAlign = 'left'; });
  loadHopBest(missionOf(selMission) || HOPS[0]);
  const s = P.stats(G.build), rOf = mm => est && estKey === keyOf(G.build) ? reachOf(mm) : null;
  // The departures board: every hop and mission on one split-flap board, like an old airport
  const rows = [], codes = {};
  HOPS.forEach((mm, i) => codes[mm.id] = 'BF' + (101 + i)); MISSIONS.forEach((mm, i) => codes[mm.id] = 'BF' + (201 + i));
  const isOpen = mm => DEMO ? (mm.hop && DEMO_MISSIONS.has(mm.id)) : flightOpen(mm);
  let boarding = null;
  for (const mm of HOPS.concat(MISSIONS)) if (!boarding && isOpen(mm) && !G.done.includes(mm.id)) boarding = mm.id;
  const stat = mm => G.done.includes(mm.id) ? ['ARRIVED', 'arr'] : !isOpen(mm) ? ['CLOSED', 'cl'] : mm.id === boarding ? ['BOARDING', 'brd'] : ['OPEN', 'op'];
  const flaps = (key, txt, n) => { txt = String(txt).toUpperCase().padEnd(n).slice(0, n); return `<span class="fl" data-k="${key}" data-t="${esc(txt)}">${[...txt].map(ch => `<i>${ch === ' ' ? '&nbsp;' : esc(ch)}</i>`).join('')}</span>`; };
  const shortTo = a => ({ 'Charlottetown': 'CHARLOTTETWN', 'Québec City': 'QUEBEC CITY' })[a.name] || a.name.replace('é', 'E');
  const line = mm => { const [st, sc] = stat(mm), to = AIR[mm.legs[mm.legs.length - 1]];
    return `<button class="drow ${sc}${mm.id === selMission ? ' sel' : ''}" data-m="${mm.id}" aria-label="${esc(codes[mm.id] + ', ' + mm.name + ', ' + AIR[mm.legs[0]].name + ' to ' + to.name + ', ' + Math.round(mm.km) + ' km, departs ' + hhmm(missionDepart(mm).h) + ', ' + missionWx(mm).name + ', ' + st.toLowerCase())}">${flaps(mm.id + 'c', codes[mm.id], 5)}${flaps(mm.id + 'f', mm.legs[0], 3)}${flaps(mm.id + 't', shortTo(to), 12)}${flaps(mm.id + 'd', hhmm(missionDepart(mm).h), 5)}<span class="dwx" title="${esc(missionWx(mm).name)}">${ico(wxIco(mm))}</span>${flaps(mm.id + 's', st, 8)}</button>`; };
  const setTxt = x => { const n = x.list.filter(m => G.done.includes(m.id)).length; return n === x.list.length ? 'all done ✓' : `finish all ${x.list.length} for ${money(SET_BONUS)} (${n} so far)`; };
  const board = `<div class="dep" role="group" aria-label="Departures board"><div class="depHead"><span class="depT">${ico('plane')} Departures</span><span class="depClock">${hhmm(new Date().getHours() + new Date().getMinutes() / 60)}</span></div>
    <div class="dcols" aria-hidden="true"><span>Flight</span><span>From</span><span>To</span><span>Time</span><span>Wx</span><span>Status</span></div>
    <div class="dsec">Short hops · ${setTxt(SETS[0])}</div>${HOPS.map(line).join('')}
    <div class="dsec">Road to Toronto · ${setTxt(SETS[1])}</div>${MISSIONS.map(line).join('')}</div>`;
  // the selected flight, in plain words
  const sm = missionOf(selMission) || HOPS[0], [sst] = stat(sm), done = G.done.includes(sm.id), open = isOpen(sm), r = rOf(sm);
  const canFly = s.cost <= budget(), warnFly = s.problems.concat(s.notes)[0];
  const mine = (G.hopBest || {})[sm.id], cb = hopBests[sm.id];
  const times = sm.hop ? [mine ? 'Your best ' + fmtT(mine) : '', cb && cb.name ? 'Class best ' + fmtT(cb.secs) + ' (' + esc(cb.name) + ')' : ''].filter(Boolean).join(' · ') : '';
  const lockWhy = DEMO ? (sm.hop ? 'Sign in to fly this hop.' : 'Sign in for the long missions.') : lockReason(sm);
  const detail = `<div class="dsel"><div class="dselH"><span class="dcode">${codes[sm.id]}</span><h3>${esc(sm.name)}</h3><span class="dst ${stat(sm)[1]}">${sst}</span></div>
    <p class="droute">${sm.legs.map(a => esc(AIR[a].name)).join(' → ')} · ${Math.round(sm.km).toLocaleString()} km</p><p>${esc(sm.blurb)}</p>
    ${open ? `<p class="st ${done ? 'ok' : ''}">${done ? (sm.hop ? 'Done' : 'Completed') : 'First finish pays ' + money(sm.hop ? HOP_BONUS : MISSION_BONUS)}${r ? ' · ' + (r.ok ? (sm.hop ? '' : 'Your plane should make it: ') + esc(r.text) : 'Your plane: ' + esc(r.text)) : ''}${times ? ' · ' + times : ''}</p>
    <button class="go" data-fly="${sm.id}" ${canFly ? '' : 'disabled'}>Fly ${codes[sm.id]}</button>${!canFly ? `<p class="dim" style="margin:6px 0 0">This plane costs ${money(s.cost)} and your budget is ${money(budget())}. You can only fly a plane you can afford.</p>` : warnFly ? `<p class="dim" style="margin:6px 0 0">⚠ ${esc(warnFly)} You can still try.</p>` : ''}` : `<p class="st lock">${ico('lock')} ${esc(lockWhy)}</p>`}</div>`;
  const wx = missionWx(sm), dp = missionDepart(sm), wxRow = `<div class="maprow wxrow"><svg viewBox="-12 -12 24 24" width="34" height="34" aria-hidden="true"><circle r="11" fill="none" stroke="currentColor" opacity=".35"/><text y="-6" font-size="6" text-anchor="middle" fill="currentColor">N</text><path d="M0 -8 L3 3 L0 1 L-3 3Z" fill="var(--sun)" transform="rotate(${wx.from + 180})"/></svg><span><b>${codes[sm.id]} today: take off ${hhmm(dp.h)} (${esc(dp.name.toLowerCase())}).</b> ${esc(wxText(wx))}.${wx.note ? ' ' + esc(wx.note) : ''} <small class="dim">Every flight has its own weather and time, and they change each day. The arrow shows where the wind blows to.</small></span></div>`;
  $('msel').innerHTML = detail + wxRow;
  $('mlist').innerHTML = board + (s.cost > budget() ? '<p class="tip">Your plane costs more than your budget. Answer questions in Ground school or choose cheaper parts in the Hangar.</p>' : '');
  flapBoard();
  if (briefId && $('brief').classList.contains('on') && !briefR) renderBrief();
  scheduleEstimate();
}
// ---------- Free fly: its own tab ----------
function renderFree() {
  renderTop();
  const sF = P.stats(G.build), canFree = sF.cost <= budget(), warnF = sF.problems.concat(sF.notes)[0]; // any design flies, as long as it is paid for
  const here = id => peers.filter(pr => pr.presence && pr.presence.f && pr.presence.f.m === 'free' && !(pr.isMe && pr.sameTab) && nearestAir(pr.presence.f.x, pr.presence.f.y).id === id).length;
  const freeCard = `<div class="mission free"><div><h3>Pick an airport</h3><p>Take off from any airport. Fly the 12-ring course for a class record and ${money(RING_PAY)} every time you finish it, or pick the same airport as your friends to fly together.</p>${canFree ? '' : `<p class="testNote"><b>You can't afford this plane yet.</b> It costs ${money(sF.cost)} and your budget is ${money(budget())}. Pick cheaper parts in the Hangar, or earn more in Ground school. <button data-goto="hangar">Go to the Hangar</button></p>`}
    <div class="chips freeAirs">${Object.values(AIR).map(a => { const n = here(a.id); return `<button class="go" data-free="${a.id}" ${canFree ? '' : 'disabled'}>${esc(a.name)}${n ? ` <small>· ${n} flying</small>` : ''}</button>`; }).join('')}</div>
    <span class="st">${G.course ? 'Your best ring course: ' + fmtT(G.course.t) : 'No ring course time yet'}</span>${canFree && warnF ? `<p class="testNote"><b>The Hangar warns:</b> ${esc(warnF)} Try it and see what happens.</p>` : ''}</div></div>`;
  const sp = getSpot(), spA = sp ? nearestAir(spotXY(sp).x, spotXY(sp).y) : null;
  const spotCard = `<div class="mission free spotcard"><div><h3>My spot</h3><p>Mark your house, your school or a favourite place on the map, then fly over it.${sp ? ` Nearest airport: <b>${esc(spA.name)}</b>, ${Math.round(dist(spotXY(sp), spA) / 1000)} km away.` : ''}</p>
    <div class="chips"><button class="go" data-spot>${sp ? 'Change my spot' : 'Pick my spot on the map'}</button>${sp ? `<button data-free="${spA.id}" ${canFree ? '' : 'disabled'}>Free fly from ${esc(spA.name)}</button>` : ''}</div>
    <span class="st">${sp ? 'My spot: <b>' + esc(sp.name || 'Home') + '</b> · saved on this computer only' : 'Saved on this computer only, never shared'}</span></div></div>`;
  $('flist').innerHTML = `<h2 class="fhead">Free fly <small>no fuel or repair bills, no time limit</small></h2>` + freeCard + `<div class="fset"><h3>Flight settings</h3>${skyRow()}${todRow(true)}${flyModeRow()}${mapRowHtml()}</div>` + spotCard;
}
function listClick(e) {
  const again = () => screen === 'free' ? renderFree() : renderMissions();
  if (e.target.closest('[data-retry-map]')) { TER.failed = ''; loadTerrain(); return again(); }
  const mp = e.target.closest('[data-map]'); if (mp) { setMapPref(mp.dataset.map); return again(); }
  const dp = e.target.closest('[data-dep]'); if (dp) { departId = dp.dataset.dep; lsSet('bf-depart', departId); return again(); }
  const fs = e.target.closest('[data-fsky]'); if (fs) { freeSky = fs.dataset.fsky; lsSet('bf-freesky', freeSky); return again(); }
  const mt = e.target.closest('[data-mt]'); if (mt) { mTab = mt.dataset.mt; try { localStorage.setItem('bf-mtab', mTab); } catch (er) { } return renderMissions(); }
  const f = e.target.closest('[data-fly]'); if (f && !f.disabled) return openBrief(f.dataset.fly);
  const fr = e.target.closest('[data-free]'); if (fr && !fr.disabled) return startFree(fr.dataset.free);
  if (e.target.closest('[data-spot]')) return openSpotMap();
  const g = e.target.closest('[data-goto]'); if (g) return show(g.dataset.goto);
  const c = e.target.closest('.mission[data-m],.drow[data-m]'); if (c) { selMission = c.dataset.m; renderMissions(); }
}
$('mlist').addEventListener('click', listClick);
$('msel').addEventListener('click', listClick);
$('flist').addEventListener('click', listClick);

// ---------- Class: leaderboard for everyone, results table for the teacher ----------
// ---------- Planes enter the leaderboards by flying: no saving needed ----------
// Every plane that lifts off is kept (G.flownB, the best ones survive the cap), so it counts on every design board.
// The flown boards (FLY_CATS) update live in the air. Moving up any board pops a small note in the corner.
const FLOWN_MAX = 30;
function addFlown(b, where) {
  if (DEMO) return;
  const k = keyOf(sanitizeBuild(b)); G.flownB = G.flownB || [];
  const sv = (G.saved || []).find(x => keyOf(sanitizeBuild(x.build)) === k);
  const n = (sv ? sv.name : 'Flown: ' + where).slice(0, 24);
  const i = G.flownB.findIndex(x => keyOf(sanitizeBuild(x.b)) === k);
  if (i >= 0) G.flownB.splice(i, 1);
  G.flownB.push({ n, b: shortBuild(sanitizeBuild(b)), at: Date.now() });
  if (G.flownB.length > FLOWN_MAX) { // drop the oldest plane that isn't my best in any design record
    const keep = new Set();
    for (const c of CATS) { if (c.flown) continue; let best = null, bv = 0; for (const x of G.flownB) { const r = recOf(x.b); if (!r) continue; const v = r[c.id]; if (best === null || (c.low ? v < bv : v > bv)) { best = x; bv = v; } } if (best) keep.add(best); }
    const j = G.flownB.findIndex(x => !keep.has(x)); G.flownB.splice(j >= 0 ? j : 0, 1);
  }
}
// in-flight records: speed must be held for 5 s without diving; distance only counts when you pay for fuel (not free fly)
const FLY_MARGIN = { fspeed: 1, falt: 10, fdist: 1 };
function flyRec(id, v) {
  G.fly = G.fly || {}; const cur = G.fly[id], cat = CATS.find(c => c.id === id);
  if (v <= cat.min || (cur && v < cur.v + FLY_MARGIN[id])) return;
  G.fly[id] = { v: Math.round(v), b: shortBuild(sanitizeBuild(G.build)), w: F.free ? 'Free fly' : F.m.name, at: Date.now() };
  F.recDirty = true;
}
function flyTrack(st, dt) {
  if (DEMO || !F.sp) return;
  if (st.gam > -0.035) { F.sp.t += dt; F.sp.min = Math.min(F.sp.min, st.v); if (F.sp.t >= 5) { flyRec('fspeed', F.sp.min * 3.6); F.sp.t = 0; F.sp.min = Infinity; } }
  else { F.sp.t = 0; F.sp.min = Infinity; }
  flyRec('falt', st.h);
  if (!F.free) flyRec('fdist', st.dist / 1000);
}
function flyTick() { // about once a second, outside the physics steps
  if (!F || !F.recDirty || DEMO) return;
  const now = performance.now(); if (now - (F.recCheck || 0) < 1000) return;
  F.recCheck = now; F.recDirty = false; checkRanks();
  if (now - (F.recSave || 0) > 30000) { F.recSave = now; save(); } // so classmates see it within a minute
}
function recStart() { if (DEMO) return; watchClassBoard(); F.sp = { t: 0, min: Infinity }; F.recSave = performance.now(); checkRanks(true); }
function onTakeoff() { if (DEMO) return; addFlown(G.build, F.free ? 'Free fly' : F.m.name); checkRanks(); F.recSave = performance.now(); save(); }
// my place on every board; a note when I move up (only when my own entry changed, so a classmate leaving doesn't count)
let rankSeen = null;
const tieRank = (c, list, v) => 1 + list.filter(x => c.fmt(x.v) !== c.fmt(v) && (c.low ? x.v < v : x.v > v)).length; // equal shown values share a place
function checkRanks(quiet) {
  if (DEMO || !G.name) return;
  const mine = myRecords(), now = {}, notes = [];
  for (const c of allCats()) {
    const list = lbList(c, mine), i = list.findIndex(x => x.me); if (i < 0) continue;
    const me = list[i], before = rankSeen && rankSeen[c.id], rank = tieRank(c, list, me.v);
    now[c.id] = { r: rank, v: me.v };
    if (quiet || !rankSeen || (before && me.v === before.v)) continue;
    const better = before ? (c.low ? me.v < before.v : me.v > before.v) : true;
    if (!better) continue;
    const solo = list.length === 1, below = list[i + 1];
    if (!before) notes.push({ c, t: solo ? `New record: ${c.fmt(me.v)}` : `You're on the board at <b>#${rank}</b> of ${list.length}` });
    else if (rank < before.r) notes.push({ c, t: `Up to <b>#${rank}</b> of ${list.length}${below && !below.me && tieRank(c, list, below.v) > rank ? ' · passed ' + esc(below.n) : ''}` });
    else if (solo) notes.push({ c, t: `New best: ${c.fmt(me.v)}`, quiet: true });
  }
  rankSeen = now;
  // the flown boards improve every few seconds while you're alone on them: only say so in a class, or now and then
  const show = notes.filter(n => !n.quiet || !rankNoteT[n.c.id] || performance.now() - rankNoteT[n.c.id] > 60000);
  if (show.length > 2) { // a new plane lands on lots of boards at once: one note, not a stack
    const best = show.map(n => ({ n, r: now[n.c.id].r })).sort((a, b) => a.r - b.r);
    rankNote({ id: 'many', icon: ico('cup'), name: 'On ' + show.length + ' leaderboards' }, best.slice(0, 6).map(x => `<span class="rnI" title="${esc(x.n.c.name)}">${x.n.c.icon}<b>#${x.r}</b></span>`).join(' ') + (show.length > 6 ? ' …' : '') + '<br>See them in the Class tab.');
  } else show.forEach(n => rankNote(n.c, n.t));
}
const rankNoteT = {};
function rankNote(c, html) {
  let box = $('rankNotes');
  if (!box) { box = document.createElement('div'); box.id = 'rankNotes'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  box.classList.toggle('inflight', !!(F && F.live));
  rankNoteT[c.id] = performance.now();
  const d = document.createElement('div'); d.className = 'rn' + (c.ch ? ' ch' : '');
  d.innerHTML = `<span class="ic">${c.icon}</span><div><b>${esc(c.name)}</b><small>${html}</small></div>`;
  box.prepend(d); while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => d.classList.add('out'), 5500); setTimeout(() => d.remove(), 6200);
}
// ---------- Class leaderboards: one tab per record and challenge, each with the full ranked list ----------
let lbTab = (() => { try { return localStorage.getItem('bf-lbtab') || 'overall'; } catch (e) { return 'overall'; } })();
function lbList(c, mine) {
  // everyone in the class (the board) plus me, with every number recomputed from the saved build
  const entries = [];
  for (const r of boardRows) { if (G.cls && r.cls !== G.cls) continue; if (r.n === G.name && r.cls === G.cls) continue; if (r.rec) entries.push({ n: r.n, rec: r.rec }); }
  entries.push({ n: G.name || 'You', rec: mine || myRecords(), me: true });
  const list = [];
  for (const e of entries) { const x = e.rec && e.rec[c.id], n = e.rec && e.rec._test ? e.n + " 🧪" : e.n; if (!x || !x.b) continue; if (c.flown) { if (+x.v > (c.min || 0)) list.push({ n, me: e.me, v: +x.v, plane: x.n || '', b: x.b }); continue; } if (c.ok && !c.ok(x.b)) continue; const r = recOf(x.b); if (!r) continue; list.push({ n, me: e.me, v: r[c.key], plane: x.n, b: x.b }); }
  return list.sort((a, b) => c.low ? a.v - b.v : b.v - a.v);
}
let lbCur = null;
// A plane's spec card: everything about the build, so classmates can see what earned the spot
function planform(b, s) {
  // top view, 1 unit = 1 m, nose up
  const F = s.F, half = b.span / 2, sw = Math.tan((b.sweep || 0) * Math.PI / 180), len = F.len, wid = Math.max(0.6, F.wid), wy = len * 0.38, c = b.chord;
  const tS = Math.sqrt(s.St * 4.5), tc = s.St / tS, ty = len - tc - 0.05;
  const W = Math.max(b.span, len) * 1.15, H = Math.max(len, wy + half * sw + c) * 1.2;
  const nose = 0.12 + 0.3 * (b.nose === undefined ? 0.5 : b.nose);
  const pt = M.PAINTS.find(p => p.id === b.paint) || M.PAINTS[0], col = '#' + ('00000' + (+pt.main || 0xd9e7ef).toString(16)).slice(-6);
  return `<svg class="pf" viewBox="${-W / 2} ${-H * 0.12} ${W} ${H * 1.06}" role="img" aria-label="Top view of the plane">
    <path d="M${-half} ${wy + half * sw} L0 ${wy} L${half} ${wy + half * sw} L${half} ${wy + half * sw + c} L0 ${wy + c} L${-half} ${wy + half * sw + c} Z" fill="${col}" stroke="#0b2533" stroke-width="${W / 150}"/>
    <path d="M${-tS / 2} ${ty} L${tS / 2} ${ty} L${tS / 2} ${ty + tc} L${-tS / 2} ${ty + tc} Z" fill="${col}" stroke="#0b2533" stroke-width="${W / 150}"/>
    <path d="M0 0 Q${wid / 2} ${len * nose * 0.5} ${wid / 2} ${len * nose} L${wid / 3} ${len} L${-wid / 3} ${len} L${-wid / 2} ${len * nose} Q${-wid / 2} ${len * nose * 0.5} 0 0 Z" fill="#f4f7f9" stroke="#0b2533" stroke-width="${W / 150}"/>
    <line x1="${-half}" x2="${half}" y1="${-H * 0.04}" y2="${-H * 0.04}" stroke="#1d5d95" stroke-width="${W / 200}"/><text x="0" y="${-H * 0.06}" fill="#1d5d95" font-size="${W / 22}" text-anchor="middle">${b.span} m</text></svg>`;
}
function openSpec(c, x) {
  if (!x || !x.b) return;
  const b = sanitizeBuild(x.b), s = P.stats(b), r = recOf(b) || {};
  const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  const noseT = s.nose >= 0.7 ? 'long and pointed' : s.nose <= 0.3 ? 'short and blunt' : 'standard';
  const tailT = s.tailK >= 1.15 ? 'large (' + Math.round(s.tailK * 100) + ' %)' : s.tailK <= 0.85 ? 'small (' + Math.round(s.tailK * 100) + ' %)' : 'standard';
  $('specBox').innerHTML = `<div class="spHead"><div><h2 style="margin:0" class="icoH">${c.icon} ${esc(x.n)}${x.me ? ' (you)' : ''}</h2><p class="dim" style="margin:2px 0 0">${esc(c.name)}: <b style="color:var(--sun)">${esc(c.fmt(x.v))}</b>${x.plane ? ' · "' + esc(x.plane) + '"' : ''}</p></div><button id="specX" aria-label="Close">✕</button></div>
    <div class="spGrid">${planform(b, s)}
    <div><h4>The design</h4><div class="spRows">${row('Body', esc(s.F.name))}${row('Engine', esc(s.E.name))}${row('Wingspan', b.span + ' m')}${row('Wing chord', b.chord + ' m')}${row('Wing area', s.S.toFixed(1) + ' m²')}${row('Aspect ratio', s.AR.toFixed(1))}${row('Wing angle', fmtInc(s.inc))}${row('Sweep', Math.round(s.sweep) + '°')}${row('Nose', noseT)}${row('Tail', tailT)}${row('Fuel tank', s.T.L + ' L')}${row('Autopilot', b.ap ? 'yes' : 'no')}</div>
    <h4>What it can do</h4><div class="spRows">${row('Cost', money(s.cost))}${row('Take-off weight', Math.round(s.mtow).toLocaleString() + ' kg')}${row('Stall speed', Math.round(s.vStall * 3.6) + ' km/h')}${r.speed ? row('Top speed', r.speed.toLocaleString() + ' km/h') : ''}${r.range ? row('Range', r.range.toLocaleString() + ' km') : ''}${r.alt ? row('Ceiling', r.alt.toLocaleString() + ' m') : ''}${r.econ ? row('Fuel economy', r.econ + ' km/L') : ''}${r.roll ? row('Take-off run', r.roll + ' m') : ''}</div></div></div>
    <p class="dim" style="margin:10px 0 0;font-size:13.5px">${esc(c.how)}</p>`;
  $('spec').classList.add('on'); $('specX').focus();
}
const closeSpec = () => $('spec').classList.remove('on');
$('classBox').addEventListener('keydown', e => { const sp = e.target.closest && e.target.closest('[data-spec]'); if (sp && lbCur && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openSpec(lbCur.c, lbCur.list[+sp.dataset.spec]); } });
$('spec').addEventListener('click', e => { if (e.target.id === 'spec' || e.target.id === 'specX') closeSpec(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('spec').classList.contains('on')) { e.stopPropagation(); closeSpec(); } }, true);
function leaderboardsPanel(hasSave) {
  const cats = allCats(), chs = cats.filter(c => c.ch), recs = cats.filter(c => !c.ch && !c.flown), flown = cats.filter(c => c.flown);
  if (lbTab !== 'overall' && !cats.some(c => c.id === lbTab)) lbTab = 'overall';
  const ovRows = boardRows.filter(r => !G.cls || r.cls === G.cls).sort((a, b) => (b.top - a.top) || (b.earned - a.earned));
  const mine = myRecords(), lists = {};
  const myRank = c => { const l = lists[c.id] = lists[c.id] || lbList(c, mine), i = l.findIndex(x => x.me); return i < 0 ? null : tieRank(c, l, l[i].v); };
  const ovMe = ovRows.findIndex(r => r.n === G.name);
  const ix = (id, icon, name, r, title) => `<button class="ix" data-lb="${esc(id)}" role="tab" aria-selected="${lbTab === id}"${title ? ` title="${esc(title)}"` : ''}>${icon}<span class="ixn">${esc(name)}</span><span class="me">${r ? '#' + r : '–'}</span></button>`;
  const index = `<aside class="lbIdx" role="tablist" aria-label="Leaderboards">
    <h4>Class</h4>${ix('overall', ico('overall'), 'Overall', ovMe < 0 ? null : ovMe + 1)}
    ${chs.length ? `<h4>This week</h4>${chs.map(c => ix(c.id, c.icon, c.name, myRank(c), c.name)).join('')}` : ''}
    <h4>Design records</h4>${recs.map(c => ix(c.id, c.icon, c.name, myRank(c), c.why)).join('')}
    <h4>Flown records</h4>${flown.map(c => ix(c.id, c.icon, c.name, myRank(c), c.why)).join('')}</aside>`;
  let body;
  if (lbTab === 'overall') {
    lbCur = null;
    body = `<span class="kind">Class</span><h2 class="lbtitle">Overall</h2><p class="lbwhy">Who has flown the furthest. Ties go to whoever has earned the most from Ground school and flights.</p>` + (hasSave ? (ovRows.length ? `<div class="strips ov"><div class="head"><span>No.</span><span>Pilot</span><span>Furthest mission</span><span class="r">Earned</span><span class="r">Accuracy</span></div>${ovRows.map((r, i) => `<div class="strip${i === 0 ? ' p1' : ''}${r.n === G.name ? ' me' : ''}"><span class="rk">${i + 1}</span><span class="pl">${esc(r.n)}</span><span class="pn">${esc(r.top ? MISSIONS[r.top - 1].name : 'none yet')}</span><span class="v">${money(r.earned || 0)}</span><span class="v sm">${esc(r.acc || 0)} %</span></div>`).join('')}</div>` : '<p class="dim">Nobody on the board yet.</p>') : '<p class="dim">The class leaderboard needs the class link with saving turned on. The plane record boards still show your own best.</p>');
  } else {
    const c = cats.find(x => x.id === lbTab), list = lists[c.id] || lbList(c, mine), me = list.findIndex(x => x.me);
    lbCur = { c, list };
    const enter = c.id === 'course' ? 'Fly the 12 rings in Free fly to get on this board.' : c.id === 'fdist' ? 'Finish part of any mission or hop to get on this board.' : c.flown ? 'Take off in any flight to get on this board.' : c.ch ? 'Fly a plane that fits the rules (any flight counts) to get on this board.' : 'Fly any plane to get on this board: it counts as soon as it lifts off.';
    const kind = c.ch ? 'This week\'s challenge' : c.flown ? 'Flown record' : 'Design record';
    body = `<span class="kind">${kind}</span><h2 class="lbtitle">${esc(c.name)}</h2><p class="lbwhy">${esc(c.why)}${c.low ? ' Lower is better.' : ''}</p>
      <details class="lbhow"><summary>How to do well</summary><p>${esc(c.how)}</p></details>
      ${list.length ? `<div class="strips"><div class="head"><span>No.</span><span>Pilot</span><span class="r">${c.id === 'course' ? 'Time' : esc(c.fmt(0).replace(/^[\d.,:\s–-]+/, ''))}</span><span>Plane</span><span></span></div>${list.map((x, i) => { const rk = tieRank(c, list, x.v); return `<div class="strip spec${rk === 1 ? ' p1' : ''}${x.me ? ' me' : ''}" data-spec="${i}" tabindex="0" role="button" title="See this plane's specs"><span class="rk">${rk}</span><span class="pl">${esc(x.n)}</span><span class="v">${esc(c.fmt(x.v))}</span><span class="pn">${x.plane ? '“' + esc(x.plane) + '” · ' : ''}${esc(buildLabel(x.b))}</span><span class="specGo">SPECS</span></div>`; }).join('')}</div>` : '<p class="dim">Nobody on this board yet.</p>'}
      <p class="mine${me < 0 ? ' dim' : ''}">${me < 0 ? enter : `<b>You're #${tieRank(c, list, list[me].v)} of ${list.length}.</b> ${me > 0 ? (c.fmt(list[me - 1].v) === c.fmt(list[me].v) ? `Tied with ${esc(list[me - 1].n)}.` : `${esc(list[me - 1].n)} is ahead by ${esc(c.fmt(Math.abs(list[me - 1].v - list[me].v)))}.`) : 'Top of the class!'}`}</p>`;
  }
  return `<div class="panel lb"><div class="lbHead"><h2>Leaderboards</h2><p class="dim">Every plane you fly counts as soon as it lifts off, and so do saved planes. Design records are worked out from the design; flown records are what actually happened in the air. Click a plane for its specs.</p></div><div class="lbWrap">${index}<section class="lbBoard" role="tabpanel">${body}</section></div></div>`;
}
function accountPanel() {
  if (!NET.classLogin || !netReady) return '';
  return `<div class="panel acct"><div><b>${esc(G.name)}</b> · ${esc(NET.classTitle || 'Class')} · code <b class="code">${esc(G.cls)}</b></div><button id="signOutBtn">Sign out</button></div>`;
}
let rosterMsg = '';
function rosterPanel() {
  if (!unStud) unStud = NET.watchStudents(rows => { studRows = rows; if (screen === 'class') renderClass(); });
  const rows = studRows.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const ago = t => { if (!t) return 'never'; const m = (Date.now() - new Date(t).getTime()) / 60000; return m < 2 ? 'just now' : m < 90 ? Math.round(m) + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
  return `<div class="panel roster"><h3>Class list</h3>
    <p class="dim" style="margin:4px 0 10px">Students sign in with the code <b class="code">${esc(G.cls)}</b>, tap their name, and make up a 4-digit PIN the first time. Use first names or nicknames only; add an initial if two students share a name.</p>
    <div class="rosterAdd"><textarea id="rosterNames" rows="3" placeholder="One name per line, e.g.&#10;Ava&#10;Liam R"></textarea><button id="rosterAddBtn">Add names</button></div>
    <p id="rosterMsg" class="dim" role="status">${esc(rosterMsg)}</p>
    ${rows.length ? `<div class="scroll"><table><thead><tr><th>Name</th><th>PIN</th><th>Last played</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.name)}</td><td>${r.locked ? '<b style="color:var(--bad)">locked (too many tries)</b>' : r.hasPin ? 'set' : '<span class="dim">not yet</span>'}</td><td>${esc(ago(r.at))}</td>
        <td class="rosterBtns"><button data-ract="pin" data-id="${esc(r.id)}" data-nm="${esc(r.name)}"${r.hasPin || r.locked ? '' : ' disabled'}>Reset PIN</button><button data-ract="ren" data-id="${esc(r.id)}" data-nm="${esc(r.name)}">Rename</button><button data-ract="del" data-id="${esc(r.id)}" data-nm="${esc(r.name)}">Remove</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="dim">No students yet. Add their names above.</p>'}
    <details style="margin-top:10px"><summary>Change the teacher password</summary><div class="rosterAdd"><input type="password" id="newPw" placeholder="New password (6+ characters)" autocomplete="new-password"><button id="newPwBtn">Change</button></div></details>
  </div>`;
}
async function rosterAct(fn, okMsg, clear) { // clear: the box to empty once it worked
  try { await fn(); rosterMsg = okMsg; } catch (e) { rosterMsg = e.message; }
  if (rosterMsg === okMsg && clear && $(clear)) $(clear).value = '';
  if (unStud) { unStud(); unStud = null; } renderClass();
}
$('classBox').addEventListener('click', e => {
  const t = e.target;
  const sp = t.closest('[data-spec]'); if (sp && lbCur) return openSpec(lbCur.c, lbCur.list[+sp.dataset.spec]);
  const lb = t.closest('[data-lb]'); if (lb) { lbTab = lb.dataset.lb; try { localStorage.setItem('bf-lbtab', lbTab); } catch (er) { } return renderClass(); }
  if (t.id === 'signOutBtn') return signOut();
  const bk = t.closest('[data-book]'); if (bk) { if (bk.dataset.book) return openHistory(bk.dataset.book); bookOf = null; return renderClass(); }
  if (t.id === 'repRefresh') { loadClassReport(true); return renderClass(); }
  if (t.id === 'rosterAddBtn') { const names = $('rosterNames').value.split(/[\n,]+/).map(x => x.trim()).filter(Boolean); if (!names.length) return; return rosterAct(async () => { const n = await NET.addStudents(names); rosterMsg = ''; if (!n) throw new Error('Those names are already on the list.'); }, `Added ${names.length === 1 ? names[0] : names.length + ' names'}.`, 'rosterNames'); }
  if (t.id === 'newPwBtn') { const pw = $('newPw').value; return rosterAct(() => NET.changePassword(pw), 'Teacher password changed.', 'newPw'); }
  const b = t.closest('[data-ract]'); if (!b) return;
  const id = b.dataset.id, nm = b.dataset.nm;
  if (b.dataset.ract === 'pin' && confirm(`Reset ${nm}'s PIN? They'll make up a new one next time they sign in. Their progress is kept.`)) rosterAct(() => NET.resetPin(id), `${nm} can make up a new PIN now.`);
  if (b.dataset.ract === 'ren') { const v = prompt(`New name for ${nm} (first name or nickname):`, nm); if (v && v.trim() && v.trim() !== nm) rosterAct(() => NET.renameStudent(id, v.trim()), `Renamed ${nm} to ${v.trim()}.`); }
  if (b.dataset.ract === 'del' && confirm(`Remove ${nm} from the class? This deletes their progress, answers and flights for good.`)) rosterAct(() => NET.removeStudent(id), `Removed ${nm}.`);
});
// ---- Teacher: what the class understands, by concept (from the class server) ----
let classRep = null, classRepAt = 0, classRepBusy = false, classRepErr = '';
function loadClassReport(force) {
  if (classRepBusy || (!force && Date.now() - classRepAt < 60000)) return;
  classRepBusy = true;
  NET.report().then(r => { classRep = r || {}; classRepErr = ''; }).catch(e => { classRepErr = e.message; })
    .finally(() => { classRepBusy = false; classRepAt = Date.now(); if (screen === 'class') renderClass(); });
}
// ---- Teacher: does each student's money match the work the server saw? ----
// The saved game comes from the student's browser, so it can be edited there. Answers, flights, ring courses and tunnel
// challenges are also logged one by one. This adds up the most that work can have paid and flags anyone with clearly more.
let moneyRows = {}, moneyAt = 0, moneyErr = '';
function loadMoney() {
  if (!NET.money || Date.now() - moneyAt < 60000) return; moneyAt = Date.now();
  NET.money().then(r => { moneyRows = {}; for (const x of r || []) moneyRows[x.id] = moneyCheck(x); moneyErr = ''; })
    .catch(e => { moneyErr = e.status === 404 ? 'setup' : e.message; }).finally(() => { if (screen === 'class') renderClass(); });
}
// one student's money history, newest first (click the Earned amount in the teacher view)
let bookOf = null;
function openHistory(id) {
  const r = studRows.find(q => q.id === id); if (!r) return;
  bookOf = { id, name: r.name, rows: null, err: '' }; renderClass();
  const me = bookOf; NET.moneyBook(id).then(l => { me.rows = l || []; }).catch(e => { me.err = e.status === 404 ? 'Run supabase/money-flag.sql in Supabase → SQL Editor first.' : e.message; }).finally(() => { if (bookOf === me && screen === 'class') renderClass(); });
}
function bookPanel() {
  const b = bookOf; if (!b) return '';
  const line = l => { const q = l.w === 'q' && QS.find(x => x.id === l.q); return l.w === 'start' ? 'Had this when the history began' : l.w === 'q' ? 'Question: ' + (q ? q.q : l.q || '') : l.w; };
  return `<div class="bookBox"><div class="insHead"><h4>${esc(b.name)}'s money history</h4><button data-book="">Close</button></div>${b.err ? `<p class="bad">${esc(b.err)}</p>` : !b.rows ? '<p class="dim">Loading…</p>' : !b.rows.length ? '<p class="dim">Nothing yet. It starts the next time they sign in.</p>' : `<p class="dim">The balance leaves out the $${START} everyone starts with.${b.rows.length >= 300 ? ' Newest 300 lines.' : ''}</p><div class="scroll"><table><thead><tr><th>When</th><th>What</th><th class="num">Money</th><th class="num">Balance</th></tr></thead><tbody>${b.rows.map(l => `<tr><td>${esc(new Date(l.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td>${esc(line(l))}</td><td class="num ${l.a < 0 ? 'bad' : ''}">${l.a < 0 ? '−' : '+'}${money(Math.abs(l.a))}</td><td class="num">${money(l.b)}</td></tr>`).join('')}</tbody></table></div>`}</div>`;
}
function moneyCheck(x) {
  const done = new Set(x.done || []), t = x.tests || {}, all = l => l.every(m => done.has(m.id));
  if (t['Finish everything']) ALLM.forEach(m => done.add(m.id));
  if (t['Finish all short hops']) HOPS.forEach(m => done.add(m.id));
  for (let n = t['Finish the next flight'] || 0; n > 0; n--) { const m = HOPS.concat(MISSIONS).find(m => !done.has(m.id)); if (m) done.add(m.id); }
  const parts = [
    ['questions', +x.answers || 0],
    ['flights', ALLM.reduce((a, m) => a + (done.has(m.id) ? m.hop ? HOP_BONUS : MISSION_BONUS : 0), 0) + Object.entries(x.lands || {}).reduce((a, [k, n]) => a + n * (k === 'unknown' ? LAND_PAY.smooth : LAND_PAY[k] || 0), 0) + (x.events || 0) * 40],
    ['finishing a set', SETS.filter(q => all(q.list)).length * SET_BONUS],
    ['ring courses', (x.rings || 0) * RING_PAY],
    ['wind tunnel', (x.predict || 0) * 150],
    ['test panel', (t['+ $1,000'] || 0) * 1000 + (t['+ $10,000'] || 0) * 10000],
  ].filter(p => p[1] > 0);
  const can = parts.reduce((a, p) => a + p[1], 0), bills = Math.min(can, +x.bills || 0);
  // The most this work can have paid: an estimate, for the time before the money history began.
  // It compares money left to spend, so wiping the bills in the saved game shows up too
  const gap = Math.round(((+x.earned || 0) - (+x.spent || 0)) - (can - bills));
  // With a money history the answer is exact. The estimate still checks what a student brought into it (the start line).
  const b = x.book && typeof x.book.start === 'number' ? x.book : null, has = (+x.earned || 0) - (+x.spent || 0);
  const exact = b ? Math.round(has - b.total) : 0, rough = (!b || b.start > 0) && gap > Math.max(750, can * 0.1), byBook = exact > 50, over = byBook || rough;
  // a jump that the history explains (work done with no Wi-Fi arrives all at once) is fine
  const jumps = (Array.isArray(x.jumps) ? x.jumps : []).filter(j => !b || (+j.to || 0) > b.peak + 50);
  return { gap: byBook ? exact : rough ? gap : 0, over, byBook, should: b ? b.total : 0, jumps, flag: over || jumps.length > 0, can, bills, has: (+x.earned || 0) - (+x.spent || 0), parts };
}
function insightPanel() {
  loadClassReport();
  const r = classRep, pct = v => `<span class="pctBar"><i style="width:${Math.max(0, Math.min(100, +v || 0))}%;background:${v >= 75 ? 'var(--ok)' : v >= 50 ? 'var(--sun)' : 'var(--bad)'}"></i></span><b>${esc(v)} %</b>`;
  const head = `<div class="panel insight"><div class="insHead"><h3>What the class understands</h3><button id="repRefresh">${classRepBusy ? 'Loading…' : 'Refresh'}</button></div>
    <p class="dim" style="margin:4px 0 10px">First tries only, so a lucky second guess doesn't hide a misconception. Students' explanations come from the wind tunnel's predict-and-test challenges.</p>`;
  if (!r) return head + `<p class="dim">${classRepErr ? esc(classRepErr) : 'Loading…'}</p></div>`;
  const qText = id => { const q = QS.find(x => x.id === id); return q ? q.q : id; };
  const topics = (r.topics || []).map(t => `<tr><td>${esc(t.topic)}</td><td>${pct(t.pct)}</td><td class="num">${esc(t.n)}</td><td class="num">${esc(t.secs ?? '')} s</td></tr>`).join('');
  const qs = (r.questions || []).filter(q => q.pct < 70).slice(0, 12).map(q => `<tr><td>${esc(qText(q.id))}</td><td>${pct(q.pct)}</td><td>${q.wrong ? `“${esc(q.wrong)}” <span class="dim">(${esc(q.nwrong)})</span>` : ''}</td><td class="num">${esc(q.n)}</td></tr>`).join('');
  const preds = (r.predictions || []).map(p => `<tr><td>${esc(p.q || p.id)}</td><td>${esc(p.answer || '')}</td><td>${pct(p.pct)}</td><td class="num">${esc(p.n)}</td></tr>`).join('');
  const expl = (r.explanations || []).slice(0, 25).map(x => `<li><b>${esc(x.name)}</b> <span class="${x.right ? 'ok' : 'bad'}">${x.right ? '✓' : '✗'}</span> <span class="dim">${esc((x.q || '').slice(0, 70))}${(x.q || '').length > 70 ? '…' : ''}${x.pick ? ' · predicted “' + esc(x.pick) + '”' : ''}</span><br>“${esc(x.why)}”</li>`).join('');
  const fast = (r.fast || []).map(f => `${esc(f.name)} (${esc(f.quick)} of ${esc(f.n)})`).join(', ');
  const mins = s => Math.round((+s || 0) / 60);
  const use = (r.usage || []).map(u => `<tr><td>${esc(u.name)}</td><td class="num">${esc(u.answers)}</td><td class="num">${esc(u.predictions)}</td><td class="num">${esc(u.parts)}</td><td class="num">${mins(u.tunnel_secs)}</td><td class="num">${esc(u.flights)}</td><td class="num">${mins(u.total_secs)}</td></tr>`).join('');
  return head + `<div class="insGrid">
    <div><h4>By topic</h4>${topics ? `<table><thead><tr><th>Topic</th><th>Right first try</th><th class="num">Answers</th><th class="num">Avg time</th></tr></thead><tbody>${topics}</tbody></table>` : '<p class="dim">No answers yet.</p>'}</div>
    <div><h4>Predict and test (wind tunnel)</h4>${preds ? `<table><thead><tr><th>Challenge</th><th>Answer</th><th>Predicted right</th><th class="num">Tries</th></tr></thead><tbody>${preds}</tbody></table>` : '<p class="dim">No challenges done yet.</p>'}</div></div>
    <h4>Trickiest questions and the most common wrong answer</h4>${qs ? `<div class="scroll"><table><thead><tr><th>Question</th><th>Right first try</th><th>Most common wrong answer</th><th class="num">Answers</th></tr></thead><tbody>${qs}</tbody></table></div>` : '<p class="dim">No question below 70 % yet.</p>'}
    ${fast ? `<p class="fastNote"><b>Answering very fast (under 2.5 s) in the last two weeks:</b> ${fast}. They may be guessing for money.</p>` : ''}
    <h4>Students' explanations</h4>${expl ? `<ul class="expl">${expl}</ul>` : '<p class="dim">None yet. Students can explain each result after a predict-and-test challenge.</p>'}
    <h4>Time and use</h4>${use ? `<div class="scroll"><table><thead><tr><th>Student</th><th class="num">Answers</th><th class="num">Predictions</th><th class="num">Tunnel parts</th><th class="num">Tunnel min</th><th class="num">Flights</th><th class="num">Total min</th></tr></thead><tbody>${use}</tbody></table></div>` : ''}
  </div>`;
}
// Replace a panel's contents but keep what someone is doing in it: typed text, the cursor, opened sections, scrolling
function swapHtml(box, h, keep) { // keep: only these boxes hold typed text (default: all)
  const a = document.activeElement, id = a && a.id && box.contains(a) ? a.id : '', caret = id && a.tagName !== 'BUTTON' ? [a.selectionStart, a.selectionEnd] : null;
  const typed = [...box.querySelectorAll('input[id],textarea[id],select[id]')].filter(e => !keep || keep.includes(e.id)).map(e => [e.id, e.value]).filter(x => x[1]);
  const name = d => { const s = d.querySelector('summary'); return s ? s.textContent : ''; }, open = new Map([...box.querySelectorAll('details')].map(d => [name(d), d.open]));
  const sc = [...box.querySelectorAll('.scroll')].map(e => [e.scrollLeft, e.scrollTop]);
  box.innerHTML = h;
  for (const [i, v] of typed) if ($(i)) $(i).value = v;
  for (const d of box.querySelectorAll('details')) if (open.has(name(d))) d.open = open.get(name(d));
  box.querySelectorAll('.scroll').forEach((e, i) => { if (sc[i]) { e.scrollLeft = sc[i][0]; e.scrollTop = sc[i][1]; } });
  if (id && $(id)) { $(id).focus({ preventScroll: true }); if (caret && caret[0] !== null && caret[0] !== undefined) try { $(id).setSelectionRange(caret[0], caret[1]); } catch (e) { } }
}
function renderClass() {
  renderTop();
  const box = $('classBox');
  const online = peers.filter(p => p.presence && p.presence.n).sort((a, b) => (b.presence.t ? 1 : 0) - (a.presence.t ? 1 : 0));
  const hasSave = NET.mode !== 'local' && netReady;
  if (hasSave) watchClassBoard();
  const lv = NET.live, liveRow = NET.mode === 'supabase' && lv ? `<details class="liveDiag"${lv.state === 'SUBSCRIBED' ? '' : ' open'}><summary>Live map: <b>${lv.state === 'SUBSCRIBED' ? 'connected' : esc(lv.state.toLowerCase().replace(/_/g, ' '))}</b>${lv.err ? ' · ' + esc(lv.err) : ''}${lv.retryIn ? ' · trying again' : ''}</summary>${(NET.liveLog || []).length ? `<pre>${esc(NET.liveLog.join('\n'))}</pre>` : '<p class="dim">No messages from the live server.</p>'}<p class="dim">If this says closed or channel error, check Supabase → Realtime → Settings: "Allow public access" must be on (this game uses public channels named bf-…).</p></details>` : '';
  let h = accountPanel() + leaderboardsPanel(hasSave) + (isTeacher() && NET.classLogin && netReady ? insightPanel() + rosterPanel() : '') + `<div class="panel"><h2 style="margin-bottom:6px">Your class</h2><p class="dim" style="margin:0">${NET.online ? online.length + ' pilot' + (online.length === 1 ? '' : 's') + ' online in ' + esc(G.cls || 'the open room') + '.' : 'Classmates appear here when the game is opened from your class link.'}</p>${liveRow}
    ${online.length ? `<div class="chips" style="margin-top:10px">${online.map(p => `<span class="card" style="cursor:default"><strong>${p.presence.t ? '<span class="tchTag">Teacher</span> ' : ''}${esc(p.presence.n)}${p.isMe && p.sameTab ? ' (you)' : ''}</strong><small>${p.presence.f ? 'Flying ' + esc(p.presence.f.m === 'free' ? 'free fly' : (missionOf(p.presence.f.m) || {}).name || '') : 'In the ' + esc(p.presence.s || 'hangar')}</small></span>`).join('')}</div>` : ''}</div>`;
  const sum = summary();
  h += `<div class="panel"><h3>My report</h3><p class="dim" style="margin:4px 0 10px">Copy this into Google Classroom if your teacher asks for it.</p><pre id="report" style="white-space:pre-wrap;background:var(--deep);padding:10px;border-radius:10px;font-size:14px;margin:0 0 10px">${esc(reportText(sum))}</pre><button id="copyRep">Copy my report</button> <span id="copyMsg" class="dim"></span></div>`;
  if (isTeacher() && hasSave) {
    if (!unStud) unStud = NET.watchStudents(rows => { studRows = rows; if (screen === 'class') renderClass(); });
    const rows = studRows.slice().sort((a, b) => String(a.cls).localeCompare(String(b.cls)) || String(a.name).localeCompare(String(b.name)));
    loadMoney();
    const odd = rows.map(r => ({ r, m: moneyRows[r.id] })).filter(q => q.m && q.m.flag);
    const weak = r => { const t = Object.entries(r.topics || {}).filter(([, v]) => v.seen >= 2).sort((a, b) => a[1].first / a[1].seen - b[1].first / b[1].seen)[0]; return t ? t[0] : ''; };
    h += `<div class="panel"><h3>Teacher view: all students</h3><p class="dim" style="margin:4px 0 10px">Only you and other editors see this. "First try" counts questions answered correctly on the first attempt.</p>
      <div class="scroll"><table><thead><tr><th>Student</th><th>Class</th><th class="num">Answered</th><th class="num">First try</th><th class="num">Accuracy</th><th class="num">Earned</th><th class="num">Fuel bills</th><th class="num">Repairs</th><th>Furthest</th><th class="num">Flights</th><th>Crashes</th><th>Weakest topic</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.name || '?')}${r.test ? ' <span title="Used the teacher test panel">🧪</span>' : ''}</td><td>${esc(r.cls || '')}</td><td class="num">${esc(r.seen || 0)}/${QS.length}</td><td class="num">${esc(r.first || 0)}</td><td class="num">${esc(r.acc || 0)} %</td><td class="num"><button class="moneyBtn" data-book="${esc(r.id || '')}" title="Money history">${money(+r.earned || 0)}</button>${moneyRows[r.id] && moneyRows[r.id].flag ? '<br><span class="oddMoney">⚠ Check</span>' : ''}</td><td class="num">${money(r.fuelBills || 0)}</td><td class="num">${money(r.repairBills || 0)}</td><td>${esc(r.top ? MISSIONS[r.top - 1].name : '')}</td><td class="num">${esc(r.flights || 0)}</td><td>${esc(Object.entries(r.crashes || {}).map(([k, v]) => CAUSE[k] ? CAUSE[k].short + ' ×' + v : '').filter(Boolean).join(', '))}</td><td>${esc(weak(r))}</td></tr>`).join('') || '<tr><td colspan="12" class="dim">No students yet.</td></tr>'}
      </tbody></table></div>${bookPanel()}${odd.length ? `<div class="oddBox"><b>Money to check</b><ul>${odd.map(({ r, m }) => `<li>${m.byBook ? `<b>${esc(r.name)}</b> has <b>${money(m.gap)} too much</b>: ${money(m.has)}, but their money history adds up to ${money(m.should)}.` : m.over ? `<b>${esc(r.name)}</b> has about <b>${money(m.gap)} more</b> than their recorded work can explain: ${money(m.has)} after bills, but at most ${money(m.can - m.bills)} from what they did${m.parts.length ? ' (' + m.parts.map(p => esc(p[0]) + ' ' + money(p[1])).join(', ') + (m.bills ? ', bills −' + money(m.bills) : '') + ')' : ' (no work recorded)'}.` : ''}${m.jumps.map(j => `${m.over ? ' Their' : `<b>${esc(r.name)}</b>'s`} money <b>jumped from ${money(+j.from || 0)} to ${money(+j.to || 0)}</b> in one save, ${esc(new Date(j.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}.`).join(' ')}</li>`).join('')}</ul><p class="dim">This can mean the saved game was edited. It can also be a glitch, so look at their history and ask before you decide. Work done with no Wi-Fi is added when they come back online. Nothing is blocked and students don't see this.</p></div>` : ''}${moneyErr === 'setup' ? '<p class="dim">The money check needs one more step: run <b>supabase/money-flag.sql</b> in Supabase → SQL Editor.</p>' : moneyErr ? `<p class="dim">Money check: ${esc(moneyErr)}</p>` : ''}<div style="margin-top:10px"><button id="copyCsv">Copy as CSV (paste into Sheets)</button> <span id="csvMsg" class="dim"></span></div></div>`;
  }
  if (!tsDirty) renderTeach();
  if (box._h === h) return; // nothing new: leave the page (scrolling, typing, selected text) alone
  box._h = h; swapHtml(box, h);
  $('copyRep').onclick = () => copy(reportText(summary()), 'copyMsg');
  if ($('copyCsv')) $('copyCsv').onclick = () => {
    const head = ['name', 'class', 'answered', 'first_try', 'accuracy_pct', 'earned', 'fuel_bills', 'repair_bills', 'furthest_mission', 'flights', 'best_km', 'unexplained_money', 'money_jumps'].concat(Object.keys(CAUSE).map(k => 'crash_' + k)).concat([...new Set(QS.map(q => q.topic))].map(t => 'firsttry_' + t));
    const topicsList = [...new Set(QS.map(q => q.topic))];
    const lines = [head.join(',')].concat(studRows.map(r => [r.name, r.cls, r.seen, r.first, r.acc, r.earned, r.fuelBills || 0, r.repairBills || 0, r.top ? MISSIONS[r.top - 1].name : '', r.flights, r.best, moneyRows[r.id] && moneyRows[r.id].flag ? Math.max(0, moneyRows[r.id].gap) : '', moneyRows[r.id] ? moneyRows[r.id].jumps.length : ''].concat(Object.keys(CAUSE).map(k => (r.crashes || {})[k] || 0)).concat(topicsList.map(t => { const v = (r.topics || {})[t]; return v ? v.first + '/' + v.seen : ''; })).map(v => '"' + String(v === undefined ? '' : v).replace(/"/g, '""') + '"').join(',')));
    copy(lines.join('\n'), 'csvMsg');
  };
}
function reportText(s) {
  return `Pilot: ${G.name || '?'} (${G.cls || 'no class'})\nQuestions answered: ${s.seen}/${QS.length}, correct on first try: ${s.first}, overall accuracy: ${s.acc}%\nMoney earned: ${money(G.earned)}\nMissions completed: ${G.done.map(id => (missionOf(id) || { name: id }).name).join(', ') || 'none yet'}\nFlights: ${s.flights}, best distance ${Math.round(s.best)} km\nPlane: ${describe(G.build)}\nTopics (first try / seen): ${Object.entries(s.topics).map(([k, v]) => k + ' ' + v.first + '/' + v.seen).join('; ')}`;
}
function describe(b) { const s = P.stats(b); return `${s.F.name} body, ${b.span} m × ${b.chord} m wings (AR ${s.AR.toFixed(1)}, set at ${fmtInc(s.inc)}), ${s.E.name}, ${s.T.L} L tank${b.ap ? ', autopilot' : ''}`; }
async function copy(text, msgId) { try { await navigator.clipboard.writeText(text); $(msgId).textContent = 'Copied.'; } catch (e) { $(msgId).textContent = 'Copy was blocked; select the text and copy it yourself.'; } }

// ---------- Flight ----------
let F = null; // current flight
const W3 = { scene: null, cam: null, ground: null, sky: null, plane: null, beacons: [], labels: [], flat: [], airports: [], peerObjs: new Map(), built: false, camMode: 0, hemi: null, sun: null };
const CAUSE = {
  fuel: { short: 'Out of fuel', title: 'Out of fuel' }, stall: { short: 'Stall', title: 'Stalled into the ground' }, crash: { short: 'Hit ground', title: 'Hit the ground too hard' },
  hypoxia: { short: 'Hypoxia', title: 'Pilot blacked out (no oxygen)' }, dark: { short: 'Duty limit', title: 'Over the 15-hour duty limit' }, field: { short: 'Field landing', title: 'Safe landing in a field, but not at the airport' }, belly: { short: 'Belly landing', title: 'Landed with the wheels still up' }, ditch: { short: 'Ditched', title: 'Ditched in the water (wheels up)' }, flip: { short: 'Flipped in water', title: 'Landed in the water and flipped over' }, norun: { short: 'Never took off', title: 'Ran out of runway' }, quit: { short: 'Quit', title: 'Flight cancelled' }, wrong: { short: 'Wrong airport', title: 'Landed at the wrong airport' },
};
// Camera-relative drawing. The map is 1000+ km across and graphics cards keep only about 7 digits, so a point
// 600 km from the map's origin is rounded to about 6 cm, a little differently every frame: the land, forests and
// hills shook as you flew. Meshes made in map coordinates (the ground, and the instanced hills, forests, trees,
// towns, boats, turbines and clouds) sit at a whole-metre point next to the camera (ORIG) and their shader takes
// that point off each vertex first. Subtracting two nearby float numbers is exact, so nothing near you jitters.
const ORIG = { value: new T.Vector3() }, RELS = [];
function relDraw(mesh) {
  const m = mesh.material, prev = m.onBeforeCompile, key = String(prev);
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    sh.uniforms.uOrig = ORIG;
    sh.vertexShader = 'uniform vec3 uOrig;\n' + sh.vertexShader.replace('#include <project_vertex>', `vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      mvPosition.xyz -= uOrig;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = () => 'rel:' + key;
  mesh.frustumCulled = false; RELS.push(mesh); return mesh;
}
function relOrigin(cam) {
  ORIG.value.set(Math.round(cam.position.x), Math.round(cam.position.y), Math.round(cam.position.z));
  for (const o of RELS) { o.position.copy(ORIG.value); o.updateMatrix(); }
}
function buildWorld() {
  if (W3.built) return;
  const sc = new T.Scene();
  W3.hemi = new T.HemisphereLight(0xe8f6ff, 0x6b7a4a, 0.62); sc.add(W3.hemi);
  W3.sun = new T.DirectionalLight(0xfff4e0, 0.55); W3.sun.position.set(-0.4, 1, 0.3); sc.add(W3.sun);
  sc.fog = new T.Fog(0xbfe6f7, 40000, 320000);
  W3.sky = M.sky(); sc.add(W3.sky);
  // ground: the chart, drawn into a texture
  const [x0, y0] = toXY(BB.w, BB.s), [x1, y1] = toXY(BB.e, BB.n);
  const gw = x1 - x0, gh = y1 - y0;
  const cv = document.createElement('canvas'); const maxT = Math.min(8192, renderer().capabilities.maxTextureSize);
  cv.width = maxT; cv.height = maxT / 2; W3.groundCanvas = cv; W3.gb = { x0, y0, gw, gh };
  drawGround(null);
  const tex = new T.CanvasTexture(cv); tex.anisotropy = renderer().capabilities.getMaxAnisotropy(); W3.groundTex = tex;
  const gm = new T.MeshLambertMaterial({ map: tex, color: 0xe6e6e6 });
  // fields pattern for detail up close (only on land)
  const dc = document.createElement('canvas'); dc.width = dc.height = 256; const d = dc.getContext('2d');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  d.fillStyle = '#cfcfcf'; d.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) { const v = 170 + rnd() * 85 | 0; d.fillStyle = `rgb(${v},${v},${v})`; d.beginPath(); const x = rnd() * 256, y = rnd() * 256; d.moveTo(x, y); d.lineTo(x + 20 + rnd() * 60, y + rnd() * 20); d.lineTo(x + rnd() * 50, y + 20 + rnd() * 60); d.fill(); }
  const dt = new T.CanvasTexture(dc); dt.wrapS = dt.wrapT = T.RepeatWrapping;
  gm.onBeforeCompile = sh => {
    sh.uniforms.detail = { value: dt }; sh.uniforms.dRep = { value: new T.Vector2(gw / 2500, gh / 2500) };
    sh.fragmentShader = 'uniform sampler2D detail; uniform vec2 dRep;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 dtl = texture2D(detail, vUv * dRep).rgb; float land = step(diffuseColor.b + 0.02, diffuseColor.r);
      diffuseColor.rgb *= mix(vec3(1.0), dtl * 1.12, land * 0.55);`);
  };
  // small triangles (about 10 km), in map coordinates, drawn camera-relative (see relDraw)
  const gGeo = new T.PlaneGeometry(gw, gh, Math.ceil(gw / 10000), Math.ceil(gh / 10000)); gGeo.rotateX(-Math.PI / 2); gGeo.translate(x0 + gw / 2, 0, -(y0 + gh / 2));
  const ground = relDraw(new T.Mesh(gGeo, gm)); sc.add(ground);
  const sea = new T.Mesh(new T.PlaneGeometry(6e6, 6e6), new T.MeshLambertMaterial({ color: 0x7fb8d8 }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -20; sc.add(sea);
  // the sea is a backdrop: drawn first and never hides anything (some GPUs can't tell 20 m apart at these distances)
  sea.material.depthWrite = false; sea.renderOrder = -0.5;
  W3.flat = [ground, sea, W3.sky];
  // low-poly hills on land, clouds in the sky
  const ctx = cv.getContext('2d'), img = ctx.getImageData(0, 0, cv.width, cv.height).data;
  const isLand = (x, y) => { const u = Math.floor((x - x0) / gw * cv.width), v = Math.floor((1 - (y - y0) / gh) * cv.height); if (u < 0 || v < 0 || u >= cv.width || v >= cv.height) return false; const i = (v * cv.width + u) * 4; return img[i] > img[i + 2] + 10; };
  const hillN = 2600, hills = new T.InstancedMesh(M.hillGeo(), new T.MeshPhongMaterial({ flatShading: true, shininess: 0 }), hillN);
  const dummy = new T.Object3D(), col = new T.Color(); const hcols = [0x5c9a4a, 0x6faa52, 0x4f8a45, 0x8a9a5a, 0x7a8f4a];
  let n = 0; seed = 99;
  for (let tries = 0; tries < 60000 && n < hillN; tries++) {
    const x = x0 + rnd() * gw, y = y0 + rnd() * gh; if (!isLand(x, y)) continue;
    const r = 1500 + rnd() * 4000, hh = 120 + rnd() * rnd() * 520;
    dummy.position.set(x, -10, -y); dummy.scale.set(r, hh, r); dummy.rotation.y = rnd() * 6; dummy.updateMatrix(); hills.setMatrixAt(n, dummy.matrix);
    col.setHex(hcols[n % hcols.length]); hills.setColorAt(n, col); n++;
  }
  hills.count = n; relDraw(hills); sc.add(hills); W3.flat.push(hills);
  const cloudN = 520, clouds = new T.InstancedMesh(M.cloudGeo(), new T.MeshPhongMaterial({ color: 0xffffff, flatShading: true, shininess: 0, emissive: 0x556070 }), cloudN);
  seed = 4242;
  for (let i = 0; i < cloudN; i++) { const s = 600 + rnd() * 1800; dummy.position.set(x0 + rnd() * gw, 1600 + rnd() * 2600, -(y0 + rnd() * gh)); dummy.scale.set(s * 1.4, s * 0.7, s); dummy.rotation.y = rnd() * 6; dummy.updateMatrix(); clouds.setMatrixAt(i, dummy.matrix); }
  relDraw(clouds); sc.add(clouds);
  W3.clouds = { mesh: clouds, hidden: new Set(), t: 0, list: Array.from({ length: cloudN }, (_, i) => { const m = new T.Matrix4(); clouds.getMatrixAt(i, m); const p = new T.Vector3().setFromMatrixPosition(m); const sx = new T.Vector3().setFromMatrixColumn(m, 0).length(); return { m, inv: m.clone().invert(), p, r: sx * 1.6 }; }) };
  // airports, towns and labels
  Object.values(AIR).forEach(a => { const ap = M.airport(a.rw); ap.userData.air = a; ap.position.set(a.x, 0, -a.y); sc.add(ap); W3.flat.push(ap); W3.airports.push(ap); const lb = M.label(a.name + ' ' + a.code, '#ffffff', '#c2187fcc'); lb.position.set(a.x, 900, -a.y); lb.userData.air = a; sc.add(lb); W3.labels.push(lb); });
  buildDetail(sc, isLand, x0, y0, gw, gh);
  W3.scene = sc; W3.cam = new T.PerspectiveCamera(60, 1, 1, 500000);
  // your own plane is drawn in a second pass on top of everything, with a close-range camera for sharp depth:
  // labels show over the land but behind the plane, and wheels never sink into the runway
  W3.fg = new T.Scene(); W3.fgCam = new T.PerspectiveCamera(60, 1, 0.1, 3000);
  W3.fgHemi = W3.hemi.clone(); W3.fgSun = W3.sun.clone(); W3.fg.add(W3.fgHemi, W3.fgSun);
  W3.built = true; windProps();
}
// ---------- Detail scenery: forests, towns, boats, lighthouses, wind farms (instanced, so it stays fast) ----------
const LIGHTHOUSES = [[-63.916, 44.492], [-66.155, 43.794], [-59.952, 45.907], [-64.775, 45.292], [-61.0, 45.62], [-60.0, 46.23]];
const WIND_FARMS = [[-64.27, 45.85], [-65.80, 43.62], [-62.21, 45.56], [-66.05, 44.53], [-64.87, 45.97], [-63.42, 45.36]];
function buildDetail(sc, isLand, x0, y0, gw, gh) {
  let seed = 31337; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const d = new T.Object3D(), col = new T.Color(), add = m => { if (m.isInstancedMesh) relDraw(m); sc.add(m); W3.flat.push(m); return m; };
  const flatMat = () => new T.MeshLambertMaterial({ flatShading: true });
  // forest patches across the land, seen from altitude as dark green clumps
  const fN = 3200, forest = new T.InstancedMesh(M.forestGeo(), flatMat(), fN); let n = 0;
  const fcols = [0x2f5d34, 0x37693a, 0x2a5230, 0x426f3c];
  for (let tries = 0; tries < 40000 && n < fN; tries++) {
    const x = x0 + rnd() * gw, y = y0 + rnd() * gh; if (!isLand(x, y)) continue;
    const r = 250 + rnd() * 650; d.position.set(x, -4, -y); d.scale.set(r, 30 + rnd() * 25, r * (0.6 + rnd() * 0.6)); d.rotation.set(0, rnd() * 6, 0); d.updateMatrix();
    forest.setMatrixAt(n, d.matrix); col.setHex(fcols[n % 4]); forest.setColorAt(n, col); n++;
  }
  forest.count = n; add(forest);
  // single trees around airports and towns, where you fly low
  const spots = Object.values(AIR).map(a => ({ x: a.x, y: a.y, rw: a.rw, n: 260, rMin: 700, rMax: 5200 }))
    .concat(TOWNS.map(([nm, lo, la, sz]) => { const [x, y] = toXY(lo, la); return { x, y, n: 140, rMin: 700 * sz, rMax: 3500 * sz }; }));
  const tN = spots.reduce((a, p) => a + p.n, 0), trees = new T.InstancedMesh(M.treeGeo(), flatMat(), tN); n = 0;
  const tcols = [0x2e6b3a, 0x3a7a3f, 0x2a5f35, 0x4c8a42, 0x6c8f3a];
  for (const p of spots) for (let i = 0; i < p.n; i++) {
    const a = rnd() * 6.283, r = p.rMin + Math.sqrt(rnd()) * (p.rMax - p.rMin), x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
    if (p.rw !== undefined) { const along = (x - p.x) * Math.sin(p.rw) + (y - p.y) * Math.cos(p.rw), cross = (x - p.x) * Math.cos(p.rw) - (y - p.y) * Math.sin(p.rw); if (Math.abs(along) < 2600 && Math.abs(cross) < 700) continue; }
    if (!isLand(x, y)) continue;
    const h = 12 + rnd() * 14; d.position.set(x, 0, -y); d.scale.set(h * 0.8, h, h * 0.8); d.rotation.set(0, rnd() * 6, 0); d.updateMatrix();
    trees.setMatrixAt(n, d.matrix); col.setHex(tcols[n % 5]); trees.setColorAt(n, col); n++;
  }
  trees.count = n; add(trees);
  // towns: Maritime-coloured houses with pitched roofs, and towers downtown in the big cities
  const hN = TOWNS.reduce((a, t) => a + 90 * t[3] * t[3] + 20, 0), walls = new T.InstancedMesh(M.wallGeo(), flatMat(), hN), roofs = new T.InstancedMesh(M.roofGeo(), flatMat(), hN);
  const houseC = [0xd8322a, 0xf2c230, 0x2a6fdb, 0xf4f4f0, 0x58a24a, 0x8fa1b3, 0xe88a3a, 0x6b4fa0], roofC = [0x3a3f46, 0x5a4636, 0x2b2f36, 0x7a3a2e];
  let nw = 0, nr = 0;
  for (const [nm, lo, la, sz] of TOWNS) {
    const [cx, cy] = toXY(lo, la);
    if (sz >= 2) for (let i = 0; i < 12 * sz; i++) { // downtown
      const a = rnd() * 6.283, r = rnd() * 450 * sz, h = 50 + rnd() * rnd() * 140 * sz, w = 45 + rnd() * 50;
      d.position.set(cx + Math.cos(a) * r, 0, -(cy + Math.sin(a) * r)); d.scale.set(w, h, w * (0.7 + rnd() * 0.6)); d.rotation.set(0, rnd() * 6, 0); d.updateMatrix();
      walls.setMatrixAt(nw, d.matrix); col.setHex([0xb8c2cc, 0x8fa1b3, 0xd9dde2, 0x6f8295][nw % 4]); walls.setColorAt(nw++, col);
    }
    for (let i = 0; i < 90 * sz * sz + 20 - (sz >= 2 ? 12 * sz : 0); i++) { // houses on a rough street grid
      const a = rnd() * 6.283, r = (sz >= 2 ? 400 * sz : 0) + Math.sqrt(rnd()) * 1300 * sz, gx = Math.round(Math.cos(a) * r / 60) * 60, gy = Math.round(Math.sin(a) * r / 60) * 60;
      const x = cx + gx, y = cy + gy; if (!isLand(x, y)) continue;
      const w = 12 + rnd() * 10, h = 7 + rnd() * 6, dp = 9 + rnd() * 6, rot = Math.round(rnd() * 4) * Math.PI / 2;
      d.position.set(x, 0, -y); d.scale.set(w, h, dp); d.rotation.set(0, rot, 0); d.updateMatrix();
      walls.setMatrixAt(nw, d.matrix); col.setHex(houseC[(nw * 7) % houseC.length]); walls.setColorAt(nw++, col);
      d.scale.set(w, h * 0.55, dp); d.position.y = h - h * 0.55; d.updateMatrix();
      roofs.setMatrixAt(nr, d.matrix); col.setHex(roofC[nr % 4]); roofs.setColorAt(nr++, col);
    }
  }
  walls.count = nw; roofs.count = nr; add(walls); add(roofs);
  // fishing boats near the coast, with a white wake
  const bN = 260, boats = new T.InstancedMesh(M.boatGeo(), flatMat(), bN); n = 0;
  for (let tries = 0; tries < 30000 && n < bN; tries++) {
    const x = x0 + rnd() * gw, y = y0 + rnd() * gh; if (isLand(x, y)) continue;
    const a = rnd() * 6.283; if (!isLand(x + Math.cos(a) * 4000, y + Math.sin(a) * 4000)) continue;
    d.position.set(x, 0, -y); d.scale.setScalar(5 + rnd() * 4); d.rotation.set(0, rnd() * 6.283, 0); d.updateMatrix();
    boats.setMatrixAt(n, d.matrix); col.setHex([0xd8322a, 0xf4f4f0, 0x2a6fdb, 0xf2c230][n % 4]); boats.setColorAt(n, col); n++;
  }
  boats.count = n; add(boats);
  // lighthouses on the Nova Scotia coast
  for (const [lo, la] of LIGHTHOUSES) { const [x, y] = toXY(lo, la), lh = M.lighthouse(); lh.scale.setScalar(2); lh.position.set(x, 0, -y); add(lh); }
  // wind farms: towers in rows; each rotor turns to face the day's wind
  const turbs = [];
  for (const [lo, la] of WIND_FARMS) { const [x, y] = toXY(lo, la); for (let i = 0; i < 7; i++) turbs.push({ x: x + (i - 3) * 60, y: y + (i - 3) * 420 }); }
  W3.turbTower = add(new T.InstancedMesh(M.turbineGeo(), new T.MeshLambertMaterial({ color: 0xf4f6f8, flatShading: true }), turbs.length));
  const rm = new T.MeshLambertMaterial({ color: 0xf4f6f8, flatShading: true });
  W3.turbs = turbs.map(t => { const r = new T.Mesh(M.rotorGeo(), rm); r.rotation.order = 'YXZ'; r.userData.spin = rnd() * 6; add(r); return Object.assign(t, { rotor: r }); });
  // your plane's shadow on the ground, for judging landings
  // (made for each flight by makeShadow, in the plane's own shape)
  windProps();
}
// point windsocks and turbines with the day's weather
function windProps() {
  if (!W3.built && !W3.turbs) return;
  const fromR = P.WIND.from * Math.PI / 180, to = fromR + Math.PI, kmh = P.WIND.base * 3.6, d = new T.Object3D();
  for (const ap of W3.airports || []) { const ws = ap.userData.windsock; if (ws) ws.userData.point(to - ap.userData.hdg, (1 - Math.min(1, kmh / 30)) * 1.1); }
  if (W3.turbs) {
    W3.turbs.forEach((t, i) => {
      d.position.set(t.x, 0, -t.y); d.rotation.set(0, -fromR, 0); d.scale.setScalar(1); d.updateMatrix(); W3.turbTower.setMatrixAt(i, d.matrix);
      const fx = Math.sin(fromR), fy = Math.cos(fromR); t.rotor.rotation.y = -fromR; t.rotor.position.set(t.x + fx * 2.6, 81, -(t.y + fy * 2.6));
    });
    W3.turbTower.instanceMatrix.needsUpdate = true;
  }
}
function drawGround(m) {
  const key = (m ? m.legs.join() : '') + (document.fonts && document.fonts.check('700 40px B612'));
  if (W3.groundTex && (satOn() || key === W3.groundKey)) return; // hidden under the satellite map, or already drawn
  W3.groundKey = key;
  const cv = W3.groundCanvas, ctx = cv.getContext('2d'), Wd = cv.width, Hd = cv.height;
  const proj = (lo, la) => [(lo - BB.w) / (BB.e - BB.w) * Wd, (1 - (la - BB.s) / (BB.n - BB.s)) * Hd];
  const sc = Wd / 4096;
  drawGeo(ctx, proj, { W: Wd, H: Hd, water: '#6aa9cc', land: '#c7d29a', border: '#8a6f9a', borderW: 3 * sc, dash: [16 * sc, 10 * sc], coast: '#5f8fa8', coastW: 2 * sc, rivers: 4 * sc });
  ctx.textBaseline = 'middle';
  TOWNS.forEach(([nm, lo, la, s]) => { const [x, y] = proj(lo, la); ctx.fillStyle = '#e8a33a'; ctx.beginPath(); ctx.arc(x, y, (3 + s * 3) * sc, 0, 7); ctx.fill(); ctx.font = `700 ${(12 + s * 5) * sc}px B612, sans-serif`; ctx.fillStyle = '#4a3f2f'; ctx.fillText(nm, x + (6 + s * 3) * sc, y); });
  if (m) { ctx.beginPath(); m.legs.forEach((a, i) => { const [x, y] = proj(AIR[a].lon, AIR[a].lat); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.strokeStyle = '#c2187f99'; ctx.lineWidth = 1.6 * sc; ctx.setLineDash([12 * sc, 8 * sc]); ctx.stroke(); ctx.setLineDash([]); }
  if (W3.groundTex) W3.groundTex.needsUpdate = true;
}

// ---------- Free fly: no bills, no time limit, a ring course off the end of the runway ----------
// Ring positions: metres forward along the runway, metres to the right, height above the airport.
const COURSE = [[2000, 0, 250], [3500, 300, 350], [5000, -300, 450], [6500, 200, 550], [7800, 1000, 600], [8000, 2300, 650],
  [7000, 3200, 550], [5500, 3000, 450], [4000, 3400, 350], [2500, 3000, 300], [1200, 2200, 250], [1300, 900, 200]];
const RING_R = 60; let freeAir = 'HFX';
const fmtT = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
function buildCourse(a, psi, base) {
  const fx = Math.sin(psi), fy = Math.cos(psi), rx = Math.cos(psi), ry = -Math.sin(psi);
  const pts = COURSE.map(([u, w, h], i) => ({ x: a.x + fx * u + rx * w, y: a.y + fy * u + ry * w, h: base + h, name: 'Ring ' + (i + 1) }));
  pts.forEach((p, i) => { const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)]; p.dir = Math.atan2(q.x - o.x, q.y - o.y); });
  return pts;
}
function startFree(id) {
  freeAir = AIR[id] ? id : 'HFX';
  startFlight('free');
}
// Collisions with classmates, in Free fly only (missions and ghost races fly through each other, so nobody can
// wreck someone else's paid flight). Each computer checks against the other plane where it shows it on screen.
// A hit sends you back to the runway, like any free-fly crash; a plane closing within 250 m ahead gets a warning.
function checkCollide(pr, o, f) {
  if (!F.live || F.paused || F.respawnT > F.t) return;
  const st = F.st, ox = o.pos.x, oh = o.pos.y - (o.model.userData.lift || 1.5), oy = -o.pos.z;
  const dx = ox - st.x, dy = oy - st.y, dh = oh - st.h, d = Math.hypot(dx, dy, dh);
  const theirSpan = +((pr.presence.b || {}).span) || 8, reach = 0.45 * (F.s.b || G.build.span || 8) + 0.45 * theirSpan + 1.5;
  const slow = st.onGround && st.v < 6 && (f.v || 0) < 6; // parked or taxiing slowly: no bump
  if (d < reach && Math.abs(dh) < 4 + reach * 0.25 && !slow) {
    F.respawnT = F.t + 4;
    respawnFree((st.onGround ? 'Collision with ' : 'Mid-air collision with ') + (pr.presence.t ? 'the teacher' : (pr.presence.n || 'a classmate')) + '! In free fly it costs nothing: back to the runway. Real pilots keep a lookout and give other planes plenty of room.');
    return;
  }
  const ahead = (dx * Math.sin(st.psi) + dy * Math.cos(st.psi)) / Math.max(1, d);
  if (!st.onGround && d < 250 && ahead > 0.7 && (!F.trafficT || F.t - F.trafficT > 12)) { F.trafficT = F.t; showWarn('amb', 'Traffic ahead: ' + (pr.presence.t ? 'the teacher' : (pr.presence.n || 'a classmate')) + ', ' + Math.round(d) + ' m. Turn away!', 3); }
}
// Where on the runway to start: a grid of spots (three lanes across the runway, every 200 m back from the middle).
// The first spot no classmate's plane is sitting on (within 45 m) is used, so a class starting together lines up
// along the runway instead of piling into one place. If every spot is taken, a random place on the runway.
function spawnSpot(a) {
  const others = peers.filter(pr => pr.presence && pr.presence.f && !(pr.isMe && pr.sameTab) && typeof pr.presence.f.x === 'number').map(pr => pr.presence.f);
  const at = (along, across) => ({ x: a.x + along * Math.sin(a.rw) + across * Math.cos(a.rw), y: a.y + along * Math.cos(a.rw) - across * Math.sin(a.rw) });
  for (let i = 0; i < 5; i++) for (const across of [0, -26, 26]) {
    const q = at(-i * 200, across);
    if (!others.some(f => Math.hypot(f.x - q.x, f.y - q.y) < 45 && (f.h || 0) - (a.elev || 0) < 60)) return q;
  }
  return at(-Math.random() * 1000, (Math.random() - 0.5) * 60);
}
function respawnFree(msg) {
  const a = AIR[freeAir], st = F.st, c = F.c, g = F.ces ? a.elev : 0, q = spawnSpot(a);
  Object.assign(st, { x: q.x, y: q.y, h: g, gnd: g, v: 0, gam: 0, psi: a.rw, fuel: F.s.fuelKg, onGround: true, gustA: 0, rpm: 0 });
  Object.assign(c, { th: 0, aoa: F.s.inc, bank: 0, gear: true, free: pilot(), trim: undefined }); F.rollV = F.gV = F.gR = 0; F.ceilT = 0; F.runD = F.runT = 0; F.rolling = null; F.gnd = F.gndAhead = g; F.gamCmd = 0; F.elev = 0; F.rot = 0; F.ap = false; F.warp = 1; F.gearT = 0;
  F.ring = 0; F.ringT0 = null; F.airT = 0; F.dep = null; F.maxAway = 0; F.cleared = false; W3.camPos = null; renderControls(); paintRings();
  if (msg) showWarn('amb', msg, 5);
}
function paintRings() {
  (W3.rings || []).forEach((r, i) => { const m = r.userData.mat; m.color.setHex(i < F.ring ? 0x5fe08a : i === F.ring ? 0xffd23f : 0xffffff); m.opacity = i < F.ring ? 0.25 : i === F.ring ? 0.95 : 0.5; });
  if (W3.ringLabel && F.course) { const r = F.course[F.ring]; W3.ringLabel.position.set(r.x, r.h + RING_R + 40, -r.y); W3.ringLabel.userData.setText(r.name + (F.ring === 0 ? ': start the clock' : '')); }
}
const CANT_PAY = 'You can only fly a plane you can afford. Pick cheaper parts in the Hangar, or earn more in Ground school.';
const cantPay = () => { toast(CANT_PAY); show(screen); }; // bills may have changed the budget: redraw the screen too
function startFlight(mid) {
  if (mid === 'free') {
    const s0 = P.stats(G.build);
    if (s0.cost > budget()) return cantPay();
    buildWorld(); drawGround(null);
    const a = AIR[freeAir], ces = satOn(), gnd = ces ? a.elev : 0, q0 = spawnSpot(a);
    const m = { id: 'free', name: 'Free fly from ' + a.name, legs: [a.id, a.id], km: 0 };
    F = { free: true, ces, gnd, gndAhead: gnd, m, s: s0, leg: 1, t: 0, live: true, ap: false, apAlt: 900, warp: 1, paused: false, ceilT: 0, log: [], logT: 0, events: new Set(), maxH: 0,
      st: { x: q0.x, y: q0.y, h: gnd, gnd, v: 0, gam: 0, psi: a.rw, fuel: s0.fuelKg, onGround: true, dist: 0, rpm: 0 }, c: { th: 0, aoa: s0.inc, bank: 0, brake: false, gear: true, free: pilot() }, elev: 0, gamCmd: 0, rot: 0, gV: 0, gR: 0, last: {}, keys: {},
      course: buildCourse(a, a.rw, gnd), ring: 0, ringT0: null };
    setWind(todayWeather()); setupWx(m, true, a, testWx || undefined); recStart();
    M.drop(W3.plane);
    W3.plane = M.plane(G.build); W3.fg.add(W3.plane); F.gearT = 0; makeShadow(); resetTraffic();
    W3.beacons.forEach(M.drop); W3.beacons = [];
    (W3.rings || []).forEach(M.drop); W3.rings = F.course.map(p => { const r = M.ring(RING_R); r.position.set(p.x, p.h, -p.y); r.rotation.y = -p.dir; W3.scene.add(r); return r; });
    if (!W3.ringLabel) { W3.ringLabel = M.label('Ring 1', '#1b1b1b', '#ffd23fe6'); W3.scene.add(W3.ringLabel); } W3.ringLabel.visible = true;
    W3.flat.forEach(o => o.visible = !ces); airportsFor(ces); placeSpot();
    W3.labels.forEach(lb => lb.position.y = (ces ? lb.userData.air.elev : 0) + 900); placeZones(ces, null);
    $('fly').classList.add('on'); const r = renderer(); $('fly').prepend(r.domElement); $('fly').prepend($('cesium')); $('cesium').after($('wxTint'));
    $('cesium').hidden = $('cesCredit').hidden = !ces;
    $('hTitle').textContent = m.name + ' · no fuel or repair bills';
    $('warpRow').innerHTML = [1, 2, 5, 20, 60, 120].map((w, i) => `<button data-w="${w}" aria-pressed="${w === 1}" title="Key ${i + 1}">${w}×</button>`).join('');
    $('pmRestart').textContent = 'Back to the runway';
    setRadarRanges(true); renderControls(); paintRings(); sendPresence(true); W3.camPos = null;
    const w0 = s0.problems.concat(s0.notes)[0]; if (w0) showWarn('amb', 'The Hangar warned: ' + w0 + ' See what happens!', 9);
    else showWarn('blu', 'Free fly: nothing costs money here. Fly all 12 rings in order to earn ' + money(RING_PAY) + ' and a course time, or meet classmates in the air.', 7);
    return;
  }
  $('pmRestart').textContent = 'Restart this flight'; setRadarRanges(false);
  if (W3.rings) { W3.rings.forEach(M.drop); W3.rings = []; } if (W3.ringLabel) W3.ringLabel.visible = false;
  const m = missionOf(mid), s = P.stats(G.build);
  if (!m) return;
  if (s.cost > budget()) return cantPay();
  if (DEMO && !DEMO_MISSIONS.has(m.id)) return toast('The demo has two short hops. Sign in to fly them all.');
  buildWorld(); drawGround(m);
  const a = AIR[m.legs[0]], b = AIR[m.legs[1]];
  const psi = Math.atan2(b.x - a.x, b.y - a.y);
  const ces = satOn(), gnd = ces ? a.elev : 0, q1 = spawnSpot(Object.assign({}, a, { rw: psi }));
  F = { ces, gnd, gndAhead: gnd, m, s, leg: 1, t: 0, live: true, ap: false, apAlt: Math.min(1500, s.F.ceil - 300), warp: 1, paused: false, ceilT: 0, log: [], logT: 0, events: new Set(), maxH: 0,
    st: { x: q1.x, y: q1.y, h: gnd, gnd, v: 0, gam: 0, psi, fuel: s.fuelKg, onGround: true, dist: 0, rpm: 0 }, c: { th: 0, aoa: s.inc, bank: 0, brake: false, gear: true, free: pilot() }, elev: 0, gamCmd: 0, rot: 0, gV: 0, gR: 0, last: {}, keys: {} };
  setWind(missionWx(m)); setupWx(m, false, undefined, testWx || undefined); recStart();
  M.drop(W3.plane);
  W3.plane = M.plane(G.build); W3.fg.add(W3.plane); F.gearT = 0; makeShadow(); resetTraffic();
  W3.beacons.forEach(M.drop); W3.beacons = [];
  m.legs.slice(1).forEach((id, i) => { const bc = M.beacon(i === m.legs.length - 2 ? 0xff5a36 : 0xffd23f); bc.position.set(AIR[id].x, ces ? AIR[id].elev : 0, -AIR[id].y); W3.scene.add(bc); W3.beacons.push(bc); });
  W3.flat.forEach(o => o.visible = !ces); airportsFor(ces); placeSpot();
  W3.labels.forEach(lb => lb.position.y = (ces ? lb.userData.air.elev : 0) + 900); placeZones(ces, AIR[m.legs[m.legs.length - 1]]);
  $('fly').classList.add('on'); const r = renderer(); $('fly').prepend(r.domElement); $('fly').prepend($('cesium')); $('cesium').after($('wxTint'));
  $('cesium').hidden = $('cesCredit').hidden = !ces;
  $('hTitle').textContent = m.name;
  $('warpRow').innerHTML = [1, 2, 5, 20, 60, 120].map((w, i) => `<button data-w="${w}" aria-pressed="${w === 1}" title="Key ${i + 1}">${w}×</button>`).join('');
  renderControls(); sendPresence(true);
  W3.camPos = null;
  F.path = []; F.pathT = -99; F.evAt = m.hop || m.legs.length === 2 ? 0.3 + Math.random() * 0.3 : -1; setupGhosts(m);
  if (TER.available && !ces && mapPref() !== 'chart') showWarn('amb', TER.failed ? 'Satellite map could not load, so this flight uses the chart map.' : 'Satellite map is still loading, so this flight uses the chart map.', 6);
  showWarn('blu', 'Throttle up with W, then hold ' + upKey() + ' to lift off at ' + Math.round(s.vStall * 1.25 * 3.6) + ' km/h', 6);
}
function target() { return F.free ? F.course[F.ring] : AIR[F.m.legs[F.leg]]; }
const nearestAir = (x, y) => Object.values(AIR).reduce((b, a) => !b || Math.hypot(x - a.x, y - a.y) < Math.hypot(x - b.x, y - b.y) ? a : b, null);
function isLastLeg() { return F.leg === F.m.legs.length - 1; }
const warns = [];
function showWarn(cls, text, secs) { warns.push({ cls, text, until: performance.now() + secs * 1000 }); }
function endFlight(res, note) {
  if (!F || !F.live) return;
  if (F.free) { F.live = false; save(); sendPresence(true); return; }
  F.live = false; F.res = res;
  const st = F.st, s = F.s, success = res === 'success';
  const usedL = (s.fuelKg - st.fuel) / P.FUEL_KG_PER_L;
  const fuelBill = charge(usedL * fuelPrice(G.build), 'Fuel: ' + F.m.name);
  const rate = REPAIR[res] || (success && F.touch && F.touch.crash ? REPAIR.crash : success && F.touch && F.touch.gearUp ? REPAIR.belly : 0); // reached the airport, but on the plane's belly
  const repair = rate ? charge(Math.max(25, s.cost * rate), 'Repairs: ' + F.m.name) : 0;
  F.log.push({ d: st.dist / 1000, h: st.h, g: F.gnd || 0, v: st.v * 3.6, gs: (st.gs || 0) * 3.6, f: st.fuel / P.FUEL_KG_PER_L });
  const rec = { m: F.m.id, res, km: Math.round(st.dist / 1000), h: +(F.t / 3600).toFixed(2), fuel: Math.round(st.fuel / P.FUEL_KG_PER_L), used: Math.round(usedL), fuelBill, repair, hail: F.wx && F.wx.hail > 0 ? F.wx.hail : 0, wx: F.wx ? F.wx.sky + '/' + departId : '', b: describe(G.build), build: Object.assign({}, G.build), at: Date.now(), tr: thinLog(F.log, 30).map(p => [Math.round(p.d), Math.round(p.h), Math.round(p.v), Math.round(p.f)]) };
  if (success) rec.land = F.touch ? (F.touch.crash ? 'crash' : F.touch.gearUp ? 'belly' : landGrade(F.touch)) : 'auto';
  NET.logFlight(Object.assign({}, rec, { extra: { wx: rec.wx, land: rec.land, hail: rec.hail, tr: rec.tr } }));
  G.flights.push(rec); if (G.flights.length > 60) G.flights.splice(0, G.flights.length - 60);
  let bonus = 0;
  if (success) { G.proven = G.proven || {}; G.proven[F.m.id] = { build: Object.assign({}, G.build), at: Date.now(), h: +(F.t / 3600).toFixed(2) }; }
  F.unlocked = [];
  if (success && !G.done.includes(F.m.id)) {
    const before = ALLM.filter(m => flightOpen(m)).map(m => m.id);
    G.done.push(F.m.id); bonus = F.m.hop ? HOP_BONUS : MISSION_BONUS; earn(bonus, 'First finish: ' + F.m.name);
    if (paced()) F.unlocked.push(Q_PER_FLIGHT + ' more Ground school questions');
    for (const m of ALLM) if (flightOpen(m) && !before.includes(m.id)) F.unlocked.push((m.hop ? 'the ' : 'the mission ') + m.name + (m.hop ? ' hop' : ''));
  }
  // landing bonus: only for landing it yourself
  const grade = success ? landGrade(F.touch) : null;
  F.landPay = 0;
  if (grade) { F.landPay = LAND_PAY[grade]; earn(F.landPay, 'Landing (' + grade + '): ' + F.m.name); } // paid on every landing you fly yourself
  F.sets = success ? paySets() : [];
  if (success && F.m.hop) hopFinished();
  save(); sendPresence(true);
  showDebrief(res, note, bonus, rec);
}
function touchText(t) {
  if (!t) return 'The autopilot landed for you. Land it yourself next time for a landing bonus of up to ' + money(LAND_PAY.smooth) + '.';
  if (t.crash) return 'But it was a crash landing (' + t.sink.toFixed(1) + ' m/s sink): you made it, so the flight counts, but the plane needs repairs. When you see "Cleared to land", slow down, lower the nose gently and touch down at under 3 m/s sink, or press L.';
  if (t.gearUp) return 'But the wheels were still up: a belly landing on the ' + (t.kind === 'runway' ? 'runway' : 'grass') + ', so the belly and propeller need repairs. Lower the gear (G) next time.';
  const q = t.sink < 1.5 ? 'A smooth landing' : t.sink < 3 ? 'A firm landing' : 'A hard landing';
  return q + ' (' + t.sink.toFixed(1) + ' m/s sink)' + (t.kind === 'grass' ? ' on the grass beside the runway: it worked, but grass is bumpy and the brakes grip less.' : ' on the runway.');
}
function showDebrief(res, note, bonus, rec) {
  const st = F.st, s = F.s, success = res === 'success';
  const usedL = (s.fuelKg - st.fuel) / P.FUEL_KG_PER_L, km = st.dist / 1000;
  const per100 = km > 5 ? usedL / km * 100 : 0;
  const tips = {
    fuel: `You burned ${per100.toFixed(1)} L per 100 km and needed about ${Math.round((F.m.km - km) * per100 / 100)} L more. Try: a bigger tank, longer wings (less induced drag), less throttle at cruise, or cruising higher where the air is thinner (your best-range altitude was about ${est ? est.h : '?'} m).`,
    stall: `Your angle of attack went past ${P.A_STALL}°, the wing stalled and lift collapsed. Lower the nose to recover, and keep speed above ${Math.round(s.vStall * 3.6)} km/h. More wing area lowers stall speed.`,
    crash: F.hill ? `Real terrain rises well above sea level: the Cobequid Hills, the Appalachians in Maine and Québec. Your altitude is measured from sea level, so keep an eye on "m above ground". The autopilot keeps you at least 300 m above the hills.` : `You hit the ground descending too fast. A gentle landing needs a slow sink rate and speed close to stall speed.`,
    hypoxia: `Above ${s.F.ceil} m the air has too little oxygen for an unpressurized cabin. Stay lower, or buy a body with oxygen or pressurization.`,
    dark: `You flew for ${(F.t / 3600).toFixed(1)} h. Pilots may only work about 15 hours in a day, so the flight had to stop. Average speed needed: ${Math.round(F.m.km / DAY_H)} km/h. A faster cruise or a more powerful engine would help, but watch the fuel.`,
    belly: `The wheels were still up, so the plane slid on its belly: you walked away, but the propeller and belly need repairs. Lower the gear (G) before landing.`,
    ditch: `Good ditching: with the wheels up the plane skimmed along the water, slowed down and floated, and a boat towed it in. Landing on water with the wheels down makes them dig in and flip the plane, so raising the gear was right.`,
    flip: `With the wheels down they dug into the water and flipped the plane onto its back. If you must land on water, raise the gear (G), slow down close to stall speed and touch down gently, into the wind.`,
    field: `You glided down safely. That is good airmanship, but the mission needed you at the airport.`,
    wrong: `Wrong airport. Follow the magenta route and the orange beacon.`, quit: `Your parts are safe in the hangar.`, norun: `Lift grows with speed squared and with wing area, so a small or heavily loaded wing has to go faster before it can fly. The Hangar shows each plane's take-off run.`,
  };
  const C = CAUSE[res];
  $('dbBox').innerHTML = `<h2>${success ? (F.touch && F.touch.crash ? 'Made it, with a crash landing' : 'Mission complete!') : esc(C.title)}</h2>
    ${success && F.raceNote ? `<p class="raceNote">${F.raceNote}</p>` : ''}
    ${success ? `<p style="margin:0">You flew ${esc(F.m.name)} in ${F.m.hop ? fmtT(F.t) : (F.t / 3600).toFixed(1) + ' hours'} with ${Math.round(st.fuel / P.FUEL_KG_PER_L)} L to spare. ${esc(touchText(F.touch))}${F.landPay ? ' Landing bonus: <b style="color:var(--sun)">+' + money(F.landPay) + '</b>.' : ''}${bonus ? ' First-time bonus: <b style="color:var(--sun)">+' + money(bonus) + '</b>.' : ''}</p>${(F.sets || []).map(x => `<p class="unlk">${ico('unlock')} You finished ${x.name}! Bonus: +${money(SET_BONUS)}</p>`).join('')}${F.unlocked && F.unlocked.length ? `<p class="unlk">${ico('unlock')} Unlocked: ${F.unlocked.map(esc).join(' · ')}</p>` : ''}` : `<p style="margin:0">${esc(note || '')} ${esc(tips[res] || '')}</p>`}
    <div class="res">${[[Math.round(km) + ' km', 'Distance flown'], [Math.round(usedL) + ' L', 'Fuel used'], [per100 ? per100.toFixed(1) + ' L' : '–', 'Per 100 km'], [Math.round(F.maxH) + ' m', 'Highest altitude'], [(F.t / 3600).toFixed(1) + ' h', 'Flight time']].map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
    ${!success && F.wx && F.t - F.wx.lastIn < 60 ? '<p class="tip" style="margin:0">⛈ You were in a thunderstorm. Its updrafts and downdrafts can be stronger than a small plane can climb, and the bumps can stall the wing. Pilots stay about 20 km away and fly around storms.</p>' : ''}
    <div class="tip">Bills: fuel ${money(rec.fuelBill)} (${rec.used} L at $${fuelPrice(G.build).toFixed(2)}/L)${rec.repair ? ' · repairs ' + money(rec.repair) : ''}${rec.hail ? ' · hail damage ' + money(rec.hail) + ' (already paid)' : ''}. ${rec.fuelBill + rec.repair > 0 ? 'Your budget is now ' + money(budget()) + '.' : ''}${G.spent >= G.earned && (rec.fuelBill + rec.repair) > 0 ? ' Bills never drop you below the ' + money(START) + ' starting budget.' : ''}</div>
    ${success ? '' : '<p class="dim" style="margin:0;font-size:14px">Your plane is back in the hangar, undamaged.</p>'}
    <div class="row2"><button class="go" id="dbAgain">${success ? (F.m.hop ? 'Pick another flight' : 'Next mission') : 'Try again'}</button><button id="dbHangar">Back to the hangar</button><button id="dbSchool">Ground school</button></div>
    ${km >= 2 && F.log.length >= 3 ? `<details class="dbMore"><summary>${ico('chart')} See your flight graphs (altitude, speed, fuel)</summary><div class="charts" id="dbCharts"></div></details>` : ''}`;
  $('debrief').classList.add('on');
  const more = $('dbBox').querySelector('.dbMore'), logNow = F.log, tankL = s.T.L;
  if (more) more.addEventListener('toggle', () => { if (more.open && !more.dataset.drawn) { more.dataset.drawn = 1; drawFlightCharts($('dbCharts'), logNow, { tank: tankL, end: success ? '' : res }); } });
  $('dbAgain').onclick = () => { closeFlight(); const i = MISSIONS.findIndex(m => m.id === F.m.id); if (success && F.m.hop) show('missions'); else if (success && i < MISSIONS.length - 1) { selMission = MISSIONS[i + 1].id; mTab = 'long'; show('missions'); } else startFlight(F.m.id); };
  $('dbHangar').onclick = () => { closeFlight(); show('hangar'); };
  $('dbSchool').onclick = () => { closeFlight(); show('school'); };
  $('dbAgain').focus();
}
// ---------- Flight graphs for the debrief ----------
function thinLog(L, n) { if (L.length <= n) return L.slice(); const out = []; for (let i = 0; i < n; i++) out.push(L[Math.round(i * (L.length - 1) / (n - 1))]); return out; }
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1)))), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; }
function drawFlightCharts(box, L, o) {
  if (!box) return;
  if (!L || L.length < 2) { box.innerHTML = '<p class="dim">The flight was too short to graph.</p>'; return; }
  const charts = [
    { title: 'Altitude', unit: 'm', note: 'Climb, cruise and descent. The brown area is the ground below you.', series: [{ k: 'h', c: '#ffd23f', n: 'altitude above sea level' }], ground: true },
    { title: 'Speed', unit: 'km/h', note: 'The gap between the lines is the wind: ground speed above airspeed means a tailwind, below means a headwind.', series: [{ k: 'v', c: '#7cc8ff', n: 'airspeed' }, { k: 'gs', c: '#ff9f5a', n: 'ground speed', dash: true }] },
    { title: 'Fuel left', unit: 'L', note: 'A steeper slope burns more fuel per kilometre. Climbing is the steepest part.', series: [{ k: 'f', c: '#5fe08a', n: 'fuel in the tank' }], max: o.tank },
  ];
  box.innerHTML = charts.map((c, i) => `<figure class="fchart"><figcaption><b>${c.title} <small class="dim">(${c.unit})</small></b> <span class="lg">${c.series.map(x => `<span><i style="background:${x.c}${x.dash ? ';opacity:.8' : ''}"></i>${x.n}</span>`).join('')}</span></figcaption><svg id="fc${i}" role="img" aria-label="${c.title} over distance flown"></svg><small class="dim">${c.note}</small></figure>`).join('');
  const dMax = niceMax(Math.max(1, ...L.map(p => p.d)));
  charts.forEach((c, i) => {
    const svg = $('fc' + i), W = Math.max(260, svg.clientWidth || 560), H = 130, l = 46, r = 8, t = 8, b = 22;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H);
    const yMax = c.max || niceMax(Math.max(10, ...L.map(p => Math.max(...c.series.map(x => p[x.k] || 0)))));
    const X = d => l + d / dMax * (W - l - r), Y = v => H - b - clamp(v / yMax, 0, 1.05) * (H - t - b);
    let g = '';
    for (let k = 0; k <= 4; k++) { const v = yMax * k / 4, y = Y(v); g += `<line x1="${l}" x2="${W - r}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${l - 5}" y="${y + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity=".7">${Math.round(v).toLocaleString()}</text>`; }
    for (let k = 0; k <= 4; k++) { const d = dMax * k / 4; g += `<text x="${X(d)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === 4 ? 'end' : 'middle'}" font-size="11" fill="currentColor" opacity=".7">${dMax < 10 ? +d.toFixed(1) : Math.round(d)}${k === 4 ? ' km' : ''}</text>`; }
    if (c.ground) g += `<path d="M${X(L[0].d)},${Y(0)} ${L.map(p => `L${X(p.d).toFixed(1)},${Y(p.g || 0).toFixed(1)}`).join(' ')} L${X(L[L.length - 1].d)},${Y(0)}Z" fill="#8a6a43" opacity=".55"/>`;
    for (const x of c.series) g += `<polyline fill="none" stroke="${x.c}" stroke-width="2.5"${x.dash ? ' stroke-dasharray="6 4"' : ''} stroke-linejoin="round" points="${L.map(p => X(p.d).toFixed(1) + ',' + Y(p[x.k] || 0).toFixed(1)).join(' ')}"/>`;
    if (o.end) { const p = L[L.length - 1], k = c.series[0].k; g += `<g transform="translate(${X(p.d)},${Y(p[k] || 0)})"><path d="M-5,-5L5,5M5,-5L-5,5" stroke="#ff6b6b" stroke-width="3"/></g>`; }
    svg.innerHTML = g;
  });
}
function closeFlight() { clearGhosts(); if ($('fev')) $('fev').remove(); $('pauseMenu').classList.remove('on'); $('debrief').classList.remove('on'); $('fly').classList.remove('on'); if (F) F.live = false; }

// ---------- My spot: a place each student picks on the map (their house, school...), saved on this computer only ----------
let spotKept; // read from storage once; the flight screen asks many times a second
const readSpot = () => { try { const v = JSON.parse(localStorage.getItem('ept-spot') || 'null'); return v && isFinite(v.lon) && isFinite(v.lat) ? v : null; } catch (e) { return null; } };
const getSpot = () => spotKept === undefined ? spotKept = readSpot() : spotKept;
addEventListener('storage', e => { if (e.key === 'ept-spot') spotKept = undefined; });
const putSpot = v => { spotKept = v || null; try { v ? localStorage.setItem('ept-spot', JSON.stringify(v)) : localStorage.removeItem('ept-spot'); } catch (e) { } };
const spotXY = sp => { const [x, y] = toXY(sp.lon, sp.lat); return { x, y }; };
let SM = null;
function spotInfo() {
  const sp = getSpot();
  if (!sp) { $('smInfo').textContent = 'Search for an address, or click the map to drop your pin.'; return; }
  const p = spotXY(sp), a = nearestAir(p.x, p.y);
  $('smInfo').textContent = (sp.name || 'My spot') + ' is saved. Nearest airport: ' + a.name + ', ' + Math.round(dist(p, a) / 1000) + ' km away. In flight it is a pink beacon.';
}
function openSpotMap() {
  if (SM) return;
  const flying = F && F.live && $('fly').classList.contains('on'), was = flying ? F.paused : false;
  if (flying) { F.paused = true; for (const k in KEYS) KEYS[k] = false; }
  const sp = getSpot(), host = $('smHost'); host.innerHTML = '';
  $('smName').value = sp ? sp.name || '' : '';
  $('spotMap').hidden = false;
  const plane = flying ? (([lon, lat]) => ({ lon, lat, hdg: F.st.psi }))(fromXY(F.st.x, F.st.y)) : null;
  $('smHead').textContent = flying ? 'Map' : 'My spot'; $('smDone').textContent = flying ? 'Back to flying' : 'Done';
  SM = makeMap(host, {
    spot: sp, plane, route: flying && !F.free ? F.m.legs.map(a => [AIR[a].lon, AIR[a].lat]) : null, bounds: BB,
    airports: Object.values(AIR).map(a => ({ lon: a.lon, lat: a.lat, name: a.name, code: a.code })), towns: TOWNS.map(([name, lon, lat]) => ({ name, lon, lat })),
    style: lsGet('bf-mapstyle', TER.available && !TER.failed ? 'sat' : 'road'), onStyle: v => lsSet('bf-mapstyle', v),
    sat: () => TER.tiles(), roadTiles: CFG.roadTiles, lookup: TER.ready ? q => TER.lookup(q) : null,
    chart: (ctx, proj, W, H, z, names) => {
      drawGeo(ctx, proj, { W, H, water: '#a9cfe0', land: '#efe6cc', border: '#8a7f6a', coast: '#5f8fa8', rivers: z > 9 ? 3 : 2 });
      if (names) { ctx.textBaseline = 'middle'; const ports = Object.values(AIR); // a town beside an airport is named by the airport's sign
         for (const [n, lo, la, sz] of TOWNS) { const [x, y] = proj(lo, la); if (x < -50 || y < -20 || x > W + 50 || y > H + 20 || (sz < 2 && z < 6.8) || ports.some(a => { const q = proj(a.lon, a.lat); return Math.abs(q[0] - x) < 90 && Math.abs(q[1] - y) < 26; })) continue; ctx.fillStyle = '#5a4a3a'; ctx.beginPath(); ctx.arc(x, y, 2 + sz, 0, 7); ctx.fill(); ctx.font = '600 ' + (12 + sz * 2) + 'px B612, sans-serif'; ctx.fillText(n, x + 6, y - 9); } }
    },
    // clicking the map keeps the name you gave your spot; "Make this my spot" uses the place that was found
    onPick: (lon, lat, found) => { const name = $('smName').value.trim() || (found || 'Home').slice(0, 24); $('smName').value = name; putSpot({ lon: +lon.toFixed(5), lat: +lat.toFixed(5), name }); SM.setSpot(lon, lat, name); spotInfo(); },
  });
  SM.was = was; SM.flying = flying;
  spotInfo();
}
function closeSpotMap() {
  if (!SM) return;
  try { SM.close(); } catch (e) { }
  $('smHost').innerHTML = ''; $('spotMap').hidden = true;
  if (SM.flying && F && F.live) F.paused = SM.was;
  SM = null; placeSpot();
  if (screen === 'missions') renderMissions(); if (screen === 'free') renderFree();
}
$('smDone').onclick = closeSpotMap;
$('smClear').onclick = () => { putSpot(null); if (SM) SM.setSpot(null); $('smName').value = ''; spotInfo(); };
$('smName').oninput = () => { const sp = getSpot(); if (!sp) return; sp.name = $('smName').value.trim() || 'Home'; putSpot(sp); if (SM) SM.setSpot(sp.lon, sp.lat, sp.name); spotInfo(); };
addEventListener('keydown', e => { if (SM && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (!SM.esc()) closeSpotMap(); } }, true);
$('mapBtn').onclick = openSpotMap;
// In flight: a slim pink beacon over your spot, with its name and distance
function placeSpot() {
  if (!W3.built) return;
  const sp = getSpot();
  if (!W3.spotObj) {
    const g = new T.Group(), col = 0xff3fa4;
    const beam = new T.Mesh(new T.CylinderGeometry(14, 14, 1600, 6, 1, true), new T.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, side: T.DoubleSide, depthWrite: false }));
    beam.position.y = 800; g.add(beam);
    const ring = new T.Mesh(new T.TorusGeometry(70, 9, 4, 12), new T.MeshBasicMaterial({ color: col })); ring.rotation.x = Math.PI / 2; ring.position.y = 120; g.add(ring); g.userData.ring = ring;
    const lb = M.label('My spot', '#ffffff', '#c2187fe6'); lb.position.y = 260; g.add(lb); g.userData.lb = lb;
    W3.scene.add(g); W3.spotObj = g;
  }
  const g = W3.spotObj; g.visible = !!sp; if (!sp) return;
  const p = spotXY(sp); g.userData.x = p.x; g.userData.y = p.y; g.userData.name = sp.name || 'My spot'; g.userData.gy = undefined;
  g.position.set(p.x, 0, -p.y);
}
function updateSpot(rt) {
  const g = W3.spotObj; if (!g || !g.visible) return;
  if (F.ces) { if (g.userData.gy === undefined) { const [lo, la] = fromXY(g.userData.x, g.userData.y), h = TER.heightAt(lo, la); if (h !== undefined) g.userData.gy = h; } g.position.y = g.userData.gy || 0; } else g.position.y = 0;
  g.userData.ring.rotation.z = rt * 0.8;
  const d = Math.hypot(F.st.x - g.userData.x, F.st.y - g.userData.y);
  g.userData.lb.userData.setText(g.userData.name + ' · ' + (d < 2000 ? Math.round(d / 10) * 10 + ' m' : Math.round(d / 1000) + ' km'));
  if (d < 600 && F.st.h - (g.userData.gy || 0) < 1500 && !F.events.has('spot')) { F.events.add('spot'); showWarn('blu', 'You flew over ' + g.userData.name + '!', 4); }
}

// Controls
const KEYS = {};
const keyName = e => { const k = String(e.key || ''); return k.length === 1 ? k.toLowerCase() : k; }; // 'W' and 'w' are one key, so Shift or Caps Lock can't leave the throttle stuck
addEventListener('keydown', e => {
  if (!F || !F.live || !$('fly').classList.contains('on') || SM) return;
  if (e.ctrlKey || e.metaKey || e.altKey || (e.target.matches && e.target.matches('textarea,input:not([type=checkbox]):not([type=radio]):not([type=range])'))) return; // browser shortcuts and typing
  const k = keyName(e);
  if (F.evOpen) return;
  if (k === 'Escape') { e.preventDefault(); return pauseMenu(!$('pauseMenu').classList.contains('on')); }
  if ($('pauseMenu').classList.contains('on')) return;
  KEYS[k] = true;
  if (k.startsWith('Arrow') || k === ' ') e.preventDefault();
  if (e.repeat) return; // a key held down: throttle and steering read KEYS, everything below happens once per press
  if (k === 'c') W3.camMode = (W3.camMode + 1) % 3;
  if (k === 'm') { e.preventDefault(); return openSpotMap(); }
  if (k === 'p') F.paused = !F.paused;
  if (k === 'n') { SND.setMuted(!SND.muted); sndBtn(); }
  if (F.paused) return; // the plane's controls wait until the flight goes on
  if (k === 'a') toggleAP();
  if (k === 'l') tryLand();
  if (k === 'g') toggleGear();
  if (k >= '1' && k <= '6') setWarp([1, 2, 5, 20, 60, 120][+k - 1]);
});
addEventListener('keyup', e => { KEYS[keyName(e)] = false; });
addEventListener('blur', () => { for (const k in KEYS) KEYS[k] = false; });
document.querySelectorAll('#touch button').forEach(b => {
  b.addEventListener('pointerdown', e => { e.preventDefault(); KEYS[b.dataset.k] = true; });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => KEYS[b.dataset.k] = false);
});
function holdBtn(id, key) { const b = $(id); b.addEventListener('pointerdown', () => KEYS[key] = true); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => KEYS[key] = false); }
holdBtn('thUp', 'w'); holdBtn('thDn', 's');
$('apBtn').onclick = toggleAP;
$('apUp').onclick = () => { if (F) F.apAlt = Math.min(F.apAlt + 500, 15000); };
$('apDn').onclick = () => { if (F) F.apAlt = Math.max(F.apAlt - 500, 300); };
$('camBtn').onclick = () => W3.camMode = (W3.camMode + 1) % 3;
$('landBtn').onclick = tryLand;
$('gearBtn').onclick = toggleGear;
function pauseMenu(open) {
  if (!F || !F.live) return;
  $('pauseMenu').classList.toggle('on', open); F.paused = open;
  for (const k in KEYS) KEYS[k] = false;
  if (open) { $('pmHead').textContent = F.m.name; $('pmTitle').textContent = (F.free ? 'Free fly' : F.m.legs.map(x => AIR[x].name).join(' → ')) + ' · ' + Math.round((F.st.dist || 0) / 1000) + ' km flown'; $('pmTest').innerHTML = TP.pauseButtons(); keyGuide(); $('pmResume').focus(); }
}
$('menuBtn').onclick = () => pauseMenu(true);
$('pmResume').onclick = () => pauseMenu(false);
$('pmMap').onclick = () => { pauseMenu(false); openSpotMap(); }; // the map pauses the flight itself, and resumes it when closed
$('pmRestart').onclick = () => { if (F.free) { pauseMenu(false); return respawnFree('Back on the runway.'); } const id = F.m.id; pauseMenu(false); endFlight('quit', ''); closeFlight(); startFlight(id); };
$('pmHangar').onclick = () => { pauseMenu(false); endFlight('quit', ''); closeFlight(); show('hangar'); };
function toggleGear() {
  if (!F || !F.live) return;
  if (F.st.onGround) { showWarn('amb', 'The gear stays down on the ground.', 2); return; }
  F.c.gear = !F.c.gear;
  showWarn('blu', F.c.gear ? 'Gear down: more drag, ready to land' : 'Gear up: less drag, so you fly faster on less fuel', 3);
  renderControls();
}
$('warpRow').addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) setWarp(+b.dataset.w); });
$('rZoom').onclick = () => { RADAR.i = (RADAR.i + 1) % RADAR.ranges.length; };
function toggleAP() {
  if (!F) return;
  if (!G.build.ap) { showWarn('amb', 'No autopilot fitted. Buy one in the Hangar.', 3); return; }
  if (F.st.onGround) { showWarn('amb', 'Take off first, then engage the autopilot.', 3); return; }
  F.ap = !F.ap; if (F.ap) F.apAlt = Math.round(clamp(F.st.h, 300, 15000) / 100) * 100; else { F.gamCmd = F.st.gam; F.elev = 0; F.c.trim = undefined; if (F.warp > 5) setWarp(5); }
  renderControls();
}
function setWarp(w) {
  if (!F) return;
  if (w > 5 && !F.ap) { showWarn('amb', 'Time speeds above 5× need the autopilot on.', 3); w = 5; }
  F.warp = w; renderControls();
}
function renderControls() {
  if (!F) return;
  document.querySelectorAll('#warpRow button').forEach(b => { b.setAttribute('aria-pressed', +b.dataset.w === F.warp); b.disabled = +b.dataset.w > 5 && !F.ap; });
  $('apBtn').setAttribute('aria-pressed', F.ap); $('apBtn').disabled = !G.build.ap;
  $('gearBtn').setAttribute('aria-pressed', F.c.gear !== false); $('gearBtn').textContent = F.c.gear === false ? 'Gear: up' : 'Gear: down';
  $('apUp').disabled = $('apDn').disabled = !F.ap;
}
function landable() {
  const st = F.st; if (st.onGround) return null;
  const t = F.free ? nearestAir(st.x, st.y) : target(); if (!F.free && !isLastLeg()) return null;
  const d = Math.hypot(st.x - t.x, st.y - t.y);
  if (d > 6000) return null;
  // Only on a real approach: after a real flight (a minute or more in the air), not around the airport you just left
  // (unless you flew well away from it or have been up for three minutes), heading toward the airport or already over it.
  if ((F.airT || 0) < LAND_AFTER) return null;
  const dep = F.dep || { x: F.st.x, y: F.st.y }, home = Math.hypot(t.x - dep.x, t.y - dep.y) < 6000;
  if (home && (F.maxAway || 0) < 8000 && (F.airT || 0) < 180) return null;
  const toward = d < 2000 || Math.cos(Math.atan2(t.x - st.x, t.y - st.y) - st.psi) > 0.5;
  if (!toward) return null;
  // free fly: you're coming down (descending, below 600 m above the ground) near an airport
  if (F.free && (st.v * Math.sin(st.gam) > -1 || st.h - F.gnd > 600)) return null;
  const vmax = Math.max(2.4 * F.s.vStall, 75);
  if (F.c.gear === false) return 'Lower the landing gear first: press G';
  if (st.h - F.gnd > 1500) return 'Descend below 1500 m above the ground to land';
  if (st.v > vmax) return 'Slow below ' + Math.round(vmax * 3.6) + ' km/h to land';
  return 'ok';
}
function tryLand() { if (!F || !F.live || F.paused) return; const l = landable(); if (l === 'ok' && F.free) return freeTouchdown({ kind: 'runway', air: nearestAir(F.st.x, F.st.y) }); if (l === 'ok') endFlight('success'); else if (l) showWarn('amb', l, 3); }

function freeTouchdown(surf) {
  surf = surf && surf.kind ? surf : { kind: surf ? 'runway' : 'land', air: surf || null };
  const st = F.st, a = surf.air; F.airT = 0; F.dep = null; F.maxAway = 0; st.onGround = true; st.gam = 0; st.h = F.gnd; st.gnd = F.gnd; F.rot = 0; F.c.aoa = F.s.inc; F.ap = false; if (F.warp > 1) F.warp = 1; renderControls();
  showWarn('blu', surf.kind === 'runway' ? 'Landed on the runway at ' + a.name + '. Brake with B, or throttle up to take off again.'
    : surf.kind === 'grass' ? 'Landed on the grass beside the runway at ' + a.name + '. Bumpy, and the brakes grip less on grass. Throttle up to take off again.'
    : 'Landed in a field. Rough ground: in a mission that costs a small repair bill. Throttle up to take off again.', 6);
}
// A landing only counts after a real flight (at least a minute in the air), and only once the plane has stopped.
const LAND_AFTER = 60;
// Landing it yourself pays every time: the better the landing, the more.
const LAND_PAY = { smooth: 50, firm: 35, hard: 20 };
const landGrade = t => !t || t.gearUp || t.crash ? null : t.sink < 1.5 ? 'smooth' : t.sink < 3 ? 'firm' : 'hard';
function bounce() { const st = F.st; st.onGround = true; st.gam = 0; st.h = F.gnd; st.gnd = F.gnd; if (!F.events.has('bounce')) { F.events.add('bounce'); showWarn('amb', 'The wheels touched the runway again. Keep your speed up and hold ' + upKey() + ' to lift off.', 4); } }
function startRollout(surf, sink) {
  const st = F.st, c = F.c; bounce(); F.rot = 0; c.aoa = F.s.inc; c.th = 0; F.ap = false; F.rolling = { at: F.t };
  if (F.warp > 1) F.warp = 1; renderControls();
  const where = surf.air ? (surf.kind === 'runway' ? 'on the runway at ' : 'on the grass at ') + surf.air.name : 'in a field';
  showWarn('blu', 'Touchdown ' + where + '! Throttle is at idle: hold B to brake to a full stop.', 6);
}
function finishRollout() {
  const st = F.st, surf = surfaceAt(st.x, st.y), near = surf.air, t = target();
  if (F.touch) F.touch.kind = surf.kind === 'water' ? 'grass' : surf.kind;
  if (near) endFlight(near === t && isLastLeg() ? 'success' : 'wrong', near === t ? '' : 'You landed at ' + near.name + '.');
  else endFlight('field', 'You stopped in a field ' + Math.round(Math.hypot(st.x - t.x, st.y - t.y) / 1000) + ' km from ' + t.name + '.');
}
// ---------- Flying style: Pilot (like a real yoke: ↓ pulls the nose up, full rolls and loops) or Simple (↑ climbs, gentle banks) ----------
let flyMode = (() => { try { return localStorage.getItem('bf-flymode') || 'pilot'; } catch (e) { return 'pilot'; } })();
const pilot = () => flyMode !== 'simple';
const upKey = () => pilot() ? '↓' : '↑'; // the key that raises the nose
function setFlyMode(m) {
  flyMode = m === 'simple' ? 'simple' : 'pilot'; lsSet('bf-flymode', flyMode);
  if (F && F.live) { F.c.free = pilot(); F.elev = 0; F.c.trim = undefined; F.gamCmd = clamp(F.st.gam, -0.43, F.s.hd.gamMax); if (!pilot()) { F.c.bank = clamp(Math.atan2(Math.sin(F.c.bank), Math.cos(F.c.bank)), -1.2, 1.2); } }
  keyGuide();
}
function keyGuide() {
  const p = pilot();
  document.querySelectorAll('.kPitch').forEach(e => e.innerHTML = p ? '<kbd>↓</kbd> pull: nose up · <kbd>↑</kbd> push: nose down' : '<kbd>↑</kbd>/<kbd>↓</kbd> climb / descend');
  document.querySelectorAll('.kRoll').forEach(e => e.innerHTML = p ? '<kbd>←</kbd>/<kbd>→</kbd> roll (hold to keep rolling)' : '<kbd>←</kbd>/<kbd>→</kbd> bank to turn');
  const pm = $('pmMode'); if (pm) pm.innerHTML = `<div class="pmRow"><span>Controls</span><span class="swWrap"><span class="swL${p ? '' : ' on'}">Simple</span><input type="checkbox" class="swi" role="switch" id="pmModeSw" aria-label="Pilot controls"${p ? ' checked' : ''}><span class="swL${p ? ' on' : ''}">Pilot</span></span></div><p class="pmHint">${p ? '↓ pulls the nose up, ↑ pushes it down, ←/→ roll all the way round.' : '↑ climbs, ↓ descends, ←/→ bank gently; the plane holds the climb you set.'}</p>`;
}
const flyModeButtons = () => `<button data-fmode="pilot" aria-pressed="${pilot()}" title="Like a real plane: pull back (↓) to raise the nose, push (↑) to lower it. Full rolls and loops.">Pilot</button><button data-fmode="simple" aria-pressed="${!pilot()}" title="Easier: ↑ climbs, ↓ descends, the plane holds the climb you set and banks gently.">Simple</button>`;
const flyModeRow = () => `<div class="maprow modeRow"><span>Controls</span>${flyModeButtons()}<small>${pilot() ? 'Pilot: like a real yoke. ↓ pulls the nose up, ↑ pushes it down; let go and the plane holds its trim. ←/→ roll, all the way over if you keep holding.' : 'Simple: ↑ climbs, ↓ descends and the plane holds the climb angle you set. ←/→ bank (how steeply depends on your plane) and it levels itself.'}</small></div>`;
document.addEventListener('change', e => { if (e.target.id === 'pmModeSw') setFlyMode(e.target.checked ? 'pilot' : 'simple'); });
document.addEventListener('click', e => { const b = e.target.closest('[data-fmode]'); if (!b) return; setFlyMode(b.dataset.fmode); if ($('brief').classList.contains('on')) renderBrief(); if (screen === 'free' && !(F && F.live)) renderFree(); });
keyGuide();
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
function stepFlight(rdt) {
  const st = F.st, c = F.c, s = F.s; F.lastRdt = rdt;
  if (F.paused) return; // nothing moves: no controls, weather or physics
  wxStep();
  // inputs (real time)
  if (KEYS.w) c.th = clamp(c.th + 0.6 * rdt, 0, 1);
  if (KEYS.s) c.th = clamp(c.th - 0.6 * rdt, 0, 1);
  if (KEYS.b) c.brake = true; else c.brake = false;
  if (F.ap) {
    if (KEYS.ArrowUp) F.apAlt = Math.min(15000, F.apAlt + 800 * rdt);
    if (KEYS.ArrowDown) F.apAlt = Math.max(300, F.apAlt - 800 * rdt);
    if (KEYS.ArrowLeft || KEYS.ArrowRight) { F.ap = false; F.gamCmd = st.gam; F.elev = 0; c.trim = undefined; if (F.warp > 5) F.warp = 5; renderControls(); showWarn('blu', 'Autopilot off: you have control', 2); }
  } else {
    const hd = s.hd, gLo = clamp(hd.gamMax, 0.35, 0.8); // handling worked out from the design (physics.js, handlingOf); gLo: steepest dive
    if (st.onGround) { // rotate on the runway: raise the nose up to 12° (the tail would hit the ground past that)
      const rmax = clamp(P.A_STALL - 1.5 - s.inc, 0, 12); // a steeply set wing needs (and allows) less nose-up on the runway
      const noseUp = pilot() ? KEYS.ArrowDown : KEYS.ArrowUp, noseDn = pilot() ? KEYS.ArrowUp : KEYS.ArrowDown;
      if (noseUp) F.rot = clamp(F.rot + 5 * rdt, 0, rmax);
      if (noseDn) F.rot = clamp(F.rot - 5 * rdt, 0, rmax);
      c.aoa = F.rot + s.inc; // the wing meets the air at its incidence plus however far you raise the nose
    } else if (pilot()) { // pilot: a spring-loaded yoke. Holding a key moves it further; let go and it springs back to trim.
      const want = KEYS.ArrowDown ? 1 : KEYS.ArrowUp ? -1 : 0;
      F.elev = (F.elev || 0) + clamp(want - (F.elev || 0), -(want ? 1.8 : 3) * rdt, (want ? 1.8 : 3) * rdt);
    } else { // simple: in the air ↑/↓ set the climb angle and the plane holds it
      if (KEYS.ArrowUp) F.gamCmd = clamp(F.gamCmd + hd.gamRate * rdt, -gLo, hd.gamMax);
      if (KEYS.ArrowDown) F.gamCmd = clamp(F.gamCmd - hd.gamRate * rdt, -gLo, hd.gamMax);
    }
    // Rolling comes from the design: span, weight, sweep and speed set the roll rate; long, heavy planes are also slow to start and stop rolling.
    const rollMax = P.rollRate(s, st.v), acc = rollMax / hd.rollT;
    const easeRoll = want => { F.rollV = (F.rollV || 0) + clamp(want - (F.rollV || 0), -acc * rdt, acc * rdt); return F.rollV; };
    // simple style: how far it banks. Past the normal 49° only with the speed to hold it, so a slow turn doesn't stall the wing.
    const room = Math.acos(clamp(1.2 * (s.vStall / Math.max(st.v, 1)) ** 2, 0, 1)), bMax = Math.min(hd.bankMax, Math.max(0.85, room));
    const bt = KEYS.ArrowLeft ? -bMax : KEYS.ArrowRight ? bMax : 0;
    if (st.onGround) { c.bank = 0; F.rollV = 0; if (KEYS.ArrowLeft) st.psi -= 0.25 * rdt; if (KEYS.ArrowRight) st.psi += 0.25 * rdt; }
    else if (pilot()) { // pilot: holding ←/→ keeps rolling, all the way round. Short wings roll faster. Let go: it stays, but a shallow bank slowly levels.
      const dir = KEYS.ArrowRight ? 1 : KEYS.ArrowLeft ? -1 : 0;
      const rv = easeRoll(dir * rollMax);
      if (dir || Math.abs(rv) > 0.02) c.bank = wrapA(c.bank + rv * rdt);
      else if (Math.abs(c.bank) < 0.5) c.bank -= clamp(c.bank, -hd.level * rdt, hd.level * rdt);
    }
    else { // simple: bank toward the design's limit while held (airliner about 33°, trainer 50°, fighter 65° or more); let go and it rolls level again on its own
      const e = bt - c.bank, k = rollMax * (bt ? 1 : 0.75);
      const want = Math.sign(e) * Math.min(k, Math.min(4, 1.2 / hd.rollT) * Math.abs(e), Math.sqrt(1.2 * acc * Math.abs(e))); // start stopping the roll in time, so heavy planes don't swing past
      c.bank += easeRoll(want) * rdt;
    }
  }
  // Turbulence: random up/down gusts and rolling bumps (real time, so time-warp flying stays calm).
  // Gusts are stronger near the ground; how much they push the plane depends on its design (wing loading, span).
  if (!st.onGround) {
    const W = F.wx || {}, storm = W.in === 2 ? 4 : W.in ? 2.8 : W.near && W.near.d < 3000 ? 1.6 : 1; // thunderstorms are very rough inside and close by
    const calm = F.warp > 5 ? 0 : P.WIND.turb * storm * (1 + 0.2 * (W.rain || 0)), agl = st.h - F.gnd, sig = (agl < 1500 ? 0.6 : agl < 3500 ? 0.4 : 0.25) * calm;
    const rn = () => { let u = 0; for (let i = 0; i < 6; i++) u += Math.random(); return (u - 3) / 0.707; };
    F.gV += -F.gV / 1.6 * rdt + sig * Math.sqrt(2 * rdt / 1.6) * rn();
    F.gR += -F.gR / 1.0 * rdt + 0.06 * s.rollAg * calm * Math.sqrt(2 * rdt) * rn();
    if (st.v > s.vMax) c.bank += Math.sin(performance.now() / 28) * Math.min(0.03, 0.12 * (st.v / s.vMax - 1)); // too fast for a light body: it shakes
    st.gustA = Math.atan2(F.gV, Math.max(st.v, 10)) * 180 / Math.PI;
    c.bank = c.free ? wrapA(c.bank + F.gR * rdt) : clamp(c.bank + F.gR * rdt, -1.3, 1.3);
  } else st.gustA = 0;
  const simDt = Math.min(rdt, 0.1) * F.warp, n = Math.ceil(simDt / 0.02), dt = simDt / n;
  let out;
  if (F.ces && !st.onGround) { // real terrain: ground under the plane and the highest point just ahead
    const [lo, la] = fromXY(st.x, st.y), g = TER.heightAt(lo, la); if (g !== undefined) F.gnd = g;
    let ga = F.gnd;
    for (const d of [1500, 4000]) { const [l2, a2] = fromXY(st.x + Math.sin(st.psi) * d, st.y + Math.cos(st.psi) * d), h2 = TER.heightAt(l2, a2); if (h2 !== undefined) ga = Math.max(ga, h2); }
    F.gndAhead = ga;
  }
  const apFloor = F.ces ? F.gndAhead + 300 : 0; // the autopilot never holds an altitude below 300 m above the hills
  for (let i = 0; i < n && F.live; i++) {
    if (F.ap && !st.onGround) { const t = target(), brg = Math.atan2(t.x - st.x, t.y - st.y), cross = P.windOn(st.h, brg).cross; P.autopilot(s, st, c, Math.max(F.apAlt, apFloor), brg - Math.asin(clamp(cross / Math.max(st.v, 20), -0.6, 0.6)), dt); }
    if (!F.ap && !st.onGround) { if (c.free) P.elevator(s, st, c, F.elev || 0, dt); else P.pitchHold(s, st, c, F.gamCmd, dt); }
    const vz = st.v * Math.sin(st.gam), wasGround = st.onGround;
    out = P.step(s, st, c, dt);
    if (wasGround && !st.onGround) {
      F.gamCmd = 5 * Math.PI / 180;
      if (F.rolling) { F.rolling = null; F.touch = null; showWarn('blu', 'Touch-and-go: you are flying again.', 3); }
      else if (!F.airAt) { F.airAt = performance.now(); onTakeoff(); showWarn('blu', (pilot() ? 'Airborne! Ease off ↓ and let the nose settle into a gentle climb. Press G to raise the landing gear.' : 'Airborne! ↑/↓ set your climb angle. Press G to raise the landing gear.'), 5); }
    }
    if (!F.dep) F.dep = { x: st.x, y: st.y };
    if (!st.onGround) F.maxAway = Math.max(F.maxAway || 0, Math.hypot(st.x - F.dep.x, st.y - F.dep.y));
    if (!st.onGround) { F.airT = (F.airT || 0) + dt; if (F.wx && F.wx.vz) st.h += F.wx.vz * dt; wxHail(dt); } // storm updrafts and downdrafts move the whole plane
    st.gx = st.v * Math.cos(st.gam) * Math.sin(st.psi) + (out.wx || 0); st.gy = st.v * Math.cos(st.gam) * Math.cos(st.psi);
    if (F.rolling && st.onGround && st.v < 1) { finishRollout(); break; }
    F.t += dt; F.maxH = Math.max(F.maxH, st.h); if (!st.onGround) flyTrack(st, dt);
    if (F.path && F.t - F.pathT >= 3) { F.pathT = F.t; F.path.push([Math.round(F.t), Math.round(st.x), Math.round(st.y), Math.round(st.h), +st.psi.toFixed(2)]); }
    if ((F.logT += dt) > 20 || !F.log.length) { F.logT = 0; F.log.push({ d: st.dist / 1000, h: st.h, g: F.gnd || 0, v: st.v * 3.6, gs: (st.gs || 0) * 3.6, f: st.fuel / P.FUEL_KG_PER_L }); }
    // checkpoint (round trip)
    const t = target();
    if (!F.free && !isLastLeg() && Math.hypot(st.x - t.x, st.y - t.y) < 5000) { F.leg++; showWarn('blu', 'Checkpoint ' + t.name + '! Now head for ' + target().name, 5); if (F.warp > 5) F.warp = 5; renderControls(); }
    if (F.free && !st.onGround && st.h <= F.gnd) {
      st.h = F.gnd; const sink = -vz;
      const surf = surfaceAt(st.x, st.y), soft = sink < 3 && st.v < 1.5 * s.vStall;
      if (surf.kind === 'water' && soft) respawnFree(c.gear === false ? 'Ditched in the water with the wheels up: the plane skimmed, slowed and floated. Good choice. In a mission, a boat tow and drying out the engine cost repairs.' : 'Splash! The wheels caught the water and flipped the plane over. Raise the gear (G) before landing on water. No charge in free fly: back to the runway.');
      else if (surf.kind === 'water') respawnFree('Hit the water at ' + Math.round(sink) + ' m/s. Water is hard at speed! No charge in free fly: back to the runway.');
      else if (sink < 4 && st.v < Math.max(2.4 * s.vStall, 75) && c.gear !== false) { if ((F.airT || 0) < LAND_AFTER) bounce(); else freeTouchdown(surf); }
      else respawnFree(c.gear === false && sink < 4 ? 'Belly landing with the gear up! No charge in free fly: back to the runway.' : 'Crashed at ' + Math.round(sink) + ' m/s. No charge in free fly: back to the runway.');
      break;
    }
    if (F.free && F.course && !st.onGround) {
      const r = F.course[F.ring], d = Math.hypot(st.x - r.x, st.y - r.y, st.h - r.h);
      if (d < RING_R + 8) {
        if (F.ring === 0) { F.ringT0 = F.t; showWarn('blu', 'Clock started! Ring 2 next.', 3); }
        F.ring++;
        if (F.ring >= F.course.length) {
          const t = F.t - F.ringT0, best = G.course && G.course.t;
          if (!best || t < best) { G.course = { t: Math.round(t), b: Object.assign({}, G.build), at: Date.now() }; save(); }
          earn(RING_PAY, 'Ring course'); save(); renderTop(); // paid every time
          if (!DEMO) NET.logEvent('ring', { secs: Math.round(t) });
          showWarn('blu', 'Course complete in ' + fmtT(t) + '!' + ' +' + money(RING_PAY) + '.' + (best && t >= best ? ' Your best is ' + fmtT(best) + '.' : ' New personal best!') + ' Ring 1 to go again.', 7);
          F.ring = 0; F.ringT0 = null;
        } else if (F.ring > 1) showWarn('blu', r.name + ' ✓', 1.2);
        paintRings();
      }
    }
    if (!st.onGround && st.h <= F.gnd) {
      st.h = F.gnd;
      const sink = -vz, surf = surfaceAt(st.x, st.y), near = surf.air, gearUp = c.gear === false;
      const gentle = sink < 4 && st.v < Math.max(2.4 * s.vStall, 75), soft = sink < 3 && st.v < 1.5 * s.vStall;
      F.touch = { kind: surf.kind, sink, gearUp };
      const flown = (F.airT || 0) >= LAND_AFTER;
      if (surf.kind === 'water' && soft) endFlight(gearUp ? 'ditch' : 'flip', 'You came down in the water ' + Math.round(Math.hypot(st.x - target().x, st.y - target().y) / 1000) + ' km from ' + target().name + '.');
      // wheels brushing the ground just after take-off: not a landing, keep going
      else if (!flown && gentle && !gearUp) { F.touch = null; bounce(); continue; }
      // a real landing: roll to a full stop, then the result is decided (see below)
      else if ((near && gentle || soft) && !gearUp) { startRollout(surf, sink); continue; }
      else if (near && gentle) endFlight(near === target() && isLastLeg() ? 'success' : 'wrong', near === target() ? '' : 'You landed at ' + near.name + '.');
      else if (soft) endFlight(gearUp ? 'belly' : 'field', 'You put it down in a field ' + Math.round(Math.hypot(st.x - target().x, st.y - target().y) / 1000) + ' km from ' + target().name + '.');
      // crashed at the airport after "Cleared to land": you got there, so the mission counts, but the plane needs repairs
      else if (F.cleared && isLastLeg() && Math.hypot(st.x - target().x, st.y - target().y) < 6000) { F.touch = { kind: surf.kind, sink, gearUp, crash: true }; endFlight('success'); }
      else endFlight(st.fuel <= 0 ? 'fuel' : out.stalled ? 'stall' : 'crash', st.fuel <= 0 ? 'The engine stopped and the glide ran out ' + Math.round(Math.hypot(st.x - target().x, st.y - target().y) / 1000) + ' km from ' + target().name + '.' : ((F.hill = F.ces && sink < 4) ? 'You flew into rising ground (a hill or mountain).' : 'Impact at ' + Math.round(sink) + ' m/s descent.'));
      break;
    }
    if (F.free && st.h > s.F.ceil && F.ceilT + dt > 120) { F.ceilT = 0; respawnFree('You blacked out above ' + s.F.ceil + ' m (no oxygen). No charge in free fly: back to the runway.'); break; }
    if (st.h > s.F.ceil) { F.ceilT += dt; if (F.ceilT > 120) { endFlight('hypoxia', 'You stayed above ' + s.F.ceil + ' m too long.'); break; } } else F.ceilT = Math.max(0, F.ceilT - dt);
    if (!F.free && F.t > DAY_H * 3600) { endFlight('dark', ''); break; }
    if (F.free && st.fuel < s.fuelKg * 0.03) { st.fuel = s.fuelKg; showWarn('blu', 'Free fly: your tank was topped up for free.', 3); }
  }
  F.last = out || F.last;
  if (F.live && st.onGround && !F.rolling) groundRun(simDt); else if (!st.onGround) F.runD = F.runT = 0;
  if (!F.live) return;
  // something happens on the way: a choice that tests what students know
  if (!F.free && F.live && F.evAt > 0 && !F.evDone && !st.onGround && st.h - (F.gnd || 0) > 250 && st.dist / 1000 > F.evAt * F.m.km) { F.evDone = true; openFlightEvent(); }
  // events that drop time speed back to 1x
  const ev = (k, cond, cls, text) => { if (cond && !F.events.has(k)) { F.events.add(k); showWarn(cls, text, 5); if (F.warp > 1) { F.warp = 1; renderControls(); } } };
  ev('fuel10', st.fuel < s.fuelKg * 0.1 && st.fuel > 0, 'amb', 'Fuel below 10 %');
  ev('fuel0', st.fuel <= 0, 'red', 'Engine out: no fuel. Glide! Lower the nose to keep flying speed.');
  ev('near', !F.free && Math.hypot(st.x - target().x, st.y - target().y) < 25000 && isLastLeg(), 'blu', 'Approaching ' + target().name + ': descend below 1500 m and slow down to land');
  ev('ceil', st.h > s.F.ceil, 'red', 'Too high for your cabin: descend below ' + s.F.ceil + ' m');
  if (st.h < s.F.ceil - 200) F.events.delete('ceil');
  if (!F.free && isLastLeg() && c.gear === false && Math.hypot(st.x - target().x, st.y - target().y) < 25000 && !F.events.has('gdown')) { F.events.add('gdown'); c.gear = true; renderControls(); showWarn('blu', 'Approaching ' + target().name + ': landing gear coming down', 4); }
  ev('gearTip', !st.onGround && c.gear !== false && st.h - F.gnd > 200 && !F.ap, 'blu', 'Tip: press G to raise the landing gear. The wheels make drag.');
  if (F.ces && !st.onGround) {
    const agl = st.h - F.gndAhead, nearAir = Object.values(AIR).some(a => Math.hypot(st.x - a.x, st.y - a.y) < 8000);
    ev('terrain', agl < 150 && !nearAir, 'red', 'Terrain ahead! Climb or turn away from the hills.');
    if (agl > 300) F.events.delete('terrain');
  }
  if (F.last.stalled) { if (F.warp > 1) { F.warp = 1; renderControls(); } }
  if (st.fuel > s.fuelKg * 0.1) F.events.delete('fuel10');
  if (Math.hypot(st.x - target().x, st.y - target().y) > 30000) F.events.delete('near');
}

// A plane that can't lift off would otherwise drive on for ever, over hills and sea. Past the end of a long runway the
// run is over: 5 km at speed, or 4 minutes at take-off power, without leaving the ground.
const RUN_MAX = 5000, RUN_T = 240;
function groundRun(dt) {
  const st = F.st, s = F.s;
  if (st.v > 20) F.runD = (F.runD || 0) + st.v * dt; else if (st.v < 5) F.runD = 0;
  F.runT = F.c.th > 0.5 && st.v > 1 ? (F.runT || 0) + dt : 0;
  if (!(F.runD > RUN_MAX || F.runT > RUN_T)) return;
  const fast = st.v > s.vStall * 1.1;
  const why = fast ? 'You had the speed, but never raised the nose. Hold ' + upKey() + ' at about ' + Math.round(s.vStall * 1.25 * 3.6) + ' km/h to lift off.'
    : 'You reached ' + Math.round(st.v * 3.6) + ' km/h, but the wings need about ' + Math.round(s.vStall * 1.15 * 3.6) + ' km/h to lift this plane. ' + (F.c.th < 0.9 ? 'Use full throttle (W). If that is not enough, add' : 'Add') + ' wing area or power, or lose some weight.';
  if (F.free) respawnFree('Out of runway! ' + why); else endFlight('norun', why);
}

// HUD
const RADAR = { ranges: [50, 200, 800], i: 1 };
const setRadarRanges = free => { RADAR.ranges = free ? [10, 50, 200] : [50, 200, 800]; RADAR.i = free ? 0 : 1; };
let hudT = 0;
// The big timer, top centre: flight time on hops and missions, course time on the ring course
const fmtHMS = t => t >= 3600 ? Math.floor(t / 3600) + ':' + String(Math.floor(t % 3600 / 60)).padStart(2, '0') + ':' + String(Math.floor(t % 60)).padStart(2, '0') : fmtT(t);
function bigTimer() {
  const el = $('bigTimer'); if (!el) return;
  let lab = '', t = null, sub = '';
  if (F.free) {
    if (F.ringT0 === null) { el.hidden = true; return; }
    const best = G.course && G.course.t; lab = 'Ring course'; t = F.t - F.ringT0; sub = (best ? 'best ' + fmtT(best) : 'first try') + ' · ring ' + (F.ring + 1) + ' of ' + F.course.length;
  } else {
    const mine = F.m.hop ? (G.hopBest || {})[F.m.id] : null, cb = F.m.hop ? hopBests[F.m.id] : null;
    lab = F.m.hop ? 'Hop time' : 'Flight time'; t = F.t;
    sub = [mine ? 'your best ' + fmtT(mine) : '', cb && cb.secs ? 'class ' + fmtT(cb.secs) : ''].filter(Boolean).join(' · ') || (F.warp > 1 ? F.warp + '× time' : '');
  }
  el.hidden = false;
  el.innerHTML = `<span class="btL">${esc(lab)}</span><b class="btT">${fmtHMS(Math.max(0, t))}</b>${sub ? `<span class="btS">${esc(sub)}</span>` : ''}`;
}
function hud() {
  flyTick();
  const st = F.st, s = F.s, o = F.last || {}, t = target();
  const dT = Math.hypot(st.x - t.x, st.y - t.y) / 1000;
  const total = F.m.km, flown = st.dist / 1000;
  $('prog').firstElementChild.style.width = (F.free ? 100 * F.ring / F.course.length : clamp(100 * flown / total, 0, 100)) + '%';
  const clock = flightClock(), up = sunAlt(clock, planeLon()) > -1, sh = solarShift(planeLon()), W = F.wx || {};
  const sunTxt = up ? 'sunset ' + hhmm(SUNSET - sh) : 'sunrise ' + hhmm(SUNRISE - sh);
  const stormTxt = W.in ? '<span style="color:var(--bad)"><b>⛈ IN A THUNDERSTORM</b></span>' : W.near && W.near.d < 40000 ? `<span style="color:var(--sun)">⛈ storm ${Math.max(1, Math.round(W.near.d / 1000))} km</span>` : '';
  const fuelL = st.fuel / P.FUEL_KG_PER_L;
  const gs = st.gs || st.v * Math.cos(st.gam), ff = o.ff || 0;
  const rangeLeft = ff > 0 ? st.fuel / ff * gs / 1000 : 0;
  let row = F.free ? '' : `<span>${esc(t.name)}: <b>${Math.round(dT)} km</b></span><span>Range left: <b style="color:${rangeLeft < dT ? 'var(--bad)' : 'var(--ok)'}">${ff > 0 ? Math.round(rangeLeft) + ' km' : st.fuel > 0 ? '–' : 'glide ' + Math.round(Math.max(0, st.h - F.gnd) / 1000 * s.LDmax) + ' km'}</b></span><span>${windText(st)}</span><span>🕑 ${hhmm(clock)} · ${sunTxt}</span>${stormTxt}${ghostHud()}${F.paused ? '<span style="color:var(--sun)">PAUSED</span>' : ''}`;
  if (F.free) {
    const dm = Math.hypot(st.x - t.x, st.y - t.y, st.h - t.h), best = G.course && G.course.t;
    row = `<span>${esc(t.name)} of ${F.course.length}: <b>${dm < 2000 ? Math.round(dm) + ' m' : (dm / 1000).toFixed(1) + ' km'}</b>${t.h - st.h > 40 ? ' · climb ' + Math.round(t.h - st.h) + ' m' : st.h - t.h > 40 ? ' · descend ' + Math.round(st.h - t.h) + ' m' : ''}</span><span>${windText(st)}</span><span>🕑 ${hhmm(clock)} · ${sunTxt}</span>${stormTxt}${F.paused ? '<span style="color:var(--sun)">PAUSED</span>' : ''}`;
  }
  bigTimer();
  const sp = getSpot(); if (sp) { const q = spotXY(sp), d = Math.hypot(st.x - q.x, st.y - q.y); row += `<span style="color:#ff9fd2">${esc(sp.name || 'My spot')}: <b>${d < 2000 ? Math.round(d / 10) * 10 + ' m' : Math.round(d / 1000) + ' km'}</b></span>`; }
  if (row !== W3.hRowH) { W3.hRowH = row; $('hRow').innerHTML = row; }
  const kmL = ff > 0 ? (gs / 1000) / (ff / P.FUEL_KG_PER_L) : 0;
  // the always-on instruments: airspeed and thrust, the horizon, altitude, climb and fuel
  $('iSpd').textContent = Math.round(st.v * 3.6);
  $('iThBar').style.cssText = 'width:' + F.c.th * 100 + '%;background:var(--sun)';
  $('iTh').textContent = Math.round(F.c.th * 100) + ' % · ' + (o.T ? (o.T / 1000).toFixed(o.T < 10000 ? 2 : 1) + ' kN' : '0 kN');
  $('iAlt').textContent = Math.round(st.h).toLocaleString();
  $('iAltU').textContent = 'm' + (F.ap ? ' · AP ' + Math.round(F.apAlt).toLocaleString() : '') + (F.ces && !st.onGround ? ' · ' + Math.round(st.h - F.gnd).toLocaleString() + ' above ground' : '');
  const vs = st.v * Math.sin(st.gam); $('iVs').textContent = (vs > 0.05 ? '↑ ' : vs < -0.05 ? '↓ ' : '') + Math.abs(vs).toFixed(1) + ' m/s';
  $('iFuelBar').style.cssText = 'width:' + 100 * st.fuel / s.fuelKg + '%;background:' + (st.fuel < s.fuelKg * 0.15 ? 'var(--bad)' : 'var(--ok)');
  $('iFuel').textContent = Math.round(fuelL) + ' L';
  $('iSub').textContent = (F.c.gear === false ? 'Gear up' : 'Gear down') + (F.ap ? ' · Autopilot' : '') + (F.warp > 1 ? ' · ' + F.warp + '× time' : '');
  // optional flight details
  if (!HUD.details) $('details').innerHTML = ''; else {
    const c0 = F.c, kmL = ff > 0 ? (gs / 1000) / (ff / P.FUEL_KG_PER_L) : 0, warnA = F.c.aoa > P.A_STALL - 2;
    $('details').innerHTML = `<div><b style="color:${warnA ? 'var(--bad)' : '#fff'}">${F.c.aoa.toFixed(1)}°</b><span>angle of attack (stall ${P.A_STALL}°)</span></div>
      <div><b>${kmL ? kmL.toFixed(1) : '–'}</b><span>km per litre</span></div>
      ${c0.free ? `<div><b>${Math.round(F.c.bank * 180 / Math.PI)}°</b><span>bank</span></div>` : `<div><b>${!F.ap && !st.onGround ? (F.gamCmd * 180 / Math.PI).toFixed(0) + '°' : '–'}</b><span>climb angle set (↑/↓)</span></div>`}`;
  }
  // keyboard guide: until a little after take-off, always, or never
  const kg = $('keys'); kg.classList.toggle('off', HUD.keys === 'off'); kg.classList.toggle('fade', HUD.keys === 'auto' && !!F.airAt && performance.now() - F.airAt > 12000);
  if (HUD.forces) forces(o);
  // warnings
  const now = performance.now(); const live = [];
  if (o.stalled) live.push(['red', 'STALL: push the nose down']);
  else if (F.c.aoa > P.A_STALL - 2 && !st.onGround) live.push(['amb', 'Stall warning']);
  if (!st.onGround && st.v > s.vMax * 1.02) live.push(['amb', 'The body is shaking: too fast for this plane']);
  if (st.h > s.F.ceil) live.push(['red', 'No oxygen above ' + s.F.ceil + ' m: ' + Math.max(0, Math.round(120 - F.ceilT)) + ' s']);
  if (st.onGround && st.v > s.vStall * 1.15 && F.rot < Math.min(6, (P.A_STALL - 1.5 - s.inc) / 2)) live.push(['blu', 'Rotate: hold ' + upKey() + ' to lift off']);
  const l = landable(); if (l === 'ok') F.cleared = true; if (l) live.push(l === 'ok' ? ['blu', 'Cleared to land: press L'] : ['amb', l]);
  $('landBtn').hidden = l !== 'ok';
  for (let i = warns.length - 1; i >= 0; i--) if (warns[i].until < now) warns.splice(i, 1);
  // the newest messages first in the list, and the live ones (stall, oxygen, landing) closest to the gauges
  const wl = warns.map(w => [w.cls, w.text]).slice(-2).concat(live).slice(-3), wh = wl.map(([c, t]) => `<div class="${c}">${esc(t)}</div>`).join('');
  // short screens: the column squeezes the warnings box, so drop the oldest messages whole rather than cut one
  const wb = $('warn'); if (wh !== W3.warnH) { W3.warnH = wh; wb.innerHTML = wh; }
  { const kids = [...wb.children], need = kids.reduce((a, k) => a + k.offsetHeight + 4, -4); if (kids.length > 1 && need > wb.clientHeight + 2) { kids[0].remove(); W3.warnH = null; } }
  kg.classList.toggle('under', wl.length > 0);
  kg.classList.toggle('clip', kg.offsetParent !== null && kg.scrollHeight > kg.clientHeight + 6); // no room: hide the guide rather than show half of it
  const ib = $('inst'), iw = ib.offsetWidth, ih = ib.offsetHeight; if (iw !== W3.instW || ih !== W3.instH) { W3.instW = iw; W3.instH = ih; const fl = $('fly').style; fl.setProperty('--instW', iw + 'px'); fl.setProperty('--instH', ih + 'px'); }
  { const ht = $('hTop'), hh = ht.offsetParent ? ht.offsetHeight : 0; if (hh !== W3.hTopH) { W3.hTopH = hh; $('fly').style.setProperty('--hTopH', hh + 'px'); } } // the left column starts below the top panel
  radar();
}
function forces(o) {
  if (!o.W) return;
  const W = o.W, sc = 52 / W, cap = v => clamp(v * sc, 0, 80);
  const L = cap(o.L), Wt = 52, Tt = cap(o.T * 4), D = cap(o.D * 4);
  const pitch = (F.st.gam * 180 / Math.PI + F.c.aoa).toFixed(1), gam = -(F.st.gam * 180 / Math.PI);
  const kn = v => (v / 1000).toFixed(v < 10000 ? 2 : 1) + ' kN';
  $('forces').innerHTML = `<svg viewBox="0 0 300 210" role="img" aria-label="Four forces"><g transform="translate(150 105)">
   <g transform="rotate(${gam})">
    <line x1="0" y1="0" x2="0" y2="${-L}" stroke="#5fe08a" stroke-width="6"/><polygon points="-8,${-L} 8,${-L} 0,${-L - 12}" fill="#5fe08a"/>
    <line x1="0" y1="0" x2="${Tt}" y2="0" stroke="#ffd23f" stroke-width="6"/><polygon points="${Tt},-8 ${Tt},8 ${Tt + 12},0" fill="#ffd23f"/>
    <line x1="0" y1="0" x2="${-D}" y2="0" stroke="#ff6b6b" stroke-width="6"/><polygon points="${-D},-8 ${-D},8 ${-D - 12},0" fill="#ff6b6b"/>
    <g transform="rotate(${-F.c.aoa})"><polygon points="-34,2 30,-2 40,2 30,6 -30,8" fill="#eef1f4" stroke="#0b3d57" stroke-width="2"/><polygon points="-34,2 -40,-12 -30,2" fill="#ff5a36"/></g>
   </g>
   <line x1="0" y1="0" x2="0" y2="${Wt}" stroke="#7fd0ff" stroke-width="6"/><polygon points="-8,${Wt} 8,${Wt} 0,${Wt + 12}" fill="#7fd0ff"/>
  </g>
  <text x="8" y="20" fill="#5fe08a" font-size="16" font-family="B612">Lift ${kn(o.L)}</text>
  <text x="8" y="200" fill="#7fd0ff" font-size="16" font-family="B612">Weight ${kn(o.W)}</text>
  <text x="292" y="20" fill="#ffd23f" font-size="16" font-family="B612" text-anchor="end">Thrust ${kn(o.T)}</text>
  <text x="292" y="200" fill="#ff6b6b" font-size="16" font-family="B612" text-anchor="end">Drag ${kn(o.D)}</text>
  <text x="150" y="200" fill="#fff" font-size="16" font-family="B612" text-anchor="middle">L/D ${o.D > 1 ? (o.L / o.D).toFixed(1) : '–'}</text>
  </svg>`;
}
function windText(st) {
  const w = P.wind(st.h), t = target(), brg = Math.atan2(t.x - st.x, t.y - st.y), along = P.windOn(st.h, brg).along;
  return 'Wind from ' + compass(P.WIND.from) + ' ' + Math.round(w * 3.6) + ' km/h · ' + (Math.abs(along) < 1 ? 'crosswind' : along < 0 ? 'headwind' : 'tailwind') + ' <b style="color:' + (along < 0 ? 'var(--bad)' : 'var(--ok)') + '">' + Math.round(Math.abs(along) * 3.6) + '</b>';
}
function radar() {
  const cv = $('radar'), ctx = cv.getContext('2d'), Wd = cv.width, c = Wd / 2, st = F.st;
  const rng = RADAR.ranges[RADAR.i] * 1000, k = (c - 6) / rng;
  $('rRange').textContent = 'Radar ' + RADAR.ranges[RADAR.i] + ' km';
  ctx.save(); ctx.clearRect(0, 0, Wd, Wd);
  ctx.beginPath(); ctx.arc(c, c, c - 2, 0, 7); ctx.clip();
  ctx.fillStyle = '#062433'; ctx.fillRect(0, 0, Wd, Wd);
  const P2 = (x, y) => [c + (x - st.x) * k, c - (y - st.y) * k]; // north is up
  if (!RADAR.coast) RADAR.coast = GEO.land.map(r => { const p = r.map(([lo, la]) => toXY(lo, la)), xs = p.map(q => q[0]), ys = p.map(q => q[1]); return { p, w: Math.min(...xs), e: Math.max(...xs), s: Math.min(...ys), n: Math.max(...ys) }; });
  ctx.beginPath(); for (const { p, w, e, s, n } of RADAR.coast) {
    if (w > st.x + rng * 1.1 || e < st.x - rng * 1.1 || s > st.y + rng * 1.1 || n < st.y - rng * 1.1) continue; // off the radar
    for (let i = 0; i < p.length; i++) { const px = c + (p[i][0] - st.x) * k, py = c - (p[i][1] - st.y) * k; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  } ctx.strokeStyle = '#1f7a5a'; ctx.lineWidth = 2; ctx.stroke();
  if (F.wx) { // weather radar: green rain, yellow heavy rain, red thunderstorm cores
    if (F.wx.sky === 'rain') { ctx.fillStyle = '#3fd36a26'; ctx.fillRect(0, 0, Wd, Wd); }
    for (const cl of F.wx.cells) { if (cl.sf < 0.15) continue; const [px, py] = P2(cl.x, cl.y), R = cl.re * k * 1.4; if (R < 1.5 || px < -R || py < -R || px > Wd + R || py > Wd + R) continue;
      const gr = ctx.createRadialGradient(px, py, 0, px, py, R); gr.addColorStop(0, '#ff2a2aee'); gr.addColorStop(0.35, '#ff2a2acc'); gr.addColorStop(0.5, '#ffd23fbb'); gr.addColorStop(0.75, '#3fd36a99'); gr.addColorStop(1, '#3fd36a00');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(px, py, R, 0, 7); ctx.fill(); }
  }
  ctx.strokeStyle = '#ffffff22'; for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(c, c, (c - 6) * i / 3, 0, 7); ctx.stroke(); }
  ctx.beginPath(); F.m.legs.forEach((a, i) => { const [px, py] = P2(AIR[a].x, AIR[a].y); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.strokeStyle = '#c2187f'; ctx.lineWidth = 3; ctx.stroke();
  ctx.font = '700 22px B612, sans-serif';
  Object.values(AIR).forEach(a => { const [px, py] = P2(a.x, a.y); ctx.fillStyle = a === target() ? '#ff5a36' : '#cfe3ec'; ctx.fillRect(px - 5, py - 5, 10, 10); ctx.fillText(a.code, px + 8, py + 4); });
  if (F.free) F.course.forEach((r, i) => { const [px, py] = P2(r.x, r.y); ctx.beginPath(); ctx.arc(px, py, i === F.ring ? 7 : 4, 0, 7); ctx.strokeStyle = i < F.ring ? '#5fe08a' : i === F.ring ? '#ffd23f' : '#ffffff88'; ctx.lineWidth = i === F.ring ? 4 : 2; ctx.stroke(); });
  // classmates
  const others = []; const tri = (px, py, ang, col, s) => { ctx.save(); ctx.translate(px, py); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.7, s); ctx.lineTo(-s * 0.7, s); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.restore(); };
  for (const p of peers) { const f = p.presence && p.presence.f; if (!f || (p.isMe && p.sameTab) || typeof f.x !== 'number') continue; const [px, py] = P2(f.x, f.y), col = p.presence.t ? '#7fd3ff' : '#ffd23f'; tri(px, py, f.p || 0, col, p.presence.t ? 11 : 9); ctx.fillStyle = col; ctx.font = '700 20px B612, sans-serif'; ctx.fillText(p.presence.t ? 'TEACHER' : String(p.presence.n || '').slice(0, 14), px + 10, py - 8); others.push(p); }
  const sp = getSpot();
  if (sp) { // your spot: a pink pin, or an arrow on the edge when it's off the radar
    const q = spotXY(sp); let [px, py] = P2(q.x, q.y); const dx = px - c, dy = py - c, r = Math.hypot(dx, dy), lim = c - 16;
    ctx.fillStyle = '#ff3fa4'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    if (r > lim) { px = c + dx / r * lim; py = c + dy / r * lim; ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan2(dy, dx) + Math.PI / 2); ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 6); ctx.lineTo(-8, 6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
    else { ctx.beginPath(); ctx.moveTo(px, py - 10); ctx.lineTo(px + 8, py); ctx.lineTo(px, py + 10); ctx.lineTo(px - 8, py); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  }
  tri(c, c, st.psi, '#fff', 12);
  ctx.fillStyle = '#ffffffcc'; ctx.font = '700 26px B612, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', c, 26); ctx.textAlign = 'left';
  ctx.restore();
  const lv = NET.live, liveBad = lv && lv.state !== 'SUBSCRIBED';
  $('rPeers').textContent = others.length ? others.length + ' classmate' + (others.length > 1 ? 's' : '') + ' flying'
    : liveBad ? (lv.state === 'CONNECTING' ? 'Live map: connecting…' : 'Live map not connected (' + lv.state.toLowerCase().replace(/_/g, ' ') + (lv.err ? ': ' + lv.err.slice(0, 60) : '') + ')' + (lv.retryIn ? ', trying again' : '') + '. Details in the Class tab.')
    : NET.online ? 'No classmates in the air' : (NET.mode === 'local' ? 'Not signed in to a class: no live map' : '');
}

// Mouse look in flight: drag on the view to look around the plane, scroll to zoom, double-click to reset
const LOOK = { az: 0, el: 0, zoom: 1, t: 0, drag: null }, Y_AXIS = new T.Vector3(0, 1, 0);
$('fly').addEventListener('pointerdown', e => { if (!F || !F.live || e.target.tagName !== 'CANVAS' || e.button > 0) return; LOOK.drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; e.target.setPointerCapture(e.pointerId); $('fly').classList.add('looking'); });
$('fly').addEventListener('pointermove', e => { const d = LOOK.drag; if (!d || d.id !== e.pointerId) return; LOOK.az -= (e.clientX - d.x) * 0.008; LOOK.el = clamp(LOOK.el + (e.clientY - d.y) * 0.006, -0.5, 1.3); d.x = e.clientX; d.y = e.clientY; LOOK.t = performance.now(); });
for (const ev of ['pointerup', 'pointercancel']) $('fly').addEventListener(ev, () => { if (LOOK.drag) { LOOK.drag = null; LOOK.t = performance.now(); $('fly').classList.remove('looking'); } });
$('fly').addEventListener('wheel', e => { if (!F || !F.live || e.target.tagName !== 'CANVAS') return; e.preventDefault(); LOOK.zoom = clamp(LOOK.zoom * (e.deltaY > 0 ? 1.12 : 0.89), 0.45, 4); }, { passive: false });
$('fly').addEventListener('dblclick', e => { if (e.target.tagName === 'CANVAS') Object.assign(LOOK, { az: 0, el: 0, zoom: 1 }); });

// Hangar: what the plane can do, comparing designs and the challenges sit in three tabs under the spinning plane
let vTab = (() => { try { return localStorage.getItem('bf-vtab') || 'plane'; } catch (e) { return 'plane'; } })();
function showVTab(k) {
  if (!['plane', 'compare', 'chall'].includes(k)) k = 'plane'; vTab = k; try { localStorage.setItem('bf-vtab', k); } catch (e) { }
  for (const [t, pane] of [['plane', 'vpPlane'], ['compare', 'vpCompare'], ['chall', 'vpChall']]) {
    const b = document.querySelector(`[data-vt="${t}"]`), on = t === k; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $(pane).hidden = !on;
  }
}
document.querySelector('.vtabs').addEventListener('click', e => { const b = e.target.closest('[data-vt]'); if (b) showVTab(b.dataset.vt); });
document.querySelector('.vtabs').addEventListener('keydown', e => {
  const ks = ['plane', 'compare', 'chall'], i = ks.indexOf(vTab), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (d) { e.preventDefault(); showVTab(ks[(i + d + 3) % 3]); document.querySelector(`[data-vt="${vTab}"]`).focus(); }
});
// What shows on the flight screen (pause menu → Show on screen), saved on this computer
const HUD = Object.assign({ info: true, radar: true, details: false, forces: false, ctrl: true, keys: 'auto' }, (() => { try { return JSON.parse(localStorage.getItem('ept-hud') || '{}'); } catch (e) { return {}; } })());
function applyHud() {
  for (const k of ['info', 'radar', 'details', 'forces', 'ctrl']) $('fly').classList.toggle('hide-' + k, !HUD[k]);
  document.querySelectorAll('[data-hud]').forEach(el => { if (el.type === 'checkbox') el.checked = !!HUD[el.dataset.hud]; else if (el.type === 'radio') el.checked = HUD[el.dataset.hud] === el.value; else el.value = HUD[el.dataset.hud]; });
  if (F && F.live) { $('keys').classList.toggle('off', HUD.keys === 'off'); $('keys').classList.toggle('fade', HUD.keys === 'auto' && !!F.airAt && performance.now() - F.airAt > 12000); }
}
document.querySelector('.pmShow').addEventListener('change', e => {
  const el = e.target.closest('[data-hud]'); if (!el) return;
  HUD[el.dataset.hud] = el.type === 'checkbox' ? el.checked : el.value;
  try { localStorage.setItem('ept-hud', JSON.stringify(HUD)); } catch (er) { }
  applyHud(); if (F && F.live) hud();
});
applyHud(); showVTab(vTab);
// pitch ladder for the artificial horizon (2.2 px per degree)
const ADI_K = 2.2;
$('adiLad').innerHTML = [-20, -15, -10, -5, 5, 10, 15, 20].map(d => { const y = -d * ADI_K, w = d % 10 ? 8 : 15; return `<line x1="${-w}" x2="${w}" y1="${y}" y2="${y}"/>` + (d % 10 ? '' : `<text x="${w + 3}" y="${y + 2.5}" stroke="none">${Math.abs(d)}</text>`); }).join('');
function adi() {
  const st = F.st, pitch = (st.gam * 180 / Math.PI) + (F.c.aoa - F.s.inc) * Math.cos(F.c.bank), bank = F.c.bank * 180 / Math.PI;
  $('adiG').setAttribute('transform', `rotate(${(-bank).toFixed(2)}) translate(0 ${(clamp(pitch, -40, 40) * ADI_K).toFixed(2)})`);
  $('adiBank').setAttribute('transform', `rotate(${(-bank).toFixed(2)})`);
  const hd = ((st.psi * 180 / Math.PI) % 360 + 360) % 360; $('iHdg').textContent = 'HDG ' + String(Math.round(hd) % 360).padStart(3, '0') + '° ' + compass(hd);
}

// 3D update for the flight
const s_inc = () => F.s.inc;
// Landing zones: a glowing ring (with a faint fill so it shows from far away) around every airport.
// Touching down inside it counts as landing at that airport, even off the runway on the satellite map.
const ZONE_R = 2800;
function placeZones(ces, dest) {
  if (!W3.zones) {
    W3.zones = Object.values(AIR).map(a => {
      const g = new T.Group();
      const edge = new T.Mesh(new T.RingGeometry(ZONE_R - 140, ZONE_R, 72), new T.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.8, side: T.DoubleSide, depthWrite: false }));
      const fill = new T.Mesh(new T.CircleGeometry(ZONE_R - 140, 72), new T.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.12, side: T.DoubleSide, depthWrite: false }));
      // a wide band outside the ring that fades in with distance, so the zone still shows from 10 to 40 km away
      const far = new T.Mesh(new T.RingGeometry(ZONE_R, ZONE_R + 900, 72), new T.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false }));
      edge.rotation.x = fill.rotation.x = far.rotation.x = -Math.PI / 2; edge.renderOrder = fill.renderOrder = far.renderOrder = 1;
      g.add(fill, edge, far); g.userData = { air: a, edge, fill, far }; W3.scene.add(g); return g;
    });
  }
  for (const z of W3.zones) {
    const a = z.userData.air, isDest = a === dest;
    z.position.set(a.x, (ces ? a.elev : 0) + 15, -a.y);
    z.userData.dest = isDest;
    for (const k of ['edge', 'fill', 'far']) z.userData[k].material.color.setHex(isDest ? 0xff5a36 : 0xffd23f);
  }
}
// Your plane's shadow: a copy of the plane flattened onto the ground (sun straight overhead), so it has the
// plane's real outline and banks, pitches, folds its gear and moves its control surfaces with it. The stencil
// lets each pixel darken once, so parts that overlap don't make darker patches.
function makeShadow() {
  M.drop(W3.shadow);
  const mat = new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false,
    stencilWrite: true, stencilRef: 1, stencilFunc: T.NotEqualStencilFunc, stencilZPass: T.ReplaceStencilOp });
  const body = M.plane(G.build), nodes = [], skip = new Set();
  body.traverse(o => {
    nodes.push(o);
    const m = o.material;
    // flames, glows and see-through propeller discs cast no shadow
    if (o.isMesh && m && (m.blending === T.AdditiveBlending || (m.transparent && m.opacity < 0.6))) skip.add(o);
    if (o.isMesh) o.material = mat; else if (o.isSprite || o.isLine || o.isPoints) skip.add(o);
  });
  const flat = new T.Group(); flat.add(body); flat.scale.set(1, 0.002, 1);
  flat.userData = { body, nodes, skip, mat }; W3.scene.add(flat); W3.shadow = flat;
}
// copy the real plane's pose and moving parts onto the shadow
function poseShadow(real) {
  const u = W3.shadow.userData, src = []; real.traverse(o => src.push(o));
  if (src.length !== u.nodes.length) return;
  for (let i = 1; i < src.length; i++) { const a = src[i], b = u.nodes[i]; b.position.copy(a.position); b.quaternion.copy(a.quaternion); b.scale.copy(a.scale); b.visible = a.visible && !u.skip.has(b); }
  u.body.quaternion.copy(real.quaternion);
}
// ---------- Other traffic: airliners high overhead and the odd small plane ----------
// Background scenery only: they fly straight across, never land, can't be hit and don't show on the radar.
// Airliners cruise at 9–12 km with contrails, so you see them far off; small planes pass a few km away,
// never at your height. At most 2 of each at a time, each passing within about 4–15 km of you.
const TRAFFIC = {
  jet: { max: 2, every: [35, 110], build: { span: 34, chord: 4, inc: 2, nose: 0.6, tail: 1, sweep: 28, fus: 'liner', eng: 'bigfan', n: 2, tank: 't8000', ap: false, paint: 'white' }, scale: 1, v: [220, 245], h: [9000, 11800] },
  ga: { max: 2, every: [50, 160], build: { span: 10, chord: 1.2, inc: 2, nose: 0.5, tail: 1, sweep: 0, fus: 'trainer', eng: 'flat4', tank: 't100', ap: false, paint: 'white' }, scale: 1, v: [50, 65], h: [500, 2200] },
};
const rr = (a, b) => a + Math.random() * (b - a);
function resetTraffic() {
  (W3.traffic || []).forEach(t => M.drop(t.g));
  W3.traffic = []; W3.trafficNext = { jet: rr(12, 30), ga: rr(25, 70) };
}
function spawnTraffic(kind) {
  const k = TRAFFIC[kind], st = F.st, b = Object.assign({}, k.build);
  if (kind === 'ga') b.paint = ['white', 'red', 'blue', 'yellow', 'green'][Math.random() * 5 | 0];
  const inner = M.plane(b); inner.scale.setScalar(k.scale); M.setGear(inner, 1); // gear up, cruising
  const g = new T.Group(); g.add(inner);
  let h = rr(k.h[0], k.h[1]);
  if (kind === 'ga' && Math.abs(h - st.h) < 400) h = st.h + (st.h > 1300 ? -500 : 500); // never at your height
  if (kind === 'jet') { // contrails behind the engines: long, thin, fading with distance into the fog
    const cm = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false });
    for (const sx of [-1, 1]) { const c = new T.Mesh(new T.CylinderGeometry(2.5, 14, 2400, 6, 1, true), cm); c.rotation.x = Math.PI / 2; c.position.set(sx * 5.4, -2.5, 1215); g.add(c); }
  }
  // start 25–45 km away and aim at a point 4–15 km to one side of you, so it crosses your view
  const ang = Math.random() * Math.PI * 2, R = rr(25000, 45000), sx = st.x + Math.sin(ang) * R, sy = st.y + Math.cos(ang) * R;
  const side = (Math.random() < 0.5 ? -1 : 1) * rr(4000, 15000), ax = st.x + Math.cos(ang) * side, ay = st.y - Math.sin(ang) * side;
  const psi = Math.atan2(ax - sx, ay - sy);
  const t = { kind, g, inner, x: sx, y: sy, h, psi, v: rr(k.v[0], k.v[1]), age: 0 };
  g.rotation.y = -psi; W3.scene.add(g); W3.traffic.push(t);
}
function stepTraffic(rdt, rt) {
  if (!W3.traffic) resetTraffic();
  const st = F.st, dt = rdt * Math.min(F.warp || 1, 20);
  for (const kind in TRAFFIC) {
    W3.trafficNext[kind] -= rdt;
    if (W3.trafficNext[kind] <= 0) { const k = TRAFFIC[kind]; W3.trafficNext[kind] = rr(k.every[0], k.every[1]); if (W3.traffic.filter(t => t.kind === kind).length < k.max) spawnTraffic(kind); }
  }
  for (let i = W3.traffic.length - 1; i >= 0; i--) {
    const t = W3.traffic[i]; t.age += dt;
    t.x += Math.sin(t.psi) * t.v * dt; t.y += Math.cos(t.psi) * t.v * dt;
    t.g.position.set(t.x, t.h, -t.y);
    const d = Math.hypot(t.x - st.x, t.y - st.y);
    if (d > 60000 && t.age > 30) { M.drop(t.g); W3.traffic.splice(i, 1); continue; }
    if (d < 15000) M.animate(t.inner, rt, 0.75, {}); // propeller, jets and blinking lights, only when close enough to see
  }
}
// Satellite map: the airports show only their runway, markings and lights, sitting on the real ground, and only
// within 30 km (the Three.js layer is drawn over the satellite picture, so a runway further off could show
// through hills). On the chart map the whole airport shows.
function airportsFor(ces) {
  for (const ap of W3.airports) {
    const a = ap.userData.air, strip = ap.userData.strip;
    ap.position.y = ces ? (a.elev || 0) - 2 : 0;
    ap.children.forEach(c => { c.visible = !ces || strip.has(c); });
    ap.visible = true;
  }
}
// Flying through a cloud: clouds have no edges to hit, and inside one the view fills with the cloud's colour.
// The camera is tested against the puffs the cloud is built from (in the cloud's own shape), so it fades in at the
// cloud's surface and is thickest in the middle. On rain days the cloud deck does the same as you climb through it.
const CLOUD_PUFFS = [[0, 0, 0, 1], [1.1, -0.15, 0.2, 0.75], [-1.0, -0.2, -0.1, 0.7], [0.3, 0.45, -0.3, 0.65]];
const _cl = new T.Vector3();
function cloudFog(rdt) {
  const el = $('cloudFog'), C = W3.clouds; if (!el || !C) return;
  const cam = W3.cam.position; let k = 0;
  for (let i = 0; i < C.list.length; i++) {
    const c = C.list[i]; // (a cloud tucked away so an airport name shows still counts: you are still in it)
    if (Math.abs(cam.x - c.p.x) > c.r * 1.4 || Math.abs(cam.z - c.p.z) > c.r * 1.4 || Math.abs(cam.y - c.p.y) > c.r) continue;
    _cl.copy(cam).applyMatrix4(c.inv); // into the cloud's own (unit) shape
    for (const [x, y, z, r] of CLOUD_PUFFS) { const d = Math.hypot(_cl.x - x, _cl.y - y, _cl.z - z) / r; if (d < 1.15) k = Math.max(k, clamp((1.15 - d) / 0.45, 0, 1)); }
  }
  const W = F.wx || {};
  if (W.sky === 'rain' && W3.deck && W3.deck.visible) k = Math.max(k, clamp(1 - Math.abs(cam.y - DECK) / 180, 0, 1));
  // ease in and out so a cloud edge never flickers
  W3.fogK = (W3.fogK || 0) + (k - (W3.fogK || 0)) * Math.min(1, rdt * 6);
  const a = W3.fogK < 0.01 ? 0 : 0.92 * W3.fogK; // a hint of your own plane still shows
  const cm = C.mesh.material.color, key = (a * 100 | 0) + ':' + cm.getHexString();
  if (el.dataset.k !== key) { el.dataset.k = key; el.style.opacity = a; el.style.background = `radial-gradient(ellipse at center, #${cm.clone().lerp(new T.Color(0xffffff), 0.15).getHexString()} 30%, #${cm.getHexString()} 100%)`; }
}
// ---------- Sky: time of day, rain and thunderstorms ----------
// The game day is the longest day of the year. In Halifax the sun rises about 05:30 and sets about 21:00
// (Atlantic Daylight Time); farther west it rises and sets later on the same clock (Toronto about an hour later).
const SUNRISE = 5.5, SUNSET = 21, HFX_LON = -63.6, STORM_LIFE = 5400, DECK = 4000; // DECK: top of the rain clouds (m)
const DEPARTS = [
  { id: 'dawn', icon: ico('dawn'), name: 'Before sunrise', h: 4.75, note: 'Take off in the dark and fly into the sunrise.' },
  { id: 'day', icon: ico('sun'), name: 'Morning', h: 8, note: 'Plenty of daylight. A long mission may still land after dark.' },
  { id: 'dusk', icon: ico('dusk'), name: 'Sunset', h: 20.5, note: 'Golden light, then darkness: find the airport by its lights and glowing ring.' },
  { id: 'night', icon: ico('moon'), name: 'Night', h: 22.5, note: 'Night flying: town lights, runway lights and the glowing rings show the way.' },
];
const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
let departId = lsGet('bf-depart', 'day'), freeSky = lsGet('bf-freesky', 'today');
const departOf = () => DEPARTS.find(d => d.id === departId) || DEPARTS[1];
const hhmm = h => { h = ((h % 24) + 24) % 24; const hh = Math.floor(h), mm = Math.floor((h - hh) * 60 + 1e-6); return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };
const solarShift = lon => (lon - HFX_LON) / 15; // hours: the sun is later in the west
// How high the sun is (degrees above the horizon), roughly, at 45° N in late June. Below 0 is night.
function sunAlt(clock, lon) {
  const h = (((clock + solarShift(lon === undefined ? HFX_LON : lon)) % 24) + 24) % 24;
  if (h >= SUNRISE && h <= SUNSET) return 68 * Math.sin(Math.PI * (h - SUNRISE) / (SUNSET - SUNRISE));
  const n = (h > SUNSET ? h - SUNSET : h + 24 - SUNSET) / (24 - SUNSET + SUNRISE);
  return -22 * Math.sin(Math.PI * n);
}
const flightClock = () => (F && F.clock0 !== undefined ? F.clock0 : 6) + (F ? F.t : 0) / 3600;
const planeLon = () => fromXY(F.st.x, F.st.y)[0];
function todRow(free) {
  const d = departOf();
  return `<div class="maprow todrow"><span>Take off</span>${DEPARTS.map(x => `<button data-dep="${x.id}" aria-pressed="${x.id === d.id}">${x.icon} ${x.name} <small>${hhmm(x.h)}</small></button>`).join('')}${free ? '' : `<small>${esc(d.note)}</small>`}</div>`;
}
function skyRow() {
  const w = todayWeather();
  return `<div class="maprow skyrow"><span>Weather</span>${[['today', "Today's weather"], ['clear', 'Clear', 'sun'], ['rain', 'Rain', 'rain'], ['storm', 'Thunderstorms', 'storm']].map(([k, n, ic]) => `<button data-fsky="${k}" aria-pressed="${freeSky === k}">${ic ? ico(ic) + ' ' : ''}${esc(n)}</button>`).join('')}<small>${freeSky === 'today' ? esc(wxText(w)) + '.' + (w.note ? ' ' + esc(w.note) : '') : 'Practice weather, with today\'s wind. Free fly costs nothing, so try anything.'}</small></div>`;
}
// Storm cells for this flight: the same for everyone flying the same route on the same day.
// They sit along the route (some right on it, so you have to fly around), never on top of an airport,
// drift with the wind, and grow and die over about 90 minutes like real thunderstorms.
function setupWx(m, free, a, force) {
  const sky = force || (free ? (freeSky !== 'today' ? freeSky : (todayWeather().sky || 'clear')) : (missionWx(m).sky || 'clear'));
  const rnd = seeded('cells' + localDate() + (free ? 'free' + a.id : m.id)), cells = [];
  if (sky === 'storm') {
    if (free) for (let i = 0; i < 6; i++) { const b = rnd() * 6.283, d = 16000 + rnd() * 45000; cells.push({ x0: a.x + Math.sin(b) * d, y0: a.y + Math.cos(b) * d }); }
    else for (let i = 0; i + 1 < m.legs.length; i++) {
      const A = AIR[m.legs[i]], B = AIR[m.legs[i + 1]], L = Math.hypot(B.x - A.x, B.y - A.y), ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
      const n = clamp(Math.round(L / 110000), 1, 7);
      for (let j = 0; j < n; j++) { const f = (j + 0.25 + rnd() * 0.5) / n, off = (rnd() - 0.5) * 30000; cells.push({ x0: A.x + ux * L * f + uy * off, y0: A.y + uy * L * f - ux * off }); }
    }
    for (const c of cells) {
      c.r = 3500 + rnd() * 3000; c.top = 9500 + rnd() * 2500; c.ph = rnd() * STORM_LIFE; c.next = 1 + rnd() * 6; c.flash = 0; c.sf = 0; c.x = c.x0; c.y = c.y0; c.re = 0;
      for (const ap of Object.values(AIR)) { // keep 12 km of clear air around every airport
        const d = Math.hypot(c.x0 - ap.x, c.y0 - ap.y), need = c.r + 12000 + 14000; // (it can drift up to ~14 km)
        if (d < need) { if (d < 1) c.x0 += need; else { c.x0 = ap.x + (c.x0 - ap.x) * need / d; c.y0 = ap.y + (c.y0 - ap.y) * need / d; } }
      }
    }
  }
  F.wx = { sky, cells, rain: 0, in: 0, near: null, warned: new Set(), coreT: 0, hail: 0, lastIn: -1e9, sunUp: null, thunderNote: 0 };
  F.clock0 = free ? departOf().h : missionDepart(m).h;
  buildStorms(); buildNightLights();
}
function wxRainAt(x, y, h) {
  const W = F.wx; let k = W.sky === 'rain' ? 0.85 * clamp((DECK - h) / 600, 0, 1) : 0; // it rains below the cloud deck
  for (const c of W.cells) { if (c.sf < 0.2) continue; const d = Math.hypot(x - c.x, y - c.y) - c.re; if (d < 9000) k = Math.max(k, (d < 0 ? 1 : 1 - d / 9000) * clamp((c.top - h) / 1500, 0, 1)); }
  return k;
}
// Once per frame: move the storms, and work out rain, warnings and whether we are inside one.
function wxStep() {
  const W = F.wx; if (!W) return;
  const st = F.st, v = P.windVec(3000);
  W.near = null; W.in = 0;
  for (const c of W.cells) {
    const age = (F.t + c.ph) % STORM_LIFE, life = age / STORM_LIFE;
    c.sf = clamp(Math.sin(Math.PI * life) * 1.7, 0, 1); c.re = c.r * c.sf;
    c.x = c.x0 + v.e * 0.5 * (age - STORM_LIFE / 2); c.y = c.y0 + v.n * 0.5 * (age - STORM_LIFE / 2);
    if (c.sf < 0.35) continue;
    const d = Math.hypot(st.x - c.x, st.y - c.y) - c.re;
    if (!W.near || d < W.near.d) W.near = { c, d };
  }
  W.rain = wxRainAt(st.x, st.y, st.h);
  const n = W.near;
  if (n && n.d < 0 && st.h < n.c.top) W.in = Math.hypot(st.x - n.c.x, st.y - n.c.y) < n.c.re * 0.55 ? 2 : 1;
  if (W.in) {
    if (!W.wasIn) { showWarn('red', 'Inside a thunderstorm! Violent bumps, updrafts and downdrafts' + (F.free ? '' : ' and maybe hail') + '. Turn out of it.', 5); if (F.warp > 1) { F.warp = 1; renderControls(); } }
    W.lastIn = F.t;
  } else if (n && n.d < 15000 && !st.onGround && !W.warned.has(n.c)) {
    const brg = Math.atan2(n.c.x - st.x, n.c.y - st.y), off = Math.abs(((brg - st.psi + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    if (off < 1.1) { W.warned.add(n.c); showWarn('amb', `Thunderstorm ahead, ${Math.max(1, Math.round(n.d / 1000))} km. Pilots stay about 20 km away: turn and fly around it${F.ap ? ' (the autopilot can\'t see storms)' : ''}.`, 8); if (F.warp > 2) { F.warp = 1; renderControls(); } }
  }
  W.wasIn = W.in;
  W.vz = W.in === 2 ? -7 : W.in === 1 ? 5 : 0; // rain-cooled air sinks in the core; warm air rises around it
  const up = sunAlt(flightClock(), planeLon()) > -1;
  if (W.sunUp !== null && up !== W.sunUp) showWarn('blu', up ? 'Sunrise! The day is starting.' : 'The sun has set: night flying. Town lights, runway lights and the glowing rings show the way.', 6);
  W.sunUp = up;
}
// Hail: a long time in the core of a storm dents the plane (missions only, once per flight)
function wxHail(dt) {
  const W = F.wx; if (!W || F.free || W.hail) return;
  if (W.in === 2 && F.st.h > 1200) W.coreT += dt;
  if (W.coreT > 8) { W.hail = charge(Math.max(40, F.s.cost * 0.06), 'Hail damage') || -1; showWarn('red', `Hail! Ice stones are denting the wings${W.hail > 0 ? ': ' + money(W.hail) + ' repair bill' : ''}. Get out of the storm.`, 7); save(); }
}
// ----- 3D: storm towers, rain streaks, stars, night lights -----
function buildStorms() {
  if (W3.storms) { M.drop(W3.storms); W3.storms = null; }
  if (!F.wx.cells.length) return;
  const g = new T.Group(); let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // a cumulonimbus: a dark rain base, a billowing tower of puffs, and a flat anvil spreading at the top.
  // Unit-wide in x/z (the group is scaled by the storm's radius), real metres in height.
  const puff = (x, y, z, rx, ry) => { const g = new T.IcosahedronGeometry(1, 1); const p = g.attributes.position, sd = rnd() * 100; for (let i = 0; i < p.count; i++) { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), h = Math.sin(X * 12.99 + Y * 78.23 + Z * 37.72 + sd) * 43758.5, f = 0.82 + 0.36 * (h - Math.floor(h)); p.setXYZ(i, X * f, Y * f, Z * f); } g.scale(rx, ry, rx * (0.85 + rnd() * 0.3)); g.translate(x, y, z); return g; };
  const base = [], top = [];
  for (let i = 0; i < 4; i++) base.push(puff((rnd() - 0.5) * 0.5, 1500 + rnd() * 500, (rnd() - 0.5) * 0.5, 0.55 + rnd() * 0.2, 700));
  for (let k = 0; k < 7; k++) { const y = 2700 + k * 1050, w = 0.6 - k * 0.035; for (let i = 0; i < 3; i++) top.push(puff((rnd() - 0.5) * 0.4, y + rnd() * 500, (rnd() - 0.5) * 0.4, w * (0.65 + rnd() * 0.35), 1500 + rnd() * 600)); }
  top.push(puff(0.15, 10200, 0, 1.7, 650), puff(-0.3, 10000, 0.2, 1.3, 550), puff(0.7, 9900, -0.2, 1.0, 450)); // the anvil
  const baseG = M.mergeGeos(base), topG = M.mergeGeos(top);
  const shaft = new T.CylinderGeometry(0.5, 0.6, 1400, 10, 1, true).translate(0, 700, 0);
  const shaftM = new T.MeshBasicMaterial({ color: 0x4a5462, transparent: true, opacity: 0.45, depthWrite: false, side: T.DoubleSide });
  for (const c of F.wx.cells) {
    const m = new T.MeshPhongMaterial({ color: 0xc4cad2, flatShading: true, shininess: 0, emissive: 0x000000 }), mb = new T.MeshPhongMaterial({ color: 0x5b6470, flatShading: true, shininess: 0, emissive: 0x000000 });
    const cg = new T.Group(); cg.add(new T.Mesh(topG, m), new T.Mesh(baseG, mb), new T.Mesh(shaft, shaftM));
    const pts = []; let x = (rnd() - 0.5) * 0.5, z = (rnd() - 0.5) * 0.5; for (let i = 0; i <= 8; i++) { pts.push(new T.Vector3(x, 1500 * (1 - i / 8), z)); x += (rnd() - 0.5) * 0.25; z += (rnd() - 0.5) * 0.25; }
    const bolt = new T.Line(new T.BufferGeometry().setFromPoints(pts), new T.LineBasicMaterial({ color: 0xf4f0ff, fog: false })); bolt.visible = false; cg.add(bolt);
    c.mesh = cg; c.mats = [m, mb]; c.bolt = bolt; g.add(cg);
  }
  W3.storms = g; W3.scene.add(g);
}
function buildNightLights() {
  M.drop(W3.nightLights);
  const ces = F.ces, g = new T.Group(); let seed = 77; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const town = [], run = [];
  for (const [nm, lo, la, sz] of TOWNS) { const [x, y] = toXY(lo, la), n = 90 * sz * sz + 50, R = 1600 * sz; for (let i = 0; i < n; i++) { const r = R * Math.sqrt(rnd()), b = rnd() * 6.283; town.push(x + Math.sin(b) * r, ces ? 40 : 6, -(y + Math.cos(b) * r)); } }
  for (const a of Object.values(AIR)) {
    const fx = Math.sin(a.rw), fy = Math.cos(a.rw), rx = Math.cos(a.rw), ry = -Math.sin(a.rw), h = (ces ? a.elev || 0 : 0) + 3;
    for (let u = -1400; u <= 1400; u += 140) for (const w of [-36, 36]) run.push(a.x + fx * u + rx * w, h, -(a.y + fy * u + ry * w));
    for (let u = 0; u < 6; u++) { const k = 1500 + u * 90; for (const s of [-1, 1]) run.push(a.x + fx * k * s, h, -(a.y + fy * k * s)); } // approach lights off both ends
  }
  const pts = (arr, col, size) => { const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(arr, 3)); const p = new T.Points(geo, new T.PointsMaterial({ color: col, size, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false })); p.frustumCulled = false; return p; };
  const tp = pts(town, 0xffc977, 3), rp = pts(run, 0xfff4c0, 4.5); g.add(tp, rp); g.userData.mats = [tp.material, rp.material];
  W3.nightLights = g; W3.scene.add(g);
  if (!W3.stars) {
    const s = []; seed = 5;
    for (let i = 0; i < 1100; i++) { const u = rnd() * 2 - 1, b = rnd() * 6.283, y = Math.abs(u) * 0.95 + 0.03, r = Math.sqrt(1 - y * y); s.push(Math.cos(b) * r * 400000, y * 400000, Math.sin(b) * r * 400000); }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(s, 3));
    W3.stars = new T.Points(geo, new T.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    W3.stars.frustumCulled = false; W3.sky.add(W3.stars);
  }
  if (!W3.deck) { // rain days: a solid layer of cloud you can climb out of into the sunshine
    W3.deck = new T.Mesh(new T.PlaneGeometry(900000, 900000), new T.MeshBasicMaterial({ color: 0xc8ced4, side: T.DoubleSide }));
    W3.deck.rotation.x = -Math.PI / 2; W3.deck.frustumCulled = false; W3.deck.visible = false; W3.scene.add(W3.deck);
  }
  if (!W3.rain) {
    const N = 1600, pos = new Float32Array(N * 6), base = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) base[i] = (Math.random() * 2 - 1) * 70;
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    W3.rain = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0xc4d2e2, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    W3.rain.frustumCulled = false; W3.rain.userData.base = base; W3.rain.visible = false; W3.scene.add(W3.rain);
  }
}
// rain streaks in a 140 m box that travels with the camera; they stream past faster the faster you fly
function drawRain(k, rdt) {
  const R = W3.rain; if (!R) return;
  R.visible = k > 0.02; if (!R.visible) return;
  const st = F.st, b = R.userData.base, pos = R.geometry.attributes.position.array, N = b.length / 3;
  const vx = -(st.gx || 0), vy = -9 - st.v * Math.sin(st.gam), vz = (st.gy || 0); // air (and rain) relative to the plane, in Three.js axes
  const sp = Math.hypot(vx, vy, vz), L = clamp(sp * 0.05, 1.5, 7), ux = vx / sp * L, uy = vy / sp * L, uz = vz / sp * L;
  const n = Math.floor(N * clamp(k, 0.15, 1)), wrap = v => v > 70 ? v - 140 : v < -70 ? v + 140 : v;
  for (let i = 0; i < N; i++) {
    const j = i * 3; b[j] = wrap(b[j] + vx * rdt); b[j + 1] = wrap(b[j + 1] + vy * rdt); b[j + 2] = wrap(b[j + 2] + vz * rdt);
    const o = i * 6;
    if (i >= n) { pos[o] = pos[o + 3] = 1e6; pos[o + 1] = pos[o + 4] = pos[o + 2] = pos[o + 5] = 0; continue; }
    pos[o] = b[j]; pos[o + 1] = b[j + 1]; pos[o + 2] = b[j + 2]; pos[o + 3] = b[j] + ux; pos[o + 4] = b[j + 1] + uy; pos[o + 5] = b[j + 2] + uz;
  }
  R.geometry.attributes.position.needsUpdate = true;
  R.position.copy(W3.cam.position); R.material.opacity = 0.25 + 0.35 * k;
}
const _cs = Array.from({ length: 32 }, () => new T.Color()); let _ci = 0;
const _c = h => _cs[_ci = (_ci + 1) & 31].set(h); // scratch colours, reused round and round (about 16 per frame)
// Sky colour, sunlight, fog, stars, lights, storms and rain for this moment of the flight
function drawSky(rt) {
  const W = F.wx || { sky: 'clear', cells: [], rain: 0 }, rdt = F.lastRdt || 0.016, st = F.st;
  const clock = flightClock(), alt = sunAlt(clock, planeLon()), dayK = clamp((alt + 4) / 12, 0, 1);
  const above = st.h > DECK;
  const ov = clamp((W.sky === 'rain' ? (above ? 0.05 : 0.75) : W.sky === 'storm' ? 0.2 : 0) + W.rain * 0.5, 0, 0.95); // overcast
  if (W3.deck) { W3.deck.visible = W.sky === 'rain'; if (W3.deck.visible) { W3.deck.position.set(W3.cam.position.x, DECK, W3.cam.position.z); W3.deck.material.color.setHex(above ? 0xe6eaee : 0x8a939c).multiplyScalar(0.12 + 0.88 * dayK); } }
  const gold = clamp(1 - Math.abs(alt - 2) / 9, 0, 1) * (1 - ov * 0.8);
  const grey = _c(0x7d8791).multiplyScalar(0.12 + 0.88 * dayK);
  const topC = _c(0x060b20).lerp(_c(0x2f7fd6), dayK).lerp(_c(0x3b3270), gold * 0.4).lerp(grey, ov * 0.85);
  const midC = _c(0x0c1533).lerp(_c(0x8fd0f5), dayK).lerp(_c(0xff8a5c), gold * 0.85).lerp(grey, ov * 0.85);
  const botC = _c(0x121a34).lerp(_c(0xd8f0fb), dayK).lerp(_c(0xffc08a), gold * 0.8).lerp(grey, ov * 0.85);
  const key = topC.getHexString() + midC.getHexString() + botC.getHexString();
  if (W3.skyKey !== key) { W3.sky.userData.paint(topC, midC, botC); W3.scene.fog.color.copy(botC); W3.skyKey = key; }
  // lightning: flashes in grown-up storms, and thunder that arrives later the farther away it is
  let flash = 0;
  for (const c of W.cells) {
    if (!c.mesh) continue;
    c.mesh.visible = c.sf > 0.02; c.mesh.position.set(c.x, 0, -c.y); c.mesh.scale.set(Math.max(c.re, 1), Math.max(c.sf, 0.01), Math.max(c.re, 1));
    c.flash = Math.max(0, c.flash - rdt);
    if (c.sf > 0.6 && (c.next -= rdt) <= 0) {
      c.next = 3 + Math.random() * 9; c.flash = 0.2;
      const dkm = Math.hypot(st.x - c.x, st.y - c.y, st.h - 4000) / 1000;
      if (dkm < 60) SND.thunder(dkm);
      if (dkm < 25 && performance.now() - W.thunderNote > 25000) {
        W.thunderNote = performance.now(); const secs = Math.max(1, Math.round(dkm * 1000 / 340));
        setTimeout(() => { if (F && F.live && F.wx === W) showWarn('amb', `⚡ Thunder ${secs} s after the flash: that storm is about ${Math.max(1, Math.round(dkm))} km away. (Sound travels about 1 km every 3 seconds.)`, 7); }, secs * 1000);
      }
    }
    const on = c.flash > 0 && (c.flash > 0.13 || c.flash < 0.07); // a double flicker
    c.bolt.visible = on;
    c.mats[0].emissive.setScalar(on ? 0.85 : 0.22 * dayK); c.mats[0].color.setHex(0xc4cad2).multiplyScalar(0.2 + 0.8 * dayK);
    c.mats[1].emissive.setScalar(on ? 0.6 : 0.03 * dayK); c.mats[1].color.setHex(0x5b6470).multiplyScalar(0.25 + 0.75 * dayK);
    c.mesh.children[2].material.color.setHex(0x4a5462).multiplyScalar(0.2 + 0.8 * dayK);
    if (on) flash = Math.max(flash, clamp(1 - Math.hypot(st.x - c.x, st.y - c.y) / 40000, 0, 1));
  }
  W3.hemi.intensity = 0.2 + 0.43 * dayK * (1 - 0.35 * ov) + flash * 0.9;
  W3.hemi.color.set(0x8796c4).lerp(_c(0xe8f6ff), dayK);
  W3.sun.intensity = 0.04 + 0.55 * dayK * (1 - 0.6 * ov);
  W3.sun.color.set(dayK < 0.05 ? 0x9fb4ff : gold > 0.3 ? 0xffa868 : 0xfff4e0);
  const ang = Math.PI * clamp((clock + solarShift(planeLon()) - SUNRISE) / (SUNSET - SUNRISE), 0, 1), ar = Math.max(alt, 8) * Math.PI / 180;
  W3.sun.position.set(Math.cos(ang) * Math.cos(ar), Math.sin(ar), 0.45 * Math.sin(ang) * Math.cos(ar));
  // fog closes in with rain
  const far = 320000 / (1 + 26 * W.rain); W3.scene.fog.far = far; W3.scene.fog.near = Math.min(40000, far * 0.03);
  // clouds go grey in rain and dark at night
  if (W3.clouds) { const cm = W3.clouds.mesh.material; cm.color.set(0xffffff).lerp(_c(0x8a939e), ov * 0.8).multiplyScalar(0.25 + 0.75 * dayK); cm.emissive.set(0x556070).multiplyScalar(0.15 + 0.85 * dayK); }
  const nightK = clamp((2 - alt) / 8, 0, 1) * (0.6 + 0.4 * (1 - ov));
  if (W3.stars) W3.stars.material.opacity = nightK * (1 - ov);
  if (W3.nightLights) for (const m of W3.nightLights.userData.mats) m.opacity = clamp((3 - alt) / 6, 0, 1) * (1 - 0.75 * W.rain);
  drawRain(W.rain, rdt);
  // satellite map: Cesium lights the land by the real sun; add the rain's grey and a touch of night blue on top
  const tint = $('wxTint');
  if (tint) { const a = F.ces ? Math.max(ov * 0.4, flash * 0.3) : 0, k2 = (a * 100 | 0) + ':' + (flash > 0); if (tint.dataset.k !== k2) { tint.dataset.k = k2; tint.style.background = a ? (flash > 0 ? `rgba(235,235,255,${a})` : `rgba(70,78,88,${a})`) : 'transparent'; } }
  if (F.ces && TER.weather) TER.weather(W.rain);
}
function draw3D(rt) {
  cloudFog(Math.min(0.1, rt - (W3.fogT || rt))); W3.fogT = rt;
  if (W3.zones) for (const z of W3.zones) { const k = z.userData.dest ? 0.5 + 0.5 * Math.sin(rt * 3) : 0; z.userData.edge.material.opacity = 0.65 + 0.35 * k; z.userData.fill.material.opacity = (z.userData.dest ? 0.14 : 0.08) + 0.08 * k;
    const d = W3.cam.position.distanceTo(z.position); z.userData.far.material.opacity = clamp((d - 6000) / 10000, 0, 1) * (z.userData.dest ? 0.75 : 0.45); }
  const st = F.st, c = F.c, p = W3.plane, yo = F.ces ? 0 : 2; // chart map: the ground sits 2 m up
  p.position.set(st.x, st.h + yo + (p.userData.lift || 1.5), -st.y);
  F.gearT = clamp((F.gearT || 0) + (c.gear === false ? 1 : -1) * (F.lastRdt || 0.016) / 2, 0, 1); M.setGear(p, F.gearT);
  p.rotation.set(0, 0, 0); p.rotation.order = 'YXZ';
  p.rotation.y = -st.psi; p.rotation.x = st.gam + (c.aoa - s_inc()) * Math.PI / 180 * Math.cos(c.bank); p.rotation.z = -c.bank;
  M.animate(p, rt, st.fuel > 0 ? (st.rpm === undefined ? c.th : st.rpm) : 0, { roll: (KEYS.ArrowRight ? 1 : 0) - (KEYS.ArrowLeft ? 1 : 0), pitch: ((KEYS.ArrowUp ? 1 : 0) - (KEYS.ArrowDown ? 1 : 0)) * (pilot() ? -1 : 1), yaw: ((KEYS.ArrowRight ? 1 : 0) - (KEYS.ArrowLeft ? 1 : 0)) * 0.4 });
  // shadow on the ground: fades out as you climb
  if (W3.shadow) { const agl = st.h - F.gnd, op = 0.32 * clamp(1 - agl / 150, 0, 1); W3.shadow.visible = op > 0.01;
    if (op > 0.01) { W3.shadow.userData.mat.opacity = op; W3.shadow.position.set(st.x, F.gnd + yo + 0.6, -st.y); poseShadow(p); } }
  if (!F.paused) stepTraffic(F.lastRdt || 0.016, rt);
  if (F.ces) for (const ap of W3.airports) ap.visible = Math.abs(ap.position.x - st.x) + Math.abs(ap.position.z + st.y) < 30000;
  // wind turbines turn with the wind (only the nearby ones, to save time), airport beacons flash
  if (W3.turbs) { const spin = Math.min(2.2, P.WIND.base * 0.16 + 0.2) * (F.lastRdt || 0.016); for (const t of W3.turbs) { const near = Math.abs(t.x - st.x) + Math.abs(t.y - st.y) < 40000; t.rotor.visible = near && !F.ces; if (near) { t.rotor.userData.spin += spin; t.rotor.rotation.z = t.rotor.userData.spin; } } }
  for (const ap of W3.airports) { const b = ap.userData.beacon; if (b) b.material.color.setHex((rt % 2) < 1 ? 0x40ff70 : 0xffffff); }
  // chase camera
  const span = Math.max(G.build.span, F.s.F.len), big = Math.max(0, span - 18), back = [11, 70, 16][W3.camMode] + span * 0.75 + big, up = [3, 24, 1.5][W3.camMode] + span * 0.12 + big * 0.15; // big planes: the camera stands further back
  const fx = Math.sin(st.psi), fy = Math.cos(st.psi), rdt = F.lastRdt || 0.016;
  // The camera follows a smoothed climb angle: the plane's small wobbles and gust bumps show on the plane itself,
  // while the ground and horizon stay steady instead of shaking with every bump.
  if (W3.camFor !== F) { W3.camGam = st.gam; W3.camFor = F; }
  W3.camGam += (st.gam - W3.camGam) * (1 - Math.exp(-rdt / 0.7));
  const cg = W3.camGam;
  let want;
  if (W3.camMode === 2) want = new T.Vector3(st.x + fy * back, st.h + up + 3, -(st.y - fx * back)); // side view
  else want = new T.Vector3(st.x - fx * back * Math.cos(cg), st.h + up - Math.sin(cg) * back, -(st.y - fy * back * Math.cos(cg)));
  want.y = Math.max(want.y, F.gnd + 3);
  const off = want.sub(p.position);
  if (!W3.camPos) W3.camPos = off.clone();
  W3.camPos.lerp(off, 1 - Math.exp(-rdt * 7.5)); // same easing at any frame rate (0.12 per frame at 60 fps)
  // look around: drag with the mouse to swing the camera around the plane, scroll to zoom; it drifts back behind after a moment
  const lk = LOOK;
  if (!lk.drag && performance.now() - lk.t > 2500) { const k = 1 - Math.exp(-rdt * 1.8); lk.az -= lk.az * k; lk.el -= lk.el * k; }
  const o = W3.camPos.clone().multiplyScalar(lk.zoom);
  if (Math.abs(lk.az) > 1e-4 || Math.abs(lk.el) > 1e-4) { o.applyAxisAngle(Y_AXIS, lk.az); const side = new T.Vector3().crossVectors(o, Y_AXIS); if (side.lengthSq() > 1e-6) o.applyAxisAngle(side.normalize(), lk.el); }
  W3.cam.position.copy(p.position).add(o);
  W3.cam.position.y = Math.max(W3.cam.position.y, F.gnd + 3);
  // sense of speed: the view widens as you go faster (from 60° up to 76°)
  { const f = 60 + 16 * clamp((st.v - 50) / 230, 0, 1); W3.fov = (W3.fov || 60) + (f - (W3.fov || 60)) * (1 - Math.exp(-rdt / 0.8));
    if (Math.abs(W3.cam.fov - W3.fov) > 0.05) { W3.cam.fov = W3.fgCam.fov = W3.fov; W3.cam.updateProjectionMatrix(); W3.fgCam.updateProjectionMatrix(); } }
  const orbit = clamp((Math.abs(lk.az) + Math.abs(lk.el)) / 0.3, 0, 1); // while looking around, aim at the plane itself
  if (W3.camMode === 0) { const a = new T.Vector3(st.x + fx * 120, st.h + yo + up * 0.9 + Math.sin(cg) * 120, -(st.y + fy * 120)).lerp(p.position, orbit); W3.cam.lookAt(a); } // chase: plane just below the middle of the screen
  else { const d = (W3.camMode === 1 ? 30 : 0) * (1 - orbit); W3.cam.lookAt(p.position.x + fx * d, p.position.y, p.position.z - fy * d); } // high view and side view look at the plane
  W3.beacons.forEach(b => b.userData.ring && (b.userData.ring.rotation.z = rt * 0.6));
  updateSpot(rt);
  drawSky(rt);
  W3.sky.position.copy(W3.cam.position);
  // classmates' planes: exaggerate their size with distance so they read on the horizon
  const seen = new Set();
  for (const pr of peers) {
    const f = pr.presence && pr.presence.f; if (!f || (pr.isMe && pr.sameTab) || typeof f.x !== 'number') continue;
    const id = pr.peer; seen.add(id);
    let o = W3.peerObjs.get(id);
    // the same object as last frame means the same design; only write it out when a new one arrives
    const bkey = o && o.bref === pr.presence.b && o.t === pr.presence.t ? o.bkey : JSON.stringify(pr.presence.b || {}) + (pr.presence.t ? 't' : '');
    if (o) { o.bref = pr.presence.b; o.t = pr.presence.t; }
    if (!o || o.bkey !== bkey) {
      if (o) M.drop(o.g);
      let model; try { model = M.plane(sanitizeBuild(pr.presence.b)); } catch (e) { model = M.plane(fresh().build); }
      const g = new T.Group(); g.add(model); const lb = pr.presence.t ? M.label('Teacher', '#ffffff', '#1d5d95ee') : M.label(String(pr.presence.n || 'Pilot').slice(0, 24), '#1b1b1b', '#ffd23fe6'); g.add(lb);
      o = { g, model, lb, bkey, pos: new T.Vector3(f.x, f.h, -f.y) }; W3.peerObjs.set(id, o); W3.scene.add(g);
    }
    if (o.lastF !== f) { o.lastF = f; o.recv = performance.now(); }
    const age = Math.min(10, (performance.now() - o.recv) / 1000); // extrapolate between updates
    const gx = typeof f.gx === 'number' ? f.gx : (f.v || 0) * Math.sin(f.p || 0), gy = typeof f.gy === 'number' ? f.gy : (f.v || 0) * Math.cos(f.p || 0);
    o.pos.lerp(new T.Vector3(f.x + gx * age, f.h + yo + (o.model.userData.lift || 1.5), -(f.y + gy * age)), 0.15);
    o.g.position.copy(o.pos);
    o.model.rotation.order = 'YXZ'; o.model.rotation.set((f.g || 0), -(f.p || 0), -(f.k || 0));
    if (F.free && f.m === 'free') checkCollide(pr, o, f);
    const d = o.pos.distanceTo(W3.cam.position), sc = clamp(d / 900, 1, 60);
    o.model.scale.setScalar(sc); o.lb.position.set(0, 12 * sc + 10, 0);
    if (!(rt - o.lbT < 0.25)) { o.lbT = rt; o.lb.userData.setText(String(pr.presence.n || 'Pilot').slice(0, 24) + ' · ' + (d > 2000 ? Math.round(d / 1000) + ' km' : Math.round(d) + ' m')); }
    o.gearT = clamp((o.gearT || 0) + (f.gd === 0 ? 0.01 : -0.01), 0, 1); M.setGear(o.model, o.gearT);
    M.animate(o.model, rt, f.th || 0.5);
  }
  for (const [id, o] of W3.peerObjs) if (!seen.has(id)) { M.drop(o.g); W3.peerObjs.delete(id); }
  drawGhosts(rt, yo);
}
function sanitizeBuild(b) {
  b = b || {}; const d = fresh().build;
  const ok = (list, id) => list.some(x => x.id === id);
  return { span: clamp(+b.span || d.span, P.WING.spanMin, P.WING.spanMax), chord: clamp(+b.chord || d.chord, P.WING.chordMin, P.WING.chordMax), fus: ok(P.FUSELAGES, b.fus) ? b.fus : d.fus, eng: ok(P.ENGINES, b.eng) ? b.eng : d.eng, n: [2, 4].includes(+b.n) ? +b.n : 1, tank: ok(P.TANKS, b.tank) ? b.tank : d.tank, ap: !!b.ap, paint: M.PAINTS.some(p => p.id === b.paint) ? b.paint : 'white', inc: clamp(isFinite(+b.inc) && b.inc !== null && b.inc !== '' ? +b.inc : 2, P.WING.incMin, P.WING.incMax), nose: clamp(isFinite(+b.nose) && b.nose !== null && b.nose !== '' ? +b.nose : 0.5, 0, 1), tail: clamp(+b.tail || 1, P.WING.tailMin, P.WING.tailMax), sweep: clamp(+b.sweep || 0, 0, P.WING.sweepMax) };
}

// ---------- Ghost races on the short hops ----------
// Each finished hop saves a thinned flight path (time, x, y, height, heading). Next time, the fastest classmate
// and your own best fly alongside as see-through ghosts, and the HUD shows who is ahead.
const ghostKey = id => 'bf-ghost:' + (NET.uid || G.name || 'me') + ':' + id;
let hopBests = {}; const hopBestsAt = {};
// the class best for one hop: asked for when that hop is picked, and again after 5 minutes (each answer carries whole flight paths, so it is big)
const noteHopBest = (id, l) => { hopBestsAt[id] = Date.now(); hopBests[id] = (l || []).find(g => !g.me) || null; if (hopBests[id]) hopBests[id] = { name: hopBests[id].name, secs: hopBests[id].secs }; };
function loadHopBest(m) {
  if (DEMO || !m || !m.hop || Date.now() - (hopBestsAt[m.id] || 0) < 300000) return; hopBestsAt[m.id] = Date.now();
  NET.ghosts(m.id).then(l => { const was = JSON.stringify(hopBests[m.id] || null); noteHopBest(m.id, l); if (screen === 'missions' && !(F && F.live) && JSON.stringify(hopBests[m.id]) !== was) renderMissions(); }).catch(() => { });
}
function setupGhosts(m) {
  clearGhosts(); F.ghosts = [];
  if (!m.hop) return;
  try { const g = JSON.parse(localStorage.getItem(ghostKey(m.id)) || 'null'); if (g && g.path && g.path.length > 2) F.ghosts.push({ name: 'Your best', secs: g.secs, path: g.path, me: true }); } catch (e) { }
  const fl = F;
  if (!DEMO) NET.ghosts(m.id).then(list => {
    noteHopBest(m.id, list);
    if (F !== fl || !F.live) return;
    const other = (list || []).find(g => !g.me && g.path && g.path.length > 2);
    if (other) { F.ghosts.unshift({ name: other.name, secs: other.secs, path: other.path }); showWarn('blu', 'Racing ' + other.name + '\'s ghost (' + fmtT(other.secs) + '). Beat it to the runway!', 5); }
  }).catch(() => { });
}
function ghostAt(g, t) {
  const p = g.path; if (t <= p[0][0]) return p[0]; if (t >= p[p.length - 1][0]) return p[p.length - 1];
  let lo = 0, hi = p.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p[mid][0] <= t) lo = mid; else hi = mid; }
  const a = p[lo], b = p[hi], f = (t - a[0]) / Math.max(1, b[0] - a[0]);
  let dp = b[4] - a[4]; if (dp > Math.PI) dp -= 2 * Math.PI; if (dp < -Math.PI) dp += 2 * Math.PI;
  return [t, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f, a[4] + dp * f];
}
function clearGhosts() { if (W3.ghostObjs) for (const o of W3.ghostObjs) M.drop(o.g); W3.ghostObjs = []; }
function drawGhosts(rt, yo) {
  if (!F || !F.ghosts || !F.ghosts.length || !W3.scene) return;
  if (!W3.ghostObjs || W3.ghostObjs.length !== F.ghosts.length) {
    clearGhosts();
    W3.ghostObjs = F.ghosts.map(g => {
      const model = M.plane(fresh().build); model.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.45; o.material.depthWrite = false; } });
      const grp = new T.Group(); grp.add(model); const lb = M.label('Ghost: ' + g.name, '#ffffff', g.me ? '#5a6b78cc' : '#6b3596dd'); grp.add(lb); W3.scene.add(grp);
      return { g: grp, model, lb };
    });
  }
  F.ghosts.forEach((g, i) => {
    const o = W3.ghostObjs[i], q = ghostAt(g, F.t);
    o.g.position.set(q[1], q[3] + yo + (o.model.userData.lift || 1.5), -q[2]);
    o.model.rotation.order = 'YXZ'; o.model.rotation.set(0, -q[4], 0);
    const d = o.g.position.distanceTo(W3.cam.position), sc = clamp(d / 900, 1, 60);
    o.model.scale.setScalar(sc); o.lb.position.set(0, 12 * sc + 10, 0);
    M.animate(o.model, rt, 0.6);
  });
}
// distance ahead (+) or behind (−) the first ghost, measured as distance left to the destination
function ghostHud() {
  if (!F || !F.ghosts || !F.ghosts.length || F.free) return '';
  const g = F.ghosts[0], q = ghostAt(g, F.t), t = AIR[F.m.legs[F.m.legs.length - 1]];
  const mine = Math.hypot(F.st.x - t.x, F.st.y - t.y), theirs = F.t >= g.path[g.path.length - 1][0] ? 0 : Math.hypot(q[1] - t.x, q[2] - t.y);
  const d = (theirs - mine) / 1000;
  return `<span class="ghostHud">👻 ${esc(g.name)}: <b style="color:${d >= 0 ? 'var(--ok)' : 'var(--sun)'}">${Math.abs(d) < 0.2 ? 'level' : Math.abs(d).toFixed(1) + ' km ' + (d > 0 ? 'behind you' : 'ahead')}</b></span>`;
}
function hopFinished() {
  const id = F.m.id, secs = Math.round(F.t);
  G.hopBest = G.hopBest || {}; const prev = G.hopBest[id], pb = !prev || secs < prev;
  if (pb) G.hopBest[id] = secs;
  const path = thinLog(F.path.concat([[secs, Math.round(F.st.x), Math.round(F.st.y), Math.round(F.st.h), +F.st.psi.toFixed(2)]]), 600);
  if (pb && !DEMO) { try { localStorage.setItem(ghostKey(id), JSON.stringify({ secs, path })); } catch (e) { } if (!DEMO) NET.ghostSave(id, secs, path).catch(() => { }); }
  const rival = F.ghosts && F.ghosts.find(g => !g.me);
  F.raceNote = `${ico('clock')} <b>${fmtT(secs)}</b>${pb ? (prev ? ' · new personal best (was ' + fmtT(prev) + ')' : ' · your first time on this hop') : ' · your best is ' + fmtT(prev)}`
    + (rival ? (secs < rival.secs ? ` · you beat ${esc(rival.name)}'s ghost by ${fmtT(rival.secs - secs)}!` : ` · ${esc(rival.name)}'s ghost was ${fmtT(secs - rival.secs)} faster`) : '');
}
// ---------- Things that happen on the way ----------
const FLIGHT_EVENTS = [
  { id: 'carb', piston: true, title: 'The engine is running rough', text: 'The engine RPM is slowly dropping. You are flying through damp, cool air at about 8 °C.',
    opts: [['Turn on carburettor heat', true, 'Right. Fuel evaporating in the carburettor cools the air so much that ice can form even at 8 °C. Warm air melts it and the engine smooths out.'],
      ['Push the throttle to full', false, 'More throttle can\'t clear ice blocking the carburettor. The engine kept losing power and burned extra fuel until you found the carb heat.'],
      ['Climb higher', false, 'Higher air is colder, so the icing got worse before you found the carb heat. It burned extra fuel.']], fuel: 0.07 },
  { id: 'wind', title: 'Stronger headwind', text: 'The headwind at your height is 30 km/h stronger than forecast. Pilots below you report lighter winds.',
    opts: [['Descend to where the wind is lighter', true, 'Right. Friction with the ground slows the wind near the surface, so lower down the headwind costs you less time and fuel.'],
      ['Fly faster to get there sooner', false, 'Drag grows with the square of speed, so flying faster into the wind burned a lot more fuel per kilometre.'],
      ['Keep going exactly as planned', false, 'The stronger headwind cut your ground speed, so the trip took longer and used more fuel than planned.']], fuel: 0.06 },
  { id: 'alt', title: 'Red ALT light', text: 'The alternator has stopped charging. The battery now powers everything: radios, lights and instruments.',
    opts: [['Switch off what you don\'t need', true, 'Right. A battery stores a fixed amount of energy. Less current means it lasts longer, so the radio still works when you call the airport.'],
      ['Switch everything on to test it', false, 'More current drained the battery faster. The radio died before landing and a technician had to come out to the plane.'],
      ['Ignore it', false, 'The battery went flat before landing, so you landed without a radio. A technician had to check the plane.']], cost: 60 },
  { id: 'turb', title: 'Bumpy air ahead', text: 'Tall, dark clouds ahead and the ride is getting rough.',
    opts: [['Slow down to the rough-air speed', true, 'Right. A gust hits the wing harder when you fly faster. Slowing down keeps the loads on the wings safe.'],
      ['Speed up to get through quickly', false, 'At high speed each gust slammed the wings much harder, and a mechanic found a bent panel after landing.'],
      ['Climb into the clouds to get above it', false, 'Inside storm clouds the up- and down-drafts are worst. The plane was thrown around and needed an inspection.']], cost: 70 },
  { id: 'ice', title: 'Ice on the wings', text: 'You are in a cloud at −4 °C and ice is building up on the front edge of the wings.',
    opts: [['Leave the cloud: descend to warmer air', true, 'Right. Ice ruins the wing\'s smooth curved shape: less lift, more drag and a higher stall speed. Warmer air melts it.'],
      ['Raise the nose to hold your height', false, 'An iced wing stalls at a smaller angle. You got close to a stall, and the extra drag burned fuel.'],
      ['Keep going through the cloud', false, 'More ice built up: the extra weight and drag burned a lot of fuel before you got out.']], fuel: 0.06 },
];
function openFlightEvent() {
  const jet = F.s.E && F.s.E.kind === 'jet', list = FLIGHT_EVENTS.filter(e => !(e.piston && jet));
  const ev = list[Math.floor(Math.random() * list.length)]; if (!ev) return;
  F.evOpen = true; F.wasPaused = F.paused; F.paused = true; for (const k in KEYS) KEYS[k] = false;
  if (F.warp > 1) { F.warp = 1; renderControls(); }
  const order = ev.opts.map((_, i) => i).sort(() => Math.random() - 0.5);
  const box = document.createElement('div'); box.id = 'fev'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  box.innerHTML = `<div class="dialog"><div class="fevTop">⚠ In flight</div><h2>${esc(ev.title)}</h2><p>${esc(ev.text)}</p><p><b>What do you do?</b></p><div class="fevOpts">${order.map(i => `<button data-ev="${i}">${esc(ev.opts[i][0])}</button>`).join('')}</div></div>`;
  $('fly').appendChild(box); box.querySelector('button').focus();
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-ev]');
    if (b) {
      const [label, ok, why] = ev.opts[+b.dataset.ev]; let cost = '';
      if (ok) { earn(40, 'Good call in flight'); cost = ' <span class="pay">+$40 for good airmanship</span>'; }
      else if (ev.fuel) { const lost = Math.min(F.st.fuel * 0.5, F.s.fuelKg * ev.fuel); F.st.fuel -= lost; cost = ` <span class="bad">−${Math.round(lost / P.FUEL_KG_PER_L)} L of fuel</span>`; }
      else if (ev.cost) { const c = charge(ev.cost, 'Repairs: in-flight event'); if (c) cost = ` <span class="bad">−${money(c)} repair bill</span>`; }
      if (!DEMO) NET.logEvent('flightEvent', { id: ev.id, pick: label, right: ok, mission: F.m.id });
      save();
      box.querySelector('.dialog').innerHTML = `<div class="fevTop">⚠ In flight</div><h2>${ok ? '✓ Good call' : '✗ That cost you'}</h2><p>${esc(why)}${cost}</p><button class="go" id="fevGo">Keep flying</button>`;
      $('fevGo').focus(); return;
    }
    if (e.target.id === 'fevGo') { box.remove(); F.evOpen = false; F.paused = F.wasPaused || false; }
  });
}

// ---------- Main loop ----------
let lastT = performance.now();
const SND = makeSound();
function sndBtn() { const b = $('sndBtn'); if (b) { b.textContent = SND.muted ? '🔇' : '🔊'; b.setAttribute('aria-pressed', !SND.muted); } }
$('sndBtn').onclick = () => { SND.setMuted(!SND.muted); sndBtn(); }; sndBtn();
function flightSound(rdt) {
  if (!F || !F.live || F.paused || F.evOpen || !$('fly').classList.contains('on') || $('pauseMenu').classList.contains('on')) return SND.update(null);
  const near = P.A_STALL - 2, a = F.c.aoa;
  SND.update({ th: F.st.rpm === undefined ? F.c.th : F.st.rpm, v: F.st.v, jet: F.s.E && F.s.E.kind === 'jet', running: F.st.fuel > 0, rain: F.wx ? F.wx.rain : 0, stall: F.last && F.last.stalled ? 1 : !F.st.onGround && a > near ? 0.5 : 0, dt: rdt });
}
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  const r = R3;
  flightSound(rdt);
  perfWatch(rdt, (F && F.live && $('fly').classList.contains('on')) || screen === 'tunnel' || screen === 'hangar');
  if (F && F.live && $('fly').classList.contains('on') && !SM) {
    stepFlight(rdt);
    if (!F.live) return;
    const asp = sizeTo($('fly')); W3.cam.aspect = asp; W3.cam.updateProjectionMatrix();
    draw3D(now / 1000); adi();
    if (F.ces) { W3.cam.updateMatrixWorld(); const [lo, la] = fromXY(F.st.x, F.st.y); TER.sync(W3.cam, lo, la, F.st.x, -F.st.y, (F.clock0 - 6) * 3600 + F.t); TER.render(); }
    W3.fgHemi.intensity = Math.max(0.32, W3.hemi.intensity); W3.fgSun.color.copy(W3.sun.color); W3.fgSun.intensity = Math.max(0.12, W3.sun.intensity); W3.fgSun.position.copy(W3.sun.position);
    W3.fgCam.position.copy(W3.cam.position); W3.fgCam.quaternion.copy(W3.cam.quaternion); W3.fgCam.aspect = W3.cam.aspect; W3.fgCam.updateProjectionMatrix();
    relOrigin(W3.cam); r.autoClear = false; r.clear(); r.render(W3.scene, W3.cam); r.clearDepth(); r.render(W3.fg, W3.fgCam); r.autoClear = true;
    if ((hudT += rdt) > 0.1) { hudT = 0; hud(); }
    sendPresence(false);
  } else if (screen === 'tunnel' && !$('fly').classList.contains('on')) {
    TN.frame(rdt, now / 1000);
  } else if (screen === 'hangar' && r && stage.scene && !$('fly').classList.contains('on')) {
    const asp = sizeTo($('stage'));
    if (stage.drag === null) stage.rot += rdt * 0.25;
    const b = G.build, R = Math.max(b.span, 10) * 1.25 + 4;
    stage.cam.aspect = asp; stage.cam.position.set(Math.sin(stage.rot) * R, R * 0.42, Math.cos(stage.rot) * R); stage.cam.lookAt(0, -0.5, 0); stage.cam.updateProjectionMatrix();
    if (stage.plane) { const t = now / 1000; M.animate(stage.plane, t, 0.35, { roll: Math.sin(t * 0.9) * 0.8, pitch: Math.sin(t * 0.6 + 1) * 0.8, yaw: Math.sin(t * 0.5 + 2) * 0.8 }); } // control surfaces gently show how they move
    r.render(stage.scene, stage.cam);
  }
}

// ---------- Teacher: weather and challenges for the class ----------
let tsDraft = null, tsDirty = false;
function renderTeach() {
  const box = $('teachBox'); if (!box) return;
  if (!(isTeacher() && NET.mode !== 'local' && netReady)) { box.innerHTML = ''; return; }
  if (!tsDraft || !tsDirty) tsDraft = JSON.parse(JSON.stringify(CLS || {}));
  const d = tsDraft, wx = d.wx || { mode: 'auto', from: 270, kmh: 20, turb: 1, note: '' }, chSet = Array.isArray(d.ch);
  const opt = (v, t, sel) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(t)}</option>`;
  const auto = autoWeather(localDate());
  const h = `<div class="panel teach"><h3>Teacher: weather and challenges for ${esc(G.cls || 'the open room')}</h3>
  <p class="dim" style="margin:4px 0 10px">Only teachers can change these. Students see them on the Missions screen and in the Hangar.</p>
  <h4>Weather</h4>
  <div class="tsr"><label><input type="radio" name="wxm" value="auto"${wx.mode !== 'set' ? ' checked' : ''}> Automatic: changes every day (today: ${esc(wxText(auto))})</label>
  <label><input type="radio" name="wxm" value="set"${wx.mode === 'set' ? ' checked' : ''}> Set it myself</label></div>
  <div class="tsg"${wx.mode === 'set' ? '' : ' hidden'}>
    <label>Wind from <select id="wxFrom">${COMPASS.map((c, i) => opt(i * 45, c, Math.round((+wx.from || 0) / 45) * 45 % 360)).join('')}</select></label>
    <label>Speed near the ground <input type="range" id="wxKmh" min="0" max="80" step="5" value="${+wx.kmh || 0}"><output>${+wx.kmh || 0} km/h</output></label>
    <label>Sky <select id="wxSky">${opt('clear', 'Clear', wx.sky || 'clear')}${opt('rain', 'Rain and low cloud', wx.sky)}${opt('storm', 'Thunderstorms', wx.sky)}</select></label>
    <label>Air <select id="wxTurb">${opt(0.4, 'Calm', wx.turb)}${opt(1, 'Normal bumps', wx.turb)}${opt(1.7, 'Rough and gusty', wx.turb)}</select></label>
    <label>Note for students <input id="wxNote" maxlength="90" value="${esc(wx.note || '')}" placeholder="e.g. Storm day: plan for a strong headwind"></label>
  </div>
  <h4>Ground school pacing</h4>
  <div class="tsr"><label><input type="radio" name="pace" value="paced"${d.pace === 'open' ? '' : ' checked'}> Paced (recommended): ${Q_BASE} questions to start, then ${Q_PER_FLIGHT} more for each new flight finished and ${Q_PER_DAY} more each new day. Hops and missions open in order.</label>
  <label><input type="radio" name="pace" value="open"${d.pace === 'open' ? ' checked' : ''}> Open: students can answer every question and fly any open flight. Hops and missions still open in order.</label></div>
  <h4>Design challenges</h4>
  <div class="tsr"><label><input type="radio" name="chm" value="auto"${chSet ? '' : ' checked'}> Automatic: two new ones every Monday</label>
  <label><input type="radio" name="chm" value="set"${chSet ? ' checked' : ''}> My own</label></div>
  <div class="tsg"${chSet ? '' : ' hidden'}>
    ${chSet && d.ch.length ? '<ul class="chl">' + d.ch.map((c, i) => `<li>${ico('ch')} ${esc(chTitle(c))} <button data-chdel="${i}" aria-label="Remove">Remove</button></li>`).join('') + '</ul>' : '<p class="dim" style="margin:0 0 6px">No challenges yet: add one below. (With none, students see no challenges.)</p>'}
    <div class="chadd">
      <label>Rank by <select id="chMetric">${CATS.filter(c => !c.flown).map(c => opt(c.id, c.name, 'range')).join('')}</select></label>
      <label>Body <select id="chFus">${opt('', 'any')}${P.FUSELAGES.map(f => opt(f.id, f.name)).join('')}</select></label>
      <label>Engine <select id="chEng">${opt('', 'any')}${P.ENGINES.map(e => opt(e.id, e.name)).join('')}</select></label>
      <label>Budget limit $ <input type="number" id="chMax" min="0" step="100" placeholder="none"></label>
      <label>Title <input id="chTitle" maxlength="60" placeholder="made automatically"></label>
      <button id="chAdd">Add challenge</button>
    </div>
  </div>
  <p style="margin:12px 0 0"><button id="tsSave"${tsDirty ? '' : ' disabled'}>Save for the class</button> <span id="tsMsg" class="dim">${tsDirty ? 'Not saved yet.' : ''}</span></p></div>`;
  if (box._h !== h) { box._h = h; swapHtml(box, h, ['chTitle', 'chMax', 'chMetric', 'chFus', 'chEng']); }
}
function tsChange(fn) { if (!tsDraft) tsDraft = {}; fn(tsDraft); tsDirty = true; renderTeach(); }
$('teachBox').addEventListener('change', e => {
  const t = e.target;
  if (t.name === 'wxm') tsChange(d => { d.wx = Object.assign({ from: 270, kmh: 20, turb: 1, note: '' }, d.wx || {}, { mode: t.value }); });
  else if (t.name === 'pace') tsChange(d => { if (t.value === 'open') d.pace = 'open'; else delete d.pace; });
  else if (t.name === 'chm') tsChange(d => { d.ch = t.value === 'set' ? (Array.isArray(d.ch) ? d.ch : []) : null; if (!d.ch) delete d.ch; });
  else if (['wxFrom', 'wxTurb', 'wxSky'].includes(t.id)) tsChange(d => { d.wx = d.wx || { mode: 'set' }; d.wx[{ wxFrom: 'from', wxTurb: 'turb', wxSky: 'sky' }[t.id]] = t.id === 'wxSky' ? t.value : +t.value; });
});
// (no redraw while typing or dragging: it would swallow the click on Save that follows)
$('teachBox').addEventListener('input', e => { const t = e.target; if (t.id === 'wxKmh' || t.id === 'wxNote') { tsDraft.wx = tsDraft.wx || { mode: 'set' }; if (t.id === 'wxKmh') { t.nextElementSibling.textContent = t.value + ' km/h'; tsDraft.wx.kmh = +t.value; } else tsDraft.wx.note = t.value.slice(0, 90); tsDirty = true; $('tsSave').disabled = false; $('tsMsg').textContent = 'Not saved yet.'; } });
$('teachBox').addEventListener('click', async e => {
  const t = e.target;
  if (t.dataset.chdel !== undefined) tsChange(d => d.ch.splice(+t.dataset.chdel, 1));
  else if (t.id === 'chAdd') {
    const c = { id: Date.now().toString(36), metric: $('chMetric').value };
    if ($('chFus').value) c.fus = $('chFus').value; if ($('chEng').value) c.eng = $('chEng').value;
    if (+$('chMax').value > 0) c.maxCost = Math.round(+$('chMax').value); if ($('chTitle').value.trim()) c.title = $('chTitle').value.trim().slice(0, 60);
    $('chMax').value = $('chTitle').value = '';
    tsChange(d => { d.ch = (Array.isArray(d.ch) ? d.ch : []).concat([c]).slice(-6); });
  } else if (t.id === 'tsSave') {
    t.disabled = true; $('tsMsg').textContent = 'Saving…';
    try { await NET.saveSettings(G.cls, tsDraft); tsDirty = false; CLS = JSON.parse(JSON.stringify(tsDraft)); applyWeather(); renderTeach(); $('tsMsg').textContent = 'Saved. Students see it within a minute.'; }
    catch (er) { t.disabled = false; $('tsMsg').textContent = 'Could not save: ' + (er && er.message || 'try again'); }
  }
});

// ---------- Sign in, boot ----------
// ---------- Teacher test panel (js/testpanel.js) ----------
let testWx = '';
function testFinish(m) {
  if (G.done.includes(m.id)) return;
  G.done.push(m.id); earn(m.hop ? HOP_BONUS : MISSION_BONUS, 'Test panel: finish ' + m.name);
  G.proven = G.proven || {}; G.proven[m.id] = { build: Object.assign({}, G.build), at: Date.now(), h: 0 };
  paySets();
  addFlown(G.build, m.name);
}
function testJump() {
  const st = F.st, s = F.s;
  if (!F.free) F.leg = F.m.legs.length - 1;
  const t = target(), from = F.free ? { x: st.x, y: st.y } : AIR[F.m.legs[F.leg - 1]];
  const L = Math.max(1, Math.hypot(t.x - from.x, t.y - from.y)), back = F.free ? 1500 : Math.min(8000, L * 0.5);
  const gnd = F.ces ? (t.elev || 0) : 0;
  Object.assign(st, { x: t.x - (t.x - from.x) / L * back, y: t.y - (t.y - from.y) / L * back, h: (F.free ? t.h : gnd + 600), psi: Math.atan2(t.x - from.x, t.y - from.y), gam: 0, onGround: false, v: Math.max(st.v, s.vStall * 1.5) });
  F.c.gear = true; F.airT = Math.max(F.airT || 0, 120); F.airAt = F.airAt || performance.now(); F.gamCmd = 0; if (F.warp > 1) F.warp = 1; W3.camPos = null; renderControls();
  return F.free ? 'next ring ahead' : 'near ' + t.name;
}
function testSkipLeg() {
  if (F.free) return 'free fly has no checkpoints';
  if (isLastLeg()) return 'already on the last leg';
  const a = AIR[F.m.legs[F.leg]]; F.leg++; const t = target();
  Object.assign(F.st, { x: a.x, y: a.y, h: (F.ces ? a.elev : 0) + 800, psi: Math.atan2(t.x - a.x, t.y - a.y), gam: 0, onGround: false, v: Math.max(F.st.v, F.s.vStall * 1.5) });
  F.airT = Math.max(F.airT || 0, 120); W3.camPos = null; return 'over ' + a.name + ', now heading for ' + t.name;
}
const TP = makeTestPanel({
  esc, G: () => G, F: () => F, NET: () => NET, HOPS, MISSIONS, demo: () => DEMO, nextFlight, finish: testFinish,
  log: a => NET.logEvent('test', { a: String(a).slice(0, 60) }), toast, wx: () => testWx, setWx: v => { testWx = v; },
  jump: testJump, skipLeg: testSkipLeg, resume: () => pauseMenu(false),
  reset: () => { const keep = { name: G.name, cls: G.cls, test: true }; G = Object.assign(fresh(), keep); rankSeen = null; resetSchool(); openBook(); }, earn,
  after: () => { save(); renderTop(); if (screen === 'hangar') renderHangar(); else if (!(F && F.live)) show(screen); },
});
function renderAll() { watchClassSettings(); renderTop(); if (screen === 'hangar') { renderHangar(); rebuildStagePlane(); } else show(screen); }
function showSignIn(msg) {
  const cl = !!NET.classLogin;
  $('sgClass').hidden = !cl; $('signForm').hidden = cl;
  if (!cl) {
    $('inName').value = G.name || ''; $('inCls').value = G.cls || '';
    $('localNote').textContent = NET.mode === 'local' ? 'This copy of the game saves on this computer only, and your teacher can\'t see it.' : '';
    $('sgPriv').hidden = NET.mode === 'local';
  }
  sgStep('who');
  $('signMsg').textContent = msg || '';
  $('signin').classList.add('on');
}
// ---- class-code sign-in steps ----
const SG = { code: '', name: '', isNew: false, busy: false };
function sgStep(id) {
  for (const el of document.querySelectorAll('#sgClass .sgStep')) el.hidden = true;
  $('sgWho').hidden = id !== 'who';
  const map = { student: 'sgStudent', names: 'sgNames', pin: 'sgPin', teach: 'sgTeach', made: 'sgMade' };
  if (map[id]) $(map[id]).hidden = false;
  document.querySelector('#sgClass .sgBack').hidden = id === 'who' || id === 'made';
  $('signMsg').textContent = '';
  const f = { student: 'sgCode', pin: 'sgPinIn' }[id]; if (f) setTimeout(() => $(f).focus(), 30);
}
async function sgBusy(btnScope, fn) {
  if (SG.busy) return; SG.busy = true;
  const btns = btnScope.querySelectorAll('button'); btns.forEach(b => b.disabled = true);
  $('signMsg').textContent = '';
  try { await fn(); } catch (e) { $('signMsg').textContent = e.message || String(e); }
  btns.forEach(b => b.disabled = false); SG.busy = false;
}
const cleanCode = v => { v = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v.startsWith('FLY')) v = v.slice(3); return v ? 'FLY-' + v : ''; };
document.querySelector('#sgClass .sgBack').addEventListener('click', () => sgStep(!$('sgPin').hidden ? 'names' : !$('sgNames').hidden ? 'student' : 'who'));
$('sgWho').addEventListener('click', e => {
  const b = e.target.closest('[data-sg]'); if (!b) return;
  if (b.dataset.sg === 'student') { try { $('sgCode').value = localStorage.getItem('bf-lastcode') || ''; } catch (er) { } sgStep('student'); }
  else { sgStep('teach'); $('sgTIn').hidden = true; $('sgTNew').hidden = true; }
});
$('sgStudent').addEventListener('submit', e => {
  e.preventDefault();
  sgBusy($('sgStudent'), async () => {
    const code = cleanCode($('sgCode').value); if (!code) throw new Error('Type the class code from your teacher.');
    const r = await NET.classNames(code); SG.code = code;
    document.querySelector('#sgNames .sgTitle').textContent = (r.title || 'Class') + ' · ' + code;
    const g = document.querySelector('#sgNames .sgNameGrid');
    g.innerHTML = r.names.length ? r.names.map(n => `<button type="button" data-nm="${esc(n.name)}" data-new="${n.new ? 1 : ''}" class="${n.new ? 'new' : ''}">${esc(n.name)}</button>`).join('')
      : '<p class="dim">Your teacher hasn\'t added any names yet.</p>';
    sgStep('names');
  });
});
document.querySelector('#sgNames .sgNameGrid').addEventListener('click', e => {
  const b = e.target.closest('[data-nm]'); if (!b) return;
  SG.name = b.dataset.nm; SG.isNew = !!b.dataset.new;
  document.querySelector('#sgPin .sgHi').innerHTML = `Hi <b>${esc(SG.name)}</b>!` + (SG.isNew ? ' This is your first time: make up a 4-digit PIN and remember it.' : '');
  $('sgPinLbl').textContent = SG.isNew ? 'Make up a 4-digit PIN' : 'Your 4-digit PIN';
  $('sgPin2Row').hidden = !SG.isNew; $('sgPinIn').value = ''; $('sgPin2').value = '';
  sgStep('pin');
});
$('sgPin').addEventListener('submit', e => {
  e.preventDefault();
  sgBusy($('sgPin'), async () => {
    const pin = $('sgPinIn').value.trim();
    if (!/^\d{4}$/.test(pin)) throw new Error('Your PIN is 4 digits.');
    if (SG.isNew && pin !== $('sgPin2').value.trim()) throw new Error('The two PINs don\'t match.');
    await NET.studentLogin(SG.code, SG.name, pin, $('sgRemember').checked);
    await afterClassLogin();
  });
});
$('sgTeach').addEventListener('click', e => {
  const b = e.target.closest('[data-tg]'); if (!b) return;
  $('sgTIn').hidden = b.dataset.tg !== 'in'; $('sgTNew').hidden = b.dataset.tg !== 'new';
  if (b.dataset.tg === 'in') try { $('sgTCode').value = localStorage.getItem('bf-lastcode') || ''; } catch (er) { }
});
$('sgTIn').addEventListener('submit', e => {
  e.preventDefault();
  sgBusy($('sgTIn'), async () => { await NET.teacherLogin(cleanCode($('sgTCode').value), $('sgTPw').value, $('sgTRem').checked); await afterClassLogin(); });
});
$('sgTNew').addEventListener('submit', e => {
  e.preventDefault();
  sgBusy($('sgTNew'), async () => {
    const pw = $('sgTPw1').value;
    if (pw.length < 6) throw new Error('Use at least 6 characters for the teacher password.');
    if (pw !== $('sgTPw2').value) throw new Error('The two passwords don\'t match.');
    const r = await NET.createClass($('sgTTitle').value.trim(), pw);
    document.querySelector('#sgMade .sgCodeBig').textContent = r.code; sgStep('made');
  });
});
$('sgMadeGo').addEventListener('click', () => afterClassLogin());
$('signForm').addEventListener('submit', e => {
  e.preventDefault();
  const n = $('inName').value.trim(); if (!n) return;
  if (DEMO) { DEMO = false; document.body.classList.remove('demo'); if ($('demoBar')) $('demoBar').remove(); G = Object.assign(fresh(), loadLocal() || {}); G.build = sanitizeBuild(G.build); resetSchool(); rankSeen = null; }
  G.name = n.slice(0, 20); G.cls = $('inCls').value.trim().toUpperCase().slice(0, 20);
  save(); $('signin').classList.remove('on'); renderAll(); joinRoom(); maybeGuide();
});
// ---- the demo: no sign-in, nothing saved, some parts locked ----
const DEMO_MISSIONS = new Set(['h1', 'h2']);
function startDemo() {
  DEMO = true; netReady = false;
  G = fresh(); resetSchool(); rankSeen = null; G.name = 'Demo pilot'; G.earned = 1900; G.build = sanitizeBuild(G.build);
  document.body.classList.add('demo');
  $('signin').classList.remove('on');
  if (!$('demoBar')) { const d = document.createElement('div'); d.id = 'demoBar'; d.title = 'Nothing is saved in the demo. Some missions, the advanced wind tunnel and the Class tab are locked.'; d.innerHTML = '<span>DEMO · nothing saved</span><button type="button" id="demoOut">Sign in</button>'; $('bar').insertBefore(d, $('cash')); $('demoOut').onclick = () => { if (F) closeFlight(); showSignIn(); }; }
  document.querySelector('#tabs [data-s="class"]').classList.add('locked');
  TN.refresh(); renderAll(); show('school'); maybeGuide(true);
}
$('demoBtn').addEventListener('click', startDemo);
const DEMO_Q_LIMIT = 8;
// ---- first-run guide: three steps, shown in a small card that never blocks the game ----
const GUIDE = [
  { tab: 'school', title: 'Earn money in Ground school', text: 'Answer 3 questions. Each right answer pays for plane parts.', done: () => Object.keys(G.qs).length >= 3 },
  { tab: 'hangar', title: 'Build your plane in the Hangar', text: 'Drag the wingspan slider and watch the numbers change: stall speed, range, take-off run.', done: () => !!G.guideBuilt },
  { tab: 'missions', title: 'Fly your first hop', text: 'In Missions, pick the Valley hop (Halifax to Greenwood), press Fly, then Take off. W is throttle, then pull back on ↓ to take off (↑ if you picked Simple controls).', done: () => G.flights.length > 0 || !!(F && F.live) },
];
let guideOn = false;
function maybeGuide(demo) {
  if (isTeacher() || G.guide === 'done') return;
  if (!demo && (G.flights.length > 0 || Object.keys(G.qs).length > 6)) { G.guide = 'done'; return; } // not a new player
  guideOn = true; updateGuide();
}
function updateGuide() {
  let box = $('guide');
  if (!guideOn || G.guide === 'done') { if (box) box.remove(); document.querySelectorAll('#tabs .pulse').forEach(b => b.classList.remove('pulse')); return; }
  const i = GUIDE.findIndex(g => !g.done());
  if (i < 0) { G.guide = 'done'; guideOn = false; save(); updateGuide(); return toast('Guide done! You know the basics. Try the wind tunnel\'s predict-and-test challenges next.', 6); }
  const g = GUIDE[i];
  if (!box) { box = document.createElement('div'); box.id = 'guide'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
  box.innerHTML = `<div class="gStep">Step ${i + 1} of ${GUIDE.length}</div><b>${esc(g.title)}</b><p>${esc(g.text)}</p><div class="gBtns">${screen !== g.tab ? `<button class="go" data-gtab="${g.tab}">Take me there</button>` : ''}<button class="linkBtn" data-gskip>Skip the guide</button></div>`;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('pulse', b.dataset.s === g.tab && screen !== g.tab));
}
document.addEventListener('click', e => {
  const t = e.target.closest('#guide [data-gtab]'); if (t) return show(t.dataset.gtab);
  if (e.target.closest('#guide [data-gskip]')) { G.guide = 'done'; guideOn = false; save(); updateGuide(); }
});
function start(data) {
  const hot = data && data.G && data.G.v === 1 ? data.G : null;
  G = Object.assign(fresh(), hot || loadLocal() || {});
  G.build = sanitizeBuild(G.build);
  if (data && data.screen) screen = data.screen;
  if (NET.classLogin) { if (!hot) showSignIn(); } else if (!G.name) showSignIn();
  show(screen === 'fly' ? 'hangar' : screen);
  requestAnimationFrame(frame);
  connect();
  loadTerrain();
}
// for automated tests only (index.html?test): reach the flight state without flying a whole hop by hand
if (/[?&]test\b/.test(location.search) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) globalThis.__bfTest = { get F() { return F; }, get W3() { return W3; }, get G() { return G; }, get peers() { return peers; }, get SM() { return SM; }, relOrigin: c => typeof relOrigin === "function" && relOrigin(c), endFlight, startFlight, target: () => target(), setupWx, missionOf, AIR };
window.claude?.hot?.snapshot?.(() => ({ G, screen }));
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
}
