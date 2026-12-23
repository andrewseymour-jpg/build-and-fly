// Teacher test panel (hidden), like Blomidon Millworks. Click the "Build and fly" title 5 times quickly.
// A signed-in teacher gets it straight away; on a student account it asks for the class's teacher password
// (checked on the server). With testPanelOpen: true in js/config.js, anyone opens it with no password. Offline copies need ?cheat in the address. Every use is logged as a "test" event and
// flags the account (🧪) in the teacher view and on the leaderboards.
globalThis.makeTestPanel = function (T) {
  const $ = id => document.getElementById(id), esc = T.esc;
  let unlocked = false;
  const WX = [['', 'Normal'], ['clear', 'Clear'], ['rain', 'Rain'], ['storm', 'Thunderstorms']];
  const ACTIONS = [
    ['+ $1,000', '', () => { T.earn(1000, 'Test panel'); return '+$1,000'; }],
    ['+ $10,000', 'Enough for any jet', () => { T.earn(10000, 'Test panel'); return '+$10,000'; }],
    ['12 more questions', 'Opens another Ground school round now', () => { const G = T.G(); G.qBonus = (G.qBonus || 0) + 12; return '12 more questions'; }],
    ['Open every flight', 'All hops and missions unlocked (until Reset)', () => { T.G().testOpen = true; return 'every flight open'; }],
    ['Finish the next flight', 'Marks it done with its bonus, as if you landed', () => { const m = T.nextFlight(); if (!m) return 'nothing left to finish'; T.finish(m); return 'finished ' + m.name; }],
    ['Finish all short hops', '', () => { let n = 0; for (const m of T.HOPS) if (!T.G().done.includes(m.id)) { T.finish(m); n++; } return n + ' hops finished'; }],
    ['Finish everything', 'Every hop and mission', () => { let n = 0; for (const m of T.HOPS.concat(T.MISSIONS)) if (!T.G().done.includes(m.id)) { T.finish(m); n++; } return n + ' flights finished'; }],
    ['Reset my progress', 'Back to a new student: money, questions, flights and records (keeps the name)', () => { if (!confirm('Reset this account to a brand-new student? Planes, money, questions and records are wiped.')) return 'not reset'; T.reset(); return 'reset to a new student'; }],
  ];
  const FLY = [
    ['Jump near the destination', '8 km out at 600 m, pointed at the runway', () => T.jump()],
    ['Fill the tank', '', () => { const F = T.F(); F.st.fuel = F.s.fuelKg; return 'tank full'; }],
    ['Skip to the next checkpoint', '', () => T.skipLeg()],
  ];
  function log(a) { T.G().test = true; T.log(a); }
  function draw(msg) {
    const wx = T.wx(), btn = (a, i, k) => `<button data-${k}="${i}" title="${esc(a[1])}">${esc(a[0])}</button>`;
    $('tpBox').innerHTML = `<div class="spHead"><h2 style="margin:0">Teacher test panel</h2><span style="display:flex;gap:8px"><button id="tpLock" title="Ask for the teacher password again next time">Lock</button><button id="tpX" aria-label="Close">✕</button></span></div>
      <p class="dim" style="margin:4px 0 12px">For trying every part of the game quickly. Each use is logged, and this account shows as a test account (🧪) in the teacher view and on the leaderboards.</p>
      <div class="tpRow">${ACTIONS.map((a, i) => btn(a, i, 'tpa')).join('')}</div>
      <h4>Weather on the next flight</h4><div class="tpRow">${WX.map(([v, t]) => `<button data-tpw="${v}" aria-pressed="${wx === v}">${t}</button>`).join('')}</div>
      <h4>While flying <small class="dim">(also in the pause menu)</small></h4><div class="tpRow">${FLY.map((a, i) => btn(a, i, 'tpf')).join('')}</div>
      <p id="tpMsg" class="dim" style="min-height:1.3em;margin:12px 0 0">${msg ? 'Done: ' + esc(msg) : ''}</p>`;
    $('tp').classList.add('on');
  }
  function open(msg) { if (!msg) log('open'); draw(msg); }
  function run(fn, name) {
    log(name); let r; try { r = fn(); } catch (e) { r = 'error: ' + e.message; }
    T.after(); if ($('tp').classList.contains('on')) draw(r); else T.toast('Test: ' + r);
  }
  function askPw(err) {
    $('tpBox').innerHTML = `<h2 style="margin:0 0 6px">Teacher test panel</h2><p class="dim" style="margin:0 0 10px">Teachers only. Type the teacher password for class <b>${esc(T.G().cls)}</b>.</p>
      <form id="tpForm"><input id="tpPw" type="password" autocomplete="off" style="width:100%;max-width:260px"> <button class="go" type="submit">Unlock</button> <button type="button" id="tpX">Cancel</button></form>
      <p id="tpErr" style="color:var(--bad);min-height:1.2em;margin:8px 0 0">${esc(err || '')}</p>`;
    $('tp').classList.add('on'); setTimeout(() => $('tpPw').focus(), 0);
  }
  function lock() { unlocked = false; $('tp').classList.remove('on'); }
  function guarded() {
    const NET = T.NET();
    // testPanelOpen in js/config.js: anyone (any account, the demo too) opens it with no password, while testing
    if ((globalThis.GAME_CONFIG || {}).testPanelOpen) { unlocked = true; return open(); }
    if (T.demo()) return T.toast('The test panel needs a signed-in class account.');
    if (unlocked || NET.isTeacher) { unlocked = true; return open(); }
    if (NET.teacherCheck) return askPw();
    if (NET.mode === 'local' && /[?&]cheat\b/.test(location.search)) { unlocked = true; return open(); }
  }
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'tpForm') return; e.preventDefault();
    const b = e.target.querySelector('button[type=submit]'); if (b.disabled) return; b.disabled = true; $('tpErr').textContent = 'Checking…';
    let ok = false, err = ''; try { ok = await T.NET().teacherCheck(T.G().cls, $('tpPw').value); } catch (x) { err = x.message; }
    if (ok) { unlocked = true; open(); } else askPw(err || 'That password is not right.');
  });
  document.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('#tp')) {
      if (t.id === 'tpLock') { lock(); return T.toast('Test panel locked.'); }
      if (t.id === 'tp' || t.id === 'tpX') return $('tp').classList.remove('on');
      const a = t.closest('[data-tpa]'); if (a) { const x = ACTIONS[+a.dataset.tpa]; return run(x[2], x[0]); }
      const f = t.closest('[data-tpf]'); if (f) { const x = FLY[+f.dataset.tpf]; if (!T.F() || !T.F().live) return draw('start a flight first'); $('tp').classList.remove('on'); return run(x[2], x[0]); }
      const w = t.closest('[data-tpw]'); if (w) { T.setWx(w.dataset.tpw); log('weather ' + (w.dataset.tpw || 'normal')); return draw('next flight: ' + (WX.find(x => x[0] === w.dataset.tpw) || WX[0])[1]); }
      return;
    }
    const pf = t.closest('[data-pmtest]'); if (pf) { const x = FLY[+pf.dataset.pmtest]; T.resume(); return run(x[2], x[0]); }
  });
  let clicks = [];
  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('#bar h1')) return;
    const now = Date.now(); clicks = clicks.filter(t => now - t < 2500); clicks.push(now);
    if (clicks.length >= 5) { clicks = []; guarded(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('tp').classList.contains('on')) { e.stopPropagation(); $('tp').classList.remove('on'); } }, true);
  // in-flight shortcuts in the pause menu, once unlocked
  return { pauseButtons: () => unlocked ? `<div class="pmTest"><b>Test</b>${FLY.map((a, i) => `<button data-pmtest="${i}">${esc(a[0])}</button>`).join('')}</div>` : '', unlocked: () => unlocked, lock };
};
