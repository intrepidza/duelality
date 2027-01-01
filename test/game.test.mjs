import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, dress, freshStart, isMissile, CLUSTER, stepGame, hurt, DROP_STAY, ballRadius, WEAPONS, CHARACTERS } from '../src/game.js';
import { buildNav } from '../src/nav.js';
import { createBot } from '../src/bot.js';
import { setMap, field, normal, project, surfacePoint, portalPoint, PADS, PAD_RADIUS, BOOSTS, PICKUPS, PORTAL_RADIUS, SPAWNS } from '../src/arena.js';
import { spawn, step, eye, viewDir, surfaceOf, TICK, DEFAULTS } from '../src/sim.js';
import { add, len, dot, norm, flat } from '../src/vec.js';

const idle = { forward: 0, right: 0, jump: false, fire: false }, shoot = { ...idle, fire: true };
// A bot that always rolls the same number can circle one spot for ever, so it gets a fixed but varied row of them.
const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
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
  assert.ok(Math.abs(wall - DEFAULTS.speed * 1.2) < 0.1, `wall ${wall}`);
  assert.ok(Math.abs(roof - DEFAULTS.speed) < 0.8, `roof ${roof}`);
});

test('every gun and health pickup, and every spawn, is on flat red or blue', () => {
  for (const p of [...PICKUPS, ...SPAWNS.map(([x, z, side]) => ({ x, z, side }))]) {
    const n = normal(surfacePoint(p));
    assert.ok(n[1] * -p.side > 0.97, JSON.stringify(p));
  }
});

test('pads and pickups never overlap', () => {
  const spots = [...PADS, ...BOOSTS].map((p) => ({ ...p, r: PAD_RADIUS })).concat(PICKUPS.map((p) => ({ ...p, r: 0.9 })));
  spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => { if (a.side === b.side) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > a.r + b.r, JSON.stringify([a, b])); }));
});
test('machine gun wears down a target in front', () => {
  const w = duel(); run(w, [shoot, idle], 1);
  assert.ok(w.players[1].health < 60 && w.players[1].health > 0, `${w.players[1].health}`);
});
test('the machine gun starts 20% slower, reaches 20% faster after five seconds, and starts over when released', () => {
  const w = createGame(['A']), a = w.players[0], old = 1 / 0.104, fired = (s) => { const from = a.shots; run(w, [shoot], s); return (a.shots - from) / s; };
  const first = fired(0.5); assert.ok(first / old > 0.75 && first / old < 1.05, `${first / old}`);
  run(w, [shoot], 1.75); const middle = fired(0.5); assert.ok(Math.abs(middle / old - 1) < 0.1, `${middle / old}`);
  run(w, [shoot], 2.3); const last = fired(5); assert.ok(Math.abs(last / old - 1.2) < 0.02, `${last / old}`);
  run(w, [idle], 0.1); assert.equal(a.held, 0); run(w, [shoot], 0.02);
  const again = fired(1); assert.ok(again / old < 0.95, `${again / old}`);
});
test('a grenade reaches nine metres, twice as far as before, and weaker further out', () => {
  const at = (gap) => { const w = duel(), [a, b] = w.players; b.s.pos = [-28, -7, 12]; b.s.pos = [...project(b.s.pos)]; b.s.up = normal(b.s.pos); const c = add(b.s.pos, b.s.up, 0.5);
    w.grenades.push({ id: 9, owner: 0, pos: add(c, [1, 0, 0], gap), vel: [0, 0, 0], up: [0, 1, 0], fuse: 0.001, face: a.s.fwd }); stepGame(w, [idle, idle], TICK); return 100 - b.health; };
  const near = at(3), far = at(8), out = at(10.5); assert.ok(near > far && far > 5, `${near} ${far}`); assert.equal(out, 0);
});
test('the machine gun never runs out', () => {
  const w = duel(), [a, b] = w.players; b.dead = 99; run(w, [shoot, idle], 25);
  assert.ok(a.shots > 200, `${a.shots}`); assert.equal(a.weapon, 'machine');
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
test('every kind of shot flies through a portal and keeps the direction it was aimed', () => {
  for (const end of [1, -1]) for (const k of Object.keys(WEAPONS)) {
    const w = createGame(['A', 'B']), [a, b] = w.players; w.pickups = [];
    // Just in front of one portal, aiming at it a little to one side. The target waits outside the other one.
    a.s.pos = [end * 35, -a.s.size * 1.6, 0.3]; a.s.up = [0, 1, 0]; a.s.fwd = norm([end, 0, 0.12]); a.s.pitch = 0; a.s.mode = 'air';
    place(b, end * 20, -28, -1, [1, 0, 0]);
    give(a, k, 5);
    let out = null;
    b.dead = 99;
    stepGame(w, [shoot, idle], TICK);
    const aim = viewDir(a.s);
    const path = w.events.find((e) => e.type === 'shot').paths?.[0];
    if (path) {
      assert.ok(path.via, k); assert.ok(path.via[1][0] * end < -37, k);
      out = norm(add(path.to, path.via[1], -1));
      if (k === 'sniper') assert.ok(Math.abs(path.via[1][2] - path.via[0][2]) < 0.05 && Math.abs(path.via[1][1] - path.via[0][1]) < 0.05, 'same spot in the other portal');
    } else {
      let exits = 0;
      for (let i = 0; i < 40; i++) { stepGame(w, [idle, idle], TICK); for (const e of w.events) if (e.type === 'warp') { exits++; out = norm([...w.rockets, ...w.grenades][0].vel); } }
      assert.equal(exits, 1, k);
      assert.ok([...w.rockets, ...w.grenades][0].pos[0] * end < -29, k);
    }
    assert.ok(dot(out, aim) > (k === 'grenade' ? 0.95 : 0.99), `${k} ${out}`);
  }
});
test('a sniper shot through a portal hits a player waiting beyond the other one', () => {
  const w = createGame(['A', 'B']), [a, b] = w.players; w.pickups = [];
  a.s.mode = b.s.mode = 'air';
  Object.assign(a.s, { pos: [36, -2.2, 0], up: [0, 1, 0], fwd: [1, 0, 0], pitch: 0 });
  Object.assign(b.s, { pos: [-34, -1.5, 0], up: [0, 1, 0], fwd: [1, 0, 0], pitch: 0 });
  give(a, 'sniper', 1); stepGame(w, [shoot, idle], TICK);
  assert.ok(b.health <= 30);
});
test('double jump: one extra jump in the air on every surface, and always back to the side you left', () => {
  const press = { ...idle, jump: true };
  for (const [x, z, side] of [[10, 14, -1], [10, 14, 1]]) {
    const leap = (times) => { // presses `times` times, 0.3 s apart
      const s = spawn([x, z, side]), seen = []; let top = 0, t = 0;
      do { const k = t / 0.3, e = step(s, k < times && k % 1 < 0.1 ? press : idle, TICK); if (e) seen.push(e); top = Math.max(top, field(s.pos)); t += TICK; } while (s.mode !== 'ground' && t < 5);
      assert.equal(surfaceOf(normal(s.pos)), side < 0 ? 'Floor' : 'Roof');
      return { top, seen: seen.join() };
    };
    const one = leap(1), two = leap(2), three = leap(3);
    assert.equal(one.seen, 'jump,land'); assert.equal(two.seen, 'jump,double,land'); assert.equal(three.seen, two.seen);
    assert.ok(two.top > one.top * 1.7 && two.top < 4, `${one.top} ${two.top}`);
  }
});
test('a press just before landing is still a hop, and gives the double jump back', () => {
  const s = spawn([10, 14, -1]), seen = []; let last = false;
  for (let t = 0; t < 2; t += TICK) {
    const near = s.mode === 'air' && dot(s.vel, s.up) < 0 && field(s.pos) < 0.5;
    const jump = !last && (t === 0 || near); last = jump || (near && last);
    const e = step(s, { ...idle, jump }, TICK); if (e) seen.push(e);
  }
  assert.ok(!seen.includes('double'), seen.join()); assert.ok(seen.filter((e) => e === 'jump').length >= 3);
  while (s.mode === 'ground' || s.pressed < 0.2) step(s, { ...idle, jump: s.mode === 'ground' }, TICK);
  assert.equal(step(s, { ...idle, jump: true }, TICK), 'double');
});
test('forward pads throw you on to the middle of the wall they face, where you stay on your feet', () => {
  for (const pad of BOOSTS) for (const off of [-1, 0, 1]) for (const forward of [0, 1]) {
    const s = spawn([pad.x, pad.z + off, pad.side]); s.fwd = [...pad.dir];
    let hits = 0, landed = null;
    for (let t = 0; t < 2 && !landed; t += TICK) {
      const e = step(s, { ...idle, forward }, TICK);
      if (e === 'boost') hits++;
      if (e === 'land') landed = [...s.pos];
      assert.ok(field(s.pos) > -0.05 && field(eye(s)) > 0.25);
    }
    assert.equal(hits, 1); assert.ok(landed, 'landed');
    assert.ok(landed[2] * pad.dir[2] > 28 && Math.abs(landed[1]) < 2.5, `landed at ${landed}`);
    assert.equal(surfaceOf(normal(s.pos)), 'Wall');
    for (let t = 0; t < 2; t += TICK) step(s, idle, TICK); // let go of the keys and you stop there
    assert.equal(surfaceOf(normal(s.pos)), 'Wall'); assert.equal(s.mode, 'ground'); assert.ok(len(s.vel) < 0.1 && !s.thrown);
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
const give = (p, weapon, ammo) => { p.weapon = weapon; p.owned[weapon] = true; p.ammo[weapon] = ammo; };
test('shotgun: deadly up close, weak far away, and one hit event per blast', () => {
  const dealt = (gap) => { const w = duel(gap), [a, b] = w.players; give(a, 'shotgun', 5); a.s.pitch = -0.1; stepGame(w, [shoot, idle], TICK); assert.ok(w.events.filter((e) => e.type === 'hurt').length <= 1); assert.equal(a.ammo.shotgun, 4); return 100 - b.health; };
  assert.ok(dealt(3) >= 64, `close ${dealt(3)}`);
  assert.ok(dealt(20) <= 32, `far ${dealt(20)}`);
});
test('shotgun: two quick shots, then a reload counted from the last', () => {
  const w = duel(), [a] = w.players, at = []; give(a, 'shotgun', 9); w.players[1].dead = 99;
  for (let i = 0; i < 2 / TICK; i++) { stepGame(w, [shoot, idle], TICK); if (w.events.some((e) => e.type === 'shot')) at.push(i * TICK); }
  assert.equal(at.length, 4, `${at}`); assert.equal(a.ammo.shotgun, 5);
  assert.ok(at[1] - at[0] < 0.21); assert.ok(Math.abs(at[2] - at[1] - 0.9) < 0.03, `${at}`);
  // One shot alone: both barrels are back after the reload.
  run(w, [idle, idle], 1); stepGame(w, [shoot, idle], TICK); assert.equal(a.barrels, 1); run(w, [idle, idle], 0.92); assert.equal(a.barrels, 0);
});
test('plasma: four balls that grow, two seconds to recharge, then four more', () => {
  const w = duel(), a = w.players[0], shots = []; let t = 0;
  give(a, 'plasma', 20); a.s.pitch = 0.4;
  run(w, [shoot, idle], 4, () => { t += TICK; for (const e of w.events) if (e.type === 'shot') shots.push([t, e.ball]); });
  assert.deepEqual(shots.slice(0, 8).map((s) => s[1]), [1, 2, 3, 4, 1, 2, 3, 4]);
  assert.ok(Math.abs(shots[4][0] - shots[3][0] - 2) < 0.02, `recharge ${shots[4][0] - shots[3][0]}`);
  assert.ok(shots[3][0] - shots[0][0] < 1);
});
test('plasma: each ball hurts more than the last, and other guns work while it recharges', () => {
  const w = duel(5), [a, b] = w.players, damage = [];
  give(a, 'plasma', 20); a.s.pitch = -0.12;
  for (let i = 0; i < 4; i++) { b.health = 100; place(b, 10, 9, -1, [0, 0, 1]); stepGame(w, [shoot, idle], TICK); run(w, [idle, idle], 0.35); damage.push(100 - b.health); }
  assert.deepEqual(damage, WEAPONS.plasma.balls.map((x) => x.damage));
  const before = a.shots; run(w, [{ ...shoot, weapon: 'machine' }, idle], 0.5);
  assert.ok(a.shots > before); assert.equal(a.weapon, 'machine');
});
test('the machine gun and portal gun are never pickups, and every other gun has one on the floor and one on the roof', () => {
  for (const k of Object.keys(WEAPONS)) assert.deepEqual(PICKUPS.filter((p) => p.kind === k).map((p) => p.side), ['machine', 'gate'].includes(k) ? [] : [-1, 1], k);
});
test('walls stop bullets', () => {
  const w = createGame(['A', 'B']); w.pickups = [];
  place(w.players[0], 10, 2, -1, [-1, 0, 0]); place(w.players[1], -10, 2, -1, [1, 0, 0]);
  run(w, [shoot, idle], 1);
  assert.equal(w.players[1].health, 100);
});
const rocketJump = (at, jump, pitch = -1.4, late = 2) => {
  const w = createGame(['A']), a = w.players[0]; w.pickups = [];
  place(a, ...at); give(a, 'rocket', 5); a.s.pitch = pitch;
  const seen = { a, top: 0, flipped: false };
  for (let i = 0; i < 700; i++) {
    stepGame(w, [{ ...idle, jump: jump && i < 3, fire: i === late }], TICK);
    seen.flipped ||= a.s.mode === 'flip';
    if (!seen.flipped) seen.top = Math.max(seen.top, 7 - Math.abs(a.s.pos[1]));
    if (i > 40 && a.s.mode === 'ground') break;
  }
  seen.on = surfaceOf(normal(a.s.pos));
  return seen;
};
test('a rocket jump lands on the opposite side, standing upright there, and a rocket without a jump does not', () => {
  for (const side of [-1, 1]) {
    const at = [10, 7, side, [0, 0, 1]], there = side < 0 ? 'Roof' : 'Floor';
    const across = rocketJump(at, true), stay = rocketJump(at, false);
    assert.equal(across.on, there); assert.ok(across.flipped);
    assert.ok(across.a.s.up[1] * side > 0.9, `${across.a.s.up}`);
    assert.notEqual(stay.on, there); assert.ok(!stay.flipped && stay.top > 4, `${stay.top}`);
  }
});
test('a rocket jump still gets across with the rocket up to 0.15 seconds after the jump', () => {
  for (const late of [0, 6, 12, 18]) assert.equal(rocketJump([10, 7, -1, [0, 0, 1]], true, -1.35, late).on, 'Roof', `${late}`);
});
test('a rocket jump costs about a fifth of your health', () => {
  const { a } = rocketJump([10, 7, -1, [0, 0, 1]], true);
  assert.ok(a.health >= 70 && a.health <= 85, `${a.health}`);
});
test('a rocket jump from a wall lands on the floor or roof', () => {
  const w = createGame(['A']), a = w.players[0]; w.pickups = [];
  place(a, 14, 14, -1, [1, 0, 0]);
  for (let i = 0; i < 400 && Math.abs(normal(a.s.pos)[1]) > 0.1; i++) stepGame(w, [{ ...idle, forward: 1 }], TICK);
  assert.equal(surfaceOf(normal(a.s.pos)), 'Wall');
  a.s.vel = [0, 0, 0]; give(a, 'rocket', 5); a.s.pitch = -1.5;
  for (let i = 0; i < 700; i++) { stepGame(w, [{ ...idle, jump: i < 3, fire: i === 2 }], TICK); if (i > 40 && a.s.mode === 'ground') break; }
  assert.notEqual(surfaceOf(normal(a.s.pos)), 'Wall');
});
test('picking up a gun adds it without putting it in your hands', () => {
  const w = createGame(['A']), a = w.players[0], item = w.pickups.find((p) => p.kind === 'rocket');
  a.s.pos = [...item.pos]; stepGame(w, [idle], TICK);
  assert.ok(a.owned.rocket && a.ammo.rocket); assert.equal(a.weapon, 'machine');
  stepGame(w, [{ ...idle, weapon: 'rocket' }], TICK); assert.equal(a.weapon, 'rocket');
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
  hurt(w, b, a, 500, [0, 0, 0]); assert.equal(a.frags, 1); assert.deepEqual([a.deaths, b.deaths], [0, 1]);
  run(w, [idle, idle], 2.1); assert.equal(b.health, 100); assert.equal(b.owned.rocket, false);
});

test('dying drops the gun in hand with its ammo, on the surface below, for anyone to take', () => {
  const w = duel(), [a, b] = w.players;
  give(b, 'rocket', 4); b.ammo.sniper = 3; b.owned.sniper = true;
  w.events = []; hurt(w, b, a, 500, [0, 0, 0]);
  assert.equal(w.drops.length, 1);
  const [d] = w.drops; assert.equal(d.kind, 'rocket'); assert.equal(d.ammo, 4); assert.ok(Math.abs(field(d.pos)) < 0.02);
  assert.equal(w.events.find((e) => e.type === 'kill').drop, d.id);
  a.s.pos = add(d.pos, normal(d.pos), 0.01); stepGame(w, [idle, idle], TICK);
  assert.equal(a.ammo.rocket, 4); assert.equal(w.drops.length, 0); assert.equal(a.weapon, 'machine');
  assert.equal(w.events.filter((e) => e.type === 'pickup' && e.drop === d.id).length, 1);
});
test('a machine gun, portal gun or empty gun is not dropped, and a drop goes away in time or at a new match', () => {
  for (const [gun, ammo] of [['machine', 1], ['gate', 1], ['rocket', 0]]) { const w = duel(), [a, b] = w.players; give(b, gun, ammo); hurt(w, b, a, 500, [0, 0, 0]); assert.equal(w.drops.length, 0, gun); }
  const w = duel(), [a, b] = w.players; give(b, 'sniper', 5); hurt(w, b, a, 500, [0, 0, 0]); a.s.pos = [...w.players[0].s.pos];
  a.ammo.sniper = WEAPONS.sniper.max; a.owned.sniper = true; b.dead = 99; // full, so it is left lying
  run(w, [idle, idle], DROP_STAY - 0.1); assert.equal(w.drops.length, 1); run(w, [idle, idle], 0.2); assert.equal(w.drops.length, 0);
  b.dead = 0; give(b, 'sniper', 5); hurt(w, b, a, 500, [0, 0, 0]); assert.equal(w.drops.length, 1); freshStart(w); assert.equal(w.drops.length, 0);
});
test('a gun dropped by someone killed in the air falls to the surface they were falling towards', () => {
  const w = duel(), [a, b] = w.players; give(b, 'plasma', 7);
  b.s.pos = add(b.s.pos, b.s.up, 6); b.s.mode = 'air'; hurt(w, b, a, 500, [0, 0, 0]);
  assert.ok(Math.abs(field(w.drops[0].pos)) < 0.02 && w.drops[0].pos[1] < 0);
});

const lob = (split, extra = {}) => { // a rocket down the length of the arena
  const w = duel(), a = w.players[0]; w.players[1].s.pos = [0, -7, -20]; place(a, -28, 12, -1, [1, 0, 0]); give(a, 'rocket', 3); a.s.pitch = 0.05; Object.assign(a, extra);
  const from = eye(a.s), seen = []; let at = null, most = 0;
  stepGame(w, [shoot, idle], TICK, { ...DEFAULTS, split });
  for (let i = 0; i < 3 / TICK && w.rockets.length; i++) { for (const e of stepGame(w, [idle, idle], TICK, { ...DEFAULTS, split })) { seen.push(e); if (e.type === 'split') at = len(add(e.pos, from, -1)); } most = Math.max(most, w.rockets.length); }
  return { w, seen, at, most };
};
test('a rocket splits into ten missiles once it has flown the set distance, and only once', () => {
  for (const far of [10, 20, 30]) {
    const { seen, at, most } = lob(far);
    assert.ok(Math.abs(at - far) < 1, `${far}: ${at}`); assert.equal(most, 10);
    assert.equal(seen.filter((e) => e.type === 'split').length, 1); assert.equal(seen.filter((e) => e.type === 'explode' && isMissile(e)).length, 10);
    assert.equal(seen.filter((e) => e.type === 'explode' && !isMissile(e)).length, 0);
  }
  assert.equal(lob(70).seen.filter((e) => e.type === 'split').length, 0);
});
test('each missile does 20 to a player it hits, nothing to one it lands beside, and five hits do what one rocket does', () => {
  const missile = (aside, k = 1) => {
    const w = duel(), [a, b] = w.players, to = add(add(b.s.pos, b.s.up, 1.3), [aside, 0, 0]), dir = [0, 0, Math.sign(b.s.pos[2] - a.s.pos[2])];
    for (let i = 0; i < k; i++) w.rockets.push({ id: CLUSTER.ids * (i + 1) + 2, owner: 0, pos: add(to, dir, -3), vel: dir.map((v) => v * 28), flown: 30, face: a.s.fwd });
    run(w, [idle, idle], 3); return [b.health, a.frags];
  };
  assert.deepEqual(missile(0), [80, 0]); assert.deepEqual(missile(1.5), [100, 0]); assert.equal(missile(0, 5)[1], 1);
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
  for (const k of ['shot:machine', 'shot:rocket', 'shot:sniper', 'pickup:health', 'pickup:rocket', 'pickup:sniper', 'shot:grenade', 'pickup:grenade', 'shot:shotgun', 'pickup:shotgun', 'shot:plasma', 'pickup:plasma', 'pad']) assert.ok(count[k] > 0, k);
  assert.ok(on.Floor && on.Roof && on.Wall);
  assert.ok(worst < 1.5, `stood still ${worst}`);
});
test('the bot hunts down a player who stands still', () => {
  const w = createGame(['A', 'B'], 2), bot = createBot(nav, 'normal', seeded(5));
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

test('every part of both maps is joined up for the bots, and they fight on the tight one on every surface', () => {
  try {
    for (const map of ['wide', 'tight']) {
      setMap(map);
      const nav = buildNav();
      for (const from of SPAWNS) { const trips = nav.from(surfacePoint({ x: from[0], z: from[1], side: from[2] })); for (const p of [...PICKUPS, ...PADS]) assert.ok(trips.time(surfacePoint(p)) < 20, `${map} ${from} ${p.x},${p.z}`); }
      if (map === 'wide') continue;
      const w = createGame(['A', 'B'], 3), bots = [0, 1].map(() => createBot(nav, 'hard')), on = {};
      assert.equal(w.map, 'tight');
      for (let i = 0; i < 90 / TICK; i++) { stepGame(w, w.players.map((p, k) => bots[k](w, p, TICK)), TICK); for (const p of w.players) { on[surfaceOf(normal(p.s.pos))] = 1; assert.ok(field(p.s.pos) > -0.05); } }
      assert.deepEqual(Object.keys(on).sort(), ['Floor', 'Roof', 'Wall']); assert.ok(w.players[0].frags + w.players[1].frags > 2);
    }
  } finally { setMap('tight'); }
});
test('every character turns up on either side, and two players never share one', () => {
  const seen = [new Set(), new Set()];
  for (let seed = 1; seed <= 100; seed++) {
    const [a, b] = createGame(['A', 'B'], seed).players;
    assert.notEqual(a.look, b.look);
    seen[0].add(a.look); seen[1].add(b.look);
  }
  for (const s of seen) assert.deepEqual([...s].sort(), [...CHARACTERS].sort());
});
test('players get the character they chose, and anyone without a choice looks different', () => {
  const looks = (wants, seed = 1) => createGame(['A', 'B'], seed, wants).players.map((p) => p.look);
  for (let seed = 1; seed <= 40; seed++) for (const k of CHARACTERS) {
    const [a, b] = looks([k], seed), [c, d] = looks([null, k], seed);
    assert.equal(a, k); assert.notEqual(b, k); assert.equal(d, k); assert.notEqual(c, k);
  }
  assert.deepEqual(looks(['pugil', 'pugil']), ['pugil', 'pugil']);
  for (const odd of ['cannonball', '__proto__', '', 7, {}]) assert.ok(looks([odd]).every((k) => CHARACTERS.includes(k)));
  const w = createGame(['A', 'B'], 1); dress(w, [w.players[1].look]);
  assert.notEqual(w.players[0].look, w.players[1].look);
});
test('plasma balls keep growing until they hit something, and do the same damage however big they are', () => {
  const w = createGame(['A', 'B']), [a, b] = w.players; w.pickups = [];
  place(a, 30, 13, -1, [-1, 0, 0]); place(b, 12, 16, -1, [1, 0, 0]);
  a.weapon = 'plasma'; a.owned.plasma = true; a.ammo.plasma = 1; a.s.pitch = 0;
  stepGame(w, [shoot, idle], TICK);
  const sizes = []; let burst = null, hurtBy = null;
  for (let i = 0; i < 3 / TICK && !burst; i++) { for (const e of stepGame(w, [idle, idle], TICK)) { if (e.type === 'explode') burst = e; if (e.type === 'hurt') hurtBy = e; } if (w.rockets[0]) sizes.push(ballRadius(w.rockets[0])); }
  assert.ok(Math.abs(sizes[0] - WEAPONS.plasma.balls[0].radius) < 0.02);
  assert.ok(sizes.every((s, i) => !i || s > sizes[i - 1])); assert.ok(sizes.at(-1) > sizes[0] * 3);
  assert.ok(burst.pos[0] < 9, 'the small ball passes 3 m to the side'); assert.equal(hurtBy, null);
  // The biggest ball, aimed the same way, has grown enough to catch them.
  a.balls = 3; a.rest = 1; a.ammo.plasma = 1; a.cool = 0; a.weapon = 'plasma'; place(a, 30, 13, -1, [-1, 0, 0]);
  for (const c of [shoot, ...Array(200).fill(idle)]) for (const e of stepGame(w, [c, idle], TICK)) if (e.type === 'hurt') hurtBy ??= e;
  assert.equal(hurtBy?.damage, WEAPONS.plasma.balls[3].damage);
});
