// Flight physics and plane parts. Plain script: attaches globalThis.Phys.
// Units: SI (m, s, kg, N, W) unless a name says otherwise.
(function () {
  const g = 9.81, RHO0 = 1.225, FUEL_KG_PER_L = 0.8, PILOT = 90;

  // Air density from the standard atmosphere (troposphere, then exponential above 11 km).
  function rho(h) {
    h = Math.max(0, h);
    if (h < 11000) return RHO0 * Math.pow(1 - 2.2558e-5 * h, 4.2559);
    return 0.3639 * Math.exp(-(h - 11000) / 6341);
  }

  // ---------- Parts catalogue ----------
  const FUSELAGES = [
    { id: 'pod', name: 'Pod', blurb: 'One seat, tiny and light. Fits small engines only.', mass: 110, f: 0.14, maxTank: 30, cls: 1, ceil: 3800, cost: 0, len: 5.5, wid: 0.9, gLim: 4, vMax: 80, color: 0xf2c230 },
    { id: 'trainer', name: 'Trainer', blurb: 'Two seats, roomy. Fits piston engines.', mass: 240, f: 0.28, maxTank: 150, cls: 2, ceil: 3800, cost: 875, len: 7.5, wid: 1.3, gLim: 4.6, vMax: 105, color: 0xe8ecef },
    { id: 'ranger', name: 'Long-ranger', blurb: 'Slim body with wet tanks. Fits up to turboprops and small jets.', mass: 360, f: 0.30, maxTank: 1200, cls: 3, ceil: 7600, cost: 2750, len: 9, wid: 1.4, gLim: 4, vMax: 330, color: 0x3aa0e8 },
    { id: 'fighter', name: 'Fighter', blurb: 'Heavy, strong and sleek. Fits any engine and a huge tank.', mass: 850, f: 0.36, maxTank: 5000, cls: 4, ceil: 15000, cost: 4375, len: 13, wid: 1.8, gLim: 9, color: 0x8a96a3 },
    // an airliner: a long pressurized tube with wet wings. Unlocks after 3 missions; flies with 2 or 4 engines on the wings
    { id: 'liner', name: 'Airliner', blurb: 'A 150-seat pressurized cabin. Fits every engine, two or four of them on the wings, and a giant tank.', mass: 30000, f: 1.6, maxTank: 20000, cls: 5, ceil: 15000, cost: 6000, len: 34, wid: 3.9, gLim: 2.6, color: 0xeef1f4 },
  ];
  const ENGINES = [
    { id: 'putt', name: 'Putt-Putt 45', kind: 'prop', blurb: '45 kW piston and propeller. Sips fuel.', P: 45000, mass: 55, sfc: 0.30, cls: 1, cost: 250, lapse: 1.0 },
    { id: 'flat4', name: 'Flat-Four 120', kind: 'prop', blurb: '120 kW piston, like a classic trainer.', P: 120000, mass: 125, sfc: 0.29, cls: 2, cost: 1250, lapse: 1.0 },
    { id: 'turboprop', name: 'Turboprop 450', kind: 'prop', blurb: 'Gas turbine spinning a propeller. Strong and happy up high.', P: 450000, mass: 170, sfc: 0.36, cls: 3, cost: 3250, lapse: 0.7 },
    { id: 'fan', name: 'Turbofan 7k', kind: 'jet', blurb: '7 kN small business-jet fan. Efficient at altitude.', T: 7000, mass: 190, sfc: 0.065, cls: 3, cost: 3750, lapse: 0.75 },
    { id: 'turbojet', name: 'Turbojet 35k', kind: 'jet', blurb: '35 kN fighter engine. Huge push, huge thirst.', T: 35000, mass: 950, sfc: 0.10, cls: 4, cost: 4750, lapse: 0.75 },
    { id: 'bigfan', name: 'Turbofan 120k', kind: 'jet', blurb: '120 kN airliner fan with a huge bypass fan. Thrifty, but heavy and only fits the Airliner.', T: 120000, mass: 2400, sfc: 0.055, cls: 5, cost: 3000, lapse: 0.8 },
  ];
  const TANKS = [30, 60, 100, 150, 250, 400, 700, 1200, 2000, 3500, 5000, 8000, 12000, 20000].map(L => ({ id: 't' + L, name: L + ' L tank', L, mass: 4 + 0.08 * L, cost: Math.round((25 + L) / 5) * 5 }));
  const AUTOPILOT = { mass: 6, cost: 310 };
  const WING = { spanMin: 6, spanMax: 40, chordMin: 0.8, chordMax: 5.0, incMin: -2, incMax: 8, noseMin: 0, noseMax: 1, tailMin: 0.6, tailMax: 1.6, sweepMin: 0, sweepMax: 45 };

  function wingStats(b, c) {
    const S = b * c, AR = b / c;
    // the last term is spar bending: long wings with a thin (narrow) root need much heavier, pricier spars
    const spar = b * b * b / c;
    return { S, AR, mass: 6 * S + 0.25 * b * b + 0.012 * spar, cost: Math.round((12.5 * S + 5 * b * b + 0.03 * spar) / 5) * 5, f: 0.012 * S };
  }

  // How many engines a build has: 1, 2 or 4. Only turbines pair up (pistons and their big propellers stay single).
  const TURBINE = id => id === 'turboprop' || id === 'fan' || id === 'turbojet' || id === 'bigfan';
  function engCount(build) { const n = +build.n || 1; return TURBINE(build.eng) && (n === 2 || n === 4) ? n : 1; }

  // Build = { span, chord, fus, eng, n, tank, ap }
  // The same design is asked about many times (every classmate on every leaderboard), and working out the take-off run
  // is slow, so finished answers are kept. Nobody may change the object they get back.
  const statCache = new Map();
  function stats(b) {
    const k = [b.span, b.chord, b.fus, b.eng, engCount(b), b.tank, !!b.ap, b.inc, b.nose, b.tail, b.sweep].join('|');
    let s = statCache.get(k);
    if (!s) { if (statCache.size > 600) statCache.clear(); statCache.set(k, s = workOut(b)); }
    return s;
  }
  function workOut(build) {
    const F = FUSELAGES.find(x => x.id === build.fus), E1 = ENGINES.find(x => x.id === build.eng), T = TANKS.find(x => x.id === build.tank);
    // engine count: turbines (turboprop and jets) can be paired, 2 or 4 on the wings; pistons stay single
    const n = engCount(build), E = n === 1 ? E1 : Object.assign({}, E1, { n, name: n + '× ' + E1.name, P: E1.P && E1.P * n, T: E1.T && E1.T * n, mass: E1.mass * n, cost: E1.cost * n, one: E1 });
    const w = Object.assign({}, wingStats(build.span, build.chord));
    // Shape sliders. nose: 0 blunt … 1 long and pointed. tail: tailplane size × normal. sweep: wing sweep-back in degrees.
    const nose = build.nose === undefined ? 0.5 : +build.nose, tailK = build.tail === undefined ? 1 : +build.tail, sweep = build.sweep === undefined ? 0 : +build.sweep;
    const cs = Math.cos(sweep * Math.PI / 180);
    w.mass *= 1 + 0.6 * (1 / cs - 1); w.cost = Math.round(w.cost * (1 + 0.5 * (1 / cs - 1)) / 5) * 5; // swept spars are longer and stronger
    const St = 0.18 * w.S * tailK;                                    // tailplane area
    const tailMass = 6 * 0.18 * w.S * (tailK - 1), tailCost = Math.round(Math.max(-60, 12.5 * 0.18 * w.S * (tailK - 1)) / 5) * 5;
    const noseMass = F.mass * 0.06 * (nose - 0.5), noseCost = Math.round((30 + F.cost * 0.06) * (nose - 0.5) * 2 / 5) * 5; // the middle setting is the standard nose
    const fuelKg = T.L * FUEL_KG_PER_L;
    // An engine too big for the body can be bolted on, but it flies like it: a heavy mount, more drag, the balance point far
    // off (so the tail fights it all the time, the nose answers slowly and the wing makes less lift) and a strained body.
    const big = Math.max(0, E1.cls - F.cls);
    const mount = 0.2 * big * E.mass;
    const empty = F.mass + E.mass + mount + T.mass + w.mass + PILOT + (build.ap ? AUTOPILOT.mass : 0) + tailMass + noseMass;
    const cost = F.cost + E.cost + T.cost + w.cost + (build.ap ? AUTOPILOT.cost : 0) + tailCost + noseCost;
    const e = (0.85 - 0.0045 * Math.max(0, w.AR - 6)) * (0.6 + 0.4 * cs); // skinny or swept wings spread lift less evenly
    const clK = (0.45 + 0.55 * cs) * (1 - 0.06 * big);                                      // sweep: the wing "feels" less of the airflow, so less lift
    const f = F.f * (1.15 - 0.3 * nose) * (1 + 0.4 * big) + w.f + 0.012 * (St - 0.18 * w.S) + (E.kind === 'jet' ? 0.04 : 0.06) * n * (E1.cls >= 5 ? 4 : 1); // each pod adds drag (big fans more)
    const s = { F, E, T, w, S: w.S, AR: w.AR, e, empty, fuelKg, mtow: empty + fuelKg, cost, f, CLmax: 1.5 * clK, clK, nose, tailK, sweep, St, big };
    s.vMax = (F.vMax || 1e4) * (1 - 0.08 * big); // light bodies shake and drag badly past this speed (m/s)
    s.Mc = Math.min(0.95, (0.74 + 0.06 * nose) / Math.sqrt(cs));      // a pointed nose and swept wings delay shock waves
    s.CD0 = s.f / s.S;
    // Wing incidence: the angle the wing is bolted on relative to the fuselage (degrees). The fuselage flies at
    // (wing angle of attack − incidence); when that isn't zero it meets the air at an angle and adds cross-flow drag.
    s.inc = build.inc === undefined ? 2 : +build.inc;
    s.sideA = F.len * F.wid * 0.8;
    // Handling. Pitch: a long tail arm (fuselage) compared with the wing chord keeps the nose steady; a little extra
    // incidence (more angle between wing and tail) helps too. Roll: short wings roll fast and twitch in gusts.
    s.pitchStab = Math.max(0.25, Math.min(2.4, F.len / (3.6 * build.chord) * (1 + 0.05 * s.inc) * Math.pow(tailK, 0.9)));
    s.rollAg = Math.max(0.35, Math.min(1.8, 11 / build.span * (1 - 0.3 * Math.sin(sweep * Math.PI / 180)))); // sweep adds a self-levelling (dihedral) effect
    s.gearCD = [0, 0.02, 0.03, 0.045, 0.07, 0.9][F.cls] / s.S; // wheels hanging in the wind
    // Tail volume: tail area × tail arm ÷ (wing area × chord). Too small and the tail must push hard to balance the wing,
    // which costs trim drag (counted here as extra induced drag) and makes the nose twitchy.
    s.Vh = 0.081 * tailK * F.len / build.chord;
    // About 0.55 is enough; below that, trim drag climbs quickly. Above it, extra tail just adds drag and weight.
    s.trim = 1 + 1.6 * Math.max(0, 0.55 - s.Vh);
    s.trim *= 1 + 0.5 * big;
    s.k = s.trim / (Math.PI * s.e * s.AR);
    s.vStall = Math.sqrt(2 * s.mtow * g / (RHO0 * s.S * s.CLmax));
    s.LDmax = 0.5 / Math.sqrt(s.CD0 * s.k);
    s.roll = takeoffRoll(s);
    // Ride in gusts: extra g from a 1 m/s up-gust at 1.6 × stall speed = ρ·V·S·(lift slope) / (2·m·g)
    s.gustG = 0.5 * RHO0 * 1.6 * s.vStall * s.S * 4.77 * clK / (s.mtow * g);
    s.hd = handlingOf(s, build);
    // notes: it will fly, but badly. problems: it can't really take off or climb.
    s.notes = [];
    if (big) s.notes.push(E.name + (n > 1 ? ' are' : ' is') + ' too big for the ' + F.name + ' body: heavy to steer, draggy, and the body shakes above ' + Math.round(s.vMax * 3.6) + ' km/h.');
    s.problems = [];
    if (T.L > F.maxTank) s.problems.push('The ' + F.name + ' body holds at most ' + F.maxTank + ' L of fuel.');
    if (!(s.roll < RUNWAY)) s.problems.push('Too heavy or underpowered: it can\'t reach take-off speed on a ' + RUNWAY + ' m runway.');
    else if (!s.problems.length && climbRate(s, 300, s.mtow) < 1) s.problems.push('Too heavy or underpowered to climb: with full tanks it can lift off but can\'t climb safely over hills and trees. Lighten it or add power or wing.');
    return s;
  }

  // How the plane feels to fly, worked out from the design. Every flying style uses these numbers.
  //  gMax    how hard it can pull (g): the body's strength, less for long skinny wings (they bend) and for a big load of fuel
  //  rollT   seconds to build up a roll: long wings and heavy planes (engines out on the wings most of all) are slow to start and stop
  //  pitch   how fast the nose answers (rad/s of climb angle, and degrees a second of wing angle); tau = how long it takes to settle
  //  gamMax  the steepest climb the Simple style asks for: more thrust for the weight, steeper climb
  //  bankMax how far the Simple style banks
  //  turnK   arcade help in turns: strong, agile planes get more, and so do airliners, whose real turns take minutes
  //  spool   seconds for the engine to answer the throttle: pistons are instant, big fans take a while
  const SPOOL = { putt: 0.15, flat4: 0.25, turboprop: 0.8, fan: 1.3, turbojet: 1.0, bigfan: 2.6 };
  function handlingOf(s, build) {
    const cl = (v, a, b) => Math.max(a, Math.min(b, v)), n = s.E.n || 1;
    const gMax = s.F.gLim * Math.min(1, Math.sqrt(9 / s.AR)) / (1 + 0.25 * s.fuelKg / s.empty) / (1 + 0.3 * s.big), ag = gMax / 4.4; // ag: 1 = a normal trainer
    const TW = thrust(s, 1, s.vStall * 1.3, 0) / (s.mtow * g);
    // lf: wing area compared with a usual plane of this weight. More wing for the weight turns tighter. cf: the same idea for chord.
    const mk = s.mtow / 640, lf = cl(43 * Math.pow(mk, 0.45) / (s.mtow / s.S), 0.4, 2.5), cf = cl(build.chord / (1.5 * Math.pow(mk, 0.25)), 0.4, 2.5);
    const sw = Math.sin(s.sweep * Math.PI / 180);
    return {
      gMax, TW,
      rollK: 0.28 * Math.pow(s.mtow / 900, -0.1) * Math.pow(ag, 0.8) * Math.pow(cf, -0.35) * (1 - 0.35 * sw) / build.span,
      rollT: cl(0.2 * Math.pow(s.mtow / 900, 0.12) * Math.pow(build.span / 10, 1.1) * Math.pow(cf, 0.7) * (n === 4 ? 1.25 : n === 2 ? 1.1 : 1), 0.1, n === 4 ? 1.2 : 0.95),
      gamRate: cl(11 * Math.pow(ag, 1.35), 6.5, 26) * Math.PI / 180,
      gamMax: cl((12 + 45 * TW) * Math.min(1, Math.pow(ag, 1.1)), 12, 60) * Math.PI / 180,
      aoaRate: cl(12 / (1 + 0.35 * s.big) * Math.sqrt(s.pitchStab) * (1.12 - 0.24 * s.nose) * (1 - 0.25 * sw) * Math.pow(ag, 1.6), 4.5, 45),
      tau: cl(1.2 / s.pitchStab * Math.pow(ag, -1.6), 0.32, 2),
      bankMax: cl(Math.acos(1 / (1 + 0.11 * Math.pow(Math.max(0.5, gMax - 1), 1.4) * Math.pow(lf, lf < 1 ? 0.25 : 0.6))), 0.66, 1.22),
      turnK: cl(1.35 + 0.21 * Math.max(0, gMax - 4.4) + 0.7 * Math.max(0, 3.4 - gMax), 1.35, 2.1) * cl(Math.pow(lf, lf < 1 ? 0.1 : 0.35), 0.75, 1.3),
      level: 0.1 + 0.5 * sw, // swept wings roll themselves level again
      spool: SPOOL[s.E.one ? s.E.one.id : s.E.id] || 0.3,
    };
  }
  // Roll rate (rad/s) at speed v: ailerons bite harder the faster you fly, and long wings meet more air as they swing.
  // Seconds for a 90° turn in the Simple style, at 2.2 × stall speed: rolling in, then turning.
  function turnTime(s) { const h = s.hd, v = 2.2 * s.vStall; return h.bankMax / rollRate(s, v) * 0.6 + Math.PI / 2 * v / (g * Math.tan(h.bankMax) * h.turnK); }
  function rollRate(s, v) { return Math.max(0.45, 4.5 * Math.tanh(s.hd.rollK * v / 4.5)); }

  // Drag in steady flight at lift coefficient CL: profile + induced + wave + the fuselage meeting the air at an angle.
  function aoaFor(s, CL) { return (CL / (s.clK || 1) - 0.25) / 0.0833; }
  function bodyDrag(s, q, CL) { const ab = (aoaFor(s, CL) - s.inc) * Math.PI / 180; return q * s.sideA * Math.sin(ab) ** 2; }
  function levelDrag(s, r, v, h, CL) { const q = 0.5 * r * v * v; return q * s.S * (s.CD0 + s.k * CL * CL + cdWave(v, h, s.Mc)) + bodyDrag(s, q, CL) + shakeDrag(s, q, v); }
  // past its top safe speed a light body flexes and shakes, and drag shoots up
  function shakeDrag(s, q, v) { const x = v / s.vMax - 1; return x > 0 ? q * s.F.f * 200 * x * x : 0; }
  const RUNWAY = 2500;
  // Ground roll to 1.2 × stall speed at sea level, wings at a gentle 4° on the roll.
  function takeoffRoll(s) {
    // Roll with the nose wheel down (wing at its incidence), then at 80 % of lift-off speed rotate nose-up.
    // The tail would hit the runway past 12° of rotation, so a wing bolted on at a low angle can't reach as much
    // lift: it has to go faster before it leaves the ground. A steeper wing needs less rotation (capped below stall).
    const m = s.mtow, rot = Math.max(0, Math.min(12, A_STALL - 1.5 - s.inc));
    const CLr = s.clK * CLof(s.inc + rot), vlof = Math.max(1.15 * Math.sqrt(2 * m * g / (RHO0 * s.S * CLr)), 1.1 * s.vStall);
    const CL0 = s.clK * CLof(s.inc);
    let v = 0, x = 0, dt = 0.1;
    for (let t = 0; t < 300; t += dt) {
      const CL = v < 0.8 * vlof ? CL0 : CLr, CD = s.CD0 + s.k * CL * CL;
      const q = 0.5 * RHO0 * v * v, L = q * s.S * CL, D = q * s.S * CD;
      const a = (thrust(s, 1, v, 0) - D - 0.04 * Math.max(0, m * g - L)) / m;
      if (a <= 0.01 && v < vlof) return Infinity;
      v += a * dt; x += v * dt; if (v >= vlof) return x;
    }
    return Infinity;
  }
  // Thrust available (N) at throttle th, speed v, altitude h.
  function thrust(s, th, v, h) {
    const sig = rho(h) / RHO0, E = s.E;
    if (E.kind === 'prop') {
      const P = E.P * th * Math.pow(sig, E.lapse);
      const eta = 0.8;
      // standing still the propeller can only push as hard as momentum theory allows (bigger engines swing bigger props)
      const D = 1.6 * Math.pow(E.P / 45000, 0.2), A = Math.PI * D * D / 4;
      const T0 = 0.75 * Math.cbrt(P * P * 2 * RHO0 * sig * A);
      return Math.min(eta * P / Math.max(v, 1), T0);
    }
    return E.T * th * Math.pow(sig, E.lapse);
  }
  // Fuel flow kg/s
  function fuelFlow(s, th, v, h) {
    const sig = rho(h) / RHO0, E = s.E;
    if (E.kind === 'prop') return E.sfc * (E.P * th * Math.pow(sig, E.lapse)) / 1000 / 3600;
    const T = thrust(s, th, v, h);
    return E.sfc * (1 - 0.12 * (1 - sig)) * T / 3600;
  }

  // Speed of sound and wave drag: drag climbs steeply as you approach Mach 1.
  function sound(h) { return 20.05 * Math.sqrt(h < 11000 ? 288.15 - 0.0065 * h : 216.65); }
  function cdWave(v, h, Mc) { const M = v / sound(h); Mc = Mc || 0.78; return M > Mc ? 20 * Math.pow(M - Mc, 4) + (M > 1 ? 0.03 : 0) : 0; }

  // Lift coefficient from angle of attack (deg). Past the stall, lift collapses.
  const A_STALL = 15;
  function CLof(a) {
    if (a <= A_STALL) return Math.max(-0.9, 0.25 + 0.0833 * a);
    return Math.max(0.55, 1.5 - 0.09 * (a - A_STALL));
  }

  // State: {x,y (m, local east/north), h, v, gam (rad), psi (rad, 0 = north, clockwise), fuel (kg), onGround}
  // Controls: {th 0..1, aoa deg, bank rad}
  function step(s, st, c, dt) {
    const m = s.empty + st.fuel;
    const r = rho(st.h);
    const q = 0.5 * r * st.v * st.v;
    const aw = c.aoa + (st.gustA || 0); // an up-gust tilts the airflow, so the wing meets it at a bigger angle
    const stalled = aw > A_STALL;
    const CL = s.clK * CLof(aw);
    const CD = s.CD0 + (c.gear === false ? 0 : s.gearCD) + s.k * CL * CL + cdWave(st.v, st.h, s.Mc) + (stalled ? 0.25 : 0);
    const ab = (c.aoa - s.inc) * Math.PI / 180;
    let L = q * s.S * CL, D = q * s.S * CD + q * s.sideA * Math.sin(ab) ** 2 + shakeDrag(s, q, st.v);
    // the engine takes a moment to follow the throttle (st.rpm is where it really is, 0..1)
    if (st.rpm === undefined) st.rpm = c.th;
    st.rpm += (c.th - st.rpm) * (1 - Math.exp(-dt / s.hd.spool));
    const th = st.fuel > 0 ? st.rpm : 0;
    const T = thrust(s, th, st.v, st.h);
    const ff = fuelFlow(s, th, st.v, st.h);
    st.fuel = Math.max(0, st.fuel - ff * dt);
    const W = m * g;
    if (st.onGround) {
      const N = Math.max(0, W - L);
      const fr = 0.04 * N + (c.brake ? 0.4 * N : 0);
      st.v = Math.max(0, st.v + (T - D - fr) / m * dt);
      const g0 = st.gnd || 0; // runway height (0 on the flat chart map)
      st.gam = 0; st.h = g0;
      if (L > W * 1.02 && st.v > 5) { st.onGround = false; st.gam = 0.02; st.h = g0 + 0.2; }
    } else {
      st.v = Math.max(1, st.v + ((T - D) / m - g * Math.sin(st.gam)) * dt);
      let dg = (L * Math.cos(c.bank) - W * Math.cos(st.gam)) / (m * st.v);
      const cg = Math.max(0.05, Math.cos(st.gam)); // turning: the horizontal part of the lift bends the heading
      if (c.free) { // pilot mode: no limits, so loops and rolls work. Going past straight up (or down) flips heading and bank.
        st.gam += dg * dt;
        if (st.gam > Math.PI / 2) { st.gam = Math.PI - st.gam; st.psi += Math.PI; c.bank = wrapPi(c.bank + Math.PI); }
        else if (st.gam < -Math.PI / 2) { st.gam = -Math.PI - st.gam; st.psi += Math.PI; c.bank = wrapPi(c.bank + Math.PI); }
        st.psi = wrapPi(st.psi);
        st.psi += s.hd.turnK * (L * Math.sin(c.bank)) / (m * st.v * cg) * dt;
      } else {
        st.gam = Math.max(-1.3, Math.min(1.3, st.gam + dg * dt));
        st.psi += s.hd.turnK * (L * Math.sin(c.bank)) / (m * st.v) * dt;
      }
      st.h += st.v * Math.sin(st.gam) * dt;
    }
    const gs = st.v * Math.cos(st.gam), wv = st.onGround ? { e: 0, n: 0 } : windVec(st.h), wx = wv.e;
    const dx = gs * Math.sin(st.psi) + wv.e, dy = gs * Math.cos(st.psi) + wv.n;
    st.x += dx * dt;
    st.y += dy * dt;
    st.gs = Math.hypot(dx, dy);
    st.dist = (st.dist || 0) + st.gs * dt;
    return { L, D, T, W, CL, stalled, ff, q, m, wx };
  }

  // Wind: gets stronger with height, like the real jet stream. 'from' is the compass direction it blows FROM
  // (270 = a westerly, which blows toward the east). turb scales the bumps. The day's weather sets these.
  const WIND = { on: true, base: 6, perKm: 1.8, max: 30, from: 270, turb: 1 };
  function wind(h) { return WIND.on ? Math.min(WIND.max, WIND.base + WIND.perKm * Math.max(0, h) / 1000) : 0; }
  // wind as east and north components (m/s), the way it pushes the plane over the ground
  function windVec(h) { const w = wind(h), to = (WIND.from + 180) * Math.PI / 180; return { e: w * Math.sin(to), n: w * Math.cos(to) }; }
  // along-track (+ tailwind) and cross-track (+ pushes right) parts of the wind for a track bearing brg (radians)
  function windOn(h, brg) { const v = windVec(h); return { along: v.e * Math.sin(brg) + v.n * Math.cos(brg), cross: v.e * Math.cos(brg) - v.n * Math.sin(brg) }; }

  // Steady cruise at altitude h and mass m: the airspeed that gives the most ground distance per kg of fuel.
  // wa = wind component along the track (+ tailwind, - headwind). Thrust and fuel flow are linear in throttle.
  function cruise(s, h, m, vmin, wa) {
    wa = wa || 0;
    const r = rho(h); let best = null;
    for (let v = Math.max(15, vmin || 0); v < 300; v += 2) {
      const CL = m * g / (0.5 * r * v * v * s.S);
      if (CL > s.CLmax * 0.85) continue;
      const D = levelDrag(s, r, v, h, CL);
      const Tmax = thrust(s, 1, v, h);
      if (Tmax < D) continue;
      const th = D / Tmax, ff = fuelFlow(s, th, v, h), gsp = v + wa;
      if (gsp < 5) continue;
      const kmPerKg = gsp / ff / 1000;
      if (!best || kmPerKg > best.kmPerKg) best = { v, th, ff, kmPerKg, CL, gs: gsp };
    }
    return best;
  }
  // Estimated still-air range (km) flying at the best altitude, keeping 7 % of the fuel for climb and reserve.
  function rangeEstimate(s, fuelKg, vmin) {
    if (fuelKg === undefined) fuelKg = s.fuelKg;
    let bestH = 0, bestR = 0;
    for (let h = 500; h <= s.F.ceil; h += 500) {
      let m = s.empty + fuelKg, R = 0, fuel = fuelKg * 0.93, ok = true;
      const n = 10, dm = fuel / n;
      for (let i = 0; i < n; i++) {
        const cr = cruise(s, h, m - dm / 2, vmin, 0);
        if (!cr) { ok = false; break; }
        R += cr.kmPerKg * dm; m -= dm;
      }
      if (ok && R > bestR) { bestR = R; bestH = h; }
    }
    return { km: bestR, h: bestH };
  }
  // Plan a mission with wind: legs = [{km, brg (rad)}]. Picks the best altitude for each leg.
  // Returns fuel needed (kg), hours, whether it fits in the tank (93 %) and in daylight (maxH hours).
  function planLegs(s, legs, vmin) {
    let m = s.empty + s.fuelKg, fuel = 0, hours = 0, hs = [];
    for (const L of legs) {
      let best = null;
      for (let h = 500; h <= s.F.ceil; h += 500) {
        const wa = windOn(h, L.brg).along;
        let mm = m, f = 0, t = 0, ok = true; const n = 8, seg = L.km / n;
        for (let i = 0; i < n; i++) {
          const cr = cruise(s, h, mm, vmin, wa);
          if (!cr) { ok = false; break; }
          const kg = seg / cr.kmPerKg; f += kg; mm -= kg; t += seg * 1000 / cr.gs / 3600;
        }
        if (ok && (!best || f < best.f)) best = { f, t, h };
      }
      if (!best) return null;
      fuel += best.f; hours += best.t; m -= best.f; hs.push(best.h);
    }
    return { fuel, hours, hs };
  }
  function missionPlan(s, legs, maxH) {
    let p = planLegs(s, legs, 0); if (!p) return null;
    let vmin = 0;
    while (p && p.hours > maxH && vmin < 290) { vmin += 6; p = planLegs(s, legs, vmin); }
    if (!p) return { fuel: Infinity, hours: Infinity, fits: false, slow: true };
    const avail = s.fuelKg * 0.93;
    return { fuel: p.fuel, hours: p.hours, hs: p.hs, fits: p.fuel <= avail, slow: p.hours > maxH, spareKg: avail - p.fuel };
  }

  // Autopilot: holds target altitude (stall-protected) and turns toward a bearing. Throttle stays with the pilot.
  // Mutates c.aoa and c.bank. Returns true if it is struggling (can't hold altitude without stalling).
  // Stabilized pitch ("fly-by-wire"): the pilot sets a target climb angle gamCmd (rad); this picks the angle of attack
  // that bends the flight path toward it, so the plane holds what you ask for instead of porpoising.
  // It does NOT protect against the stall: ask for too steep a climb at low speed and the wing will stall.
  const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
  // Pilot mode elevator, like a real spring-loaded yoke: elev -1 (pushed fully forward) .. 0 (let go) .. +1 (pulled fully back).
  // Let go and the wing goes back to its trim angle, so a level plane stays roughly level. Pull: more angle, more lift, the nose comes up (pull hard enough and it stalls).
  // Push: less angle, the nose drops. Upside down, the same lift points at the ground. A bigger tail answers more firmly.
  function elevator(s, st, c, elev, dt) {
    const m = s.empty + st.fuel, q = Math.max(0.5 * rho(st.h) * st.v * st.v, 1), W = m * g;
    // trim: the wing angle the plane settles at hands-off. It holds still for a few seconds (so a plane that slows down
    // lowers its nose, like a real one), then slowly re-trims for level flight at the new speed.
    const level = Math.max(-6, Math.min(A_STALL - 3, aoaFor(s, W / (q * s.S))));
    if (c.trim === undefined) c.trim = level;
    c.trim += (level - c.trim) * Math.min(1, dt / 8);
    const trim = c.trim;
    // Fighters and airliners have flight computers: with speed to spare they stop just short of the stall.
    // full back asks for the stall when slow; when fast, the plane's strength (g limit) is reached first
    const hi = Math.max(trim + 0.5, Math.min(A_STALL + 4, aoaFor(s, s.hd.gMax * W / (q * s.S)), s.F.cls >= 4 && q * s.S * s.CLmax > 1.7 * W ? A_STALL - 0.5 : 99)), lo = Math.min(trim - 0.5, Math.max(-8, aoaFor(s, -0.45 * s.hd.gMax * W / (q * s.S))));
    const cmd = elev >= 0 ? trim + elev * (hi - trim) : trim - elev * (lo - trim);
    const rate = s.hd.aoaRate * dt;
    c.aoa += Math.max(-rate, Math.min(rate, cmd - c.aoa));
  }
  function pitchHold(s, st, c, gamCmd, dt) {
    const m = s.empty + st.fuel, q = Math.max(0.5 * rho(st.h) * st.v * st.v, 1), W = m * g;
    const L0 = (m * st.v * (gamCmd - st.gam) / s.hd.tau + W * Math.cos(st.gam)) / Math.max(0.35, Math.cos(c.bank));
    // Changing direction never asks for more than 85 % of what the wing can give; only holding too steep a climb or bank while slow can stall it.
    const hold = W * Math.cos(st.gam) / Math.max(0.35, Math.cos(c.bank)), top = Math.max(hold, 0.85 * s.CLmax * q * s.S);
    const L = Math.max(-0.45 * s.hd.gMax * W, Math.min(s.hd.gMax * W, top, L0));
    const cmd = Math.max(-6, Math.min(A_STALL + 3, aoaFor(s, L / (q * s.S))));
    const rate = s.hd.aoaRate * dt;
    c.aoa += Math.max(-rate, Math.min(rate, cmd - c.aoa));
  }
  function autopilot(s, st, c, hT, brg, dt) {
    const m = s.empty + st.fuel, q = 0.5 * rho(st.h) * st.v * st.v;
    const cb = Math.cos(c.bank);
    const CLreq = m * g / (Math.max(q, 1) * s.S * cb);
    const trim = aoaFor(s, CLreq);
    const vs = st.v * Math.sin(st.gam);
    const vsT = Math.max(-10, Math.min(15, (hT - st.h) * 0.03));
    let cmd = trim + 0.6 * (vsT - vs);
    const lim = A_STALL - 2;
    const struggling = cmd > lim;
    cmd = Math.max(-4, Math.min(lim, cmd));
    const rate = 4 * dt;
    c.aoa += Math.max(-rate, Math.min(rate, cmd - c.aoa));
    if (brg !== null && brg !== undefined) {
      let e = brg - st.psi; e = Math.atan2(Math.sin(e), Math.cos(e));
      const bT = Math.max(-0.45, Math.min(0.45, e * 2));
      c.bank = wrapPi(c.bank); const br = Math.abs(c.bank) > 0.6 ? 1.2 : 0.3; // from a steep bank or upside down it rolls upright quickly
      c.bank += Math.max(-br * dt, Math.min(br * dt, bT - c.bank));
    }
    return struggling;
  }


  // Fastest level-flight speed at full throttle (fully fuelled), at the best altitude the cabin allows.
  function topSpeed(s) {
    const m = s.mtow; let best = { v: 0, h: 0 };
    for (let h = 0; h <= s.F.ceil; h += 250) {
      const r = rho(h);
      for (let v = Math.max(20, Math.floor(best.v)); v < 700; v += 1) {
        const CL = m * g / (0.5 * r * v * v * s.S); if (CL > s.CLmax) continue;
        const D = levelDrag(s, r, v, h, CL);
        if (thrust(s, 1, v, h) >= D) { if (v > best.v) best = { v, h }; } else if (v > best.v) break;
      }
    }
    return best;
  }
  // Best climb rate (m/s) at height h and mass m.
  function climbRate(s, h, m) {
    const r = rho(h); let best = -1;
    for (let v = 15; v < 700; v += 2) {
      const CL = m * g / (0.5 * r * v * v * s.S); if (CL > s.CLmax * 0.9) continue;
      const D = levelDrag(s, r, v, h, CL);
      best = Math.max(best, (thrust(s, 1, v, h) - D) * v / (m * g));
    }
    return best;
  }
  // Service ceiling: highest altitude where it can still climb at 0.5 m/s, fully fuelled.
  function serviceCeiling(s) {
    let lo = 0, hi = 20000;
    if (climbRate(s, 0, s.mtow) < 0.5) return 0;
    while (hi - lo > 50) { const mid = (lo + hi) / 2; if (climbRate(s, mid, s.mtow) >= 0.5) lo = mid; else hi = mid; }
    return Math.round(lo / 50) * 50;
  }
  // Everything the class records board ranks. Numbers come from the build itself, so nobody can fake them.
  function records(s) {
    if (s.problems.length) return null;
    const top = topSpeed(s), ceil = serviceCeiling(s), r = rangeEstimate(s);
    let kmPerKg = 0; for (let h = 500; h <= s.F.ceil; h += 500) { const c = cruise(s, h, s.mtow, 0, 0); if (c) kmPerKg = Math.max(kmPerKg, c.kmPerKg); }
    return {
      speed: Math.round(top.v * 3.6), speedH: top.h,
      range: Math.round(r.km),
      alt: Math.min(ceil, s.F.ceil), altAero: ceil,
      value: +(r.km / Math.max(1, s.cost) * 100).toFixed(1),
      econ: +(kmPerKg * FUEL_KG_PER_L).toFixed(1),
      roll: Math.round(s.roll), cost: s.cost,
    };
  }
  globalThis.Phys = { turnTime, rollRate, engCount, TURBINE, aoaFor, cdWave, pitchHold, elevator, topSpeed, climbRate, serviceCeiling, records, WIND, wind, windVec, windOn, planLegs, missionPlan, sound, autopilot, RUNWAY, takeoffRoll, g, rho, FUSELAGES, ENGINES, TANKS, AUTOPILOT, WING, wingStats, stats, thrust, fuelFlow, CLof, A_STALL, step, cruise, rangeEstimate, FUEL_KG_PER_L };
})();
