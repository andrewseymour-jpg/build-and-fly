// Low-poly, flat-shaded models built from a plane's parts. Plain script: attaches globalThis.Models.
// Axes: nose points to -Z, up is +Y, right wing is +X. Units are metres.
(function () {
  const T = THREE;
  const mats = {};
  function mat(color, opts) {
    const key = color + JSON.stringify(opts || {});
    if (!mats[key]) mats[key] = new T.MeshPhongMaterial(Object.assign({ color, flatShading: true, shininess: 18 }, opts || {}));
    return mats[key];
  }
  const PAINTS = [
    { id: 'white', name: 'Snow', main: 0xeef1f4, accent: 0x2a6fdb },
    { id: 'red', name: 'Fire', main: 0xe23b2e, accent: 0xf6f1e7 },
    { id: 'blue', name: 'Sky', main: 0x2a6fdb, accent: 0xf2c230 },
    { id: 'yellow', name: 'Bee', main: 0xf2c230, accent: 0x1d2226 },
    { id: 'green', name: 'Lime', main: 0x58c24a, accent: 0xf6f1e7 },
    { id: 'purple', name: 'Grape', main: 0x7b4fd6, accent: 0xff8a1f },
    { id: 'black', name: 'Night', main: 0x2b2f36, accent: 0xff4f6d },
  ];

  // Wing or tailplane panel: a low-poly airfoil (rounded "teardrop" leading edge, thickest about a third of the way back,
  // thin trailing edge) lofted from root to tip. In the XZ plane, thickness t, swept back by `sweep` metres at the tip.
  // The airfoil as [fraction of chord from the leading edge, height as a fraction of t]: top surface, then bottom.
  const AF_U = [[1, 0.04], [0.75, 0.3], [0.5, 0.5], [0.3, 0.57], [0.16, 0.54], [0.07, 0.43], [0.02, 0.27], [0, 0.04]];
  const AF_L = [[0.02, -0.17], [0.07, -0.26], [0.16, -0.31], [0.3, -0.31], [0.5, -0.25], [0.75, -0.14], [1, -0.02]];
  const AF = AF_U.concat(AF_L);
  function airfoilLoft(span, rootC, tipC, sweep, t, side, f0, f1, grow) {
    const sec = f => {
      const c = rootC + (tipC - rootC) * f, le = -rootC / 2 + (-tipC / 2 + sweep + rootC / 2) * f;
      const T = t * 1.3 * (0.6 + 0.4 * c / rootC) * grow, x = side * f * span / 2;
      return { x, pts: AF.map(([u, v]) => [x, v * T, le + u * c * grow - (grow - 1) * c / 2]), mid: [x, 0.1 * T, le + 0.35 * c] };
    };
    const a = sec(f0), b = sec(f1), pos = [];
    const tri = (p, q, r, out) => { // keep every face pointing outwards
      const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * out[0] + ny * out[1] + nz * out[2] < 0) [q, r] = [r, q];
      pos.push(...p, ...q, ...r);
    };
    const n = AF.length;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n, p0 = a.pts[k], p1 = a.pts[k2], q0 = b.pts[k], q1 = b.pts[k2];
      const cx = (p0[0] + p1[0] + q0[0] + q1[0]) / 4, cy = (p0[1] + p1[1] + q0[1] + q1[1]) / 4, cz = (p0[2] + p1[2] + q0[2] + q1[2]) / 4;
      const m = [(a.mid[0] + b.mid[0]) / 2, (a.mid[1] + b.mid[1]) / 2, (a.mid[2] + b.mid[2]) / 2], out = [0, cy - m[1], cz - m[2]];
      tri(p0, p1, q1, out); tri(p0, q1, q0, out);
    }
    for (const [s0, dir] of [[a, -side], [b, side]]) for (let k = 1; k < n - 1; k++) tri(s0.pts[0], s0.pts[k], s0.pts[k + 1], [dir, 0, 0]); // end caps
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    return geo;
  }
  function panel(span, rootC, tipC, sweep, t, m1, m2) {
    const g = new T.Group();
    for (const side of [1, -1]) {
      g.add(new T.Mesh(airfoilLoft(span, rootC, tipC, sweep, t, side, 0, 1, 1), m1));
      if (m2) g.add(new T.Mesh(airfoilLoft(span, rootC, tipC, sweep, t, side, 0.36, 0.44, 1.04), m2)); // accent stripe near the tip
    }
    return g;
  }
  function fin(h, rootC, tipC, sweep, t, m) {
    const sh = new T.Shape();
    sh.moveTo(-rootC / 2, 0); sh.lineTo(-tipC / 2 + sweep, h); sh.lineTo(tipC / 2 + sweep, h); sh.lineTo(rootC / 2, 0); sh.lineTo(-rootC / 2, 0);
    const geo = new T.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false });
    geo.translate(0, 0, -t / 2); geo.rotateY(-Math.PI / 2); // chord runs nose-to-tail, tip swept back
    return new T.Mesh(geo, m);
  }
  // A moving control surface (aileron, elevator half) hinged on the trailing edge of a panel made by panel().
  // from/to: fraction of the half-span it covers; frac: fraction of the local chord.
  function surface(span, rootC, tipC, sweep, t, side, from, to, frac, m) {
    const te = f => ({ x: side * f * span / 2, z: rootC / 2 + (tipC / 2 + sweep - rootC / 2) * f, c: rootC + (tipC - rootC) * f });
    const a = te(from), b = te(to), mid = te((from + to) / 2), w = Math.hypot(b.x - a.x, b.z - a.z), cs = mid.c * frac;
    const outer = new T.Group(); outer.position.set(mid.x, 0, mid.z - cs); outer.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    const hinge = new T.Group(); outer.add(hinge);
    const geo = new T.BoxGeometry(w, t * 0.8, cs); geo.translate(0, 0, cs / 2); // leading edge on the hinge line
    { const pa = geo.attributes.position; for (let i = 0; i < pa.count; i++) if (pa.getZ(i) > cs * 0.5) pa.setY(i, pa.getY(i) * 0.15 + t * 0.01); geo.computeVertexNormals(); } // taper to a thin trailing edge
    hinge.add(new T.Mesh(geo, m));
    outer.userData.hinge = hinge; return outer;
  }
  // Faceted body of revolution along Z from a profile [[r, z], ...] (z forward = negative).
  // Open ends are closed with flat caps (front cap / back cap materials, default the body's), so you can never
  // look into a tube and see straight through it. Returns the body mesh; caps are its children.
  function lathe(profile, segs, m, capF, capB) {
    const pts = profile.map(([r, z]) => new T.Vector2(Math.max(0.001, r), z));
    const geo = new T.LatheGeometry(pts, segs);
    geo.rotateX(Math.PI / 2);
    const mesh = new T.Mesh(geo, m);
    const cap = (r, z, back, cm) => {
      if (r < 0.03) return;
      const cg = new T.CircleGeometry(r, segs); cg.rotateZ(-Math.PI / 2); if (!back) cg.rotateY(Math.PI);
      const c = new T.Mesh(cg, cm || m); c.position.z = z + (back ? -0.002 : 0.002); mesh.add(c); (mesh.userData.caps = mesh.userData.caps || []).push(c);
    };
    const [r0, z0] = profile[0], [r1, z1] = profile[profile.length - 1];
    cap(r0, z0, false, capF); cap(r1, z1, true, capB);
    return mesh;
  }
  // A jet's exhaust: a soft orange outer flame, a bright core and, near full power, shock diamonds and a hot nozzle.
  // Flame cones are built with their base at z = 0 (the nozzle), pointing back (+z), so scaling z stretches them.
  function exhaust(r) {
    const add = { transparent: true, blending: T.AdditiveBlending, depthWrite: false };
    const cone = (rad, h, col, op) => { const geo = new T.ConeGeometry(rad, h, 8, 1, true); geo.translate(0, h / 2, 0); geo.rotateX(Math.PI / 2); return new T.Mesh(geo, new T.MeshBasicMaterial(Object.assign({ color: col, opacity: op, side: T.DoubleSide }, add))); };
    const grp = new T.Group(), outer = cone(r * 0.95, r * 7, 0xff7a1a, 0.75), core = cone(r * 0.55, r * 4, 0xfff0b0, 0.95), dia = [];
    grp.add(outer, core);
    for (let i = 0; i < 4; i++) { const d = new T.Mesh(new T.OctahedronGeometry(r * 0.42, 0), new T.MeshBasicMaterial(Object.assign({ color: 0xbfe3ff, opacity: 0.8 }, add))); d.scale.z = 1.6; d.position.z = r * (1.6 + i * 1.5); grp.add(d); dia.push(d); }
    grp.userData = { outer, core, dia, r };
    return grp;
  }

  function plane(build, opts) {
    opts = opts || {};
    const P = globalThis.Phys;
    const F = P.FUSELAGES.find(x => x.id === build.fus), E = P.ENGINES.find(x => x.id === build.eng), TK = P.TANKS.find(x => x.id === build.tank);
    const paint = PAINTS.find(p => p.id === build.paint) || PAINTS[0];
    const main = mat(paint.main), accent = mat(paint.accent), dark = mat(0x22262c), glass = mat(0x1e3a6e, { shininess: 90, specular: 0x88aaff });
    const metal = mat(0x9aa3ad), glow = new T.MeshBasicMaterial({ color: 0xffa040 });
    const g = new T.Group();
    const L = F.len, R = F.wid / 2, jet = E.kind === 'jet', liner = F.id === 'liner';
    const nEng = P.engCount ? P.engCount(build) : 1, onWings = nEng > 1; // 2 or 4 engines hang under the wings
    const segs = 6;

    // Fuselage: nose at z = -L/2, tail at +L/2
    const nose = build.nose === undefined ? 0.5 : +build.nose, tailK = +build.tail || 1, sweepDeg = +build.sweep || 0;
    const nz = -L / 2 - (jet ? L * 0.14 * (nose - 0.5) : 0); // jets: the cone itself gets longer or shorter
    const prof = liner // a long tube: rounded nose, straight cabin, tail cone sweeping up
      ? [[0.05 + R * 0.35 * (1 - nose), nz], [R * 0.7, -L * 0.46], [R * 0.95, -L * 0.4], [R, -L * 0.3], [R, L * 0.22], [R * 0.7, L * 0.38], [R * 0.25, L / 2]]
      : F.id === 'fighter'
      ? [[0.02 + R * 0.5 * (1 - nose) ** 2, nz], [R * 0.55, -L * 0.36], [R, -L * 0.12], [R, L * 0.25], [R * 0.85, L * 0.45], [R * 0.75, L / 2]]
      : [[jet ? 0.02 + R * 0.6 * (1 - nose) ** 2 : R * 0.55, nz], [R * 0.85, -L * 0.38], [R, -L * 0.2], [R * 0.9, L * 0.05], [R * 0.45, L * 0.38], [R * 0.2, L / 2]];
    g.add(lathe(prof, segs, main, main, dark));
    // Canopy
    if (liner) { // cockpit windows and a row of cabin windows down each side
      const ws = new T.Mesh(new T.BoxGeometry(R * 1.1, R * 0.22, R * 0.5), glass); ws.position.set(0, R * 0.45, -L * 0.42); ws.rotation.x = -0.5; g.add(ws);
      for (const sx of [-1, 1]) { const row = new T.Mesh(new T.BoxGeometry(0.06, R * 0.16, L * 0.62), glass); row.position.set(sx * R * 0.985, R * 0.28, -L * 0.04); g.add(row); }
      const stripe = new T.Mesh(new T.BoxGeometry(R * 2.02, R * 0.12, L * 0.68), accent); stripe.position.set(0, R * 0.02, -L * 0.04); g.add(stripe);
    }
    const can = new T.Mesh(new T.SphereGeometry(1, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), glass);
    can.visible = !liner;
    can.scale.set(R * 0.75, R * 0.8, L * (F.id === 'pod' ? 0.2 : 0.16));
    can.position.set(0, R * 0.55, -L * (F.id === 'fighter' ? 0.22 : 0.2));
    g.add(can);
    // a pilot in a helmet
    const pilot = new T.Mesh(new T.IcosahedronGeometry(Math.min(0.24, R * 0.4), 0), mat(0xf2f2f2)); pilot.position.set(0, R * 0.62, -L * (F.id === 'fighter' ? 0.2 : 0.19)); if (!liner) g.add(pilot);

    // Wings
    const b = build.span, c = build.chord;
    const sweep = Math.tan(sweepDeg * Math.PI / 180) * b / 2; // tip moves back by this many metres
    const wingZ = liner ? -L * 0.02 : jet ? L * 0.05 : -L * 0.12;
    const wingY = F.id === 'pod' || F.id === 'ranger' ? R * 0.55 : -R * 0.35; // high wing vs low wing
    const wing = panel(b, c * 1.2, c * 0.75, sweep, Math.max(0.12, c * 0.12), main, accent);
    wing.position.set(0, wingY, wingZ);
    wing.rotation.x = (build.inc === undefined ? 2 : +build.inc) * Math.PI / 180; // incidence: leading edge up
    g.add(wing);
    // ailerons: tilt opposite ways to roll the plane
    const shade = mat(new T.Color(paint.main).multiplyScalar(0.82).getHex()), ctl = { ail: [], elev: [], rud: null };
    for (const side of [-1, 1]) { const a = surface(b, c * 1.2, c * 0.75, sweep, Math.max(0.12, c * 0.12), side, 0.55, 0.9, 0.26, shade); wing.add(a); ctl.ail.push({ h: a.userData.hinge, side }); }
    // navigation lights: red on the left wingtip, green on the right, and a blinking strobe on the tail
    const lamp = (col, x, y, z, blink) => { const l = new T.Mesh(new T.OctahedronGeometry(0.13, 0), new T.MeshBasicMaterial({ color: col })); l.position.set(x, y, z); g.add(l); if (blink) (g.userData.strobes = g.userData.strobes || []).push(l); return l; };
    lamp(0xff3030, -b / 2 - 0.05, wingY, wingZ + sweep); lamp(0x30ff60, b / 2 + 0.05, wingY, wingZ + sweep);

    // Tail
    const tspan = Math.max(2.2, Math.min(liner ? 14 : 6, b * 0.32)) * Math.sqrt(tailK), tc = Math.max(0.6, c * 0.7) * Math.sqrt(tailK);
    const tail = panel(tspan, tc, tc * 0.6, jet ? tc * 0.5 : 0.1, 0.1, main, null);
    tail.position.set(0, R * 0.15, L * 0.43);
    g.add(tail);
    const tsw = jet ? tc * 0.5 : 0.1;
    for (const side of [-1, 1]) { const e = surface(tspan, tc, tc * 0.6, tsw, 0.1, side, 0.1, 1, 0.38, shade); tail.add(e); ctl.elev.push(e.userData.hinge); }
    const fh = Math.max(1.1, R * 2.1), frc = tc * 1.3, ftc = tc * 0.6, fsw = jet ? tc * 0.7 : 0.25;
    const vf = fin(fh, frc, ftc, fsw, 0.12, accent);
    vf.position.set(0, R * 0.3, L * 0.43);
    g.add(vf);
    // rudder: the back of the fin swings left and right
    { const z0 = frc / 2, z1 = ftc / 2 + fsw, rc = (frc + ftc) / 2 * 0.34, rh = fh * 0.78;
      const outer = new T.Group(); outer.position.set(0, R * 0.3 + fh * 0.5, L * 0.43 + (z0 + z1) / 2 - rc); outer.rotation.x = Math.atan2(z1 - z0, fh);
      const hinge = new T.Group(); outer.add(hinge); const geo = new T.BoxGeometry(0.135, rh, rc); geo.translate(0, 0, rc / 2); hinge.add(new T.Mesh(geo, mat(new T.Color(paint.accent).multiplyScalar(0.85).getHex()))); g.add(outer); ctl.rud = hinge; }
    lamp(0xffffff, 0, R * 0.3 + fh + 0.1, L * 0.43 + fsw, true);
    lamp(0xff2020, 0, -R - 0.05, 0, true).userData.beacon = true;
    g.userData.ctl = ctl; g.userData.ctlS = { r: 0, p: 0, y: 0 };

    // Engines
    g.userData.spinners = []; g.userData.flames = []; g.userData.jets = [];
    const propOf = (big, d) => { // propeller blades and a faint disc so the prop reads when spinning fast
      const prop = new T.Group(), nb = big ? 4 : E.id === 'flat4' ? 3 : 2;
      for (let i = 0; i < nb; i++) { const bl = new T.Mesh(new T.BoxGeometry(0.16 * d / 3 + 0.06, d / 2, 0.05), dark); bl.position.y = d / 4; const arm = new T.Group(); arm.add(bl); arm.rotation.z = i * Math.PI * 2 / nb; prop.add(arm); }
      prop.add(new T.Mesh(new T.CircleGeometry(d / 2, 10), new T.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, side: T.DoubleSide })));
      return prop;
    };
    if (onWings) {
      // 2 or 4 pods under the wings: inboard at 32 % of the half-span, outboard at 62 %
      const big = E.id === 'bigfan', tj = E.id === 'turbojet', tp = E.id === 'turboprop';
      const pr = big ? 1.15 : tj ? 0.5 : tp ? 0.42 : 0.42, pl = big ? 4.6 : tj ? 3.4 : tp ? 2.4 : 2.2;
      const spots = nEng === 2 ? [0.32] : [0.3, 0.62];
      const rootC = c * 1.2, tipC = c * 0.75;
      for (const fr of spots) for (const sx of [-1, 1]) {
        const x = sx * fr * b / 2, cAt = rootC + (tipC - rootC) * fr, zLE = wingZ + sweep * fr - cAt / 2;
        const ny = tp ? wingY + pr * 0.2 : wingY - Math.max(0.12, c * 0.06) - pr * 1.05, nzc = zLE + pl * 0.15; // props ride in line with the wing, fans hang below
        const hot = new T.MeshBasicMaterial({ color: 0x2a1a12 });
        const nac = lathe([[pr * 0.84, -pl / 2], [pr, -pl * 0.36], [pr * 0.96, pl * 0.27], [pr * 0.64, pl / 2]], 10, tp ? main : metal, dark, hot);
        nac.position.set(x, ny, nzc); g.add(nac);
        if (!tp) { const py = new T.Mesh(new T.BoxGeometry(Math.max(0.12, pr * 0.25), pr * 0.9, pl * 0.55), main); py.position.set(x, ny + pr * 0.9, nzc + pl * 0.05); g.add(py); }
        if (tp) { const sp = new T.Mesh(new T.ConeGeometry(pr * 0.5, pr * 1.1, 6), metal); sp.rotation.x = -Math.PI / 2; sp.position.set(x, ny, nzc - pl / 2 - pr * 0.5); g.add(sp);
          // the propeller fits the space: clear of the body and of the next engine out
          const room = Math.min(fr * b / 2 - R - 0.15, nEng === 4 ? (0.32 * b / 2) * 0.95 : 9), d = Math.max(1.1, Math.min(3.2, room * 2));
          const prop = propOf(true, d); prop.position.set(x, ny, nzc - pl / 2 - 0.25); g.add(prop); g.userData.spinners.push(prop); }
        else { const hub = new T.Mesh(new T.ConeGeometry(pr * 0.35, pr * 0.7, 6), metal); hub.rotation.x = -Math.PI / 2; hub.position.set(x, ny, nzc - pl / 2 - 0.02); g.add(hub);
          const ex = exhaust(pr * 0.62); ex.position.set(x, ny, nzc + pl / 2); g.add(ex); g.userData.jets.push({ ex, hot }); }
      }
      if (!jet || liner) { // the nose gets a plain cap when the props are on the wings
        const cap = new T.Mesh(new T.SphereGeometry(R * 0.55, 8, 6), main); cap.scale.z = 0.6; cap.position.z = nz; if (!liner) g.add(cap);
      }
    } else if (!jet) {
      const big = E.id === 'turboprop';
      const sl = 0.2 + 0.8 * nose; // propeller planes: the spinner goes from a flat cap to a long pointed cone
      const spin = lathe([[0.02 + 0.25 * (1 - nose), -sl], [R * 0.4, -sl * 0.2], [R * 0.5, 0]], 6, big ? metal : accent);
      spin.position.z = -L / 2 + 0.05; g.add(spin);
      const prop = new T.Group();
      const n = big ? 4 : E.id === 'flat4' ? 3 : 2, d = big ? 3.0 : E.id === 'flat4' ? 2.0 : 1.6;
      for (let i = 0; i < n; i++) {
        const bl = new T.Mesh(new T.BoxGeometry(0.16, d / 2, 0.05), dark);
        bl.position.y = d / 4; const arm = new T.Group(); arm.add(bl); arm.rotation.z = i * Math.PI * 2 / n; prop.add(arm);
      }
      // a faint disc so the prop reads when spinning fast
      const disc = new T.Mesh(new T.CircleGeometry(d / 2, 10), new T.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, side: T.DoubleSide }));
      prop.add(disc);
      prop.position.z = -L / 2 - 0.1; g.add(prop); g.userData.spinners.push(prop);
      if (big) { // exhaust stubs
        for (const sx of [-1, 1]) { const ex = new T.Mesh(new T.CylinderGeometry(0.12, 0.15, 0.5, 5), metal); ex.rotation.z = Math.PI / 2; ex.position.set(sx * R * 0.95, 0, -L * 0.3); g.add(ex); }
      }
    } else if (E.id === 'fan' || E.id === 'bigfan') {
      const k = E.id === 'bigfan' ? Math.max(1, R * 1.1) : 1;
      for (const sx of [-1, 1]) {
        // a closed pod: dark fan face in front, a nozzle that glows at the back, and a pylon into the body
        const hot = new T.MeshBasicMaterial({ color: 0x2a1a12 });
        const nac = lathe([[0.42 * k, -1.1 * k], [0.5 * k, -0.8 * k], [0.48 * k, 0.6 * k], [0.32 * k, 1.1 * k]], 8, metal, dark, hot);
        const nx = sx * (R + 0.55 * k), ny = R * 0.35, nzc = L * 0.22;
        nac.position.set(nx, ny, nzc); g.add(nac);
        const hub = new T.Mesh(new T.ConeGeometry(0.16 * k, 0.3 * k, 6), metal); hub.rotation.x = -Math.PI / 2; hub.position.set(nx, ny, nzc - 1.12 * k); g.add(hub);
        const ex = exhaust(0.3 * k); ex.position.set(nx, ny, nzc + 1.1 * k); g.add(ex); g.userData.jets.push({ ex, hot });
        const py = new T.Mesh(new T.BoxGeometry(0.62 * k, 0.15 * k, 0.9 * k), main); py.position.set(sx * (R + 0.2 * k), ny, nzc); g.add(py);
      }
    } else {
      const hot = new T.MeshBasicMaterial({ color: 0x2a1a12 });
      const noz = lathe([[R * 0.75, -0.2], [R * 0.7, 0.6], [R * 0.55, 1.0]], 8, metal, null, hot); noz.position.z = L / 2; g.add(noz);
      const ex = exhaust(R * 0.5); ex.position.z = L / 2 + 1.0; g.add(ex); g.userData.jets.push({ ex, hot });
      for (const sx of [-1, 1]) { const ik = new T.Mesh(new T.BoxGeometry(0.45, 0.7, 2.2), dark); ik.position.set(sx * R * 1.05, 0, -L * 0.12); g.add(ik); }
    }

    // Fuel tanks you can see: wingtip tanks from 400 L, a belly tank from 2000 L
    if (TK.L >= 400 && !liner) { // (the airliner keeps its fuel in the wings)
      const tr = Math.min(0.55, 0.2 + TK.L / 6000), tl = Math.min(4.5, 1.4 + TK.L / 1200);
      for (const sx of [-1, 1]) {
        const tk = lathe([[0.02, -tl / 2], [tr, -tl * 0.25], [tr, tl * 0.25], [0.04, tl / 2]], 6, accent);
        tk.position.set(sx * b / 2, wingY, wingZ + sweep); g.add(tk);
      }
    }
    if (TK.L >= 2000 && !liner) {
      const bt = lathe([[0.02, -2], [0.55, -1], [0.55, 1], [0.05, 2]], 6, metal);
      bt.position.set(0, -R - 0.55, 0); g.add(bt);
    }
    // Autopilot: a little antenna on the spine
    if (build.ap) { const an = new T.Mesh(new T.ConeGeometry(0.08, 0.8, 4), dark); an.position.set(0, R + 0.35, L * 0.05); g.add(an); }

    // Landing gear: each leg hangs from a hinge on the body or under the wing, so it can fold up (nose leg forward,
    // main legs inward). The strut runs from that hinge straight to the wheel's axle, so nothing floats.
    const gear = new T.Group(), tire = mat(0x1d2226), strut = metal, legs = [];
    const gl = liner ? 1.7 : F.id === 'fighter' ? 0.9 : 0.55, wr = liner ? 0.75 : F.id === 'fighter' ? 0.4 : 0.3;
    const hubY = -R - gl - wr * 0.4; // the same wheel height as before, so planes still sit on the ground the same way
    const rAt = z => { for (let i = 1; i < prof.length; i++) { const [ra, za] = prof[i - 1], [rb, zb] = prof[i]; if (z <= zb) return ra + (rb - ra) * Math.max(0, (z - za) / Math.max(1e-6, zb - za)); } return prof[prof.length - 1][0]; };
    const wheel = (top, hub, r, fold) => {
      const leg = new T.Group(); leg.position.set(top[0], top[1], top[2]); leg.userData.fold = fold; gear.add(leg); legs.push(leg);
      const dx = hub[0] - top[0], dy = hub[1] - top[1], len = Math.hypot(dx, dy);
      const s = new T.Mesh(new T.BoxGeometry(0.13, len, 0.13), strut); s.position.set(dx / 2, dy / 2, 0); s.rotation.z = Math.atan2(dx, -dy); leg.add(s);
      const ax = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, r * 0.9, 5), strut); ax.rotation.z = Math.PI / 2; ax.position.set(dx, dy, 0); leg.add(ax);
      const w = new T.Mesh(new T.CylinderGeometry(r, r, r * 0.7, 8), tire); w.rotation.z = Math.PI / 2; w.position.set(dx, dy, 0); leg.add(w);
      const hubcap = new T.Mesh(new T.CylinderGeometry(r * 0.45, r * 0.45, r * 0.72, 6), strut); hubcap.rotation.z = Math.PI / 2; hubcap.position.set(dx, dy, 0); leg.add(hubcap);
    };
    const zn = -L * 0.33; wheel([0, -rAt(zn) * 0.6, zn], [0, hubY, zn], wr * 0.85, 'nose');
    const lowWing = wingY < 0, wx = Math.min(Math.max(R * 1.3, 1.1), b / 2 * 0.6);
    const zm = lowWing ? wingZ + c * 0.15 : L * 0.05;
    for (const sx of [-1, 1]) {
      // low wing: the leg comes straight out of the wing; high wing: it angles out from the bottom of the body
      const top = lowWing ? [sx * wx, wingY, zm] : [sx * rAt(zm) * 0.5, -rAt(zm) * 0.75, zm];
      wheel(top, [sx * wx, hubY, zm], wr, sx);
    }
    g.add(gear); g.userData.gear = gear; g.userData.legs = legs; g.userData.retracts = jet || E.id === 'turboprop' || liner;
    g.traverse(o => { if (o.isMesh) { o.castShadow = !!opts.shadows; } });
    // how far the lowest wheel sits below the model's origin, so callers can put it on the ground
    g.updateMatrixWorld(true);
    g.userData.lift = -new T.Box3().setFromObject(gear).min.y;
    return g;
  }
  // Gear position: 0 = down and locked, 1 = folded away. The legs swing on their hinges.
  function setGear(g, k) {
    const legs = g.userData.legs || [], a = Math.min(1, Math.max(0, k)) * Math.PI / 2 * 0.97;
    for (const leg of legs) { if (leg.userData.fold === 'nose') leg.rotation.x = a; else leg.rotation.z = -leg.userData.fold * a; }
    if (g.userData.gear) g.userData.gear.visible = k < 0.99;
  }
  // in: roll, pitch, yaw stick positions from -1 to 1 (optional). Surfaces ease toward them.
  function animate(g, t, th, inp) {
    const c = g.userData.ctl, sm = g.userData.ctlS;
    if (c) {
      inp = inp || {}; const k = 0.18;
      sm.r += ((inp.roll || 0) - sm.r) * k; sm.p += ((inp.pitch || 0) - sm.p) * k; sm.y += ((inp.yaw || 0) - sm.y) * k;
      for (const a of c.ail) a.h.rotation.x = -a.side * sm.r * 0.35;   // right stick: right aileron up, left aileron down
      for (const e of c.elev) e.rotation.x = -sm.p * 0.35;              // stick back (climb): elevator up
      if (c.rud) c.rud.rotation.y = sm.y * 0.35;
    }
    for (const s of g.userData.strobes || []) s.visible = s.userData.beacon ? (t % 1.2) < 0.5 : (t % 1.6) < 0.08 || ((t % 1.6) > 0.2 && (t % 1.6) < 0.26);
    for (const p of g.userData.spinners || []) p.rotation.z = t * (8 + 50 * th);
    for (const f of g.userData.flames || []) { const s = 0.15 + th * (0.9 + 0.15 * Math.sin(t * 40)); f.scale.set(1, s, 1); f.visible = th > 0.02; }
    // jets: the flame grows with throttle; above about 85 % it goes to full burn: a long white-hot core, a wider,
    // flickering outer flame, blue shock diamonds and a glowing nozzle
    jets(g, t, th);
  }
  function jets(g, t, th) {
    for (const j of g.userData.jets || []) {
      const u = j.ex.userData, burn = Math.max(0, (th - 0.85) / 0.15), fl = 1 + 0.08 * Math.sin(t * 47) + 0.05 * Math.sin(t * 83 + 1.3);
      j.ex.visible = th > 0.02;
      const len = (0.25 + 0.75 * th + 0.9 * burn) * fl, wid = 0.75 + 0.25 * th + 0.25 * burn;
      u.outer.scale.set(wid, wid, len); u.core.scale.set(wid * (0.9 + 0.2 * burn), wid * (0.9 + 0.2 * burn), len * (0.8 + 0.5 * burn));
      u.outer.material.opacity = 0.35 + 0.4 * th; u.core.material.color.setHSL(0.12 - 0.04 * burn, 1, 0.75 + 0.2 * burn);
      u.dia.forEach((d, i) => { d.visible = burn > 0.05; d.material.opacity = burn * (0.85 - i * 0.17) * fl; d.position.z = u.r * (1.6 + i * 1.5) * (0.8 + 0.4 * burn); });
      j.hot.color.setRGB(0.16 + 0.84 * th * (0.55 + 0.45 * burn), 0.1 + 0.4 * th * (0.3 + 0.7 * burn), 0.07 + 0.2 * burn);
    }
  }

  // ---- Scenery ----
  function hillGeo() { const g = new T.ConeGeometry(1, 1, 5, 1); g.translate(0, 0.5, 0); return g; }
  function cloudGeo() {
    const parts = [[0, 0, 0, 1], [1.1, -0.15, 0.2, 0.75], [-1.0, -0.2, -0.1, 0.7], [0.3, 0.45, -0.3, 0.65]];
    const geos = parts.map(([x, y, z, r]) => { const g = new T.IcosahedronGeometry(r, 0); g.translate(x, y, z); return g; });
    return mergeGeos(geos);
  }
  function mergeGeos(geos) {
    let n = 0; geos.forEach(g => { g = g.index ? g.toNonIndexed() : g; n += g.attributes.position.count; });
    const pos = new Float32Array(n * 3); let o = 0;
    geos.forEach(g => { g = g.index ? g.toNonIndexed() : g; pos.set(g.attributes.position.array, o); o += g.attributes.position.array.length; });
    const out = new T.BufferGeometry(); out.setAttribute('position', new T.BufferAttribute(pos, 3)); out.computeVertexNormals();
    return out;
  }
  function city(size) {
    const g = new T.Group(); const cols = [0xd9dde2, 0xb8c2cc, 0x8fa1b3, 0xe9e4da];
    let seed = size * 977; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 26 * size; i++) {
      const h = 40 + rnd() * 160 * size, w = 60 + rnd() * 90;
      const m = new T.Mesh(new T.BoxGeometry(w, h, w), mat(cols[i % 4]));
      const a = rnd() * 6.28, r = rnd() * 900 * size;
      m.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r); g.add(m);
    }
    return g;
  }
  // ---- Detail scenery: shared geometries for instanced meshes (one draw call per kind) ----
  const geoCache = {};
  function treeGeo() { return geoCache.tree || (geoCache.tree = (() => { const a = new T.ConeGeometry(0.42, 0.75, 5, 1); a.translate(0, 0.55, 0); const b = new T.ConeGeometry(0.3, 0.5, 5, 1); b.translate(0, 0.9, 0); const c = new T.CylinderGeometry(0.06, 0.08, 0.25, 4); c.translate(0, 0.12, 0); return mergeGeos([a, b, c]); })()); }
  function forestGeo() { return geoCache.forest || (geoCache.forest = (() => { const g = new T.IcosahedronGeometry(1, 0); g.translate(0, 0.35, 0); return g; })()); }
  function wallGeo() { return geoCache.wall || (geoCache.wall = (() => { const g = new T.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; })()); }
  function roofGeo() { return geoCache.roof || (geoCache.roof = (() => { const g = new T.CylinderGeometry(0.62, 0.62, 1.04, 3, 1); g.rotateZ(Math.PI / 2); g.rotateX(Math.PI / 6); g.scale(1, 0.75, 1); g.translate(0, 1.0, 0); return g; })()); }
  function boatGeo() { return geoCache.boat || (geoCache.boat = (() => { const h = new T.CylinderGeometry(0.5, 0.2, 3, 4, 1); h.rotateX(Math.PI / 2); h.rotateZ(Math.PI / 4); h.scale(1, 0.5, 1); h.translate(0, 0.25, 0); const c = new T.BoxGeometry(0.6, 0.5, 0.8); c.translate(0, 0.6, 0.4); const w = new T.PlaneGeometry(0.6, 6); w.rotateX(-Math.PI / 2); w.translate(0, 0.05, 4.4); return mergeGeos([h, c, w]); })()); }
  // Wind turbine: tower and nacelle; the rotor is a separate mesh so it can turn with the wind
  function turbineGeo() { return geoCache.turb || (geoCache.turb = (() => { const t = new T.CylinderGeometry(1.2, 2.2, 80, 6); t.translate(0, 40, 0); const n = new T.BoxGeometry(3, 3, 8); n.translate(0, 81, 1.5); return mergeGeos([t, n]); })()); }
  function rotorGeo() { return geoCache.rotor || (geoCache.rotor = (() => { const parts = [new T.OctahedronGeometry(1.6, 0)]; for (let i = 0; i < 3; i++) { const bl = new T.BoxGeometry(2.2, 42, 0.4); bl.translate(0, 21, 0); bl.rotateZ(i * Math.PI * 2 / 3); parts.push(bl); } return mergeGeos(parts); })()); }
  // Lighthouse: white tower with a red band and a light that glows at dusk
  function lighthouse() {
    const g = new T.Group();
    const tw = new T.Mesh(new T.CylinderGeometry(3, 4.5, 22, 8), mat(0xf4f4f0)); tw.position.y = 11; g.add(tw);
    const band = new T.Mesh(new T.CylinderGeometry(3.3, 3.6, 5, 8), mat(0xd8322a)); band.position.y = 15; g.add(band);
    const top = new T.Mesh(new T.CylinderGeometry(2.4, 2.4, 3, 8), new T.MeshBasicMaterial({ color: 0xfff3b0 })); top.position.y = 23.5; g.add(top);
    const cap = new T.Mesh(new T.ConeGeometry(3.2, 3, 8), mat(0xd8322a)); cap.position.y = 26.5; g.add(cap);
    const keeper = new T.Mesh(new T.BoxGeometry(8, 5, 6), mat(0xf4f4f0)); keeper.position.set(8, 2.5, 0); g.add(keeper);
    const kr = new T.Mesh(roofGeo(), mat(0xd8322a)); kr.scale.set(8, 4, 6); kr.position.set(8, 1, 0); g.add(kr);
    return g;
  }
  // Windsock on a pole: call g.userData.point(radians) with the direction the wind blows toward
  function windsock() {
    const g = new T.Group();
    const pole = new T.Mesh(new T.CylinderGeometry(0.25, 0.3, 12, 5), mat(0xdddddd)); pole.position.y = 6; g.add(pole);
    const sock = new T.Group(); sock.position.y = 11.5; g.add(sock);
    for (let i = 0; i < 4; i++) { const r0 = 1.4 - i * 0.25, seg = new T.Mesh(new T.CylinderGeometry(r0 - 0.25, r0, 2.2, 6, 1, true), mat(i % 2 ? 0xffffff : 0xff6a1a, { side: T.DoubleSide })); seg.rotation.x = Math.PI / 2; seg.position.z = 1.1 + i * 2.2; sock.add(seg); }
    g.userData.sock = sock; g.userData.point = (to, droop) => { sock.rotation.y = Math.PI - to; sock.rotation.x = droop || 0; };
    return g;
  }
  function airport(hdg) {
    const g = new T.Group();
    // apron, taxiway, terminal, hangars and runway lights
    const apron = new T.Mesh(new T.BoxGeometry(260, 1.6, 420), mat(0x5a6068)); apron.position.set(250, 0.8, -150); g.add(apron);
    const taxi = new T.Mesh(new T.BoxGeometry(150, 1.5, 24), mat(0x50555c)); taxi.position.set(105, 0.75, -150); g.add(taxi);
    const term = new T.Mesh(new T.BoxGeometry(70, 16, 220), mat(0xe9e4da)); term.position.set(420, 8, -150); g.add(term);
    const glassB = new T.Mesh(new T.BoxGeometry(71, 5, 200), mat(0x2f5f8f, { shininess: 80 })); glassB.position.set(420, 9, -150); g.add(glassB);
    for (const [z, col] of [[150, 0xb8c2cc], [280, 0x9fb0c0]]) {
      const hg = new T.Mesh(new T.CylinderGeometry(40, 40, 90, 8, 1, false, 0, Math.PI), mat(col)); hg.rotation.z = Math.PI / 2; hg.rotation.y = Math.PI / 2; hg.position.set(330, 0, z); g.add(hg);
    }
    // parked planes on the apron
    for (let i = 0; i < 3; i++) {
      const pc = [0xe23b2e, 0x2a6fdb, 0xf2c230][i], pz = -260 + i * 90;
      const body = new T.Mesh(new T.BoxGeometry(2.4, 2.4, 22), mat(0xeef1f4)); body.position.set(300, 3, pz); g.add(body);
      const wg = new T.Mesh(new T.BoxGeometry(24, 0.5, 4), mat(pc)); wg.position.set(300, 2.6, pz - 1); g.add(wg);
      const tl = new T.Mesh(new T.BoxGeometry(0.5, 5, 3), mat(pc)); tl.position.set(300, 5.5, pz + 9.5); g.add(tl);
    }
    const lights = new T.InstancedMesh(new T.BoxGeometry(2.2, 1.2, 2.2), new T.MeshBasicMaterial({ color: 0xfff6c8 }), 64), d = new T.Object3D(); let n = 0;
    for (let z = -1380; z <= 1380; z += 120) for (const x of [-34, 34]) { d.position.set(x, 1.2, z); d.updateMatrix(); lights.setMatrixAt(n++, d.matrix); }
    lights.count = n; g.add(lights);
    const strip = [lights]; // the parts shown over the satellite map: runway, markings and lights
    const thr = (z, col) => { for (let x = -26; x <= 26; x += 8.6) { const l = new T.Mesh(new T.BoxGeometry(3, 1.3, 3), new T.MeshBasicMaterial({ color: col })); l.position.set(x, 1.2, z); g.add(l); strip.push(l); } };
    thr(-1405, 0x40ff70); thr(1405, 0xff4040);
    const ws = windsock(); ws.position.set(-90, 0, -1150); g.add(ws); g.userData.windsock = ws; g.userData.hdg = hdg;
    const rw = new T.Mesh(new T.BoxGeometry(60, 2, 2800), mat(0x3a3f46)); rw.position.y = 1; g.add(rw); strip.push(rw);
    for (let i = -6; i <= 6; i++) { const s = new T.Mesh(new T.BoxGeometry(4, 2.4, 60), mat(0xffffff)); s.position.set(0, 1.1, i * 200); g.add(s); strip.push(s); }
    g.userData.strip = new Set(strip);
    const tw = new T.Mesh(new T.CylinderGeometry(8, 10, 45, 6), mat(0xe9e4da)); tw.position.set(180, 22, 300); g.add(tw);
    const cab = new T.Mesh(new T.CylinderGeometry(14, 10, 10, 6), mat(0x2a6fdb)); cab.position.set(180, 50, 300); g.add(cab);
    const bcn = new T.Mesh(new T.OctahedronGeometry(3, 0), new T.MeshBasicMaterial({ color: 0x40ff70 })); bcn.position.set(180, 58, 300); g.add(bcn); g.userData.beacon = bcn;
    g.rotation.y = -hdg;
    return g;
  }
  // Obstacle-course ring: a chunky low-poly hoop with posts of light, facing along the course
  function ring(R) {
    const g = new T.Group(), m = new T.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, fog: false });
    const tor = new T.Mesh(new T.TorusGeometry(R, R * 0.09, 5, 14), m); g.add(tor);
    for (const sx of [-1, 1]) { const b = new T.Mesh(new T.OctahedronGeometry(R * 0.16, 0), m); b.position.set(sx * R, 0, 0); g.add(b); }
    g.userData.mat = m; return g;
  }
  // Big checkpoint beacon over the destination airport
  function beacon(color) {
    const g = new T.Group();
    const col = new T.Mesh(new T.CylinderGeometry(400, 400, 6000, 8, 1, true), new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, side: T.DoubleSide, depthWrite: false }));
    col.position.y = 3000; g.add(col);
    const ring = new T.Mesh(new T.TorusGeometry(900, 90, 4, 8), new T.MeshBasicMaterial({ color }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 1500; g.add(ring); g.userData.ring = ring;
    return g;
  }
  // Text sprite with a constant screen size
  function label(text, color, bg) {
    const cv = document.createElement('canvas'); const ctx = cv.getContext('2d');
    const fs = 44; ctx.font = '700 ' + fs + 'px B612, sans-serif';
    const w = Math.ceil(ctx.measureText(text).width) + 28; cv.width = w; cv.height = fs + 22;
    ctx.font = '700 ' + fs + 'px B612, sans-serif';
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, cv.height); }
    ctx.fillStyle = color || '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(text, 14, cv.height / 2 + 2);
    const tex = new T.CanvasTexture(cv); tex.minFilter = T.LinearFilter;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true, fog: false })); // drawn over the land; your own plane is drawn after it
    const k = 0.00042; sp.scale.set(w * k, cv.height * k, 1); sp.renderOrder = 10;
    sp.userData.setText = (t) => { if (t === text) return; text = t; const nw = Math.ceil(ctx.measureText(t).width) + 28; cv.width = nw; ctx.font = '700 ' + fs + 'px B612, sans-serif'; if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, nw, cv.height); } ctx.fillStyle = color || '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(t, 14, cv.height / 2 + 2); tex.needsUpdate = true; sp.scale.set(nw * k, cv.height * k, 1); };
    return sp;
  }
  // Low-poly sky dome with a vertical gradient
  function sky() {
    const geo = new T.SphereGeometry(450000, 12, 8);
    const cols = []; const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) cols.push(1, 1, 1);
    geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
    const m = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false }));
    m.userData.paint = (top, mid, bot) => {
      const a = new T.Color(top), b = new T.Color(mid), c = new T.Color(bot), cc = new T.Color(), col = geo.attributes.color;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) / 450000; if (y > 0.15) cc.copy(b).lerp(a, Math.min(1, (y - 0.15) / 0.6)); else cc.copy(c).lerp(b, Math.max(0, (y + 0.1) / 0.25));
        col.setXYZ(i, cc.r, cc.g, cc.b);
      }
      col.needsUpdate = true;
    };
    m.renderOrder = -1;
    return m;
  }

  // Take a model out of its scene and free its memory on the graphics card (shapes and label pictures).
  // Shared shapes and materials stay, and so do compiled shaders, so the next model of the same kind appears at once.
  const sharedGeo = g => Object.values(geoCache).includes(g);
  function drop(o) {
    if (!o) return;
    if (o.parent) o.parent.remove(o);
    o.traverse(x => { if (x.isSprite) { if (x.material.map) x.material.map.dispose(); } else if (x.geometry && !sharedGeo(x.geometry)) x.geometry.dispose(); });
  }

  globalThis.Models = { PAINTS, plane, animate, jets, setGear, ring, hillGeo, cloudGeo, city, airport, treeGeo, forestGeo, wallGeo, roofGeo, boatGeo, turbineGeo, rotorGeo, lighthouse, windsock, mergeGeos, beacon, label, sky, mat, drop };
})();
