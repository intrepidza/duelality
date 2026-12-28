import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, hurt, WEAPONS } from '../src/game.js';
import { buildNav } from '../src/nav.js';
import { createBot } from '../src/bot.js';
import { field, normal, project, surfacePoint, portalPoint, PICKUPS, PORTAL_RADIUS, SPAWNS } from '../src/arena.js';
import { spawn, step, eye, surfaceOf, TICK, DEFAULTS } from '../src/sim.js';
import { add, len, dot, norm, flat } from '../src/vec.js';

const idle = { forward: 0, right: 0, jump: false, fire: false }, shoot = { ...idle, fire: true };
const place = (p, x, z, side, fwd) => Object.assign(p.s, spawn([x, z, side]), { fwd });
const duel = (gap = 8) => {
  const w = createGame(['A', 'B']);
  place(w.players[0], 6 + 4, 14, -1, [0, 0, -1]);
  place(w.players[1], 6 + 4, 14 - gap, -1, [0, 0, 1]);
  w.pickups = [];
  return w;
};
const run = (w, cmds, seconds, each) => { for (let i = 0; i < seconds / TICK; i++) { stepGame(w, cmds, TICK); each?.(w); } };

test('running is 20% faster on walls and back to normal on the roof', () => {
  const s = spawn([12, 14, -1]); s.fwd = [0, 0, 1];
  let wall = 0, roof = 0;
  for (let i = 0; i < 6 / TICK && !roof; i++) {
    step(s, { ...idle, forward: 1 }, TICK);
    const n = normal(s.pos);
    if (surfaceOf(n) === 'Wall') wall = Math.max(wall, len(s.vel));
    if (n[1] < -0.999) { for (let j = 0; j < 125; j++) { step(s, { ...idle, forward: 1 }, TICK); if (normal(s.pos)[1] > -0.8) break; roof = len(s.vel); } }
  }
  assert.ok(Math.abs(wall - 12) < 0.1, `wall ${wall}`);
  assert.ok(Math.abs(roof - 10) < 0.3, `roof ${roof}`);
});

test('every gun and health pickup, and every spawn, is on flat red or blue', () => {
  for (const p of [...PICKUPS, ...SPAWNS.map(([x, z, side]) => ({ x, z, side }))]) {
    const n = normal(surfacePoint(p));
    assert.ok(n[1] * -p.side > 0.97, JSON.stringify(p));
  }
});

test('machine gun wears down a target in front', () => {
  const w = duel(); run(w, [shoot, idle], 1);
  assert.ok(w.players[1].health < 60 && w.players[1].health > 0, `${w.players[1].health}`);
  assert.equal(w.players[0].ammo.machine, 90);
});
test('sniper: 70 to the body, a headshot kills', () => {
  for (const [pitch, left] of [[-0.09, 30], [0, 0]]) {
    const w = duel(), a = w.players[0];
    Object.assign(a, { weapon: 'sniper' }); a.owned.sniper = true; a.ammo.sniper = 5; a.s.pitch = pitch;
    stepGame(w, [shoot, idle], TICK);
    assert.equal(w.players[1].health, left);
  }
});
test('rocket: direct hit kills and scores, a near miss splashes', () => {
  for (const [pitch, check] of [[-0.05, (w) => w.players[0].frags === 1], [-0.38, (w) => w.players[1].health < 95 && w.players[1].health > 0]]) {
    const w = duel(), a = w.players[0];
    a.weapon = 'rocket'; a.owned.rocket = true; a.ammo.rocket = 1; a.s.pitch = pitch;
    run(w, [shoot, idle], 0.5);
    assert.ok(check(w), JSON.stringify([w.players[0].frags, w.players[1].health]));
  }
});
test('rocket splash throws an enemy away from the blast, off the ground', () => {
  const w = duel(), [a, b] = w.players;
  a.weapon = 'rocket'; a.owned.rocket = true; a.ammo.rocket = 1; a.s.pitch = -0.38;
  const z = b.s.pos[2]; let lift = 0;
  run(w, [shoot, idle], 0.3); run(w, [idle, idle], 1, () => (lift = Math.max(lift, field(b.s.pos))));
  assert.ok(b.health > 0);
  assert.ok(z - b.s.pos[2] > 4, `thrown ${z - b.s.pos[2]}`);
  assert.ok(lift > 0.5 && lift < 5, `lift ${lift}`);
  assert.equal(surfaceOf(normal(b.s.pos)), 'Floor');
});
test('grenades bounce, stay on the side they were thrown on, and go off when the fuse ends', () => {
  for (const side of [-1, 1]) {
    const w = createGame(['A']), a = w.players[0]; w.pickups = [];
    place(a, 10, 14, side, [0, 0, -1]);
    a.weapon = 'grenade'; a.owned.grenade = true; a.ammo.grenade = 1;
    let bounces = 0, boom = 0, t = 0, y = [];
    run(w, [shoot], 3, () => { t += TICK; for (const e of w.events) { if (e.type === 'bounce') bounces++; if (e.type === 'explode') boom = t; } if (w.grenades[0]) { y.push(w.grenades[0].pos[1] * side); assert.ok(field(w.grenades[0].pos) > 0); } });
    assert.ok(bounces >= 2, `bounces ${bounces}`);
    assert.ok(Math.abs(boom - 2.5) < 0.05, `boom ${boom}`);
    assert.ok(Math.min(...y) > -1, 'crossed over');
  }
});
test('a grenade that touches an enemy goes off at once', () => {
  const w = duel(6), [a, b] = w.players;
  a.weapon = 'grenade'; a.owned.grenade = true; a.ammo.grenade = 1; a.s.pitch = -0.1;
  run(w, [shoot, idle], 0.6);
  assert.equal(a.frags, 1);
});
test('portals: run into either one and come out of the other at the same speed, once', () => {
  for (const i of [0, 1]) {
    const s = spawn([i ? -28 : 28, 0, -1]); s.pos = project([i ? -36 : 36, -5.5, 0.4], 6); s.up = normal(s.pos); s.fwd = norm(flat([0, 1, 0], s.up));
    let n = 0, before = 0;
    for (let k = 0; k < 1.2 / TICK; k++) {
      const v = len(s.vel);
      if (step(s, { ...idle, forward: 1 }, TICK) === 'portal') { n++; before = v; assert.ok(s.pos[0] * (i ? -1 : 1) < -36); assert.ok(Math.abs(len(s.vel) - v) < 0.5); assert.ok(s.fwd[1] > 0.8, 'still heading up'); assert.ok(dot(s.up, normal(s.pos)) > 0.95); }
    }
    assert.equal(n, 1); assert.ok(before > 5);
  }
});
test('characters scale: a bigger body is hit where a small one is missed', () => {
  for (const [size, hit] of [[1, false], [1.8, true]]) {
    const w = duel(), [a, b] = w.players, tune = { ...DEFAULTS, size };
    stepGame(w, [idle, idle], TICK, tune);
    a.weapon = 'sniper'; a.owned.sniper = true; a.ammo.sniper = 1;
    // Aim a fixed 2.5 m above the target's feet.
    const d = add(add(b.s.pos, [0, 2.5, 0]), eye(a.s), -1); a.s.pitch = Math.asin(d[1] / len(d));
    stepGame(w, [shoot, idle], TICK, tune);
    assert.equal(b.health < 100, hit);
  }
});
test('walls stop bullets', () => {
  const w = createGame(['A', 'B']); w.pickups = [];
  place(w.players[0], 10, 2, -1, [-1, 0, 0]); place(w.players[1], -10, 2, -1, [1, 0, 0]);
  run(w, [shoot, idle], 1);
  assert.equal(w.players[1].health, 100);
});
test('rocket jumps go higher than a jump but always return to the same side', () => {
  for (const side of [-1, 1]) {
    const w = createGame(['A']), a = w.players[0]; w.pickups = [];
    place(a, 10, 7, side, [0, 0, 1]);
    let top = 0;
    for (let shot = 0; shot < 3; shot++) {
      Object.assign(a, { weapon: 'rocket', health: 100, cool: 0 }); a.owned.rocket = true; a.ammo.rocket = 9; a.s.pitch = -1.5;
      run(w, [{ ...shoot, jump: true }], 0.75, () => { if (a.s.mode === 'air') top = Math.max(top, 7 - Math.abs(a.s.pos[1])); assert.ok(field(a.s.pos) > -0.05); });
    }
    run(w, [idle], 3);
    assert.ok(top > 2.5, `height ${top}`);
    assert.equal(surfaceOf(normal(a.s.pos)), side < 0 ? 'Floor' : 'Roof');
  }
});
test('health heals 25, is left alone at full health, and comes back', () => {
  const w = createGame(['A']), a = w.players[0], item = w.pickups.find((p) => p.kind === 'health');
  place(a, item.x, item.z, item.side, [1, 0, 0]);
  stepGame(w, [idle], TICK); assert.equal(item.wait, 0);
  a.health = 50; stepGame(w, [idle], TICK); assert.equal(a.health, 75); assert.ok(item.wait > 14);
  run(w, [idle], 15.1); assert.equal(a.health, 100);
});
test('dying resets the loadout after respawn', () => {
  const w = duel(), [a, b] = w.players; b.owned.rocket = true;
  hurt(w, b, a, 500, [0, 0, 0]); assert.equal(a.frags, 1);
  run(w, [idle, idle], 2.1); assert.equal(b.health, 100); assert.equal(b.owned.rocket, false);
});

const nav = buildNav();
test('bots fight each other for five minutes using every surface, gun and pad', () => {
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const w = createGame(['A', 'B'], 3), bots = [createBot(nav, 'normal', rnd), createBot(nav, 'normal', rnd)];
  const on = {}, count = {}; let still = 0, worst = 0;
  for (let i = 0; i < 300 / TICK; i++) {
    stepGame(w, w.players.map((p) => bots[p.id](w, p, TICK)), TICK);
    for (const e of w.events) { const k = e.type + (e.weapon ? ':' + e.weapon : e.kind ? ':' + e.kind : ''); count[k] = (count[k] || 0) + 1; }
    const a = w.players[0];
    const sf = surfaceOf(normal(a.s.pos)); on[sf] = (on[sf] || 0) + 1;
    still = !a.dead && len(a.s.vel) < 1 ? still + TICK : 0; worst = Math.max(worst, still);
    for (const p of w.players) assert.ok(p.s.pos.every(Number.isFinite) && field(p.s.pos) > -0.05);
  }
  console.log(JSON.stringify({ count, on, worst: worst.toFixed(2), frags: w.players.map((p) => p.frags), nodes: nav.size }));
  for (const k of ['shot:machine', 'shot:rocket', 'shot:sniper', 'pickup:health', 'pickup:rocket', 'pickup:sniper', 'shot:grenade', 'pickup:grenade', 'pad']) assert.ok(count[k] > 0, k);
  assert.ok(on.Floor && on.Roof && on.Wall);
  assert.ok(worst < 1.5, `stood still ${worst}`);
});
test('the bot hunts down a player who stands still', () => {
  const w = createGame(['A', 'B'], 2), bot = createBot(nav, 'normal', () => 0.4);
  for (let i = 0; i < 40 / TICK && !w.players[1].frags; i++) stepGame(w, [idle, bot(w, w.players[1], TICK)], TICK);
  assert.ok(w.players[1].frags > 0);
});
test('the bot takes the portal when it is the quick way to a player at the other end', () => {
  const w = createGame(['A', 'B'], 2), bot = createBot(nav, 'normal', () => 0.4); w.pickups = [];
  place(w.players[0], -31, 0, -1, [1, 0, 0]); place(w.players[1], 31, 0, -1, [1, 0, 0]);
  let used = false;
  for (let i = 0; i < 5 / TICK && !used; i++) { stepGame(w, [idle, bot(w, w.players[1], TICK)], TICK); used = w.events.some((e) => e.type === 'portal' && e.who === 1); }
  assert.ok(used);
});
