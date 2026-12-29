// Sound effects and the announcer, all recordings made with ElevenLabs. Volume and pan follow the listener.
import { add, cross, dot, len } from './vec.js';

// name: [files to choose between, volume, random pitch range, second recording played with it: [name, volume, speed]]
const RECORDED = {
  machine: [['machine'], 0.5, 0.06], rocket: [['rocket'], 0.75, 0.04], grenade: [['grenade'], 0.75, 0.05], sniper: [['sniper'], 0.85, 0.03, ['land', 0.7, 0.6]],
  explode: [['explode1', 'explode2'], 1, 0.08], bounce: [['bounce'], 0.45, 0.12], bolt: [['bolt'], 0.3, 0.03], gun: [['gun'], 0.45, 0.04],
  shotgun: [['shotgun'], 0.95, 0.04], reload: [['reload'], 0.55, 0.02], plasma: [['plasma'], 0.6, 0.03], fizz: [['fizz'], 0.7, 0.06], recharge: [['recharge'], 0.35, 0], spawn: [['spawn'], 0.25, 0.02], portal: [['portal'], 0.4, 0.01], warp: [['warp'], 0.45, 0.08],
  // A clear ring on top, so a hit is never missed. A headshot rings higher and louder.
  hit: [['hit'], 0.85, 0.05, ['ping', 0.3, 0.7]], head: [['head'], 1, 0.02, ['ping', 0.75, 1]],
  jump: [['jump'], 0.25, 0.08], double: [['jet'], 0.5, 0.05], land: [['step1', 'step2', 'step3', 'step4', 'step5', 'step6'], 0.95, 0.05], pad: [['pad'], 0.45, 0.03], boost: [['boost'], 0.5, 0.04],
  step: [['land'], 0.75, 0.07],
  // Voices, louder the worse it gets.
  grunt: [['grunt1', 'grunt2'], 0.4, 0.05], pain: [['pain1', 'pain2'], 0.62, 0.05], cry: [['cry1', 'cry2'], 0.85, 0.04], shout: [['shout1', 'shout2'], 1, 0.03],
  sudden: [['ping'], 0.8, 0],
  hurt: [['hurt'], 0.4, 0.08], health: [['health'], 0.4, 0], kill: [['kill'], 0.6, 0], death: [['death'], 0.4, 0.02], gate: [['gate'], 0.5, 0.02], dud: [['dud'], 0.35, 0.03],
};
/** What the announcer can say: the countdown, then how it ended for you. */
const SAID = ['five', 'four', 'three', 'two', 'one', 'fight', 'win', 'lose'], SAY_VOLUME = 0.9;
const FILES = [...new Set(Object.values(RECORDED).flatMap(([f, , , also]) => (also ? [...f, also[0]] : f))), 'motor', ...SAID.map((s) => `say-${s}`)];

export function createSound() {
  let ctx, world, alerts, hush = null; // hush: cuts off the announcer
  const clips = {}, motors = new Map(), voices = {};
  const raw = FILES.map((f) => fetch(`assets/sfx/${f}.wav`).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.arrayBuffer(); }).catch((e) => { console.warn('Sound not loaded', e.message); return null; }));

  const chain = (gain, pan, to) => {
    const g = ctx.createGain(), p = ctx.createStereoPanner();
    g.gain.value = gain;
    p.pan.value = pan;
    g.connect(p).connect(to);
    return { g, p };
  };
  const heard = (at, ear) => {
    if (!at) return { gain: 1, pan: 0 };
    const d = add(at, ear.eye, -1), l = len(d);
    return { gain: 1 / (1 + l * 0.07), pan: l > 0.5 ? (dot(d, cross(ear.fwd, ear.up)) / l) * 0.7 : 0 };
  };

  return {
    /** Returns the audio context, which the music shares. */
    start() {
      ctx ??= new AudioContext();
      ctx.resume();
      if (world) return ctx;
      // The compressor keeps explosions from clipping. Hit sounds skip it, so gunfire never buries them.
      world = ctx.createDynamicsCompressor();
      world.connect(ctx.destination);
      alerts = ctx.createGain();
      alerts.connect(ctx.destination);
      raw.forEach(async (r, i) => { const b = await r; if (b) clips[FILES[i]] = await ctx.decodeAudioData(b); });
      return ctx;
    },
    /** at: world position, or null for sounds in your own head. speed also shifts pitch: below 1 is deeper. Returns a way to cut it short. */
    play(name, at, ear, loud = 1, speed = 1) {
      if (!world || !RECORDED[name]) return null;
      const v = heard(at, ear), to = name === 'hit' || name === 'head' ? alerts : world, [files, volume, vary, also] = RECORDED[name];
      const start = (file, gain, rate) => {
        if (!clips[file]) return null; // still loading
        const n = ctx.createBufferSource();
        n.buffer = clips[file];
        n.playbackRate.value = rate;
        const { g } = chain(gain * loud * v.gain, v.pan, to);
        n.connect(g);
        n.start();
        return () => { g.gain.setTargetAtTime(0, ctx.currentTime, 0.02); n.stop(ctx.currentTime + 0.12); };
      };
      const cut = start(files[Math.floor(Math.random() * files.length)], volume, speed * (1 + (Math.random() * 2 - 1) * vary));
      if (also) start(...also);
      if (name === 'sniper') setTimeout(() => this.play('bolt', at, ear), 380);
      return cut;
    },
    /** The announcer, in your own head and clear of the compressor. One word at a time. Returns its length in seconds, 0 if it can't be heard yet. */
    announce(word) {
      this.hush();
      const clip = clips[`say-${word}`];
      if (!world || !clip) return 0;
      const n = ctx.createBufferSource(), g = ctx.createGain();
      n.buffer = clip;
      g.gain.value = SAY_VOLUME;
      n.connect(g).connect(alerts);
      n.start();
      hush = () => { g.gain.setTargetAtTime(0, ctx.currentTime, 0.02); n.stop(ctx.currentTime + 0.12); };
      return clip.duration;
    },
    hush() { hush?.(); hush = null; },
    /** One voice for each player: a new cry cuts off the last. */
    voice(who, name, at, ear, speed) {
      voices[who]?.();
      voices[who] = this.play(name, at, ear, 1, speed);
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
