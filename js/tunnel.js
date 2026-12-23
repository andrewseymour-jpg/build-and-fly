// Wind tunnel: a mid-range plane from the game on a stand in a wind tunnel, with smoke streaks showing the airflow.
// The flow is a simple model of what real wings do: each wing half and the tailplane are "horseshoe vortices"
// (the swirl a lifting wing makes, which speeds the air up above it, slows it below, pushes it down behind and
// rolls up into wingtip vortices), the fuselage pushes air aside, and the propeller blows a faster stream back.
// Streak colour shows pressure: fast air is low pressure (blue), slowed air is high pressure (red).
// Forces and numbers come from the same physics as the game (Phys), so what students see here is how their plane flies.
globalThis.makeTunnel = function (deps) {
  const T = deps.THREE, M = deps.Models, P = deps.Phys;
  const D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), W8 = P.WING;
  const BASE = { span: 11, chord: 1.4, fus: 'trainer', eng: 'flat4', tank: 't150', ap: false, paint: 'white', inc: 2, nose: 0.5, tail: 1, sweep: 0 };
  const S = { b: Object.assign({}, BASE), V: 35, h: 0, th: 0.24, alpha: 2, ail: 0, elev: 0, rud: 0, gear: true, fuel: 0.6, sel: 'forces', rakeF: -0.72, rakeY: 0 };
  const R = { p: 0, pv: 0, r: 0, rv: 0, y: 0, yv: 0 }; // how far the plane has swung on its stand (deg) and how fast
  let s = P.stats(S.b), geo = null, active = false, built = false, host = null, els = deps.els;
  const fmtKN = n => (Math.abs(n) < 10000 ? (n / 1000).toFixed(2) : (n / 1000).toFixed(1)) + ' kN';

  // ---------- The parts students can pick ----------
  // key: what it changes (b.* = the plane build). per: change per metre of arrow drag. at(): where the arrow sits
  // (body frame, nose toward −z) and which way it points. view: camera for a close look.
  const PARTS = [
    { id: 'forces', group: 'Forces and air', name: 'The four forces', icon: '⇅',
      text: 'Lift (green) holds the plane up against weight (blue). Thrust (yellow) pulls it forward against drag (red). In steady level flight lift equals weight and thrust equals drag. To keep these arrows while you try the other parts, tick "force arrows on every part" under the view.',
      view: { t: [0, 0, 0], r: 22, az: -1.15, el: 0.28 } },
    { id: 'speed', name: 'Airspeed (tunnel fan)', icon: '➜', key: 'V', min: 15, max: 120, step: 1, per: 6, fmt: v => Math.round(v * 3.6) + ' km/h',
      at: () => ({ p: [0, 2.6, -9], d: [0, 0, 1], world: true }),
      text: 'Lift and drag grow with the square of speed: twice as fast gives four times the lift. Slow down and the wing must meet the air at a bigger angle to keep lifting, until it stalls. That is the stall speed.',
      view: { t: [0, 0, -3], r: 20, az: -1.25, el: 0.22 } },
    { id: 'air', name: 'Air density (altitude)', icon: '⛰', key: 'h', min: 0, max: 10000, step: 100, per: 900, fmt: v => Math.round(v).toLocaleString() + ' m',
      at: () => ({ p: [-6.5, 3.2, 0], d: [0, 1, 0], world: true }),
      text: 'Higher up the air is thinner, so the same speed makes less lift and less drag. A plane must fly faster up high to stay up, but it also slips through the thin air more easily: that is why jets cruise high. Piston engines also lose power in thin air.',
      view: { t: [0, 0, 0], r: 22, az: -1.15, el: 0.28 } },
    { id: 'pressure', name: 'Low and high pressure', icon: '◐', view: { t: 'wing', r: 9, az: -1.3, el: 0.12 },
      text: 'Air speeds up over the curved top of the wing, and fast air has lower pressure (Bernoulli). Below the wing the air is slowed and squeezed: higher pressure. Higher pressure underneath pushes the wing up. The wing also turns the air downward, and pushing air down pushes the wing up (Newton\'s third law).' },
    { id: 'thrust', name: 'Thrust (throttle)', icon: '✈', key: 'th', min: 0, max: 1, step: 0.01, per: 0.25, fmt: v => Math.round(v * 100) + ' %',
      at: g => ({ p: [0, 0, g.propZ - 1.1], d: [0, 0, -1] }),
      text: 'The propeller is a spinning wing that throws air backward; the air pushes the plane forward. Watch the fast stream (prop wash) behind it. A propeller\'s thrust falls as you fly faster, which is why jets win at high speed.',
      view: { t: 'nose', r: 9, az: -0.85, el: 0.22 } },
    { id: 'aoa', group: 'Wing', name: 'Angle of attack', icon: '∠', key: 'alpha', min: -6, max: 22, step: 0.5, per: 4, fmt: v => v.toFixed(1) + '°',
      at: g => ({ p: [0, 0.4, g.noseZ - 0.4], d: [0, 1, 0] }),
      text: 'Tilt the plane: the wing meets the air at a bigger angle and makes more lift, and more drag. Past about 15° the air can\'t follow the curved top any more: it breaks away in swirls, lift collapses and the wing stalls. Lower the nose to recover.',
      view: { t: [0, 0, 0], r: 15, az: -1.57, el: 0.04 } },
    { id: 'inc', name: 'Wing angle (incidence)', icon: '⟋', key: 'b.inc', min: W8.incMin, max: W8.incMax, step: 0.5, per: 3, fmt: v => v.toFixed(1) + '°',
      at: g => ({ p: [-g.b * 0.18, g.wingY + 0.5, g.leZ], d: [0, 1, 0] }),
      text: 'How steeply the wing is bolted onto the body. More wing angle lets the body fly level while the wing still lifts, so the body meets the air head-on with less drag. Too much and the body has to fly nose-down.',
      view: { t: 'wing', r: 10, az: -1.5, el: 0.08 } },
    { id: 'span', name: 'Wingspan', icon: '↔', key: 'b.span', min: W8.spanMin, max: Math.min(28, W8.spanMax), step: 0.5, per: 2, fmt: v => v.toFixed(1) + ' m',
      at: g => ({ p: [g.b / 2 + 0.4, g.wingY, g.tipZ], d: [1, 0, 0] }),
      text: 'High-pressure air under the wing curls around the tips to the low-pressure top: those are the wingtip vortices, and they cost induced drag. Long, slender wings spread the lift over more air, so the vortices are weaker and the plane flies further on its fuel. Long wings are heavier and pricier.',
      view: { t: [0, 0, 0], r: 22, az: 2.6, el: 0.42 } },
    { id: 'chord', name: 'Chord (wing depth)', icon: '▭', key: 'b.chord', min: W8.chordMin, max: Math.min(3, W8.chordMax), step: 0.05, per: 0.8, fmt: v => v.toFixed(2) + ' m',
      at: g => ({ p: [-g.b * 0.36, g.wingY + 0.15, g.wingZ + g.rootC / 2 + (g.tipC / 2 + g.sw - g.rootC / 2) * 0.72 + 0.5], d: [0, 0, 1] }), // on the left wing, where the camera looks
      text: 'The chord is the distance from the front to the back of the wing. A deeper wing has more area, so more lift at low speed (gentle take-offs and landings), but it is stubbier: weaker vortex control means more induced drag for the same area.',
      view: { t: 'wing', r: 12, az: -0.9, el: 1.0 } },
    { id: 'sweep', name: 'Sweep', icon: '⋎', key: 'b.sweep', min: W8.sweepMin, max: W8.sweepMax, step: 1, per: 12, fmt: v => Math.round(v) + '°',
      at: g => ({ p: [g.b / 2, g.wingY + 0.15, g.tipTeZ + 0.4], d: [0, 0, 1] }),
      text: 'Swept wings angle back like an arrow. The air "feels" only part of the speed across the wing, which delays shock waves near the speed of sound: great for jets. The cost: less lift at low speed, so swept wings need more speed to take off and land.',
      view: { t: [0, 0, 0], r: 18, az: -0.6, el: 1.25 } },
    { id: 'ail', group: 'Controls', name: 'Ailerons (roll)', icon: '⟲', key: 'ail', min: -1, max: 1, step: 0.05, per: 0.9, fmt: v => v === 0 ? 'centred' : Math.round(Math.abs(v) * 100) + ' % ' + (v > 0 ? 'right' : 'left'),
      at: g => ({ p: [g.ailX, g.wingY + 0.5, g.ailZ], d: [0, 1, 0] }),
      text: 'The ailerons on the outer wings move opposite ways. The one that goes down adds lift on its side; the one that goes up spoils lift on the other. One wing rises, the other drops, and the plane rolls. Banking is how a plane turns. Long wings roll more slowly.',
      view: { t: 'ail', r: 10, az: 2.3, el: 0.35 } },
    { id: 'elev', name: 'Elevator (pitch)', icon: '⇕', key: 'elev', min: -1, max: 1, step: 0.05, per: 0.9, fmt: v => v === 0 ? 'centred' : Math.round(Math.abs(v) * 100) + ' % ' + (v > 0 ? 'up (nose up)' : 'down (nose down)'),
      at: g => ({ p: [-g.tspan * 0.3, g.tailY + 0.5, g.tailTeZ], d: [0, 1, 0] }),
      text: 'The elevator is the hinged back of the tailplane. Tilt it up and the tail is pushed down, which swings the nose up: the wing meets the air at a bigger angle and the plane climbs. Down does the opposite. This is how you set the climb angle with ↑ and ↓ in the game.',
      view: { t: 'tail', r: 8, az: -2.2, el: 0.35 } },
    { id: 'rud', name: 'Rudder (yaw)', icon: '⟷', key: 'rud', min: -1, max: 1, step: 0.05, per: 0.9, fmt: v => v === 0 ? 'centred' : Math.round(Math.abs(v) * 100) + ' % ' + (v > 0 ? 'right' : 'left'),
      at: g => ({ p: [0.6, g.finTop * 0.75, g.finTeZ], d: [1, 0, 0] }),
      text: 'The rudder is the hinged back of the fin. It swings the nose left or right (yaw). Pilots use it with the ailerons to make smooth, balanced turns, and to keep straight on the runway in a crosswind.',
      view: { t: 'tail', r: 8, az: 2.9, el: 0.45 } },
    { id: 'nose', group: 'Body', name: 'Nose shape', icon: '◁', key: 'b.nose', min: 0, max: 1, step: 0.05, per: 0.4, fmt: v => v < 0.3 ? 'blunt' : v > 0.7 ? 'pointed' : 'standard',
      at: g => ({ p: [0, 0, g.noseZ - 0.5], d: [0, 0, -1] }),
      text: 'Air piles up in front of a blunt nose (high pressure, red) and pushes back: form drag. A long, pointed nose lets the air slide around it more smoothly. Streamlining matters more the faster you go.',
      view: { t: 'nose', r: 7, az: -1.35, el: 0.18 } },
    { id: 'tail', name: 'Tail size', icon: '⊥', key: 'b.tail', min: W8.tailMin, max: W8.tailMax, step: 0.05, per: 0.35, fmt: v => Math.round(v * 100) + ' %',
      at: g => ({ p: [g.tspan / 2 + 0.3, g.tailY, g.tailZ], d: [1, 0, 0] }),
      text: 'The tail works like the feathers on an arrow: if the nose bobs up, the tail meets the air at an angle and pushes it back. A bigger tail steadies the plane faster (press "Give it a bump"). Too small and it wobbles and needs extra trim drag; too big just adds weight and drag.',
      view: { t: 'tail', r: 11, az: 2.5, el: 0.55 }, bump: true },
    { id: 'gear', name: 'Landing gear', icon: '◎', key: 'gear', toggle: true,
      text: 'Wheels hanging in the wind add drag all the way. Raising the gear (G in the game) after take-off makes the plane faster and saves fuel. Remember to put it down again before landing!',
      view: { t: 'gear', r: 8, az: -0.9, el: -0.12 } },
    { id: 'weight', name: 'Weight (fuel load)', icon: '⛽', key: 'fuel', min: 0, max: 1, step: 0.05, per: 0.3, fmt: v => Math.round(v * 100) + ' % full',
      at: g => ({ p: [0, 1.6, g.wingZ], d: [0, -1, 0] }),
      text: 'A heavier plane needs more lift, so it must fly faster or at a bigger angle of attack, which costs more drag and fuel. Fuel itself is heavy: a full tank is a lot of weight. That trade-off is the heart of planning a long flight.',
      view: { t: [0, 0, 0], r: 20, az: -1.15, el: 0.28 } },
  ];
  const PART = Object.fromEntries(PARTS.map(p => [p.id, p]));
  // the parts list has two tabs, so it isn't a wall of buttons: the big ideas first, the fine-tuning after
  const TABS = {
    basic: [['Forces and air', ['forces', 'speed', 'pressure', 'thrust']], ['Wing', ['aoa', 'span']], ['Controls', ['ail', 'elev', 'rud']]],
    adv: [['Air and load', ['air', 'weight']], ['Wing shape', ['inc', 'chord', 'sweep']], ['Body', ['nose', 'tail', 'gear']]],
  };
  const tabOf = id => TABS.adv.some(g => g[1].includes(id)) ? 'adv' : 'basic';
  // ---------- Predict and test: guess first, then run the tunnel. The right answer comes from the same model ----------
  const UP3 = ['It goes up', 'It stays about the same', 'It goes down'];
  const dir = (m, thr = 0.03) => (A, B) => B[m] > A[m] * (1 + thr) ? 0 : B[m] < A[m] * (1 - thr) ? 2 : 1;
  const kN = n => (n / 1000).toFixed(2) + ' kN';
  const CHALL = [
    { id: 'c_speed', lvl: 'basic', part: 'speed', title: 'Double the wind', q: 'The fan doubles the wind speed from 60 to 120 km/h. The wing stays at the same angle. What happens to the lift?',
      opts: ['About the same', 'About 2 times as much', 'About 4 times as much'], from: { V: 60 / 3.6 }, to: { V: 120 / 3.6 },
      judge: (A, B) => { const r = B.L / A.L; return r < 1.4 ? 0 : r < 3 ? 1 : 2; }, show: (A, B) => `Lift ${kN(A.L)} → ${kN(B.L)}: <b>× ${(B.L / A.L).toFixed(1)}</b>`,
      why: 'Lift grows with the square of speed: 2 × 2 = 4. That is why a plane only needs a little more speed to carry a lot more weight, and why landing speed matters so much.' },
    { id: 'c_aoa', lvl: 'basic', part: 'aoa', title: 'Nose up', q: 'Tilt the plane from 0° to 8° (still well below the stall). What happens to the lift?',
      opts: UP3, from: { alpha: 0 }, to: { alpha: 8 }, judge: dir('L'), show: (A, B) => `Lift ${kN(A.L)} → ${kN(B.L)}`,
      why: 'A bigger angle of attack turns more air downward, so the wing makes more lift (and more drag). It works until about 15°, where the air breaks away and the wing stalls.' },
    { id: 'c_thr', lvl: 'basic', part: 'thrust', title: 'More throttle', q: 'Thrust and drag are balanced. Push the throttle from 25 % to 80 %. What will the plane do?',
      opts: ['Speed up', 'Keep the same speed', 'Slow down'], from: { th: 0.25 }, to: { th: 0.8 },
      judge: (A, B) => { const d = B.T - B.D; return Math.abs(d) < B.W * 0.01 ? 1 : d > 0 ? 0 : 2; }, show: (A, B) => `Thrust ${kN(A.T)} → ${kN(B.T)}, drag ${kN(B.D)}`,
      why: 'Thrust now beats drag, so the plane speeds up. As it goes faster, drag grows until it matches thrust again at a new, higher top speed.' },
    { id: 'c_span', lvl: 'basic', part: 'span', title: 'Long wings', q: 'Swap 8 m wings for 14 m wings with the same chord. Which plane gets more lift for each unit of drag, so it flies further on its fuel?',
      opts: ['The 14 m wings', 'No difference', 'The 8 m wings'], from: { 'b.span': 8 }, to: { 'b.span': 14 }, judge: dir('LD'),
      show: (A, B) => `Lift ÷ drag ${A.LD.toFixed(1)} → <b>${B.LD.toFixed(1)}</b>`,
      why: 'Long, slender wings have weaker wingtip vortices, so less induced drag for the lift they make. Gliders and long-range planes have long wings for this reason.' },
    { id: 'c_elev', lvl: 'basic', part: 'elev', title: 'Elevator up', live: true, q: 'Tilt the elevator (the back of the tailplane) up. Which way does the nose go?',
      opts: ['Nose goes up', 'Nose goes down', 'Nothing happens'], from: { elev: 0 }, to: { elev: 1 },
      judge: (A, B, r) => Math.abs(r.p) < 0.3 ? 2 : r.p > 0 ? 0 : 1, show: (A, B, r) => `The nose swung <b>${Math.abs(r.p).toFixed(1)}° ${r.p > 0 ? 'up' : 'down'}</b>`,
      why: 'Air hits the raised elevator and pushes the tail down. The plane pivots around its middle, so the nose swings up. Pull back on the stick and the elevator goes up.' },
    { id: 'c_ail', lvl: 'basic', part: 'ail', title: 'Roll right', live: true, q: 'The stick goes right: the right aileron tilts up and the left one tilts down. Which way does the plane roll?',
      opts: ['It rolls right', 'It rolls left', 'It doesn\'t roll'], from: { ail: 0 }, to: { ail: 1 },
      judge: (A, B, r) => Math.abs(r.r) < 1 ? 2 : r.r > 0 ? 0 : 1, show: (A, B, r) => `The plane rolled <b>${Math.abs(r.r).toFixed(0)}° ${r.r > 0 ? 'right' : 'left'}</b>`,
      why: 'The aileron that goes down adds lift on the left wing; the one that goes up spoils lift on the right. The left wing rises, the right drops: a roll to the right.' },
    { id: 'c_air', lvl: 'adv', part: 'air', title: 'Thin air', q: 'Same speed and angle, but at 6,000 m instead of sea level. What happens to the lift?',
      opts: UP3, from: { h: 0 }, to: { h: 6000 }, judge: dir('L'), show: (A, B) => `Lift ${kN(A.L)} → ${kN(B.L)}`,
      why: 'At 6,000 m the air is only about half as dense, so the wing meets half as much air each second and makes about half the lift. Up high, planes must fly faster.' },
    { id: 'c_fuel', lvl: 'adv', part: 'weight', title: 'Full tank', q: 'Fill the tank from 10 % to full. Same speed and angle. What will the plane do?',
      opts: ['Climb', 'Fly level', 'Sink'], from: { fuel: 0.1 }, to: { fuel: 1 },
      judge: (A, B) => { const d = B.L - B.W; return Math.abs(d) < B.W * 0.03 ? 1 : d > 0 ? 0 : 2; }, show: (A, B) => `Weight ${kN(A.W)} → ${kN(B.W)}, lift ${kN(B.L)}`,
      why: 'Fuel is heavy. The lift didn\'t change but the weight went up, so weight now beats lift and the plane sinks. It would need more speed or a bigger angle to stay level.' },
    { id: 'c_nose', lvl: 'adv', part: 'nose', title: 'Pointed nose', q: 'Swap a blunt nose for a long, pointed one. What happens to the drag?',
      opts: UP3, from: { 'b.nose': 0 }, to: { 'b.nose': 1 }, judge: dir('D'), show: (A, B) => `Drag ${kN(A.D)} → ${kN(B.D)}`,
      why: 'Air piles up in front of a blunt nose (high pressure) and pushes back. A pointed nose lets it slide around: less form drag.' },
    { id: 'c_gear', lvl: 'adv', part: 'gear', title: 'Gear up', q: 'Raise the landing gear into the body. What happens to the drag?',
      opts: UP3, from: { gear: true }, to: { gear: false }, judge: dir('D', 0.02), show: (A, B) => `Drag ${kN(A.D)} → ${kN(B.D)}`,
      why: 'Wheels hanging in the wind add drag. Tucking them away makes the plane slipperier, so it is faster on the same fuel.' },
    { id: 'c_sweep', lvl: 'adv', part: 'sweep', title: 'Swept wings', q: 'Sweep the wings back 30°. At the same speed and angle, what happens to the lift?',
      opts: UP3, from: { 'b.sweep': 0 }, to: { 'b.sweep': 30 }, judge: dir('L'), show: (A, B) => `Lift ${kN(A.L)} → ${kN(B.L)}`,
      why: 'Only the part of the airflow straight across a swept wing makes lift, so lift drops. Jets sweep their wings anyway because it delays shock waves near the speed of sound.' },
  ];
  const CH = Object.fromEntries(CHALL.map(c => [c.id, c]));
  const getV = k => k.startsWith('b.') ? S.b[k.slice(2)] : S[k];
  const setV = (k, v) => { if (k.startsWith('b.')) { S.b[k.slice(2)] = v; markBuild(); } else S[k] = v; };

  // ---------- Geometry of the plane (body frame: nose toward −z, up +y, right wing +x), as the model builds it ----------
  function geom() {
    const b = S.b, F = s.F, E = s.E, L = F.len, Rr = F.wid / 2, jet = E.kind === 'jet';
    const c = b.chord, rootC = c * 1.2, tipC = c * 0.75, sw = Math.tan((b.sweep || 0) * D2R) * b.span / 2;
    const wingZ = jet ? L * 0.05 : -L * 0.12, wingY = F.id === 'pod' || F.id === 'ranger' ? Rr * 0.55 : -Rr * 0.35;
    const tk = b.tail || 1, tspan = Math.max(2.2, Math.min(6, b.span * 0.32)) * Math.sqrt(tk), tc = Math.max(0.6, c * 0.7) * Math.sqrt(tk);
    const tailZ = L * 0.43, tailY = Rr * 0.15, fA = 0.725;
    return {
      b: b.span, c, rootC, tipC, sw, wingZ, wingY, L, R: Rr, jet,
      leZ: wingZ - rootC / 2, teZ: wingZ + rootC / 2, tipZ: wingZ + sw, tipTeZ: wingZ + tipC / 2 + sw,
      qRoot: wingZ - rootC / 4, qTip: wingZ - tipC / 4 + sw,
      ailX: fA * b.span / 2, ailZ: wingZ + rootC / 2 + (tipC / 2 + sw - rootC / 2) * fA,
      tspan, tc, tailZ, tailY, tailTeZ: tailZ + tc / 2, tailQ: tailZ - tc / 4,
      finTop: Rr + 1.3 * Math.sqrt(tk), finTeZ: L / 2,
      noseZ: -L / 2 - 0.2, propZ: -L / 2 - 0.1, propR: jet ? 0.35 : 0.8 * Math.pow(E.P / 45000, 0.2),
    };
  }
  function markBuild() { S.dirty = true; }

  // ---------- Scene ----------
  let sc, cam, rig, plane, sting, fan, parts, handleG, hMesh = [], arrows = {}, labels = {}, fx = {};
  const N = 2200, pos = new Float32Array(N * 3), age = new Float32Array(N), seg = new Float32Array(N * 6), col = new Float32Array(N * 6);
  // smoke trails: each puff remembers where it has been (H points), drawn as a ribbon that keeps the colour it had there
  const H = 10, NT = 1300, hist = new Float32Array(N * H * 3), hpr = new Float32Array(N * H), hn = new Uint8Array(N), isRake = new Uint8Array(N), tb = new Float32Array(N);
  const rib = new Float32Array(N * H * 2 * 3), ribC = new Float32Array(N * H * 2 * 4);
  let lines, ribbons, rake, pmap, recAcc = 0, pmT = 0;
  const TRAILS_KEY = 'ept-tn-trails', FORCES_KEY = 'ept-tn-forces-all';
  // the four forces part always shows the arrows; the checkbox adds them to every other part too (off by default)
  let showForces = (() => { try { return localStorage.getItem(FORCES_KEY) === 'on'; } catch (e) { return false; } })();
  let trails = (() => { try { return localStorage.getItem(TRAILS_KEY) !== 'off'; } catch (e) { return true; } })();
  // pressure → colour: t > 0 low pressure (fast air, blue), t < 0 high pressure (slowed air, red)
  const pcol = (t, o, k) => { if (t > 0) { o[k] = 0.85 - 0.7 * t; o[k + 1] = 0.92 - 0.5 * t; o[k + 2] = 1; } else { o[k] = 1; o[k + 1] = 0.92 + 0.62 * t; o[k + 2] = 0.92 + 0.72 * t; } };
  function build() {
    sc = new T.Scene(); sc.background = new T.Color(0x0e2230); sc.fog = new T.Fog(0x0e2230, 50, 120);
    sc.add(new T.HemisphereLight(0xdff3ff, 0x30404a, 0.85));
    const sun = new T.DirectionalLight(0xffffff, 0.8); sun.position.set(-10, 20, -6); sc.add(sun);
    cam = new T.PerspectiveCamera(40, 1, 0.1, 400);
    // the tunnel: an eight-sided tube with ribs, a straightener grid upstream and a big fan downstream
    const tube = new T.Mesh(new T.CylinderGeometry(16, 16, 56, 8, 1, true), new T.MeshLambertMaterial({ color: 0x1d3a4c, side: T.BackSide, flatShading: true }));
    tube.rotation.x = Math.PI / 2; tube.rotation.y = Math.PI / 8; tube.position.z = 2; sc.add(tube);
    const ribM = new T.MeshLambertMaterial({ color: 0x2c5670, flatShading: true });
    for (let z = -24; z <= 28; z += 6.5) { const r = new T.Mesh(new T.TorusGeometry(15.8, 0.16, 4, 8), ribM); r.position.z = z; r.rotation.z = Math.PI / 8; sc.add(r); }
    const floor = new T.Mesh(new T.PlaneGeometry(24, 56), new T.MeshLambertMaterial({ color: 0x24475c })); floor.rotation.x = -Math.PI / 2; floor.position.set(0, -14.7, 2); sc.add(floor);
    const grid = new T.GridHelper(52, 26, 0x3f7896, 0x2f5f78); grid.scale.set(24 / 52, 1, 1); grid.position.set(0, -14.65, 2); sc.add(grid);
    const hc = new T.Mesh(new T.CircleGeometry(15.9, 8), new T.MeshBasicMaterial({ color: 0x9fd0e8, wireframe: true, transparent: true, opacity: 0.25 })); hc.position.z = -25; hc.rotation.z = Math.PI / 8; sc.add(hc);
    fan = new T.Group(); fan.position.z = 29.5; fan.scale.setScalar(1.75);
    const hub = new T.Mesh(new T.CylinderGeometry(1.2, 1.2, 1.5, 8), M.mat(0x6c7a86)); hub.rotation.x = Math.PI / 2; fan.add(hub);
    for (let i = 0; i < 6; i++) { const bl = new T.Mesh(new T.BoxGeometry(1.4, 7.2, 0.15), M.mat(0x8fa2b2)); bl.position.y = 4.4; const a = new T.Group(); a.rotation.z = i * Math.PI / 3; bl.rotation.y = 0.5; a.add(bl); fan.add(a); }
    sc.add(fan);
    rig = new T.Group(); rig.rotation.order = 'YXZ'; sc.add(rig);
    sting = new T.Mesh(new T.CylinderGeometry(0.14, 0.2, 1, 6), M.mat(0x9aa6b0)); sc.add(sting);
    // smoke streaks
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(seg, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3));
    lines = new T.LineSegments(g, new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 }));
    lines.frustumCulled = false; sc.add(lines);
    const rg = new T.BufferGeometry(), idx = new Uint16Array(N * (H - 1) * 6);
    for (let i = 0, q = 0; i < N; i++) for (let k = 0; k < H - 1; k++) { const a = (i * H + k) * 2; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], q); q += 6; }
    rg.setIndex(new T.BufferAttribute(idx, 1));
    rg.setAttribute('position', new T.BufferAttribute(rib, 3)); rg.setAttribute('color', new T.BufferAttribute(ribC, 4));
    const rm = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide }); rm.vertexAlpha = true;
    ribbons = new T.Mesh(rg, rm); ribbons.frustumCulled = false; sc.add(ribbons);
    // the smoke rake: a comb of nozzles that puts a sheet of smoke across one slice of the wing (or tail)
    rake = new T.Group(); const rkM = M.mat(0x9aa6b0), nzM = new T.MeshBasicMaterial({ color: 0xe8f4ff });
    rake.add(new T.Mesh(new T.BoxGeometry(0.1, 1, 0.1), rkM)); rake.children[0].name = 'bar';
    for (let k = -7; k <= 7; k++) { const n = new T.Mesh(new T.BoxGeometry(0.16, 0.06, 0.22), nzM); n.position.y = k * 0.32; n.position.z = 0.1; rake.add(n); }
    rake.add(new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 1, 5), rkM)); rake.children[16].name = 'stand';
    const pick = new T.Mesh(new T.BoxGeometry(0.9, 15 * 0.32 + 0.6, 0.9), new T.MeshBasicMaterial({ visible: false })); rake.add(pick);
    labels.rake = M.label('⟷ smoke rake: drag me', '#0b2533', '#e8f4ffe6'); labels.rake.scale.multiplyScalar(0.6); rake.add(labels.rake);
    sc.add(rake);
    // pressure map: a see-through coloured slice through the wing, blue where the air is fast (low pressure), red where it is slowed (high)
    const pg = new T.PlaneGeometry(1, 1, PMX, PMY); pg.setAttribute('color', new T.BufferAttribute(new Float32Array((PMX + 1) * (PMY + 1) * 4), 4));
    const pmM = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide }); pmM.vertexAlpha = true;
    pmap = new T.Mesh(pg, pmM); pmap.frustumCulled = false; pmap.renderOrder = -1; rig.add(pmap);
    for (let i = 0; i < N; i++) spawn(i, true);
    // force arrows and their labels
    for (const [k, c] of [['L', 0x5fe08a], ['W', 0x7fd0ff], ['T', 0xffd23f], ['D', 0xff6b6b]]) { arrows[k] = arrow(c, 1); sc.add(arrows[k]); labels[k] = M.label(' ', '#0b2533', '#' + c.toString(16).padStart(6, '0') + 'e6'); sc.add(labels[k]); }
    // pressure labels ride on the plane
    labels.lo = M.label('LOW pressure: fast air', '#ffffff', '#2a5fd6e6'); labels.hi = M.label('HIGH pressure: slowed air', '#ffffff', '#d6402be6');
    handleG = new T.Group(); sc.add(handleG);
    built = true; rebuildPlane();
  }
  function arrow(color, len) {
    const g = new T.Group(), m = new T.MeshBasicMaterial({ color });
    const shaft = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, 1, 6), m); shaft.position.y = 0.5; g.add(shaft);
    const head = new T.Mesh(new T.ConeGeometry(0.28, 0.6, 8), m); g.add(head);
    g.userData = { shaft, head, len: 0 }; setArrow(g, len); return g;
  }
  function setArrow(g, len) { len = Math.max(0.05, len); g.userData.len = len; g.userData.shaft.scale.y = Math.max(0.01, len - 0.55); g.userData.shaft.position.y = (len - 0.55) / 2; g.userData.head.position.y = len - 0.3; }
  const UP = new T.Vector3(0, 1, 0);
  function pointArrow(g, from, dir, len) { g.position.copy(from); g.quaternion.setFromUnitVectors(UP, dir.clone().normalize()); setArrow(g, len); }

  function rebuildPlane() {
    s = P.stats(S.b); geo = geom(); S.dirty = false;
    M.drop(plane);
    plane = M.plane(S.b); plane.position.y = 0; rig.add(plane);
    M.setGear(plane, S.gear ? 0 : 1);
    if (!labels.lo.parent) { rig.add(labels.lo); rig.add(labels.hi); }
    placeHandle(); if (rake) { S.rakeY = rakeHome(S.sel, geo).y; placeRake(); }
  }

  // ---------- The drag arrow for the selected part ----------
  let handle = null;
  function placeHandle() {
    while (handleG.children.length) M.drop(handleG.children[0]); hMesh = []; handle = null;
    const p = PART[S.sel]; if (!p || !p.at) return;
    const a = p.at(geo), g = new T.Group(), m = new T.MeshBasicMaterial({ color: 0xff3fa4 }), m2 = new T.MeshBasicMaterial({ color: 0xffffff });
    // a double-headed arrow: drag along it
    const shaft = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 1.6, 6), m); g.add(shaft);
    for (const sgn of [-1, 1]) { const h = new T.Mesh(new T.ConeGeometry(0.22, 0.45, 8), sgn > 0 ? m : m2); h.position.y = sgn * 1.0; if (sgn < 0) h.rotation.x = Math.PI; g.add(h); }
    const knob = new T.Mesh(new T.SphereGeometry(0.2, 10, 8), m2); g.add(knob);
    const pick = new T.Mesh(new T.SphereGeometry(0.9, 8, 6), new T.MeshBasicMaterial({ visible: false })); g.add(pick); hMesh.push(pick);
    g.quaternion.setFromUnitVectors(UP, new T.Vector3(...a.d));
    g.userData = { local: new T.Vector3(...a.p), dir: new T.Vector3(...a.d), world: !!a.world };
    handleG.add(g); handle = g;
  }
  function updateHandle() {
    if (!handle) return;
    const u = handle.userData;
    if (u.world) { handle.position.copy(u.local); handle.quaternion.setFromUnitVectors(UP, u.dir); }
    else { handle.position.copy(u.local).applyMatrix4(rig.matrixWorld); handle.quaternion.copy(rig.quaternion).multiply(new T.Quaternion().setFromUnitVectors(UP, u.dir)); }
    const pulse = 1 + 0.08 * Math.sin(performance.now() / 180); handle.scale.setScalar(pulse * clamp(view.r / 14, 0.6, 1.4));
  }

  // ---------- Physics: forces from the game's model, plus a stand that lets the plane swing a little ----------
  let F = {};
  function physics(dt) {
    if (S.dirty) rebuildPlane();
    const A = aero(S, s, S.alpha + R.p), qn = A.q / (0.5 * 1.225 * 35 * 35);
    // the plane can swing on its stand: control surfaces push it, its own stability (tail, wings) pushes back
    const stab = 0.6 + 1.4 * s.Vh / 0.55, dampP = 0.15 + 0.5 * (s.tailK || 1) * Math.sqrt(qn);
    R.pv += (qn * (12 * S.elev * (s.tailK || 1) - stab * R.p) - 0.35 * R.p - dampP * R.pv) * dt * 6;
    R.p = clamp(R.p + R.pv * dt, -12, 14);
    const dampR = 1.2 + 0.25 * S.b.span * Math.sqrt(qn);
    R.rv += (qn * 26 * S.ail * (11 / S.b.span) - (0.6 + 0.8 * qn) * R.r - dampR * R.rv) * dt * 4;
    R.r = clamp(R.r + R.rv * dt, -35, 35);
    R.yv += (qn * 9 * S.rud * Math.sqrt(s.tailK || 1) - (0.5 + 1.2 * qn * (s.tailK || 1)) * R.y - 1.5 * R.yv) * dt * 4;
    R.y = clamp(R.y + R.yv * dt, -20, 20);
    F = A;
  }
  // the forces for a tunnel state st (speed, height, throttle, gear, fuel, build) with the body at angle th
  function aero(st, ss, th) {
    const r = P.rho(st.h), q = 0.5 * r * st.V * st.V;
    const aw = th + st.b.inc, stalled = aw > P.A_STALL;
    const CL = ss.clK * P.CLof(aw), CD = ss.CD0 + (st.gear ? ss.gearCD : 0) + ss.k * CL * CL + P.cdWave(st.V, st.h, ss.Mc) + (stalled ? 0.25 : 0);
    const L = q * ss.S * CL, D = q * ss.S * CD + q * ss.sideA * Math.sin(th * D2R) ** 2, T = P.thrust(ss, st.th, st.V, st.h);
    const W = (ss.empty + st.fuel * ss.fuelKg) * P.g;
    return { q, r, CL, CD, L, D, T, W, aw, stalled, th, Di: q * ss.S * ss.k * CL * CL };
  }
  const aeroOf = st => aero(st, P.stats(st.b), st.alpha);
  function bump() { R.pv += 22; R.rv += 10; }

  // ---------- Airflow ----------
  const tmp = { x: 0, y: 0, z: 0 }, PMX = 72, PMY = 30;
  // Velocity induced at p by a straight vortex segment a→b of strength G (with a soft core so nothing blows up)
  function vseg(px, py, pz, ax, ay, az, bx, by, bz, G, rc, o) {
    const r1x = px - ax, r1y = py - ay, r1z = pz - az, r2x = px - bx, r2y = py - by, r2z = pz - bz;
    const cx = r1y * r2z - r1z * r2y, cy = r1z * r2x - r1x * r2z, cz = r1x * r2y - r1y * r2x;
    const r0x = bx - ax, r0y = by - ay, r0z = bz - az, r02 = r0x * r0x + r0y * r0y + r0z * r0z;
    const n1 = Math.sqrt(r1x * r1x + r1y * r1y + r1z * r1z) + 1e-6, n2 = Math.sqrt(r2x * r2x + r2y * r2y + r2z * r2z) + 1e-6;
    const dot = r0x * (r1x / n1 - r2x / n2) + r0y * (r1y / n1 - r2y / n2) + r0z * (r1z / n1 - r2z / n2);
    const k = G / (4 * Math.PI) * dot / (cx * cx + cy * cy + cz * cz + rc * rc * r02);
    o.x += k * cx; o.y += k * cy; o.z += k * cz;
  }
  let FL = null; // flow settings for this frame
  function flowSetup() {
    const g = geo, U = 5 + S.V * 0.13; // the smoke moves slower than the real air, so you can follow it
    const clW = F.CL, roll = 0.32 * S.ail * s.clK; // aileron: the down-going side gains lift, the other side loses it
    const GL = 0.5 * clW * g.c * U * 1.25, far = 70;
    const ailG = 0.5 * roll * g.c * U * 1.25;
    // tail lift: the tail meets the air at the body angle, minus the wing's downwash, plus the elevator
    const clT = 0.06 * (F.th * 0.55) - 0.42 * S.elev;
    FL = { U, g, far, GLl: GL + ailG, GLr: GL - ailG, Gt: 0.5 * clT * g.tc * U, rc: 0.35 * g.c, rct: 0.3 * g.tc,
      m: U * Math.PI * g.R * g.R * 0.9, sev: clamp((F.aw - (P.A_STALL - 1)) / 4, 0, 1),
      wash: s.E.kind === 'prop' ? clamp(Math.sqrt(1 + F.T / Math.max(50, F.q * Math.PI * g.propR * g.propR)) - 1, 0, 1.6) * S.th : 0,
      jet: s.E.kind === 'jet' ? clamp(F.T / Math.max(200, F.q * 0.4), 0, 3) * S.th : 0 };
  }
  // velocity in the plane's frame (nose −z): free stream along +z
  function vel(px, py, pz, o, calm) {
    const f = FL, g = f.g;
    o.x = 0; o.y = 0; o.z = f.U; o.turb = 0;
    const y0 = g.wingY, x2 = g.b / 2;
    // left half: far → left tip → root → far; right half: far → root → right tip → far
    vseg(px, py, pz, -x2, y0, g.qTip + f.far, -x2, y0, g.qTip, f.GLl, f.rc, o);
    vseg(px, py, pz, -x2, y0, g.qTip, 0, y0, g.qRoot, f.GLl, f.rc, o);
    vseg(px, py, pz, 0, y0, g.qRoot, 0, y0, g.qRoot + f.far, f.GLl, f.rc, o);
    vseg(px, py, pz, 0, y0, g.qRoot + f.far, 0, y0, g.qRoot, f.GLr, f.rc, o);
    vseg(px, py, pz, 0, y0, g.qRoot, x2, y0, g.qTip, f.GLr, f.rc, o);
    vseg(px, py, pz, x2, y0, g.qTip, x2, y0, g.qTip + f.far, f.GLr, f.rc, o);
    // tailplane
    const tx = g.tspan / 2, ty = g.tailY;
    vseg(px, py, pz, -tx, ty, g.tailQ + f.far, -tx, ty, g.tailQ, f.Gt, f.rct, o);
    vseg(px, py, pz, -tx, ty, g.tailQ, tx, ty, g.tailQ, f.Gt, f.rct, o);
    vseg(px, py, pz, tx, ty, g.tailQ, tx, ty, g.tailQ + f.far, f.Gt, f.rct, o);
    // fuselage: a source at the nose and a sink at the tail push the air around the body
    for (const [zz, m] of [[g.noseZ + 0.5, f.m], [g.L / 2 - 0.8, -f.m]]) {
      const dx = px, dy = py, dz = pz - zz, d2 = dx * dx + dy * dy + dz * dz + 0.15, k = m / (4 * Math.PI * d2 * Math.sqrt(d2));
      o.x += k * dx; o.y += k * dy; o.z += k * dz;
    }
    // propeller wash: a faster, twisting stream behind the disc; a jet blows a thin fast stream out of the tail
    if (f.wash > 0 && pz > g.propZ && pz < g.propZ + 16) {
      const rr = Math.hypot(px, py), rad = g.propR * (1 - 0.012 * (pz - g.propZ)), fall = 1 - (pz - g.propZ) / 16;
      if (rr < rad) { const w = f.wash * f.U * fall; o.z += w; o.x += -py * 0.6 * f.wash * fall; o.y += px * 0.6 * f.wash * fall; }
    }
    if (f.jet > 0 && pz > g.L / 2 - 0.3 && pz < g.L / 2 + 14 && Math.hypot(px, py) < 0.4 + 0.05 * (pz - g.L / 2)) o.z += f.jet * f.U * (1 - (pz - g.L / 2) / 14);
    // stall: past the critical angle the flow breaks away from the top of the wing into churning swirls
    if (f.sev > 0 && Math.abs(px) < x2 * 0.95 && !calm) {
      const t = Math.abs(px) / x2, le = g.leZ + (g.qTip - g.qRoot) * t, ch = g.rootC + (g.tipC - g.rootC) * t;
      if (py > y0 && py < y0 + 0.3 + 2.4 * f.sev * ch && pz > le + 0.3 * ch && pz < le + ch * 3.5) {
        o.turb = f.sev; o.z *= 1 - 0.85 * f.sev; o.x += (Math.random() - 0.5) * f.U * 0.6 * f.sev; o.y += (Math.random() - 0.4) * f.U * 0.9 * f.sev; o.z += (Math.random() - 0.6) * f.U * 0.9 * f.sev;
      }
    }
  }
  // Where new smoke starts: a general cloud ahead of the plane, plus a focused rake on the part being studied
  // All the smoke comes from the rake: a comb of 15 nozzles standing ahead of the plane. It puts a thin sheet of
  // smoke across one slice of the plane, like a real smoke tunnel. Students slide it side to side (S.rakeF).
  function spawn(i, anywhere) {
    const k = rakeAt();
    const x = k.x + (Math.random() - 0.5) * 0.12;
    const y = k.y + (Math.floor(Math.random() * 15) - 7) * 0.32 + (Math.random() - 0.5) * 0.04;
    const z = anywhere ? k.z + Math.random() * (24 - k.z) : k.z + 0.15;
    isRake[i] = 1;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; age[i] = anywhere ? Math.random() * 3 : 0;
    for (let q = 0, b = i * H * 3; q < H; q++) { hist[b + q * 3] = x; hist[b + q * 3 + 1] = y; hist[b + q * 3 + 2] = z; hpr[i * H + q] = 0; }
    hn[i] = 1; tb[i] = 0;
  }
  // where each part puts the rake when it is picked: a fraction of the half-span (− = left wing) and the height it centres on
  function rakeHome(id, g) {
    const half = g.b / 2;
    switch (id) {
      case 'thrust': case 'nose': return { f: -0.35 / half, y: 0 };
      case 'gear': return { f: -0.9 / half, y: g.wingY - 0.6 };
      case 'span': return { f: -0.97, y: g.wingY };
      case 'ail': return { f: -g.ailX / half, y: g.wingY };
      case 'elev': case 'tail': return { f: -g.tspan * 0.3 / half, y: g.tailY };
      case 'rud': return { f: -0.25 / half, y: g.tailY + 0.7 };
      default: return { f: -0.72, y: g.wingY };
    }
  }
  const RAKE_MAX = 1.3; // how far out it can go: 130 % of the half-span, past the wingtip
  function rakeAt() {
    const g = geo || { b: 11, noseZ: -4 };
    return { x: S.rakeF * g.b / 2, y: S.rakeY, z: g.noseZ - 1.6 };
  }
  function rakeWhere() {
    const g = geo, x = S.rakeF * g.b / 2, ax = Math.abs(x), side = x < 0 ? 'left' : 'right';
    if (ax < g.R + 0.15) return 'through the nose';
    if (Math.abs(S.rakeY - g.tailY) < 0.3 && ax <= g.tspan / 2) return `${side} tailplane, ${Math.round(ax / (g.tspan / 2) * 100)} % of the way out`;
    if (ax <= g.b / 2) return `${side} wing, ${Math.round(ax / (g.b / 2) * 100)} % of the way out`;
    return `past the ${side} wingtip`;
  }
  function setRake(f, quiet) {
    S.rakeF = clamp(f, -RAKE_MAX, RAKE_MAX); placeRake();
    for (let i = 0; i < N; i++) spawn(i, true); // the sheet moves at once
    const r = document.getElementById('tnRakeX'), tx = document.getElementById('tnRakeTxt');
    if (r && !quiet) r.value = S.rakeF;
    if (tx && geo) tx.textContent = rakeWhere();
  }
  // the wing or tailplane sections the rake cuts through, if any (plane's frame): height, leading edge and chord
  function sections(x, g) {
    const out = [], ax = Math.abs(x);
    if (ax < g.b / 2 && ax > g.R * 0.6) { const t = ax / (g.b / 2), ch = g.rootC + (g.tipC - g.rootC) * t; out.push({ y: g.wingY, le: g.leZ + (g.tipZ - g.wingZ) * t + (g.rootC - ch) / 2, ch }); }
    if (ax < g.tspan / 2 && ax > g.R * 0.4) out.push({ y: g.tailY, le: g.tailZ - g.tc / 2, ch: g.tc });
    return out;
  }
  function placeRake() {
    if (!geo || !rake) return;
    const k = rakeAt(), top = k.y + 7 * 0.32 + 0.2;
    rake.visible = pmap.visible = true;
    rake.position.set(k.x, 0, k.z);
    const bar = rake.children[0]; bar.scale.y = 15 * 0.32 + 0.3; bar.position.y = k.y;
    for (let j = 1; j <= 15; j++) rake.children[j].position.y = k.y + (j - 8) * 0.32;
    const st = rake.children[16]; st.scale.y = Math.max(0.1, k.y - 15 * 0.16 + 14.7); st.position.y = (k.y - 15 * 0.16 - 14.7) / 2;
    rake.children[17].position.y = k.y; // the invisible grab box
    labels.rake.position.set(0, top + 0.45, 0);
    // the LOW / HIGH labels sit above and below the wing where the smoke is
    const lx = Math.abs(k.x) < geo.b / 2 && Math.abs(k.x) > geo.R ? k.x : -geo.b * 0.36;
    labels.lo.position.set(lx, geo.wingY + 1.6, geo.wingZ); labels.hi.position.set(lx, geo.wingY - 1.5, geo.wingZ);
    pmT = 0;
  }
  // colour the pressure slice along the whole plane where the rake is: computed from the same flow as the smoke
  function pressureMap(dt) {
    if (!pmap.visible) return;
    if ((pmT -= dt) > 0) return; pmT = 0.12;
    const g = geo, k = rakeAt(), x = k.x, U = FL.U, secs = sections(x, g);
    const z0 = g.noseZ - 1.2, z1 = g.L / 2 + 2.6, h = 2.4;
    const P = pmap.geometry.attributes.position, C = pmap.geometry.attributes.color, pa = P.array, ca = C.array, div = S.sel === 'pressure' ? 0.16 : 0.22;
    let v = 0;
    for (let iy = 0; iy <= PMY; iy++) for (let ix = 0; ix <= PMX; ix++, v++) {
      const z = z0 + (z1 - z0) * ix / PMX, y = k.y + h * (1 - 2 * iy / PMY);
      pa[v * 3] = x; pa[v * 3 + 1] = y; pa[v * 3 + 2] = z;
      vel(x, y, z, tmp, true);
      const sp2 = (tmp.x * tmp.x + tmp.y * tmp.y + tmp.z * tmp.z) / (U * U), t = clamp((sp2 - 1) / div, -1, 1);
      pcol(t, ca, v * 4);
      let inside = false;
      for (const c of secs) if (z > c.le && z < c.le + c.ch && Math.abs(y - c.y) < 0.09) inside = true;
      const edge = Math.min(1, ix / 6, (PMX - ix) / 6, iy / 4, (PMY - iy) / 4); // soft edges
      ca[v * 4 + 3] = inside ? 0 : Math.pow(Math.abs(t), 0.75) * 0.62 * edge;
    }
    P.needsUpdate = true; C.needsUpdate = true;
  }
  const cc = [0, 0, 0], mInv = new T.Matrix4(), mW = new T.Matrix4(), vb = new T.Vector3(), pb = new T.Vector3();
  function flow(dt) {
    flowSetup();
    rig.updateMatrixWorld(); mW.copy(rig.matrixWorld); mInv.copy(mW).invert();
    const e = mInv.elements, w = mW.elements, U = FL.U, pr = S.sel === 'pressure' ? 1 : 0.6, g = geo;
    recAcc += dt; const rec = recAcc >= 0.05; if (rec) recAcc = Math.min(recAcc - 0.05, 0.05);
    const n = trails ? NT : N;
    for (let i = 0; i < n; i++) {
      const j = i * 3; let x = pos[j], y = pos[j + 1], z = pos[j + 2];
      // world → plane frame
      const bx = e[0] * x + e[4] * y + e[8] * z + e[12], by = e[1] * x + e[5] * y + e[9] * z + e[13], bz = e[2] * x + e[6] * y + e[10] * z + e[14];
      // the tunnel's air flows along world +z; in the plane's frame that's rotated
      const fx0 = e[8] * U, fy0 = e[9] * U, fz0 = e[10] * U;
      vel(bx, by, bz, tmp);
      const turb = tb[i] = Math.max(tmp.turb, tb[i] - dt * 1.2); // stays churned for a moment after leaving the wing
      let vx = tmp.x + fx0, vy = tmp.y + fy0, vz = tmp.z - U + fz0; // swap the body-frame free stream for the tunnel's, seen from the tilted plane
      // keep smoke out of the wing itself
      if (Math.abs(bx) < g.b / 2) {
        const t = Math.abs(bx) / (g.b / 2), le = g.leZ + (g.tipZ - g.wingZ) * t + (g.rootC - (g.rootC + (g.tipC - g.rootC) * t)) / 2, ch = g.rootC + (g.tipC - g.rootC) * t;
        const dy = by - g.wingY;
        if (bz > le && bz < le + ch && Math.abs(dy) < 0.2) vy += Math.sign(dy || 1) * U * 0.9;
      }
      // and out of the body: smoke that would go inside the fuselage is pushed out round it
      if (bz > g.noseZ - 0.2 && bz < g.L / 2) {
        const f = bz < g.noseZ + g.R ? Math.max(0.25, (bz - g.noseZ + 0.2) / (g.R + 0.2)) : bz < 0 ? 1 : Math.max(0.3, 1 - bz / g.L);
        const rad = g.R * 1.12 * f, rr = Math.hypot(bx, by);
        if (rr < rad) { const k = U * 3 * (1 - rr / rad) / (rr || 1); vx += (rr ? bx : 0.01) * k; vy += (rr ? by : 0.01) * k; }
      }
      // back to the world
      const wx = w[0] * vx + w[4] * vy + w[8] * vz, wy = w[1] * vx + w[5] * vy + w[9] * vz, wz = w[2] * vx + w[6] * vy + w[10] * vz;
      x += wx * dt; y += wy * dt; z += wz * dt; age[i] += dt;
      if (z > 26 || z < -22 || Math.abs(x) > 15 || Math.abs(y) > 13 || age[i] > 14) { spawn(i, false); x = pos[j]; y = pos[j + 1]; z = pos[j + 2]; }
      pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
      // a streak: its length shows the speed, its colour the pressure (fast = low = blue, slow = high = red)
      const sp = Math.sqrt(wx * wx + wy * wy + wz * wz), cp = 1 - (sp / U) * (sp / U), L = 0.07;
      const k = j * 2;
      seg[k] = x; seg[k + 1] = y; seg[k + 2] = z; seg[k + 3] = x - wx * L; seg[k + 4] = y - wy * L; seg[k + 5] = z - wz * L;
      const t = clamp(-cp / (pr === 1 ? 0.12 : 0.2), -1, 1) * (1 - turb); // >0 low pressure, <0 high pressure; churning stalled air shows white
      // the trail: the newest point follows the puff; every 0.05 s the trail gains a point
      const hb = i * H;
      if (rec) { for (let q = H - 1; q > 0; q--) { const a = (hb + q) * 3, b = a - 3; hist[a] = hist[b]; hist[a + 1] = hist[b + 1]; hist[a + 2] = hist[b + 2]; hpr[hb + q] = hpr[hb + q - 1]; } if (hn[i] < H) hn[i]++; }
      hist[hb * 3] = x; hist[hb * 3 + 1] = y; hist[hb * 3 + 2] = z; hpr[hb] = t;
      if (trails) continue;
      pcol(t, cc, 0);
      const fade = Math.min(1, age[i] * 2);
      col[k] = cc[0] * fade; col[k + 1] = cc[1] * fade; col[k + 2] = cc[2] * fade; col[k + 3] = cc[0] * 0.25 * fade; col[k + 4] = cc[1] * 0.25 * fade; col[k + 5] = cc[2] * 0.3 * fade;
    }
    lines.visible = !trails; ribbons.visible = trails;
    if (!trails) { lines.geometry.attributes.position.needsUpdate = true; lines.geometry.attributes.color.needsUpdate = true; return; }
    // ribbons face the camera; wider when the camera is further away so they stay easy to see
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z, w0 = 0.01 + 0.0021 * view.r;
    ribbons.geometry.setDrawRange(0, NT * (H - 1) * 6);
    for (let i = 0; i < NT; i++) {
      const hb = i * H, n = hn[i], fade = Math.min(1, age[i] * 2.5) * 0.95, wr = 0.8;
      for (let k = 0; k < H; k++) {
        const kk = Math.min(k, n - 1), a = (hb + kk) * 3, pa = (hb + Math.max(kk - 1, 0)) * 3, na = (hb + Math.min(kk + 1, n - 1)) * 3;
        const px = hist[a], py = hist[a + 1], pz = hist[a + 2];
        let tx = hist[pa] - hist[na], ty = hist[pa + 1] - hist[na + 1], tz = hist[pa + 2] - hist[na + 2];
        if (tx * tx + ty * ty + tz * tz < 1e-8) { tx = 0; ty = 0; tz = 1; }
        const vx = cx - px, vy = cy - py, vz = cz - pz;
        let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx;
        const w = w0 * wr * (1 - 0.4 * k / (H - 1)) / (Math.sqrt(sx * sx + sy * sy + sz * sz) || 1); sx *= w; sy *= w; sz *= w;
        const o = (hb + k) * 6; rib[o] = px + sx; rib[o + 1] = py + sy; rib[o + 2] = pz + sz; rib[o + 3] = px - sx; rib[o + 4] = py - sy; rib[o + 5] = pz - sz;
        const c = (hb + k) * 8; pcol(hpr[hb + kk], ribC, c);
        ribC[c + 3] = k < n ? fade * (1 - k / (H - 1)) ** 0.7 : 0;
        ribC[c + 4] = ribC[c]; ribC[c + 5] = ribC[c + 1]; ribC[c + 6] = ribC[c + 2]; ribC[c + 7] = ribC[c + 3];
      }
    }
    ribbons.geometry.attributes.position.needsUpdate = true; ribbons.geometry.attributes.color.needsUpdate = true;
  }

  // ---------- Camera: drag to look around, scroll to zoom; picking a part flies the camera to it ----------
  const view = { t: new T.Vector3(), r: 22, az: -1.15, el: 0.28, goal: null };
  function focus(p) {
    const v = p.view || PARTS[0].view, g = geo; let t;
    const named = { wing: [-g.b * 0.36, g.wingY, g.wingZ], nose: [0, 0, g.noseZ + 0.8], tail: [0, g.tailY + 0.4, g.tailZ], ail: [g.ailX, g.wingY, g.ailZ], gear: [0, -g.R - 0.6, -g.L * 0.15] };
    t = typeof v.t === 'string' ? named[v.t] : v.t;
    rig.updateMatrixWorld();
    view.goal = { t: new T.Vector3(...t).applyMatrix4(rig.matrixWorld), r: v.r, az: v.az, el: v.el };
  }
  function updCam(dt) {
    if (view.goal) {
      const k = 1 - Math.exp(-dt * 3.5), gl = view.goal;
      view.t.lerp(gl.t, k); view.r += (gl.r - view.r) * k; view.el += (gl.el - view.el) * k;
      let da = gl.az - view.az; da = Math.atan2(Math.sin(da), Math.cos(da)); view.az += da * k;
      if (view.t.distanceTo(gl.t) < 0.01 && Math.abs(gl.r - view.r) < 0.01 && Math.abs(da) < 0.002) view.goal = null;
    }
    const ce = Math.cos(view.el);
    cam.position.set(view.t.x + view.r * ce * Math.sin(view.az), view.t.y + view.r * Math.sin(view.el), view.t.z + view.r * ce * Math.cos(view.az));
    cam.position.y = Math.max(cam.position.y, -14); cam.lookAt(view.t);
  }

  // ---------- Pointer: drag the pink arrow to change the part, or drag anywhere else to look around ----------
  let ptr = null; const ray = new T.Raycaster(), ndc = new T.Vector2();
  function screenOf(v, el) { const p = v.clone().project(cam); return [(p.x + 1) / 2 * el.clientWidth, (1 - p.y) / 2 * el.clientHeight]; }
  function onDown(e) {
    if (!active) return; const el = e.currentTarget, rc = el.getBoundingClientRect();
    ndc.set((e.clientX - rc.left) / rc.width * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    const hit = handle && ray.intersectObjects(hMesh, false).length;
    const p = PART[S.sel];
    if (!hit && rake && ray.intersectObject(rake.children[17], false).length) { // grab the rake and slide it side to side
      const a = rake.position.clone(); a.y = S.rakeY;
      const [sx, sy] = screenOf(a, el), [ex, ey] = screenOf(a.clone().add(new T.Vector3(1, 0, 0)), el);
      ptr = { mode: 'rake', x: e.clientX, y: e.clientY, dx: ex - sx, dy: ey - sy, v0: S.rakeF };
      host.classList.add('dragging'); el.setPointerCapture(e.pointerId); view.goal = null; return;
    }
    if (hit && p && p.key && !p.toggle) {
      // which way (on screen) the arrow points, and how many pixels make a metre
      const a = handle.position.clone(), dirW = handle.userData.world ? handle.userData.dir.clone() : handle.userData.dir.clone().applyQuaternion(rig.quaternion);
      const [sx, sy] = screenOf(a, el), [ex, ey] = screenOf(a.clone().add(dirW), el);
      ptr = { mode: 'part', x: e.clientX, y: e.clientY, dx: ex - sx, dy: ey - sy, v0: getV(p.key) };
      host.classList.add('dragging');
    } else if (hit && p && p.toggle) { S.gear = !S.gear; M.setGear(plane, S.gear ? 0 : 1); panel(); return; }
    else ptr = { mode: 'orbit', x: e.clientX, y: e.clientY };
    el.setPointerCapture(e.pointerId); view.goal = null;
  }
  function onMove(e) {
    if (!active) return;
    if (!ptr) { // hover: show a grab cursor over the arrow
      const el = e.currentTarget, rc = el.getBoundingClientRect(); ndc.set((e.clientX - rc.left) / rc.width * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
      ray.setFromCamera(ndc, cam); host.classList.toggle('canGrab', !!((handle && ray.intersectObjects(hMesh, false).length) || (rake && ray.intersectObject(rake.children[17], false).length))); return;
    }
    const mx = e.clientX - ptr.x, my = e.clientY - ptr.y;
    if (ptr.mode === 'orbit') { view.az -= mx * 0.008; view.el = clamp(view.el + my * 0.006, -0.5, 1.45); ptr.x = e.clientX; ptr.y = e.clientY; return; }
    const p = PART[S.sel], d2 = ptr.dx * ptr.dx + ptr.dy * ptr.dy;
    if (d2 < 4) return;
    if (ptr.mode === 'rake') { setRake(ptr.v0 + (mx * ptr.dx + my * ptr.dy) / d2 / (geo.b / 2)); return; }
    const metres = (mx * ptr.dx + my * ptr.dy) / d2;
    let v = clamp(ptr.v0 + metres * p.per, p.min, p.max); v = Math.round(v / p.step) * p.step;
    if (v !== getV(p.key)) { setV(p.key, +v.toFixed(4)); panel(true); }
  }
  function onUp() { if (ptr && (ptr.mode === 'part' || ptr.mode === 'rake')) host.classList.remove('dragging'); ptr = null; }
  function onWheel(e) { if (!active) return; e.preventDefault(); view.r = clamp(view.r * (e.deltaY > 0 ? 1.12 : 0.89), 3, 45); if (view.goal) view.goal.r = view.r; }

  // ---------- Side panels ----------
  S.tab = 'basic'; S.ch = null;
  const ch = deps.ch || {};
  function partsList() {
    const lockAdv = ch.locked && ch.locked();
    let h = `<div class="tnTabs" role="tablist">${[['basic', 'Basic'], ['adv', 'Advanced'], ['ch', '🎯 Predict and test']].map(([k, n]) => `<button role="tab" data-ttab="${k}" aria-selected="${S.tab === k}"${k === 'adv' && lockAdv ? ' class="locked" title="Sign in to use the advanced parts"' : ''}>${n}</button>`).join('')}</div>`;
    if (S.tab === 'ch') {
      const done = CHALL.filter(c => ch.done && ch.done(c.id)).length;
      h += `<p class="tnChHead">Guess first, then run the test. ${done} of ${CHALL.length} done.</p>`;
      let lv = '';
      for (const c of CHALL) {
        if (c.lvl !== lv) { lv = c.lvl; h += `<h4>${lv === 'adv' ? 'Advanced' : 'Basic'}</h4>`; }
        const d = ch.done && ch.done(c.id), lock = c.lvl === 'adv' && lockAdv;
        h += `<button data-tc="${c.id}" aria-pressed="${!!(S.ch && S.ch.c === c)}"${lock ? ' class="locked"' : ''}><span class="ic" aria-hidden="true">${d ? (d.right ? '✓' : '•') : '?'}</span>${c.title}</button>`;
      }
    } else for (const [g, ids] of TABS[S.tab]) {
      h += `<h4>${g}</h4>`;
      for (const id of ids) { const p = PART[id]; h += `<button data-tp="${p.id}" aria-pressed="${p.id === S.sel}"><span class="ic" aria-hidden="true">${p.icon}</span>${p.name}</button>`; }
    }
    els.parts.innerHTML = h + '<button class="tnReset" data-treset>Reset the plane</button>';
  }
  function resetPlane() {
    S.b = Object.assign({}, BASE); Object.assign(S, { V: 35, h: 0, th: 0.24, alpha: 2, ail: 0, elev: 0, rud: 0, gear: true, fuel: 0.6 }); Object.assign(R, { p: 0, pv: 0, r: 0, rv: 0, y: 0, yv: 0 });
    rebuildPlane(); if (plane) M.setGear(plane, 0);
  }
  // set every key of a challenge state (b.* are build keys)
  const apply = st => { for (const k in st) setV(k, st[k]); if ('gear' in st && plane) M.setGear(plane, S.gear ? 0 : 1); };
  const snapState = () => ({ b: Object.assign({}, S.b), V: S.V, h: S.h, th: S.th, alpha: S.alpha, gear: S.gear, fuel: S.fuel });
  function startCh(id) {
    const c = CH[id]; if (!c) return;
    if (c.lvl === 'adv' && ch.locked && ch.locked()) return ch.toast && ch.toast('The advanced challenges need a class sign-in.');
    resetPlane(); apply(c.from);
    S.tab = 'ch'; S.ch = { c, pick: null, phase: 'ask', since: performance.now() };
    S.sel = c.part; partsList(); placeHandle();
    if (geo) { const h = rakeHome(c.part, geo); S.rakeY = h.y; setRake(h.f); }
    focus(PART[c.part]); panel();
  }
  function runCh() {
    const k = S.ch; if (!k || k.pick === null || k.phase !== 'ask') return;
    apply(k.c.from); Object.assign(R, { p: 0, pv: 0, r: 0, rv: 0, y: 0, yv: 0 });
    k.A = aeroOf(snapState()); k.phase = 'run'; k.t0 = -1; panel();
  }
  // during the test the changed value glides from before to after, so students watch it happen
  function animCh(t) {
    const k = S.ch; if (!k || k.phase !== 'run') return;
    if (k.t0 < 0) { k.t0 = t; k.base = {}; for (const key in k.c.to) k.base[key] = typeof k.c.from[key] === 'number' ? k.c.from[key] : getV(key); }
    const f = clamp((t - k.t0) / 1.6, 0, 1), e = f * f * (3 - 2 * f), st = {};
    for (const key in k.c.to) { const a = k.base[key], b = k.c.to[key]; st[key] = typeof b === 'number' ? a + (b - a) * e : (f >= 0.5 ? b : a); }
    apply(st);
    const rng = els.info.querySelector('#tnRange'), p = PART[S.sel];
    if (rng && p.key) { rng.value = getV(p.key); const v = els.info.querySelector('#tnVal'); if (v) v.textContent = p.fmt(getV(p.key)); }
    if (t - k.t0 > (k.c.live ? 3.2 : 2.2)) finishCh();
  }
  function finishCh() {
    const k = S.ch; k.B = aeroOf(snapState()); k.r = { p: R.p, r: R.r, y: R.y };
    k.A.LD = k.A.L / k.A.D; k.B.LD = k.B.L / k.B.D;
    k.right = k.c.judge(k.A, k.B, k.r); k.ok = k.right === k.pick; k.phase = 'done';
    k.gain = ch.finish ? ch.finish(k.c, k.c.opts[k.pick], k.ok, k.c.opts[k.right], Math.round((performance.now() - k.since) / 1000)) : 0;
    partsList(); panel();
  }
  function chCard() {
    const k = S.ch, c = k.c, i = CHALL.indexOf(c);
    let h = `<div class="tnCh"><div class="tnChTop">🎯 Predict and test · ${i + 1} of ${CHALL.length}</div><p class="tnChQ">${c.q}</p>`;
    if (k.phase === 'ask') {
      h += `<div class="tnPick" role="radiogroup">${c.opts.map((o, j) => `<button role="radio" data-pick="${j}" aria-checked="${k.pick === j}">${o}</button>`).join('')}</div>
        <button class="go" id="tnRun" ${k.pick === null ? 'disabled' : ''}>Run the test ▶</button><p class="dim tnHint">Pick your prediction first. Then watch the plane and the numbers.</p>`;
    } else if (k.phase === 'run') h += `<p class="tnRunning">Testing… watch the plane and the numbers below.</p>`;
    else {
      h += `<p class="tnRes ${k.ok ? 'good' : 'bad'}"><b>${k.ok ? '✓ Your prediction was right!' : '✗ Not what you predicted.'}</b> ${k.ok ? '' : 'You said “' + c.opts[k.pick] + '”. '}The tunnel says: <b>${c.opts[k.right]}</b>.${k.gain ? ' <span class="pay">+$' + k.gain + '</span>' : ''}</p>
        <p class="tnMeasure">${c.show(k.A, k.B, k.r)}</p><p>${c.why}</p>
        <label class="tnWhy">Explain it in your own words (your teacher reads these):<textarea id="tnWhyTxt" rows="2" maxlength="400" placeholder="It happened because…">${(k.draft === undefined ? k.note || '' : k.draft).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</textarea></label>
        <div class="tnBtns"><button id="tnWhySave">Save my explanation</button>${i < CHALL.length - 1 ? '<button class="go" id="tnNextCh">Next challenge ›</button>' : ''}<button id="tnAgain">Try it again</button></div>`;
    }
    return h + '</div>';
  }
  function select(id) {
    S.ch = null; if (S.tab === 'ch' || !TABS[S.tab].some(g => g[1].includes(id))) S.tab = tabOf(id);
    noteTime(id);
    S.sel = id; partsList(); placeHandle();
    if (geo) { const h = rakeHome(id, geo); S.rakeY = h.y; setRake(h.f); }
    focus(PART[id]); panel();
  }
  let lastPanel = 0, partT = 0, partId = '';
  // how long students spend on each part, for the teacher
  function noteTime(next) { const now = performance.now(); if (partId && partT && ch.usage) { const secs = Math.round((now - partT) / 1000); if (secs >= 5) ch.usage(partId, secs); } partId = next; partT = now; }
  function panel(quick) {
    const p = PART[S.sel]; if (!p) return;
    const ctrl = p.toggle ? `<label class="tnTog"><input type="checkbox" id="tnGear" ${S.gear ? 'checked' : ''}> Gear down</label>`
      : p.key ? `<label class="tnSl"><span>${p.name}: <b id="tnVal">${p.fmt(getV(p.key))}</b></span><input type="range" id="tnRange" min="${p.min}" max="${p.max}" step="${p.step}" value="${getV(p.key)}"></label>` : '';
    els.info.classList.toggle('chMode', !!S.ch);
    if (S.ch) {
      els.info.innerHTML = `<div class="tnScroll">${chCard()}${S.ch.phase !== 'ask' ? ctrl : ''}<div class="tnNums" id="tnNums"></div></div><div id="tnState" aria-live="polite"></div>`;
      lastState = '';
    } else if (!quick || !els.info.querySelector('#tnRange')) {
      els.info.innerHTML = `<div class="tnScroll"><h3>${p.icon} ${p.name}</h3><p>${p.text}</p>${ctrl}
        <p class="tnRake">Smoke comes from the <b>smoke rake</b>: drag it, or use the slider above the view, to move it from tip to tip. <span style="color:#7aa2ff">Blue</span> = fast air, low pressure. <span style="color:#ff7a6a">Red</span> = slowed air, high pressure.</p>
        ${p.at ? '<p class="dim tnHint">Drag the pink arrow on the plane, or use the slider. Drag anywhere else to look around; scroll to zoom.</p>' : '<p class="dim tnHint">Drag to look around; scroll to zoom.</p>'}
        <div class="tnNums" id="tnNums"></div><div class="tnBtns"><button id="tnBump">Give it a bump</button><button id="tnRecenter">Reset view</button></div></div>
        <div id="tnState" aria-live="polite"></div>`;
      lastState = '';
    } else { $q('#tnVal').textContent = p.fmt(getV(p.key)); $q('#tnRange').value = getV(p.key); }
    nums();
  }
  const $q = sel => els.info.querySelector(sel);
  function nums() {
    const box = $q('#tnNums'); if (!box || !F.W) return; const p = PART[S.sel];
    const lw = F.L - F.W, td = F.T - F.D;
    const extra = {
      speed: `Stall speed with this load: <b>${Math.round(Math.sqrt(2 * F.W / (F.r * s.S * s.CLmax)) * 3.6)} km/h</b>`,
      air: `Air density: <b>${F.r.toFixed(3)} kg/m³</b> (${Math.round(100 * F.r / 1.225)} % of sea level)`,
      pressure: `Lift coefficient: <b>${F.CL.toFixed(2)}</b>. More angle or a curved wing turns more air down.`,
      thrust: `${s.E.name}: thrust <b>${fmtKN(F.T)}</b> at this speed`,
      aoa: `Wing angle of attack: <b style="color:${F.aw > P.A_STALL - 2 ? 'var(--bad)' : 'inherit'}">${F.aw.toFixed(1)}°</b> (body ${F.th.toFixed(1)}° + wing angle ${S.b.inc}°) · stalls at ${P.A_STALL}°`,
      inc: `Body meets the air at <b>${F.th.toFixed(1)}°</b>; the wing at <b>${F.aw.toFixed(1)}°</b>`,
      span: `Aspect ratio <b>${s.AR.toFixed(1)}</b> · induced drag <b>${fmtKN(F.q * s.S * s.k * F.CL * F.CL)}</b> · wing weighs ${Math.round(s.w.mass)} kg`,
      chord: `Wing area <b>${s.S.toFixed(1)} m²</b> · aspect ratio ${s.AR.toFixed(1)}`,
      sweep: `Shock waves start near <b>Mach ${s.Mc.toFixed(2)}</b> · lift is ${Math.round(100 * s.clK)} % of a straight wing's`,
      ail: `The plane rolled <b>${Math.abs(R.r).toFixed(0)}°</b> ${R.r > 0.5 ? 'right' : R.r < -0.5 ? 'left' : ''} on its stand`,
      elev: `The nose swung <b>${Math.abs(R.p).toFixed(1)}°</b> ${R.p > 0.2 ? 'up' : R.p < -0.2 ? 'down' : ''} on its stand`,
      rud: `The nose swung <b>${Math.abs(R.y).toFixed(0)}°</b> ${R.y > 0.5 ? 'right' : R.y < -0.5 ? 'left' : ''}`,
      nose: `Total drag <b>${fmtKN(F.D)}</b> · drag factor ${s.f.toFixed(3)} m²`,
      tail: `Tail volume <b>${s.Vh.toFixed(2)}</b> (about 0.55 is enough) · ${s.Vh < 0.45 ? 'twitchy, needs trim drag' : s.Vh > 0.8 ? 'very steady, but heavy' : 'steady'}`,
      gear: `Gear drag <b>${fmtKN(S.gear ? F.q * s.S * s.gearCD : 0)}</b>`,
      weight: `Weight <b>${fmtKN(F.W)}</b> (${Math.round(F.W / P.g)} kg, fuel ${Math.round(S.fuel * s.fuelKg / P.FUEL_KG_PER_L)} L)`,
    }[p.id];
    box.innerHTML = `<div><i style="background:#5fe08a"></i>Lift <b>${fmtKN(F.L)}</b></div><div><i style="background:#7fd0ff"></i>Weight <b>${fmtKN(F.W)}</b></div>
      <div><i style="background:#ffd23f"></i>Thrust <b>${fmtKN(F.T)}</b></div><div><i style="background:#ff6b6b"></i>Drag <b>${fmtKN(F.D)}</b></div>
      <p>${F.stalled ? '<b style="color:var(--bad)">STALLED: the air has broken away from the top of the wing.</b> ' : ''}Lift ${Math.abs(lw) < F.W * 0.03 ? 'balances weight: level flight' : lw > 0 ? 'beats weight: it would <b>climb</b>' : 'is less than weight: it would <b>sink</b>'}.
      Thrust ${Math.abs(td) < F.W * 0.01 ? 'balances drag: steady speed' : td > 0 ? 'beats drag: it would <b>speed up</b>' : 'is less than drag: it would <b>slow down</b>'}. L/D ${F.D > 1 ? (F.L / F.D).toFixed(1) : '–'}.</p>
      ${extra ? '<p>' + extra + '</p>' : ''}`;
    state(lw, td);
  }
  // the big status words in the corner of the view: what the plane would do right now
  let lastState = '';
  function state(lw, td) {
    const el = document.getElementById('tnState'); if (!el) return;
    const out = [];
    if (F.stalled) out.push(['bad big', '⚠ STALLED']);
    out.push(Math.abs(lw) < F.W * 0.03 ? ['ok big', '— LEVEL'] : lw > 0 ? ['up big', '↑ CLIMBING'] : ['down big', '↓ SINKING']);
    out.push(Math.abs(td) < F.W * 0.01 ? ['ok', '= STEADY SPEED'] : td > 0 ? ['up', '» SPEEDING UP'] : ['down', '« SLOWING DOWN']);
    if (Math.abs(R.r) > 2) out.push(['turn', R.r > 0 ? '↻ ROLLING RIGHT' : '↺ ROLLING LEFT']);
    if (Math.abs(R.p) > 1) out.push(['turn', R.p > 0 ? '⤴ NOSE UP' : '⤵ NOSE DOWN']);
    if (Math.abs(R.y) > 2) out.push(['turn', R.y > 0 ? '↱ YAWING RIGHT' : '↰ YAWING LEFT']);
    const key = out.map(o => o[1]).join('|'); if (key === lastState) return; lastState = key;
    el.innerHTML = out.map(([c, t]) => `<span class="${c}">${t}</span>`).join('');
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }
  function wire() {
    els.parts.addEventListener('click', e => {
      const b = e.target.closest('[data-tp]'); if (b) return select(b.dataset.tp);
      const c = e.target.closest('[data-tc]'); if (c) return startCh(c.dataset.tc);
      const tb = e.target.closest('[data-ttab]');
      if (tb) {
        if (tb.dataset.ttab === 'adv' && ch.locked && ch.locked()) return ch.toast && ch.toast('The advanced parts need a class sign-in. The demo has the basic ones.');
        S.tab = tb.dataset.ttab; if (S.tab !== 'ch' && S.ch) { S.ch = null; panel(); } partsList(); return;
      }
      if (e.target.closest('[data-treset]')) { resetPlane(); S.ch ? startCh(S.ch.c.id) : select(S.sel); }
    });
    els.info.addEventListener('input', e => {
      const p = PART[S.sel];
      if (e.target.id === 'tnWhyTxt' && S.ch) { S.ch.draft = e.target.value; return; } // kept if the panel is redrawn
      if (S.ch && S.ch.phase === 'run') return;
      if (e.target.id === 'tnRange') { setV(p.key, +e.target.value); $q('#tnVal').textContent = p.fmt(getV(p.key)); }
      if (e.target.id === 'tnGear') { S.gear = e.target.checked; M.setGear(plane, S.gear ? 0 : 1); }
    });
    const rx = document.getElementById('tnRakeX');
    if (rx) { rx.min = -RAKE_MAX; rx.max = RAKE_MAX; rx.step = 0.01; rx.value = S.rakeF; rx.addEventListener('input', () => setRake(+rx.value, true)); }
    const fg = document.getElementById('tnForces');
    if (fg) { fg.checked = showForces; fg.addEventListener('change', () => { showForces = fg.checked; try { localStorage.setItem(FORCES_KEY, showForces ? 'on' : 'off'); } catch (e) {} }); }
    const tg = document.getElementById('tnTrails');
    if (tg) { tg.checked = trails; tg.addEventListener('change', () => { trails = tg.checked; try { localStorage.setItem(TRAILS_KEY, trails ? 'on' : 'off'); } catch (e) {} }); }
    els.info.addEventListener('click', e => {
      if (e.target.id === 'tnBump') bump(); if (e.target.id === 'tnRecenter') focus(PART[S.sel]);
      const k = S.ch; if (!k) return;
      const pk = e.target.closest('[data-pick]'); if (pk && k.phase === 'ask') { k.pick = +pk.dataset.pick; panel(); return; }
      if (e.target.id === 'tnRun') runCh();
      if (e.target.id === 'tnAgain') startCh(k.c.id);
      if (e.target.id === 'tnNextCh') { const n = CHALL[CHALL.indexOf(k.c) + 1]; if (n) startCh(n.id); }
      if (e.target.id === 'tnWhySave') {
        const t = ($q('#tnWhyTxt').value || '').trim(); if (!t) return;
        k.note = t; if (ch.explain) ch.explain(k.c, t, k.ok, k.c.opts[k.pick]); e.target.textContent = 'Saved ✓'; e.target.disabled = true;
      }
    });
  }

  // ---------- Each frame ----------
  const qT = new T.Quaternion(); let slow = 0;
  function frame(dt, t, r) {
    if (!active) return;
    // safety net for slow computers: if smoke trails keep the frame rate under about 24 fps, fall back to thin streaks
    if (trails && dt > 0) { slow = slow * 0.97 + (dt > 1 / 24 ? 0.03 : 0); if (slow > 0.8 && t > 6) { trails = false; slow = 0; const tg = document.getElementById('tnTrails'); if (tg) { tg.checked = false; tg.parentNode.title = 'Turned off because this computer was running slowly. Tick to turn back on.'; } } }
    dt = Math.min(dt, 0.05);
    animCh(t);
    physics(dt);
    // attitude: the stand sets the angle of attack; the plane swings a little around it
    rig.rotation.set((S.alpha + R.p) * D2R, -R.y * D2R, -R.r * D2R);
    rig.updateMatrixWorld();
    // the stand reaches up from the floor to the plane's belly
    const belly = new T.Vector3(0, -geo.R, geo.wingZ).applyMatrix4(rig.matrixWorld);
    sting.position.set(belly.x, (belly.y - 14.7) / 2, belly.z); sting.scale.y = Math.max(0.1, belly.y + 14.7);
    // control surfaces and propeller
    const c = plane.userData.ctl;
    if (c) { for (const a of c.ail) a.h.rotation.x = -a.side * S.ail * 0.35; for (const e of c.elev) e.rotation.x = -S.elev * 0.35; if (c.rud) c.rud.rotation.y = S.rud * 0.35; }
    for (const p of plane.userData.spinners || []) p.rotation.z = t * (8 + 50 * S.th);
    for (const fl of plane.userData.flames || []) { fl.visible = S.th > 0.05; fl.scale.setScalar(0.4 + S.th); }
    Models.jets(plane, t, S.th);
    fan.rotation.z -= dt * (0.8 + S.V * 0.06);
    flow(dt); pressureMap(dt);
    // force arrows from the centre of the wing, sized against the weight
    const cg = new T.Vector3(0, geo.wingY, geo.wingZ).applyMatrix4(rig.matrixWorld), sz = v => clamp(3.2 * v / F.W, 0.3, 8);
    const upB = new T.Vector3(0, 1, 0).applyQuaternion(rig.quaternion); upB.z = 0; if (upB.lengthSq() < 1e-4) upB.set(0, 1, 0); upB.normalize();
    const fwd = new T.Vector3(0, 0, -1).applyQuaternion(rig.quaternion);
    const show = S.sel === 'forces' || showForces;
    pointArrow(arrows.L, cg, upB, sz(Math.max(0, F.L))); pointArrow(arrows.W, cg, new T.Vector3(0, -1, 0), sz(F.W));
    const nose = new T.Vector3(0, 0, geo.noseZ - 0.3).applyMatrix4(rig.matrixWorld), tailP = new T.Vector3(0, 0, geo.L / 2).applyMatrix4(rig.matrixWorld);
    pointArrow(arrows.T, nose, fwd, sz(F.T)); pointArrow(arrows.D, tailP, new T.Vector3(0, 0, 1), sz(F.D));
    for (const k of ['L', 'W', 'T', 'D']) {
      const a = arrows[k], lb = labels[k]; a.visible = lb.visible = show;
      const tip = new T.Vector3(0, a.userData.len + 0.5, 0).applyQuaternion(a.quaternion).add(a.position);
      lb.position.copy(tip); lb.userData.setText({ L: 'Lift ', W: 'Weight ', T: 'Thrust ', D: 'Drag ' }[k] + fmtKN(F[k]));
    }
    labels.lo.visible = labels.hi.visible = S.sel === 'pressure' || S.sel === 'aoa' || S.sel === 'inc';
    updateHandle();
    updCam(dt);
    if (t - lastPanel > 0.25) { lastPanel = t; nums(); }
    r.render(sc, cam);
  }

  return {
    mount(h) {
      host = h; const r = deps.renderer();
      if (r.domElement.parentNode !== h) h.prepend(r.domElement);
      if (!built) {
        build(); partsList(); wire();
        const el = r.domElement;
        el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
        el.addEventListener('wheel', onWheel, { passive: false });
        select('forces'); view.goal = null; Object.assign(view, { r: 22, az: -1.15, el: 0.28 }); view.t.set(0, 0, 0);
      }
      active = true; panel();
    },
    unmount() { active = false; ptr = null; noteTime(''); },
    challenges: CHALL, startCh, refresh() { if (built) { partsList(); if (S.ch) panel(); } },
    frame(dt, t) { if (!active || !host) return; const asp = deps.sizeTo(host); cam.aspect = asp; cam.updateProjectionMatrix(); frame(dt, t, deps.renderer()); },
    partName: id => (PART[id] || {}).name || '',
    get state() { return S; }, get forces() { return F; }, get geo() { return geo; }, select,
    handleScreen() { if (!handle) return null; const el = deps.renderer().domElement, r = el.getBoundingClientRect(), [x, y] = screenOf(handle.position, el); return [r.left + x, r.top + y]; },
    probe(x, y, z) { flowSetup(); const o = { x: 0, y: 0, z: 0 }; vel(x, y, z, o); return o; }, // airflow at a point (plane frame), for checks
  };
};
