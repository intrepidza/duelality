import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost, createGuest } from '../src/duel.js';
import { createGame, hurt } from '../src/game.js';
import { MAP, setMap } from '../src/arena.js';
import { spawn, eye, TICK, DEFAULTS } from '../src/sim.js';
import { add, len, norm, flat, dot, cross } from '../src/vec.js';

const idle = { forward: 0, right: 0, jump: false, fire: false };
/** Host and guest joined by a bad connection: lag one way in seconds, extra random lag, and a share of messages lost. */
function online({ lag = 0.05, jitter = 0.015, loss = 0.05, seed = 7, setup = () => {} } = {}) {
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const wire = [];
  let now = 10;
  const to = (f) => (text) => { if (rand() >= loss) wire.push([now + lag + rand() * jitter, f, text]); };
  const log = [], hostLog = [], jolts = [];
  const guest = createGuest(to((t) => net.host.receive(t, now)));
  const start = (match) => { const w = createGame(['A', 'B'], 5); setup(w); return createHost(w, match, to((t) => { log.push(...guest.receive(t, now, DEFAULTS)); if (guest.moved) jolts.push(len(guest.moved)); })); };
  const net = {
    guest, log, hostLog, jolts, rand, host: start(1), restart() { net.host = start(2); },
    /** Frames of two ticks each. hostPlays and guestPlays return commands. */
    run(seconds, hostPlays = () => idle, guestPlays = () => idle) {
      for (let f = 0; f < seconds / (2 * TICK); f++) {
        now += 2 * TICK;
        for (const m of wire.filter((m) => m[0] <= now)) { wire.splice(wire.indexOf(m), 1); m[1](m[2]); }
        guest.pass(2 * TICK);
        for (let i = 0; i < 2; i++) {
          hostLog.push(...net.host.step(hostPlays(net.host.w), DEFAULTS));
          log.push(...guest.step(guestPlays(guest.w), now, DEFAULTS));
        }
        guest.flush();
      }
    },
  };
  return net;
}
const put = (p, x, z, fwd) => (p.s = { ...spawn([x, z, -1]), fwd });
const face = (s, at) => { const d = add(at, eye(s), -1); s.fwd = norm(flat(d, s.up)); s.pitch = Math.asin(dot(norm(d), s.up)); };

test('the guest sees their own running and jumping at once, and the host agrees with it', () => {
  const net = online({ setup: (w) => put(w.players[1], 24, 14, [-1, 0, 0]) });
  net.run(1);
  const from = net.guest.w.players[1].s.pos;
  net.run(0.1, undefined, () => ({ ...idle, forward: 1 }));
  assert.ok(len(add(net.guest.w.players[1].s.pos, from, -1)) > 0.3, 'moved before the round trip was over');
  let t = 0;
  net.jolts.length = 0;
  net.run(6, undefined, (w) => { t++; const s = w.players[1].s; s.fwd = norm(flat(add(s.fwd, cross(s.up, s.fwd), 0.01), s.up)); return { ...idle, forward: 1, right: Math.sin(t / 60), jump: t % 90 < 5 }; });
  net.jolts.sort((a, b) => b - a);
  assert.ok(net.jolts[0] < 0.05, `largest correction ${net.jolts[0]} m`);
  net.run(2); // long enough to come down, should the run end on a forward pad
  assert.ok(len(add(net.guest.w.players[1].s.pos, net.host.w.players[1].s.pos, -1)) < 0.05);
});

test('a guest who aims at a running opponent on their own screen hits them', () => {
  const net = online({ setup: (w) => { put(w.players[0], 2, 18, [1, 0, 0]); put(w.players[1], 10, 6, [0, 0, 1]); w.players[1].owned.sniper = true; w.players[1].ammo.sniper = 20; w.players[1].weapon = 'sniper'; } });
  net.run(1);
  let shots = 0;
  // The host runs back and forth. The guest fires at the chest they can see.
  net.run(8, (w) => { const s = w.players[0].s; if (s.pos[0] > 14) s.fwd = [-1, 0, 0]; if (s.pos[0] < 4) s.fwd = [1, 0, 0]; w.players[0].health = 100; return { ...idle, forward: 1 }; }, (w) => {
    const [a, b] = w.players;
    face(b.s, add(a.s.pos, a.s.up, 1.1));
    return { ...idle, fire: true };
  });
  const fired = net.hostLog.filter((e) => e.type === 'shot' && e.who === 1), hits = fired.filter((e) => e.paths[0].hit === 0);
  shots = net.log.filter((e) => e.type === 'shot' && e.who === 1).length;
  assert.ok(fired.length >= 4);
  assert.equal(shots, fired.length, 'each shot is shown once');
  assert.ok(hits.length >= fired.length - 1, `${hits.length} of ${fired.length}`);
});

test('rockets, grenades and hits show once each on both sides', () => {
  let t = 0;
  const net = online({ setup: (w) => { put(w.players[0], 10, 16, [0, 0, -1]); put(w.players[1], 10, 6, [0, 0, 1]); for (const p of w.players) for (const k of ['rocket', 'grenade', 'plasma', 'shotgun']) { p.owned[k] = true; p.ammo[k] = 20; } } });
  net.run(1);
  const shoot = (w) => ({ ...idle, right: Math.sin(t++ / 200), fire: true, weapon: ['rocket', 'grenade', 'plasma', 'shotgun'][Math.floor(t / 400) % 4] });
  net.run(12, shoot, shoot);
  net.run(3.5);
  for (const type of ['explode', 'hurt', 'kill', 'spawn', 'pickup']) assert.equal(net.log.filter((e) => e.type === type).length, net.hostLog.filter((e) => e.type === type).length, type);
  const ids = net.log.filter((e) => e.type === 'explode').map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length > 15);
  assert.deepEqual(net.guest.w.players.map((p) => [p.frags, p.deaths, p.health]), net.host.w.players.map((p) => [p.frags, p.deaths, p.health]));
});

test('both sides settle on the same match after rough play on a bad line, and a new match starts clean', () => {
  const net = online({ lag: 0.11, jitter: 0.05, loss: 0.15 });
  const wild = () => { let c = idle; return (w) => { if (net.rand() < 0.03) c = { forward: 1, right: Math.floor(net.rand() * 3) - 1, jump: net.rand() < 0.4, fire: net.rand() < 0.5 }; return c; }; };
  net.run(40, wild(), wild());
  net.run(4);
  const [h, g] = [net.host.w, net.guest.w];
  for (const i of [0, 1]) assert.ok(len(add(h.players[i].s.pos, g.players[i].s.pos, -1)) < 0.05, `player ${i}`);
  assert.ok(net.guest.ping > 200 && net.guest.ping < 330, `ping ${net.guest.ping}`);
  net.restart();
  net.run(1);
  assert.ok(net.log.some((e) => e.type === 'start'));
  assert.deepEqual(g.players.map((p) => p.frags), [0, 0]);
  net.run(0.5, undefined, () => ({ ...idle, forward: 1 }));
  assert.ok(len(net.host.w.players[1].s.vel) > 1, 'the guest can move in the new match');
});

test('both sides of an online match show the same characters', () => {
  const net = online();
  net.host.w.players[0].look = 'pugil';
  net.host.w.players[1].look = 'slipstream';
  net.run(1);
  assert.deepEqual(net.guest.w.players.map((p) => p.look), ['pugil', 'slipstream']);
});

test('a gun dropped by the dead shows on both sides, and the guest can take it', () => {
  const net = online(), h = net.host.w, [a, b] = h.players;
  a.weapon = 'rocket'; a.owned.rocket = true; a.ammo.rocket = 6; a.dead = 0;
  hurt(h, a, b, 500, [0, 0, 0]); a.dead = 99;
  net.run(1);
  const [d] = net.guest.w.drops;
  assert.deepEqual([d.kind, d.ammo, d.id], ['rocket', 6, h.drops[0].id]); assert.ok(len(add(d.pos, h.drops[0].pos, -1)) < 0.02);
  b.s.pos = [...h.drops[0].pos];
  net.run(1);
  assert.equal(h.drops.length, 0); assert.equal(net.guest.w.drops.length, 0);
  assert.equal(net.guest.w.players[1].ammo.rocket, 6);
  assert.equal(net.log.filter((e) => e.type === 'pickup' && e.drop === d.id).length, 1);
});

test('a rocket that splits does so once on each side, with the same missiles', () => {
  const net = online({ setup: (w) => { put(w.players[0], -28, 12, [1, 0, 0]); put(w.players[1], -28, -12, [1, 0, 0]); for (const p of w.players) p.s.pitch = 0.05; for (const p of w.players) { p.owned.rocket = true; p.ammo.rocket = 20; p.weapon = 'rocket'; } } });
  net.run(1);
  const shoot = () => ({ ...idle, fire: true });
  net.run(4, shoot, shoot); net.run(3);
  for (const type of ['split', 'explode']) { const ids = (log) => log.filter((e) => e.type === type).map((e) => e.id).sort((a, b) => a - b); assert.deepEqual(ids(net.log), ids(net.hostLog)); assert.ok(ids(net.log).length > 5, type); }
});

test('a guest moves to the map the host plays', () => {
  try { const net = online({ setup: () => {} }); net.host.w.map = 'wide'; net.run(0.5); assert.equal(net.guest.w.map, 'wide'); assert.equal(MAP, 'wide'); } finally { setMap('tight'); }
});
