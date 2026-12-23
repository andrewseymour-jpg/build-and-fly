// Networking: saving progress, the teacher's results, the leaderboard and the shared map.
// Two backends behind one interface:
//   - Supabase (when GAME_CONFIG has a URL and key): class codes + PINs (no emails), database functions, Realtime presence.
//   - claude.ai artifact capabilities (user, db, room) when the page runs inside claude.ai.
// With neither, everything still works on one computer (localStorage) and the shared map is off.
// Peers are always delivered as [{ peer, isMe, sameTab, presence }].
{
const C = globalThis.GAME_CONFIG || {};
const tabId = Math.random().toString(36).slice(2, 10);
// class settings (challenges and weather) are keyed by a cleaned-up class code
const clsKey = c => (c || 'open').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'open';

// Supabase with class codes (see supabase/schema.sql): no emails. The teacher makes a class and lists first names;
// students sign in with the class code, their name and a 4-digit PIN. The browser keeps only a session token.
// Signing in and saving are plain HTTPS calls to the database functions; the Supabase library is only loaded
// (from lib/) for the live map of classmates.
function supabaseNet() {
  const TOK = 'bf-token';
  let token = null, me = null, chan = null, sb = null, peersCb = null, lastPresence = null, joinGen = 0, retryT = 0, tries = 0, pos = {}, members = 0, flyers = 0, lastTrack = 0, trackSig = '', trackT = 0, lastSend = 0, myKey = '';
  const base = C.supabaseUrl.replace(/\/+$/, '') + '/rest/v1/rpc/';
  async function rpc(fn, args) {
    let r;
    try {
      r = await fetch(base + fn, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', apikey: C.supabaseAnonKey }, /^eyJ/.test(C.supabaseAnonKey) ? { Authorization: 'Bearer ' + C.supabaseAnonKey } : {}), body: JSON.stringify(args || {}) });
    } catch (e) { const er = new Error('Can\'t reach the class server. Check the internet connection.'); er.offline = true; throw er; }
    const txt = await r.text(); let body = null; try { body = txt ? JSON.parse(txt) : null; } catch (e) { }
    if (!r.ok) {
      const msg = (body && body.message) || ('Server error ' + r.status);
      const er = new Error(msg.replace(/^SIGNED_OUT: /, '')); if (/^SIGNED_OUT/.test(msg)) er.signedOut = true;
      er.status = r.status;
      if (r.status === 404) er.message = 'The class server is not set up yet (run supabase/schema.sql).';
      throw er;
    }
    if (body && body.error) throw new Error(body.error);
    return body;
  }
  const keep = (t, remember) => { try { localStorage.removeItem(TOK); sessionStorage.removeItem(TOK); (remember ? localStorage : sessionStorage).setItem(TOK, t); } catch (e) { } };
  const stored = () => { try { return localStorage.getItem(TOK) || sessionStorage.getItem(TOK); } catch (e) { return null; } };
  const forget = () => { try { localStorage.removeItem(TOK); sessionStorage.removeItem(TOK); } catch (e) { } };
  function signedIn(r, remember) {
    if (remember !== undefined) keep(r.token || token, remember);
    if (r.token) token = r.token;
    me = r; api.uid = (r.code + ':' + r.name).toLowerCase(); openOutbox(api.uid); api.isTeacher = !!r.teacher; api.needsSignIn = false;
    api.profileName = r.name; api.classCode = r.code; api.classTitle = r.title || ''; api.firstTime = !!r.first;
    return r;
  }
  // Refresh something on a timer, but only while someone can see it: a hidden tab waits and catches up when it is
  // opened again. Lists marked slow come every 2 minutes, except while the Class tab is open (api.eager).
  const polls = new Set();
  function poll(load, ms, slow) {
    const p = { at: 0, due: () => Date.now() - p.at >= (slow && !api.eager ? Math.max(ms, 120000) : ms) - 1000, run() { p.at = Date.now(); load(); } };
    p.run(); polls.add(p); const t = setInterval(() => { if (!document.hidden && p.due()) p.run(); }, ms);
    return () => { clearInterval(t); polls.delete(p); };
  }
  const freshen = () => { if (!document.hidden) polls.forEach(p => { if (p.due()) p.run(); }); };
  document.addEventListener('visibilitychange', freshen);
  // logging must never get in the way of playing
  // Answers and flights go into an outbox. What can't be sent (no Wi-Fi) is kept on this computer and sent later,
  // so the class report and the money check don't miss any work.
  let out = [], outKey = '', sending = false, offline = false, outT = 0;
  const keepOut = () => { try { out.length ? localStorage.setItem(outKey, JSON.stringify(out.slice(-1000))) : localStorage.removeItem(outKey); } catch (e) { } };
  function openOutbox(uid) {
    const k = 'bf-out:' + uid; if (k === outKey) return drain();
    if (outKey && out.length) keepOut();
    outKey = k; out = []; try { out = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { } if (!Array.isArray(out)) out = [];
    drain();
  }
  async function drain() {
    if (sending) return; sending = true; offline = false; clearTimeout(outT); const key = outKey;
    while (out.length && token && key === outKey) {
      const m = out[0];
      try { await rpc(m[0], Object.assign({ p_token: token }, m[1])); }
      catch (e) {
        if (key !== outKey) break;
        if (e.signedOut) { keepOut(); api.onSignedOut && api.onSignedOut(); break; }
        if (e.offline || e.status >= 500 || e.status === 429) { offline = true; keepOut(); outT = setTimeout(drain, 30000); break; }
      } // (anything else: the server refused this one, so skip it)
      if (key !== outKey) break;
      out.shift(); try { if (localStorage.getItem(outKey)) keepOut(); } catch (e) { }
    }
    sending = false; if (key !== outKey) drain();
  }
  globalThis.addEventListener('online', () => drain());
  globalThis.addEventListener('pagehide', () => { if (outKey && out.length) keepOut(); });
  const quiet = (fn, args) => { if (!token) return; out.push([fn, args]); if (offline) keepOut(); else drain(); };
  const api = {
    mode: 'supabase', liveLog: [], eager: false, freshen, uid: null, isTeacher: false, needsSignIn: true, classLogin: true,
    async init() {
      token = stored();
      if (!token) return api;
      try { signedIn(await rpc('bf_resume', { p_token: token })); }
      catch (e) { if (e.signedOut) { forget(); token = null; } else { api.error = e.message; api.offline = !!e.offline; } }
      return api;
    },
    // ---- signing in ----
    async classNames(code) { const r = await rpc('bf_class_names', { p_code: code }); if (!r) throw new Error('No class has that code. Check it with your teacher.'); return r; },
    async studentLogin(code, name, pin, remember) { return signedIn(await rpc('bf_student_login', { p_code: code, p_name: name, p_pin: pin }), remember); },
    // the test panel: check a teacher password without signing in as the teacher (the trial session is closed at once)
    async teacherCheck(code, pw) { const r = await rpc('bf_teacher_login', { p_code: code, p_password: pw }); if (r && r.token) { try { await rpc('bf_sign_out', { p_token: r.token }); } catch (e) { } return true; } return false; },
    async teacherLogin(code, pw, remember) { return signedIn(await rpc('bf_teacher_login', { p_code: code, p_password: pw }), remember); },
    async createClass(title, pw) { return signedIn(await rpc('bf_create_class', { p_title: title, p_password: pw }), true); },
    async signOut() { const t = token; token = null; forget(); if (t) { try { await rpc('bf_sign_out', { p_token: t }); } catch (e) { } } },
    // ---- saving ----
    async loadState() { return me ? me.state || null : null; },
    async saveState(G, sum) { if (!token) return; await rpc('bf_save', { p_token: token, p_state: G, p_summary: sum }); },
    logAnswer(r) { quiet('bf_log_answer', { p: r }); },
    logFlight(r) { quiet('bf_log_flight', { p: r }); },
    logEvent(kind, data) { quiet('bf_log_event', { p_kind: kind, p_data: data }); },
    async ghostSave(route, secs, path) { if (!token) return false; return rpc('bf_ghost_save', { p_token: token, p_route: route, p_secs: secs, p_path: path }); },
    async ghosts(route) { if (!token) return []; return (await rpc('bf_ghosts', { p_token: token, p_route: route })) || []; },
    // ---- class ----
    watchBoard(cls, cb) {
      let was = ''; const load = () => token && rpc('bf_leaderboard', { p_token: token }).then(d => { const sig = JSON.stringify(d); if (sig !== was) { was = sig; cb(d || []); } }).catch(() => { });
      return poll(load, 30000, true);
    },
    watchSettings(cls, cb) {
      // a lost connection keeps the settings we have (nothing yet: the normal ones)
      let got = false; const load = () => token ? rpc('bf_settings', { p_token: token }).then(d => { got = true; cb(d || null); }).catch(() => { if (!got) cb(null); }) : cb(null);
      return poll(load, 60000);
    },
    async saveSettings(cls, obj) { await rpc('bf_save_settings', { p_token: token, p_settings: obj }); },
    watchStudents(cb) {
      if (!api.isTeacher) return () => { };
      const load = () => rpc('bf_roster', { p_token: token }).then(d => cb((d || []).map(r => Object.assign({}, r.summary || {}, { name: r.name, cls: api.classCode, at: r.at, id: r.id, hasPin: r.hasPin, locked: r.locked })))).catch(() => { });
      return poll(load, 20000, true);
    },
    // ---- teacher ----
    roster() { return rpc('bf_roster', { p_token: token }); },
    addStudents(names) { return rpc('bf_add_students', { p_token: token, p_names: names }); },
    resetPin(id) { return rpc('bf_reset_pin', { p_token: token, p_student: id }); },
    renameStudent(id, name) { return rpc('bf_rename_student', { p_token: token, p_student: id, p_name: name }); },
    removeStudent(id) { return rpc('bf_remove_student', { p_token: token, p_student: id }); },
    changePassword(pw) { return rpc('bf_change_password', { p_token: token, p_password: pw }); },
    report() { return rpc('bf_report', { p_token: token }); },
    moneyBook(id) { return rpc('bf_money_book', { p_token: token, p_student: id }); },
    money() { return rpc('bf_money', { p_token: token }); }, // what each student's logged work paid, next to what their saved game says
    // ---- live map of classmates (Supabase Realtime presence) ----
    // One channel per class. Each join gets a number, so messages from an older channel (closing after a new
    // sign-in) can never overwrite the state of the current one. If the server closes or refuses the channel, it
    // rejoins by itself after 2, 4, 8 … up to 30 seconds. The library's own log of what the server said is kept
    // (api.liveLog) so the Class tab can show the reason.
    async joinClass(code, cb) {
      peersCb = cb;
      if (!api.classCode) { api.live = { state: 'NOT_SIGNED_IN', err: '' }; return; } // joined again after sign-in
      try {
        if (!globalThis.supabase) await new Promise((ok, fail) => { const sc = document.createElement('script'); sc.src = 'lib/supabase.js?v=2.121.0'; sc.onload = ok; sc.onerror = () => fail(new Error('no realtime')); document.head.appendChild(sc); });
        if (!sb) sb = globalThis.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { persistSession: false },
          realtime: { logger: (kind, msg, data) => {
            const txt = kind + ' ' + msg + (data && typeof data === 'object' ? ' ' + JSON.stringify(data).slice(0, 220) : data ? ' ' + String(data).slice(0, 220) : '');
            if (/error|close|refused|unauthor|denied|reject|fail/i.test(txt) && !/heartbeat/i.test(txt)) { api.liveLog.push(new Date().toLocaleTimeString() + ' ' + txt); if (api.liveLog.length > 8) api.liveLog.shift(); }
          } } });
      } catch (e) { api.live = { state: 'NO_LIBRARY', err: String(e && e.message || e) }; console.warn('Live map:', api.live); return; }
      const gen = ++joinGen; clearTimeout(retryT);
      if (chan) { const old = chan; chan = null; try { await sb.removeChannel(old); } catch (e) { } }
      if (gen !== joinGen) return;
      api.live = { state: 'CONNECTING', err: '' };
      const name = 'bf-' + clsKey(api.classCode || code);
      const ch = sb.channel(name, { config: { presence: { key: api.uid + ':' + tabId }, broadcast: { self: false } } }); chan = ch; myKey = api.uid + ':' + tabId;
      const emit = () => {
        if (gen !== joinGen) return;
        const st = ch.presenceState(), out = [], now = Date.now();
        for (const key in st) {
          const meta = st[key][st[key].length - 1] || {}, pr = Object.assign({}, meta.p || {}), live = pos[key];
          // the plane's position comes from the fast broadcasts; the slow presence copy is only a fallback
          if (pr.f && live && now - live.at < 8000 && live.f.m === pr.f.m) pr.f = live.f;
          out.push({ peer: key, isMe: key.startsWith(api.uid + ':'), sameTab: key === api.uid + ':' + tabId, presence: pr });
        }
        members = out.length; flyers = out.filter(o => o.presence.f).length;
        peersCb && peersCb(out);
      };
      ch.on('broadcast', { event: 'pos' }, ({ payload }) => { if (gen !== joinGen || !payload || !payload.k) return; pos[payload.k] = { f: payload.f, at: Date.now() }; emit(); });
      // the live link's state, shown under the radar so a failed connection is visible instead of silent
      ch.on('presence', { event: 'sync' }, emit).subscribe(async (status, err) => {
        if (gen !== joinGen) return; // an old channel closing: not news
        api.live = { state: status, err: err ? String(err.message || err) : '' };
        if (status === 'SUBSCRIBED') { tries = 0; lastTrack = 0; trackSig = ''; if (lastPresence) api.presence(lastPresence); return; }
        console.warn('Live map:', status, err || '', api.liveLog.slice(-3));
        if (/CLOSED|CHANNEL_ERROR|TIMED_OUT/.test(status)) {
          clearTimeout(retryT); const wait = Math.min(30, 2 ** Math.min(5, ++tries)) * 1000;
          api.live.retryIn = wait / 1000;
          retryT = setTimeout(() => { if (gen === joinGen) api.joinClass(code, peersCb); }, wait);
        }
      });
      api.online = true;
    },
    // Supabase's limits (free plan): each player may update presence only 5 times in 30 seconds, and the whole
    // project may send about 100 messages a second. So:
    //  - presence carries who you are and what you're doing (name, screen, plane, which flight), sent only when that
    //    changes, at most once every 7 s, plus a rough position every 25 s while flying;
    //  - the plane's position goes out as a broadcast, as often as the class size allows: every flyer's update
    //    reaches everyone else, so the gap grows with flyers × listeners to stay under GAME_CONFIG.liveMsgsPerSec
    //    (default 60), from 4 times a second for a few players to every few seconds for a whole class.
    presence(p) {
      lastPresence = p; if (!chan || !api.live || api.live.state !== 'SUBSCRIBED') return;
      const now = Date.now(), f = p.f;
      const slow = Object.assign({}, p, { f: f ? { m: f.m, x: f.x, y: f.y, h: f.h, p: f.p, v: f.v } : null });
      const sig = JSON.stringify([p.n, p.s, p.t, p.b, f ? f.m : null]);
      const due = sig !== trackSig || (f && now - lastTrack > 25000);
      if (due) {
        clearTimeout(trackT);
        const go = () => { trackSig = sig; lastTrack = Date.now(); chan && chan.track({ p: slow }).catch(e => { api.live = { state: 'TRACK_FAILED', err: String(e && e.message || e) }; }); };
        if (now - lastTrack >= 7000) go(); else trackT = setTimeout(() => api.presence(lastPresence), 7000 - (now - lastTrack));
      }
      if (f) {
        const others = Math.max(0, members - 1), budget = +C.liveMsgsPerSec || 60;
        const gap = others ? Math.min(10000, Math.max(250, 1000 * Math.max(1, flyers) * others / budget)) : 3000;
        if (now - lastSend >= gap) { lastSend = now; chan.send({ type: 'broadcast', event: 'pos', payload: { k: myKey, f } }).catch(() => { }); }
      }
    },
  };
  return api;
}

function claudeNet() {
  let user = null, db = null, room = null, rm = null, unPeers = null;
  const api = {
    mode: 'claude', uid: null, isTeacher: false, needsSignIn: false,
    async init() {
      const CL = globalThis.claude;
      try { user = await CL.use('user'); } catch (e) { }
      try { db = await CL.use('db'); } catch (e) { }
      try { api.isTeacher = user ? !!(await user.canEdit()) : false; } catch (e) { }
      try { api.uid = user ? await user.id() : null; } catch (e) { }
      if (!(db && api.uid)) db = null;
      try { room = await CL.use('room'); } catch (e) { }
      api.hasDb = !!db; return api;
    },
    async loadState() {
      if (!db) return null;
      const snap = await db.doc('students/' + api.uid).get();
      if (snap.exists && !snap.metadata.fromCache) { const d = snap.data(); return d && d.g ? JSON.parse(JSON.stringify(d.g)) : null; }
      if (snap.metadata.fromCache) throw new Error('not confirmed');
      return null;
    },
    async saveState(G, sum) {
      if (!db) return;
      await db.doc('students/' + api.uid).set({ g: G, sum, at: Date.now() });
      await db.doc('board/' + api.uid).set({ n: (G.name || '').slice(0, 40), cls: (G.cls || '').slice(0, 20), top: sum.top, acc: sum.acc, earned: G.earned, rec: sum.rec || {}, at: Date.now() });
    },
    logAnswer() { }, logFlight() { }, logEvent() { },
    async ghostSave() { return false; }, async ghosts() { return []; },
    watchBoard(cls, cb) { if (!db) return () => { }; return db.collection('board').onSnapshot(s => cb(s.docs.map(d => d.data()).filter(r => !cls || r.cls === cls)), () => { }); },
    watchSettings(cls, cb) { if (!db) { cb(null); return () => { }; } return db.doc('classes/' + clsKey(cls)).onSnapshot(s => cb(s.exists ? JSON.parse(JSON.stringify(s.data().s || null)) : null), () => cb(null)); },
    async saveSettings(cls, obj) { if (!db || !api.isTeacher) throw new Error('Only the teacher can change class settings.'); await db.doc('classes/' + clsKey(cls)).set({ s: obj, at: Date.now() }); },
    watchStudents(cb) { if (!db || !api.isTeacher) return () => { }; return db.collection('students').onSnapshot(s => cb(s.docs.map(d => d.data().sum || {})), () => { }); },
    async joinClass(code, cb) {
      if (!room) return;
      const name = 'cls-' + ((code || 'open').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'open');
      try { if (rm && rm !== room && rm.name !== name) await rm.leave(); } catch (e) { }
      try { rm = await room.join(name); } catch (e) { rm = room; }
      if (unPeers) unPeers();
      unPeers = rm.onPeers(ch => cb(ch.peers.map(p => ({ peer: p.peer, isMe: p.isMe, sameTab: p.sameTab, presence: p.presence || {} }))), () => cb([]));
      api.online = true;
    },
    presence(p) { if (rm) rm.presence(p).catch(() => { }); },
  };
  return api;
}

function localNet() {
  const api = { mode: 'local', uid: null, isTeacher: false, needsSignIn: false, async init() { return api; }, async loadState() { return null; }, async saveState() { }, logAnswer() { }, logFlight() { }, logEvent() { }, async ghostSave() { return false; }, async ghosts() { return []; }, watchBoard() { return () => { }; }, watchStudents() { return () => { }; }, watchSettings(c, cb) { cb(null); return () => { }; }, async saveSettings() { throw new Error('Class settings need the class link.'); }, async joinClass() { }, presence() { } };
  return api;
}

globalThis.makeNet = function () {
  if (C.supabaseUrl && C.supabaseAnonKey) return supabaseNet();
  if (globalThis.claude && globalThis.claude.use) return claudeNet();
  return localNet();
};
}
