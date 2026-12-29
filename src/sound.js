// Sound effects. Guns, explosions and hits are recordings; movement and alerts are synthesised.
// A recording that hasn't loaded falls back to its synth version. Volume and pan follow the listener.
import { add, cross, dot, len } from './vec.js';

// name: [files to choose between, volume, random pitch range]
const RECORDED = {
  machine: [['machine'], 0.5, 0.06], rocket: [['rocket'], 0.75, 0.04], grenade: [['grenade'], 0.75, 0.05], sniper: [['sniper'], 0.85, 0.03],
  explode: [['explode1', 'explode2'], 1, 0.08], bounce: [['bounce'], 0.45, 0.12], bolt: [['bolt'], 0.3, 0.03], gun: [['gun'], 0.45, 0.04],
  shotgun: [['shotgun'], 0.95, 0.04], plasma: [['plasma'], 0.6, 0.03], fizz: [['fizz'], 0.7, 0.06], recharge: [['recharge'], 0.35, 0], spawn: [['spawn'], 0.25, 0.02], portal: [['portal'], 0.4, 0.01], warp: [['warp'], 0.45, 0.08],
  hit: [['hit'], 0.85, 0.05], head: [['head'], 1, 0.02],
};
const FILES = [...new Set(Object.values(RECORDED).flatMap(([f]) => f)), 'motor'];

export function createSound() {
  let ctx, noise, world, alerts;
  const clips = {}, motors = new Map();
  const raw = FILES.map((f) => fetch(`assets/sfx/${f}.wav`).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.arrayBuffer(); }).catch((e) => { console.warn('Sound not loaded', e.message); return null; }));

  const chain = (gain, pan, to) => {
    const g = ctx.createGain(), p = ctx.createStereoPanner();
    g.gain.value = gain;
    p.pan.value = pan;
    g.connect(p).connect(to);
    return { g, p };
  };
  const fade = (gain, time, v) => {
    const { g } = chain(gain * v.gain, v.pan, v.to);
    g.gain.setValueAtTime(gain * v.gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0005, ctx.currentTime + time);
    return g;
  };
  const tone = (type, from, to, time, gain, v) => {
    const o = ctx.createOscillator(), t = ctx.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + time);
    o.connect(fade(gain, time, v));
    o.start(t); o.stop(t + time);
  };
  const hiss = (from, to, time, gain, v) => {
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), t = ctx.currentTime;
    n.buffer = noise;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + time);
    n.connect(f).connect(fade(gain, time, v));
    n.start(t, Math.random() * 0.5); n.stop(t + time);
  };
  const SYNTH = {
    jump: (v) => tone('triangle', 180, 320, 0.12, 0.1, v),
    double: (v) => { tone('triangle', 290, 560, 0.14, 0.11, v); hiss(900, 3200, 0.14, 0.07, v); },
    land: (v) => tone('sine', 110, 50, 0.12, 0.2, v),
    pad: (v) => tone('sawtooth', 160, 1100, 0.4, 0.06, v),
    boost: (v) => { hiss(700, 4500, 0.3, 0.25, v); tone('sawtooth', 220, 620, 0.25, 0.07, v); },
    portal: (v) => { tone('sine', 900, 180, 0.45, 0.2, v); tone('triangle', 300, 1400, 0.35, 0.1, v); hiss(300, 5000, 0.4, 0.15, v); },
    warp: (v) => tone('sine', 700, 240, 0.16, 0.14, v),
    machine: (v) => { hiss(3800, 500, 0.09, 0.22, v); tone('square', 190, 70, 0.06, 0.06, v); },
    rocket: (v) => { hiss(900, 200, 0.4, 0.4, v); tone('sine', 150, 45, 0.3, 0.25, v); },
    grenade: (v) => { tone('sine', 260, 70, 0.18, 0.4, v); hiss(1200, 200, 0.12, 0.2, v); },
    sniper: (v) => { hiss(6000, 300, 0.35, 0.32, v); tone('sawtooth', 900, 60, 0.3, 0.1, v); },
    explode: (v) => { hiss(1400, 60, 0.8, 0.7, v); tone('sine', 95, 28, 0.6, 0.5, v); },
    shotgun: (v) => { hiss(3000, 200, 0.3, 0.6, v); tone('sine', 140, 40, 0.25, 0.5, v); },
    plasma: (v) => { tone('sawtooth', 700, 160, 0.18, 0.12, v); tone('sine', 220, 60, 0.18, 0.3, v); },
    fizz: (v) => { hiss(5000, 300, 0.3, 0.3, v); tone('sine', 200, 50, 0.25, 0.3, v); },
    recharge: (v) => tone('triangle', 120, 900, 1.9, 0.06, v),
    spawn: (v) => { tone('sine', 220, 1100, 0.45, 0.2, v); tone('triangle', 330, 1650, 0.4, 0.1, v); hiss(400, 6000, 0.4, 0.1, v); },
    dud: (v) => { tone('square', 200, 90, 0.16, 0.05, v); hiss(1500, 300, 0.14, 0.08, v); },
    bounce: (v) => tone('triangle', 1300, 700, 0.07, 0.12, v),
    bolt: () => {},
    hit: (v) => tone('sine', 950, 900, 0.09, 0.4, v),
    head: (v) => tone('sine', 1500, 1400, 0.2, 0.4, v),
    hurt: (v) => tone('square', 160, 80, 0.12, 0.09, v),
    health: (v) => tone('sine', 520, 780, 0.18, 0.14, v),
    gun: (v) => { tone('square', 240, 480, 0.12, 0.06, v); hiss(5000, 1500, 0.08, 0.1, v); },
    kill: (v) => { tone('triangle', 660, 660, 0.1, 0.16, v); setTimeout(() => tone('triangle', 990, 990, 0.2, 0.16, v), 90); },
    death: (v) => tone('sawtooth', 300, 40, 0.7, 0.14, v),
  };
  // Synth layers on top of recordings: bass under the sniper's crack, a clear ring on each hit.
  const LAYER = {
    // The recording for shots through a portal is mostly bass, so a light blip keeps it clear on small speakers.
    warp: (v) => tone('sine', 900, 380, 0.14, 0.07, v),
    sniper: (v) => tone('sine', 130, 32, 0.35, 0.5, v),
    hit: (v) => tone('triangle', 1250, 1180, 0.1, 0.22, v),
    head: (v) => { tone('triangle', 1900, 1860, 0.35, 0.3, v); tone('sine', 2850, 2800, 0.25, 0.14, v); },
  };
  const heard = (at, ear) => {
    if (!at) return { gain: 1, pan: 0 };
    const d = add(at, ear.eye, -1), l = len(d);
    return { gain: 1 / (1 + l * 0.07), pan: l > 0.5 ? (dot(d, cross(ear.fwd, ear.up)) / l) * 0.7 : 0 };
  };

  return {
    start() {
      ctx ??= new AudioContext();
      ctx.resume();
      if (noise) return;
      // The compressor keeps explosions from clipping. Hit sounds skip it, so gunfire never buries them.
      world = ctx.createDynamicsCompressor();
      world.connect(ctx.destination);
      alerts = ctx.createGain();
      alerts.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      raw.forEach(async (r, i) => { const b = await r; if (b) clips[FILES[i]] = await ctx.decodeAudioData(b); });
    },
    /** at: world position, or null for sounds in your own head. speed also shifts pitch: below 1 is deeper. */
    play(name, at, ear, loud = 1, speed = 1) {
      if (!ctx || !noise) return;
      const v = heard(at, ear);
      v.gain *= loud;
      v.to = name === 'hit' || name === 'head' ? alerts : world;
      const [files, volume, vary] = RECORDED[name] ?? [[]], clip = clips[files[Math.floor(Math.random() * files.length)]];
      if (!clip) { SYNTH[name](v); return; }
      const n = ctx.createBufferSource();
      n.buffer = clip;
      n.playbackRate.value = speed * (1 + (Math.random() * 2 - 1) * vary);
      n.connect(chain(volume * v.gain, v.pan, v.to).g);
      n.start();
      LAYER[name]?.(v);
      if (name === 'sniper') setTimeout(() => this.play('bolt', at, ear), 380);
    },
    /** Keep a motor roar on every rocket in flight. Call each frame; an empty list silences them. */
    rockets(list, ear) {
      for (const [id, m] of motors) if (!list.some((r) => r.id === id)) { m.src.stop(); motors.delete(id); }
      if (!clips.motor) return;
      for (const r of list) {
        const v = heard(r.pos, ear);
        let m = motors.get(r.id);
        if (!m) {
          const src = ctx.createBufferSource();
          src.buffer = clips.motor;
          src.loop = true;
          m = { src, ...chain(0, v.pan, world) };
          src.connect(m.g);
          src.start(0, Math.random());
          motors.set(r.id, m);
        }
        m.g.gain.setTargetAtTime(0.5 * v.gain ** 1.5, ctx.currentTime, 0.02);
        m.p.pan.setTargetAtTime(v.pan, ctx.currentTime, 0.02);
      }
    },
    loaded: () => Object.keys(clips),
  };
}
