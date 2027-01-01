// Recording a match and playing it back, with no rendering, network or storage in it.
// What happened is written down, not the players' commands, so a replay still plays after the rules or the arena's
// weapons change. Players are noted every EVERY ticks and drawn smoothly in between; events keep their exact tick.
// Replays come from a public database, so openReplay trusts nothing: it checks everything, and throws if a file is not right.
import { WEAPON_KEYS, CHARACTERS, RETIRED } from './game.js';
import { cleanName } from './match.js';
import { TICK, CENTRE, EYE } from './sim.js';
import { MAPS, PICKUPS, surfacePoint } from './arena.js';
import { add, mul, len, lerp, norm, flat } from './vec.js';

export const FORMAT = 1; // raise when older replays can no longer be played
const EVERY = 5; // ticks
const MODES = ['ground', 'air', 'flip'], MAX_TICKS = 125 * 60 * 90, MAX_TEXT = 6e7; // characters, once unpacked
const GUNS = WEAPON_KEYS.length;
// One player's columns, all whole numbers: where they stand (cm), up, fwd and pitch (thousandths), then the rest.
const POS = 0, UP = 3, FWD = 6, PITCH = 9, MODE = 10, TURNS = 11, HEALTH = 12, WEAPON = 13, FRAGS = 14, DEATHS = 15, BALLS = 16, REST = 17, GATES = 18, AMMO = 26, WIDE = AMMO + GUNS;
const SHOT_WIDE = 8; // pos (cm), vel (cm/s), flown (cm), warps

const whole = (v, k = 1) => Math.round(v * k) || 0;
const all = (v, k) => v.map((x) => whole(x, k));
const round = (key, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
const NOISE = new Set(['go', 'over', 'start']); // the recorder is told about these in other ways

function rowOf(p) {
  const gates = [0, 1].flatMap((i) => (p.gates?.[i] ? [1, ...all(p.gates[i], 100)] : [0, 0, 0, 0]));
  return [...all(p.s.pos, 100), ...all(p.s.up, 1000), ...all(p.s.fwd, 1000), whole(p.s.pitch, 1000), MODES.indexOf(p.s.mode), p.s.turns, whole(p.health), WEAPON_KEYS.indexOf(p.weapon),
    p.frags, p.deaths, p.balls, whole(p.rest, 100), ...gates, ...WEAPON_KEYS.map((k) => (p.owned[k] ? p.ammo[k] : -1))];
}

/** Record match w from now on. about: { type, limit, mode: 'bot' or 'duel' }. */
export function createRecorder(w, about) {
  let ticks = 0;
  const people = w.players.map(() => Array.from({ length: WIDE }, () => [])), items = w.pickups.map(() => []), events = [], shots = new Map();
  const size = w.players[0].s.size;
  function note() {
    w.players.forEach((p, i) => rowOf(p).forEach((v, c) => people[i][c].push(v)));
    w.pickups.forEach((p, i) => items[i].push(p.wait ? 0 : 1));
    for (const r of [...w.rockets, ...w.grenades]) {
      const kind = r.fuse !== undefined ? 'grenade' : r.ball ? 'plasma' : 'rocket', key = kind + r.id;
      if (!shots.has(key)) shots.set(key, { id: r.id, owner: r.owner, kind, ball: r.ball ?? 0, from: ticks / EVERY, cols: Array.from({ length: SHOT_WIDE }, () => []) });
      [...all(r.pos, 100), ...all(r.vel, 100), whole(r.flown ?? 0, 100), r.warps ?? 0].forEach((v, c) => shots.get(key).cols[c].push(v));
    }
  }
  note();
  return {
    get seconds() { return ticks * TICK; },
    /** Call after every tick with what happened in it. */
    tick(list) {
      if (ticks >= MAX_TICKS) return;
      ticks++;
      for (const e of list) if (!NOISE.has(e.type)) events.push(`[${ticks},${JSON.stringify(e, round)}]`);
      if (ticks % EVERY === 0) note();
    },
    /** End here. winner: a player's id, or null for a draw. Returns what the list shows, and the replay as text. */
    finish(winner) {
      while (ticks % EVERY) ticks++;
      if (people[0][0].length <= ticks / EVERY) note();
      const meta = {
        format: FORMAT, mode: about.mode, type: about.type, limit: about.limit, seconds: whole(ticks * TICK), winner: winner ?? null,
        players: w.players.map((p) => ({ name: p.name, look: p.look, frags: p.frags, deaths: p.deaths })),
      };
      const body = { ...meta, map: w.map, every: EVERY, ticks, size, people: people.map((cols) => cols.map(steps)), items: items.map(steps), shots: [...shots.values()].map((s) => ({ ...s, cols: s.cols.map(steps) })) };
      return { meta, text: `${JSON.stringify(body).slice(0, -1)},"events":[${events.join()}]}` };
    },
  };
}
/** Each number as its change since the last, which squeezes far smaller. */
const steps = (list) => list.map((v, i) => (i ? v - list[i - 1] : v));

// Packing, for storage: gzip, then base64.
export async function pack(text) {
  const b = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 24576) s += btoa(String.fromCharCode(...b.subarray(i, i + 24576))); // a multiple of three, so the pieces join up
  return s;
}
export async function unpack(data) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader(), parts = [];
  for (let size = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return parts.join('');
    if ((size += value.length) > MAX_TEXT) { reader.cancel(); throw new Error('Replay is too big'); }
    parts.push(value);
  }
}

// Checks
const bad = (what) => { throw new Error(`Bad replay: ${what}`); };
const number = (v, low, high, what) => (typeof v === 'number' && v >= low && v <= high ? v : bad(what));
const integer = (v, low, high, what) => (Number.isInteger(v) ? number(v, low, high, what) : bad(what));
const oneOf = (v, list, what) => (list.includes(v) ? v : bad(what));
const point = (v, what) => (Array.isArray(v) && v.length === 3 ? v.map((x) => number(x, -1000, 1000, what)) : bad(what));
const list = (v, max, what) => (Array.isArray(v) && v.length <= max ? v : bad(what));
const nameOf = (v) => cleanName(v) || 'Player';

function column(v, n, low, high, what) {
  if (list(v, n, what).length !== n) bad(what);
  const out = new Int32Array(n);
  for (let i = 0, at = 0; i < n; i++) out[i] = at = integer(at + v[i], low, high, what);
  return out;
}
const range = (c) => (c < UP ? [-20000, 20000] : c < MODE ? [-4000, 4000] : c === MODE ? [0, 2] : c === WEAPON ? [0, GUNS - 1] : c >= GATES && c < AMMO ? ((c - GATES) % 4 ? [-20000, 20000] : [0, 1]) : [-1e6, 1e6]);

/** Copy an event with only the fields its kind has, or null for one this version doesn't know. */
function cleanEvent(e, n) {
  const who = (v) => integer(v, 0, n - 1, 'player'), gun = (v) => oneOf(v, WEAPON_KEYS, 'weapon'), ball = (v) => (v === undefined || v === null ? undefined : integer(v, 1, 4, 'ball')), id = (v) => (v === undefined || v === null ? undefined : integer(v, 1, 1e9, 'id'));
  const { type } = e;
  if (['jump', 'double', 'pad', 'boost', 'land', 'portal', 'travel', 'spawn'].includes(type)) return { type, who: who(e.who) };
  if (type === 'pickup') return { type, who: who(e.who), kind: oneOf(e.kind, ['health', ...WEAPON_KEYS], 'pickup'), drop: id(e.drop) };
  if (type === 'drop') return { type, who: who(e.who), id: integer(e.id, 1, 1e9, 'id'), kind: gun(e.kind), pos: point(e.pos, 'drop'), left: number(e.left, 0, 600, 'left') };
  if (type === 'hurt') return { type, who: who(e.who), by: who(e.by), damage: number(e.damage, 0, 1000, 'damage'), head: !!e.head };
  if (type === 'kill') return { type, who: who(e.who), by: who(e.by), weapon: gun(e.weapon), head: !!e.head, pos: point(e.pos, 'kill'), drop: id(e.drop) };
  if (type === 'bounce') return { type, owner: who(e.owner), pos: point(e.pos, 'bounce'), speed: number(e.speed, 0, 1000, 'speed') };
  if (type === 'warp') return { type, owner: who(e.owner), pos: point(e.pos, 'warp'), from: point(e.from, 'warp') };
  if (type === 'split') return { type, owner: who(e.owner), id: integer(e.id, 0, 1e9, 'id'), pos: point(e.pos, 'split') };
  if (type === 'explode') {
    const b = ball(e.ball);
    return { type, id: integer(e.id, 0, 1e9, 'id'), pos: point(e.pos, 'explode'), weapon: gun(e.weapon), ball: b, size: b && number(e.size, 0, 200, 'size') };
  }
  if (type === 'shot') {
    const shot = { type, who: who(e.who), weapon: gun(e.weapon), from: point(e.from, 'shot'), ball: ball(e.ball) };
    if (e.gate !== undefined) Object.assign(shot, { gate: integer(e.gate, 0, 1, 'gate'), ok: !!e.ok });
    if (shot.weapon === 'gate' && shot.gate === undefined) bad('gate');
    if (e.paths) shot.paths = list(e.paths, 40, 'paths').map((p) => ({ to: point(p.to, 'path'), hit: p.hit === null ? null : who(p.hit), via: p.via && list(p.via, 40, 'via').map((q) => point(q, 'via')) }));
    return shot;
  }
  return null;
}

/** Read a replay's text. Gives a match to draw, moved along by time instead of by commands. */
export function openReplay(text) {
  const r = JSON.parse(text);
  if (r.format !== FORMAT) bad('made by another version');
  const every = integer(r.every, 1, 50, 'every'), ticks = integer(r.ticks, 0, MAX_TICKS + 50, 'length'), n = Math.floor(ticks / every) + 1, size = number(r.size, 0.5, 4, 'size');
  const players = list(r.players, 8, 'players').map((p) => ({ name: nameOf(p.name), look: oneOf(p.look, [...CHARACTERS, ...RETIRED], 'look') }));
  if (!players.length || list(r.people, 8, 'people').length !== players.length) bad('players');
  const cols = r.people.map((c) => { if (list(c, WIDE, 'columns').length !== WIDE) bad('columns'); return c.map((v, i) => column(v, n, ...range(i), 'column')); });
  // Pickups are drawn where they are today. If their number changed since, they show as always there.
  const items = r.items.length === PICKUPS.length ? r.items.map((v) => column(v, n, 0, 1, 'item')) : null;
  const shots = list(r.shots, 50000, 'shots').map((s) => {
    const from = integer(s.from, 0, n - 1, 'shot'), long = list(s.cols, SHOT_WIDE, 'shot').length === SHOT_WIDE ? integer(s.cols[0]?.length, 1, n - from, 'shot') : bad('shot');
    const kind = oneOf(s.kind, ['rocket', 'plasma', 'grenade'], 'shot');
    return { id: integer(s.id, 0, 1e9, 'id'), owner: integer(s.owner, 0, players.length - 1, 'owner'), kind, ball: kind === 'plasma' ? integer(s.ball, 1, 4, 'ball') : undefined, from, to: from + long - 1, cols: s.cols.map((v) => column(v, long, -1e7, 1e7, 'shot')) };
  }).sort((a, b) => a.from - b.from);
  let last = 0;
  const events = [];
  for (const [t, e] of list(r.events, 500000, 'events')) { last = integer(t, last, ticks, 'event time'); const ok = cleanEvent(e, players.length); if (ok) events.push([t, ok]); }
  // Deaths and jumps across the map happen between two notes, so they are taken from the events, to the tick.
  const lives = players.map((_, i) => events.filter(([, e]) => e.who === i && (e.type === 'kill' || e.type === 'spawn')));
  const hops = players.map((_, i) => events.filter(([, e]) => e.who === i && ['spawn', 'portal', 'travel'].includes(e.type)).map(([t]) => t));

  // Guns left by the dead lie there until somebody takes them or their time is up.
  const taken = new Map(events.filter(([, e]) => e.type === 'pickup' && e.drop).map(([t, e]) => [e.drop, t]));
  const drops = events.filter(([, e]) => e.type === 'drop').map(([from, { id, kind, pos, left }]) => ({ id, kind, pos, from, gone: from + left / TICK, to: Math.min(taken.get(id) ?? Infinity, from + left / TICK) }));

  const splits = new Map(events.filter(([, e]) => e.type === 'split').map(([t, e]) => [e.id + ':' + e.owner, t]));

  const three = (c, at, i, k) => [c[at][i] / k, c[at + 1][i] / k, c[at + 2][i] / k];
  const unit = (v, other) => (len(v) > 0.1 ? norm(v) : other);
  function body(c, i) {
    const up = unit(three(c, UP, i, 1000), [0, 1, 0]);
    let fwd = flat(three(c, FWD, i, 1000), up);
    if (len(fwd) < 0.1) fwd = flat(Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], up);
    return { pos: three(c, POS, i, 100), up, fwd: norm(fwd), pitch: c[PITCH][i] / 1000, mode: MODES[c[MODE][i]], turns: c[TURNS][i], size };
  }
  const head = (b) => add(b.pos, b.up, (b.mode === 'flip' ? EYE - CENTRE : EYE) * size);
  const gateMemory = players.map(() => ({ key: '', gates: [null, null] }));
  const w = { map: Object.hasOwn(MAPS, r.map) ? r.map : 'wide' /* the only map there was before replays named theirs */, time: 0, rockets: [], grenades: [], drops: [], events: [], pickups: PICKUPS.map((p) => ({ ...p, pos: surfacePoint(p), wait: 0 })), players: players.map((p, id) => ({ id, ...p, shots: 0, cool: 0 })) };
  /** Set the match to how it stood at tick t, which need not be whole. */
  function pose(t) {
    const i = Math.min(n - 1, Math.floor(t / every)), j = Math.min(n - 1, i + 1), part = j > i ? t / every - i : 0;
    w.time = t * TICK;
    w.players.forEach((p, id) => {
      const c = cols[id], a = body(c, i), b = body(c, j), jump = hops[id].find((h) => h > i * every && h <= j * every);
      const from = head(a), to = head(b), way = add(to, from, -1), cut = jump !== undefined || a.turns !== b.turns || len(way) > 8;
      let s;
      if (cut) s = { ...(t < (jump ?? j * every) ? a : b), vel: [0, 0, 0] };
      else {
        const up = unit(lerp(a.up, b.up, part), b.up), high = (b.mode === 'flip' ? EYE - CENTRE : EYE) * size, level = flat(lerp(a.fwd, b.fwd, part), up);
        s = { ...b, pos: add(lerp(from, to, part), up, -high), up, fwd: unit(level, b.fwd), pitch: a.pitch + (b.pitch - a.pitch) * part, vel: mul(way, 1 / (every * TICK)) };
      }
      if (s.mode === 'ground' && !cut) s.vel = flat(s.vel, s.up);
      const life = before(lives[id], t), ammo = WEAPON_KEYS.map((_, k) => c[AMMO + k][i]);
      const key = Array.from({ length: 8 }, (_, k) => c[GATES + k][i]).join(), memory = gateMemory[id];
      if (memory.key !== key) { memory.key = key; memory.gates = [0, 1].map((k) => (c[GATES + 4 * k][i] ? three(c, GATES + 4 * k + 1, i, 100) : null)); }
      Object.assign(p, {
        s, health: Math.max(0, c[HEALTH][i]), weapon: WEAPON_KEYS[c[WEAPON][i]], frags: c[FRAGS][i], deaths: c[DEATHS][i], balls: c[BALLS][i], rest: c[REST][i] / 100, gates: memory.gates,
        dead: life?.[1].type === 'kill' ? 1 : 0, owned: Object.fromEntries(WEAPON_KEYS.map((k, g) => [k, ammo[g] >= 0])), ammo: Object.fromEntries(WEAPON_KEYS.map((k, g) => [k, Math.max(0, ammo[g])])),
      });
    });
    if (items) w.pickups.forEach((p, k) => (p.wait = items[k][i] ? 0 : 1));
    w.drops = drops.filter((d) => d.from <= t && t < d.to).map((d) => ({ id: d.id, kind: d.kind, pos: d.pos, left: (d.gone - t) * TICK }));
    w.rockets = []; w.grenades = [];
    for (const s of shots) {
      if (s.from > i) break;
      if (s.to < i) continue;
      const k = i - s.from, pos = three(s.cols, 0, k, 100), vel = three(s.cols, 3, k, 100), warps = s.cols[7][k], late = part * every * TICK;
      let at = add(pos, vel, late);
      if (i < s.to && s.cols[7][k + 1] === warps) at = lerp(pos, three(s.cols, 0, k + 1, 100), part);
      const shot = { id: s.id, owner: s.owner, pos: at, vel: len(vel) > 0.01 ? vel : [0, 0.01, 0], warps, flown: s.cols[6][k] / 100 };
      if (s.kind === 'grenade') w.grenades.push({ ...shot, fuse: 1 }); else w.rockets.push({ ...shot, ball: s.ball, soon: s.kind === 'rocket' ? ((splits.get(s.id + ':' + s.owner) ?? Infinity) - t) * TICK : undefined });
    }
  }
  /** The last entry at or before tick t. */
  function before(entries, t) {
    let low = 0, high = entries.length;
    while (low < high) { const mid = (low + high) >> 1; if (entries[mid][0] <= t) low = mid + 1; else high = mid; }
    return entries[low - 1];
  }
  let now = 0, next = 0;
  const film = {
    w, length: ticks * TICK,
    about: { type: String(r.type), limit: Number(r.limit) || 0, mode: r.mode === 'duel' ? 'duel' : 'bot', winner: Number.isInteger(r.winner) && players[r.winner] ? r.winner : null },
    get time() { return now * TICK; },
    get over() { return now >= ticks; },
    /** Move on by dt seconds. show(event) is called for each thing that happens, with the match as it stood just then. */
    advance(dt, show) {
      const to = Math.min(ticks, now + dt / TICK);
      for (; next < events.length && events[next][0] <= to; next++) { pose(events[next][0]); show(events[next][1]); }
      now = to;
      pose(now);
    },
    /** Jump to a time in seconds, without showing what happened on the way. */
    seek(seconds) {
      now = Math.max(0, Math.min(ticks, seconds / TICK));
      next = events.findIndex(([t]) => t > now);
      if (next < 0) next = events.length;
      pose(now);
    },
  };
  film.seek(0);
  next = 0;
  return film;
}
