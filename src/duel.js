// Two players over a network, with no networking in here: messages go out through send() and come in through receive().
// The host runs the real match. The guest sends commands, runs the same code ahead to show their own moves at once,
// then corrects itself whenever the host's version arrives. Messages may be lost, late or out of order.
import { createGame, stepGame, WEAPON_KEYS, CHARACTERS } from './game.js';
import { stepMatch } from './match.js';
import { MAP, setMap } from './arena.js';
import { eye, TICK, EYE, CENTRE } from './sim.js';
import { add, len, lerp, norm, flat } from './vec.js';

export const PROTOCOL = 24; // raise when messages change, so two different versions refuse to play
const SNAPSHOT_EVERY = 3; // ticks
const RESEND = 14; // recent commands repeated in every message, to ride out losses
const REMEMBER = 50; // ticks of history the host can look back through for a guest's shot
const MAX_AHEAD = 125; // ticks the guest may run ahead before waiting for the host

const MODES = ['ground', 'air', 'flip'];
const short = (key, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
const encode = (m) => JSON.stringify(m, short);

const packBody = (s) => [s.pos, s.vel, s.up, s.fwd, s.pitch, MODES.indexOf(s.mode), s.target, +s.held, Math.min(s.pressed, 99), Math.min(s.landed, 99), s.size, s.portal, s.pad, s.turns, +s.doubled, s.gate, +s.thrown];
const unpackBody = ([pos, vel, up, fwd, pitch, mode, target, held, pressed, landed, size, portal, pad, turns, doubled, gate, thrown]) =>
  ({ pos, vel, up, fwd, pitch, mode: MODES[mode], target, held: !!held, pressed, landed, size, portal, pad, turns, doubled: !!doubled, gate, thrown: !!thrown });
const packPlayer = (p) => [packBody(p.s), p.health, WEAPON_KEYS.indexOf(p.weapon), p.cool, p.dead, WEAPON_KEYS.map((k) => (p.owned[k] ? p.ammo[k] : -1)), p.frags, p.shots, p.balls, p.rest, CHARACTERS.indexOf(p.look), p.gates, p.deaths, +!!p.ready, p.barrels, p.reload, p.held];
const byWeapon = (f) => Object.fromEntries(WEAPON_KEYS.map((k, i) => [k, f(i)]));
const unpackPlayer = ([s, health, weapon, cool, dead, ammo, frags, shots, balls, rest, look, gates, deaths, ready, barrels, reload, held]) =>
  ({ s: unpackBody(s), health, weapon: WEAPON_KEYS[weapon], cool, dead, frags, deaths, ready: !!ready, barrels, reload, held, shots, balls, rest, look: CHARACTERS[look], gates, owned: byWeapon((i) => ammo[i] >= 0), ammo: byWeapon((i) => Math.max(0, ammo[i])) });

const packCommand = (c) => [c.n, c.forward, c.right, +c.jump + 2 * +c.fire + 4 * +!!c.alt + 8 * +!!c.ready, WEAPON_KEYS.indexOf(c.weapon), ...c.aim, c.pitch, c.turns, c.view];
const unpackCommand = ([n, forward, right, keys, weapon, x, y, z, pitch, turns, view]) =>
  ({ n, forward, right, jump: !!(keys & 1), fire: !!(keys & 2), alt: !!(keys & 4), ready: !!(keys & 8), weapon: WEAPON_KEYS[weapon] ?? null, aim: [x, y, z], pitch, turns, view });

/** A body part-way between two moments. Jumps across the map (portals, respawns) are not smoothed. */
export function between(a, b, t) {
  const from = eye(a), to = eye(b);
  if (a.turns !== b.turns || len(add(to, from, -1)) > 6) return b;
  const up = norm(lerp(a.up, b.up, t)), high = (b.mode === 'flip' ? EYE - CENTRE : EYE) * b.size;
  return { ...b, pos: add(lerp(from, to, t), up, -high), up, fwd: norm(flat(lerp(a.fwd, b.fwd, t), up)), pitch: a.pitch + (b.pitch - a.pitch) * t };
}

export function createHost(w, match, send) {
  let tick = 0, queue = [], newest = 0, done = 0, eventId = 0, events = [], spare = Infinity, spareFor = 0;
  const past = []; // where the host stood on recent ticks
  const host = {
    w, ping: 0, heard: 0,
    receive(text, now) {
      const m = JSON.parse(text);
      if (m.k !== 'c' || m.m !== match) return;
      host.heard = now;
      host.ping = m.p;
      events = events.filter(([id]) => id > m.e);
      for (const c of m.c) if (c[0] > newest) { newest = c[0]; queue.push(unpackCommand(c)); }
      if (queue.length > MAX_AHEAD) queue = queue.slice(-10);
    },
    /** Advance one tick with the host's own command. */
    step(cmd, tune) {
      // One guest command per tick. A late one is waited for; if a backlog lasts, catch up one at a time.
      let take = 1;
      spare = Math.min(spare, queue.length);
      if (++spareFor > 60) { if (spare > 2) take = 2; spare = Infinity; spareFor = 0; }
      const theirs = queue.splice(0, take);
      for (const c of theirs) { done = c.n; c.seen = { 0: host.seenAt(c.view) }; }
      const out = stepMatch(w, [cmd, theirs], TICK, tune);
      tick++;
      past.push(structuredClone(w.players[0].s));
      if (past.length > REMEMBER) past.shift();
      for (const e of out) events.push([++eventId, e]);
      if (events.length > 80) events = events.slice(-80);
      if (tick % SNAPSHOT_EVERY === 0) send(encode({
        k: 's', a: w.map, m: match, t: tick, n: done, p: w.players.map(packPlayer), e: events, i: w.pickups.map((p) => p.wait && +p.wait.toFixed(1) + 0.1),
        q: w.match, r: w.rockets.map((r) => [r.id, r.owner, r.pos, r.vel, r.ball, r.warps, r.flown, r.face]), g: w.grenades.map((g) => [g.id, g.owner, g.pos, g.vel, g.up, g.fuse, g.warps, g.face]),
        d: w.drops.map((d) => [d.id, d.kind, d.ammo, d.pos, d.left]),
      }));
      return out;
    },
    /** The host's body as the guest saw it, so a guest who aims at what is on their screen hits it. */
    seenAt(view) {
      const i = Math.max(0, Math.min(past.length - 1, view - (tick - past.length + 1))), a = past[Math.floor(i)], b = past[Math.ceil(i)];
      return a && b ? between(a, b, i - Math.floor(i)) : w.players[0].s;
    },
  };
  return host;
}

export function createGuest(send) {
  const ME = 1, w = createGame(['Host', 'You']);
  w.me = ME;
  let match = -1, n = 0, pending = [], latest = -1, seenEvent = 0, view = 0, arrived = 0, jitter = 0, wait = 6;
  let shots = [], exploded = new Set(), inbox = [];
  /** Is this blast or split one the player has already been shown? Their own computer may have got to it first. */
  const seen = ({ type, id }) => { const key = type + id, old = exploded.has(key); exploded.add(key); return old; };
  const sentAt = new Map();
  const guest = {
    w, ping: 0, heard: 0, ready: false, slip: [0, 0, 0],
    /** Take in a message. Returns what happened, for the view and sound. */
    receive(text, now, tune) {
      const m = JSON.parse(text);
      if (m.k !== 's' || m.m < match || (m.m === match && m.t <= latest)) return [];
      if (m.a !== w.map) { setMap(m.a); w.map = MAP; }
      const out = [];
      if (m.m !== match) {
        match = m.m; pending = []; latest = -1; seenEvent = 0; shots = []; exploded = new Set(); n = 0; sentAt.clear();
        view = m.t - wait; guest.ready = false;
        out.push({ type: 'start' });
      }
      if (latest >= 0) jitter += (Math.abs((now - arrived) / TICK - (m.t - latest)) - jitter) * 0.05;
      arrived = guest.heard = now;
      latest = m.t;
      if (sentAt.has(m.n)) guest.ping = Math.round((guest.ping || (now - sentAt.get(m.n)) * 1000) * 0.9 + (now - sentAt.get(m.n)) * 100);
      for (const k of sentAt.keys()) if (k <= m.n) sentAt.delete(k);
      const people = m.p.map(unpackPlayer);
      shots.push({ t: m.t, s: people[0].s });
      while (shots.length > 2 && shots[1].t < view) shots.shift();
      pending = pending.filter((c) => c.n > m.n);

      const before = w.players[ME].s;
      w.players.forEach((p, i) => Object.assign(p, people[i]));
      w.match = m.q ?? undefined;
      m.i.forEach((wait, i) => (w.pickups[i].wait = wait));
      w.rockets = m.r.map(([id, owner, pos, vel, ball, warps, flown, face]) => ({ id, owner, pos, vel, ball: ball ?? undefined, warps: warps ?? 0, flown: flown ?? 0, face }));
      w.grenades = m.g.map(([id, owner, pos, vel, up, fuse, warps, face]) => ({ id, owner, pos, vel, up, fuse, warps: warps ?? 0, face }));
      w.drops = m.d.map(([id, kind, ammo, pos, left]) => ({ id, kind, ammo, pos, left }));
      for (const c of pending) stepGame(w, [null, c], TICK, tune);
      place();

      // Keep looking exactly where the player points, and ease out any correction to where they stand.
      const after = w.players[ME].s, moved = add(eye(after), eye(before), -1);
      if (guest.ready && after.turns === before.turns && len(moved) < 4) {
        const fwd = flat(before.fwd, after.up);
        if (len(fwd) > 0.01) after.fwd = norm(fwd);
        after.pitch = before.pitch;
        guest.moved = moved;
        guest.slip = add(guest.slip, moved, -1);
      } else { guest.moved = null; guest.slip = [0, 0, 0]; }
      guest.ready = true;

      for (const [id, e] of m.e) {
        if (id <= seenEvent) continue;
        seenEvent = id;
        if (e.who === ME && ['shot', 'jump', 'double', 'pad', 'boost', 'portal', 'travel', 'land'].includes(e.type)) continue; // already shown
        if ((e.type === 'bounce' || e.type === 'warp') && e.owner === ME) continue;
        if ((e.type === 'explode' || e.type === 'split') && seen(e)) continue;
        out.push(e);
      }
      return out;
    },
    /** Run one tick of the player's own command now, before the host has seen it. */
    step(cmd, now, tune) {
      if (!guest.ready || pending.length >= MAX_AHEAD) return [];
      const s = w.players[ME].s;
      const c = { ...cmd, n: ++n, aim: s.fwd, pitch: s.pitch, turns: s.turns, view: +view.toFixed(1) };
      pending.push(c);
      inbox.push(c);
      sentAt.set(c.n, now);
      return stepGame(w, [null, c], TICK, tune).filter((e) => {
        if (e.type === 'explode' || e.type === 'split') return !seen(e);
        return (e.type !== 'bounce' && e.type !== 'warp') || e.owner === ME;
      });
    },
    /** Send new commands, once a frame. */
    flush() {
      if (!inbox.length) return;
      const repeat = pending.slice(-Math.max(RESEND, inbox.length));
      inbox = [];
      send(encode({ k: 'c', m: match, e: seenEvent, p: guest.ping, c: repeat.map(packCommand) }));
    },
    /** Move the opponent's clock on. They are shown slightly in the past so uneven arrivals don't make them stutter. */
    pass(dt) {
      wait += (Math.min(30, 5 + jitter * 2.5) - wait) * Math.min(1, dt);
      const behind = latest - view - wait;
      if (Math.abs(behind) > 40) view = latest - wait;
      else view += (dt / TICK) * (1 + Math.max(-0.2, Math.min(0.2, behind * 0.03)));
      const k = Math.exp(-dt * 14);
      guest.slip = guest.slip.map((v) => v * k);
      place();
    },
  };
  function place() {
    if (!shots.length) return;
    let i = shots.findIndex((q) => q.t >= view);
    if (i < 0) i = shots.length - 1;
    const b = shots[i], a = shots[i - 1] ?? b;
    w.players[0].s = b === a ? b.s : between(a.s, b.s, Math.max(0, Math.min(1, (view - a.t) / (b.t - a.t))));
  }
  return guest;
}
