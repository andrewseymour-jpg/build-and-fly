// Flight sounds made on the fly with WebAudio (nothing to download): a piston engine or a jet,
// wind that rises with airspeed, and a stall-warning horn. Quiet by default and easy to mute
// (a classroom of 30 Chromebooks gets loud). The choice is remembered on this computer.
globalThis.makeSound = function () {
  const KEY = 'bf-sound';
  let ctx = null, nodes = null, muted = false, jet = null, hornT = 0;
  try { muted = localStorage.getItem(KEY) === 'off'; } catch (e) { }
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;

  function noiseBuffer() {
    const len = ctx.sampleRate * 2, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { last = 0.97 * last + 0.03 * (Math.random() * 2 - 1); d[i] = last * 6; } // soft (brown-ish) noise
    return b;
  }
  function loopNoise() { const s = ctx.createBufferSource(); s.buffer = nodes.noise; s.loop = true; s.start(); return s; }
  function build() {
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    nodes = { noise: noiseBuffer() };
    const master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination); nodes.master = master;
    // piston engine: a buzzy wave through a low-pass filter, with a throb at the firing rate
    const eng = ctx.createOscillator(), eng2 = ctx.createOscillator(); eng.type = 'sawtooth'; eng2.type = 'square';
    const eLp = ctx.createBiquadFilter(); eLp.type = 'lowpass'; eLp.frequency.value = 500; eLp.Q.value = 2;
    const eGain = ctx.createGain(); eGain.gain.value = 0;
    const throb = ctx.createOscillator(), throbG = ctx.createGain(); throb.frequency.value = 12; throbG.gain.value = 0.35;
    const eAm = ctx.createGain(); eAm.gain.value = 0.65; throb.connect(throbG); throbG.connect(eAm.gain);
    const e2g = ctx.createGain(); e2g.gain.value = 0.5;
    eng.connect(eLp); eng2.connect(e2g); e2g.connect(eLp); eLp.connect(eAm); eAm.connect(eGain); eGain.connect(master);
    eng.start(); eng2.start(); throb.start();
    Object.assign(nodes, { eng, eng2, eLp, eGain, throb });
    // jet: a roar (filtered noise) and a turbine whine
    const jn = loopNoise(), jBp = ctx.createBiquadFilter(); jBp.type = 'bandpass'; jBp.Q.value = 0.8;
    const jGain = ctx.createGain(); jGain.gain.value = 0; jn.connect(jBp); jBp.connect(jGain); jGain.connect(master);
    const whine = ctx.createOscillator(); whine.type = 'sine'; const wG = ctx.createGain(); wG.gain.value = 0; whine.connect(wG); wG.connect(master); whine.start();
    Object.assign(nodes, { jBp, jGain, whine, wG });
    // wind over the plane
    const wn = loopNoise(), wLp = ctx.createBiquadFilter(); wLp.type = 'lowpass'; wLp.frequency.value = 300;
    const windG = ctx.createGain(); windG.gain.value = 0; wn.connect(wLp); wLp.connect(windG); windG.connect(master);
    Object.assign(nodes, { wLp, windG });
    // stall horn
    const horn = ctx.createOscillator(); horn.type = 'square'; horn.frequency.value = 420;
    const hLp = ctx.createBiquadFilter(); hLp.type = 'lowpass'; hLp.frequency.value = 1800;
    const hornG = ctx.createGain(); hornG.gain.value = 0; horn.connect(hLp); hLp.connect(hornG); hornG.connect(master); horn.start();
    nodes.hornG = hornG;
    return true;
  }
  // browsers only allow sound after a click or key press
  const wake = () => { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => { }); };
  addEventListener('pointerdown', wake, true); addEventListener('keydown', wake, true);

  const set = (p, v, tc) => p.setTargetAtTime(v, ctx.currentTime, tc || 0.08);
  return {
    get muted() { return muted; },
    setMuted(m) { muted = !!m; try { localStorage.setItem(KEY, muted ? 'off' : 'on'); } catch (e) { } if (ctx && nodes) set(nodes.master.gain, 0, 0.05); },
    // s: null for silence, or { th: 0..1, v: airspeed m/s, jet: bool, running: engine has fuel, stall: 0..1 (1 = stalled), dt }
    update(s) {
      if (!s || muted) { if (ctx && nodes) set(nodes.master.gain, 0, 0.1); return; }
      if (!ctx && !build()) return;
      if (ctx.state === 'suspended') return;
      const n = nodes, th = s.running ? s.th : 0, v = Math.max(0, s.v || 0);
      set(n.master.gain, 0.55, 0.3);
      if (jet !== !!s.jet) { jet = !!s.jet; }
      if (!jet) {
        const rpm = s.running ? 0.3 + 0.7 * th + Math.min(0.15, v / 400) : 0;
        set(n.eng.frequency, 24 + 62 * rpm); set(n.eng2.frequency, (24 + 62 * rpm) * 0.5);
        set(n.throb.frequency, 6 + 22 * rpm); set(n.eLp.frequency, 260 + 900 * rpm);
        set(n.eGain.gain, s.running ? 0.05 + 0.09 * th : 0, 0.15);
        set(n.jGain.gain, 0); set(n.wG.gain, 0);
      } else {
        set(n.eGain.gain, 0);
        set(n.jBp.frequency, 500 + 1600 * th); set(n.jGain.gain, s.running ? 0.05 + 0.14 * th : 0, 0.3);
        set(n.whine.frequency, 1800 + 2600 * th, 0.5); set(n.wG.gain, s.running ? 0.006 + 0.012 * th : 0, 0.5);
      }
      const w = Math.min(1, v / 110);
      set(n.wLp.frequency, 250 + 1400 * w); set(n.windG.gain, 0.16 * w * w, 0.2);
      // horn: beeps when close to the stall, steady when stalled
      hornT += s.dt || 0.016;
      const on = s.stall >= 1 ? 1 : s.stall > 0 ? (Math.sin(hornT * 2 * Math.PI * 3) > 0 ? 1 : 0) : 0;
      set(n.hornG.gain, on * 0.05, 0.01);
    },
  };
};
