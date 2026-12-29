// Background music: one track, made with ElevenLabs, looped without a gap. Yours alone, never sent to the other player.
const FILE = 'assets/music/arena.mp3';
// The track repeats exactly after LOOP seconds. It has spare music on both sides of the loop, so the silence that
// MP3 decoders add at the start never lands inside it.
const START = 0.5, LOOP = 4607750 / 48000;
const LOUDEST = 0.4; // at 100%, still under the guns and hit sounds

export function createMusic(volume) {
  let ctx, out, loading, playing = false;
  const level = () => (document.hidden ? 0 : LOUDEST * volume ** 2); // squared, so the slider feels even to the ear
  const fade = () => { if (out) out.gain.setTargetAtTime(level(), ctx.currentTime, 0.08); };
  // Downloaded the first time it is needed, so with the music off it costs nothing.
  function load() {
    if (!ctx || !volume || loading) return;
    loading = fetch(FILE).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b)).then((buffer) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = START;
      src.loopEnd = START + LOOP;
      src.connect(out);
      src.start(0, START);
      playing = true;
    }).catch((e) => { console.warn('Music not loaded', e.message); loading = null; });
  }
  document.addEventListener('visibilitychange', fade);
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
    get playing() { return playing; },
    get level() { return out?.gain.value ?? 0; },
  };
}
