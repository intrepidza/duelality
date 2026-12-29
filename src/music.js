// Background music, made with ElevenLabs, looped without a gap. Yours alone, never sent to the other player.
// Each track repeats exactly after `loop` seconds. The files have spare music on both sides of the loop, so the
// silence that MP3 decoders add at the start never lands inside it.
export const TRACKS = {
  arena: { name: 'Breakbeat', loop: 4607750 / 48000 },
  metal: { name: 'Industrial metal', loop: 4962728 / 48000 },
};
const START = 0.5;
const UNDER = 0.35; // how much of the music is left while the announcer speaks
const LOUDEST = 0.4; // at 100%, still under the guns and hit sounds

export function createMusic(volume, track) {
  let ctx, out, loading = null, now = null; // loading: track being fetched. now: { track, src, gain } being heard
  let under = null; // a timer, while the music is held down for the announcer
  const level = () => (document.hidden ? 0 : LOUDEST * volume ** 2 * (under ? UNDER : 1)); // squared, so the slider feels even to the ear
  const fade = (slow = 0.08) => { if (out) out.gain.setTargetAtTime(level(), ctx.currentTime, slow); };
  // Each track is downloaded the first time it is needed, so with the music off it costs nothing.
  async function load() {
    if (!ctx || !volume || loading === track || (!loading && now?.track === track)) return;
    const mine = (loading = track);
    try {
      if (now?.track !== mine) {
        const r = await fetch(`assets/music/${mine}.mp3`);
        if (!r.ok) throw new Error(r.status);
        const buffer = await ctx.decodeAudioData(await r.arrayBuffer());
        if (loading !== mine) return; // another track was picked meanwhile
        const src = ctx.createBufferSource(), gain = ctx.createGain(), t = ctx.currentTime;
        src.buffer = buffer;
        src.loop = true;
        src.loopStart = START;
        src.loopEnd = START + TRACKS[mine].loop;
        src.connect(gain).connect(out);
        src.start(0, START);
        if (now) { now.gain.gain.setTargetAtTime(0, t, 0.1); now.src.stop(t + 0.8); }
        now = { track: mine, src, gain };
      }
    } catch (e) { console.warn('Music not loaded', e.message); }
    if (loading === mine) loading = null;
  }
  document.addEventListener('visibilitychange', () => fade());
  return {
    /** Call from a click: browsers keep a page silent until then. */
    start(context) {
      if (!ctx) {
        ctx = context;
        out = ctx.createGain();
        out.gain.value = 0;
        out.connect(ctx.destination);
        fade();
      }
      load();
    },
    /** 0 is off, 1 is full. */
    setVolume(v) { volume = v; fade(); load(); },
    /** Hold the music down for a while, so a voice is heard over it. */
    duck(seconds) { clearTimeout(under); under = setTimeout(() => { under = null; fade(0.3); }, seconds * 1000); fade(); },
    /** The old track plays on until the new one is ready. */
    setTrack(k) { track = k; load(); },
    get playing() { return now?.track ?? null; },
    get level() { return out?.gain.value ?? 0; },
  };
}
