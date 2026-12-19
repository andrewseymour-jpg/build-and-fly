// Networking: saving progress, the teacher's results, the leaderboard and the shared map.
// Two backends behind one interface:
//   - Supabase (when GAME_CONFIG has a URL and key): Google sign-in, Postgres tables, Realtime presence.
//   - claude.ai artifact capabilities (user, db, room) when the page runs inside claude.ai.
// With neither, everything still works on one computer (localStorage) and the shared map is off.
// Peers are always delivered as [{ peer, isMe, sameTab, presence }].
{
const C = globalThis.GAME_CONFIG || {};
const tabId = Math.random().toString(36).slice(2, 10);
// class settings (challenges and weather) are keyed by a cleaned-up class code
const clsKey = c => (c || 'open').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'open';

function supabaseNet() {
  let sb = null, session = null, profile = null, chan = null, peersCb = null, lastPresence = null;
  const api = {
    mode: 'supabase', uid: null, isTeacher: false, email: '', needsSignIn: true,
    async init() {
      if (!globalThis.supabase) await new Promise((ok, fail) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js'; sc.onload = ok; sc.onerror = () => fail(new Error('Supabase library did not load')); document.head.appendChild(sc); });
      sb = globalThis.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey);
      const { data } = await sb.auth.getSession();
      session = data.session;
      if (!session) return api;
      const email = session.user.email || '';
      if (C.allowedEmailDomain && !email.toLowerCase().endsWith('@' + C.allowedEmailDomain.toLowerCase())) {
        await sb.auth.signOut(); session = null; api.error = 'Please sign in with your school account (@' + C.allowedEmailDomain + ').'; return api;
      }
      api.uid = session.user.id; api.email = email; api.needsSignIn = false;
      const { data: p } = await sb.from('profiles').select('*').eq('id', api.uid).maybeSingle();
      profile = p; api.isTeacher = !!(p && p.is_teacher);
      api.profileName = (p && p.display_name) || (session.user.user_metadata && session.user.user_metadata.full_name) || '';
      api.classCode = (p && p.class_code) || '';
      return api;
    },
    async signIn() {
      await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.href.split('#')[0], queryParams: C.allowedEmailDomain ? { hd: C.allowedEmailDomain } : {} } });
    },
    async signOut() { await sb.auth.signOut(); location.reload(); },
    async setProfile(name, cls) {
      if (!api.uid) return;
      await sb.from('profiles').update({ display_name: name, class_code: cls }).eq('id', api.uid);
    },
    async loadState() {
      if (!api.uid) return null;
      const { data } = await sb.from('progress').select('state').eq('user_id', api.uid).maybeSingle();
      return data ? data.state : null;
    },
    async saveState(G, sum) {
      if (!api.uid) return;
      const { error } = await sb.from('progress').upsert({ user_id: api.uid, state: G, summary: sum, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    logAnswer(r) { if (api.uid) sb.from('answers').insert({ user_id: api.uid, question_id: r.id, topic: r.topic, tier: r.tier, correct: r.correct, attempt: r.attempt, earned: r.earned }).then(() => { }); },
    logFlight(r) { if (api.uid) sb.from('flights').insert({ user_id: api.uid, mission: r.m, result: r.res, km: r.km, hours: r.h, fuel_used_l: r.used, fuel_bill: r.fuelBill, repair_bill: r.repair, build: r.build }).then(() => { }); },
    watchBoard(cls, cb) {
      const load = async () => { const { data } = await sb.rpc('class_leaderboard', { code: cls || '' }); cb((data || []).map(r => ({ n: r.display_name, cls: r.class_code, top: r.top, acc: r.acc, earned: r.earned, rec: r.rec || {} }))); };
      load(); const t = setInterval(load, 30000); return () => clearInterval(t);
    },
    watchStudents(cb) {
      if (!api.isTeacher) return () => { };
      const load = async () => { const { data } = await sb.from('progress').select('summary, updated_at, profiles!inner(display_name, class_code, email)'); cb((data || []).map(r => Object.assign({}, r.summary || {}, { name: r.profiles.display_name || r.profiles.email, cls: r.profiles.class_code, email: r.profiles.email, at: r.updated_at }))); };
      load(); const t = setInterval(load, 20000); return () => clearInterval(t);
    },
    watchSettings(cls, cb) {
      const load = async () => { const { data } = await sb.from('class_settings').select('settings').eq('class_code', clsKey(cls)).maybeSingle(); cb(data ? data.settings : null); };
      load().catch(() => cb(null)); const t = setInterval(() => load().catch(() => { }), 60000); return () => clearInterval(t);
    },
    async saveSettings(cls, obj) {
      if (!api.isTeacher) throw new Error('Only a teacher can change class settings.');
      const { error } = await sb.from('class_settings').upsert({ class_code: clsKey(cls), settings: obj, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    async joinClass(code, cb) {
      peersCb = cb;
      if (chan) { await sb.removeChannel(chan); chan = null; }
      const name = 'class-' + (code || 'open').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      chan = sb.channel(name, { config: { presence: { key: api.uid + ':' + tabId } } });
      const emit = () => {
        const st = chan.presenceState(), out = [];
        for (const key in st) { const meta = st[key][st[key].length - 1] || {}; out.push({ peer: key, isMe: key.startsWith(api.uid + ':'), sameTab: key === api.uid + ':' + tabId, presence: meta.p || {} }); }
        peersCb && peersCb(out);
      };
      chan.on('presence', { event: 'sync' }, emit).subscribe(async status => { if (status === 'SUBSCRIBED' && lastPresence) await chan.track({ p: lastPresence }); });
      api.online = true;
    },
    presence(p) { lastPresence = p; if (chan) chan.track({ p }).catch(() => { }); },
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
    logAnswer() { }, logFlight() { },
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
  const api = { mode: 'local', uid: null, isTeacher: false, needsSignIn: false, async init() { return api; }, async loadState() { return null; }, async saveState() { }, logAnswer() { }, logFlight() { }, watchBoard() { return () => { }; }, watchStudents() { return () => { }; }, watchSettings(c, cb) { cb(null); return () => { }; }, async saveSettings() { throw new Error('Class settings need the class link.'); }, async joinClass() { }, presence() { } };
  return api;
}

globalThis.makeNet = function () {
  if (C.supabaseUrl && C.supabaseAnonKey) return supabaseNet();
  if (globalThis.claude && globalThis.claude.use) return claudeNet();
  return localNet();
};
}
