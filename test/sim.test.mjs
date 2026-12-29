import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, step, look, eye, surfaceOf, TICK, DEFAULTS } from '../src/sim.js';
import { field, normal, project, PADS, padPoint } from '../src/arena.js';
import { flat, norm, len, dot } from '../src/vec.js';

const at = (p, fwd = [0, 0, 1]) => {
  const s = spawn();
  s.pos = project(p, 6); s.up = normal(s.pos); s.fwd = norm(flat(fwd, s.up));
  return s;
};
const idle = { forward: 0, right: 0, jump: false }, run = { ...idle, forward: 1 };
const where = (s) => surfaceOf(normal(s.pos));

test('running at a wall carries you over the roof without slowing or leaving the surface', () => {
  const s = at([12, -6.5, 14], [0, 0, 1]);
  const seen = [where(s)];
  for (let i = 0; i < 5 / TICK && seen.at(-1) !== 'Roof'; i++) {
    step(s, run, TICK);
    if (i > 125) assert.ok(len(s.vel) > 9.2, `speed ${len(s.vel)}`);
    assert.equal(s.mode, 'ground');
    if (where(s) !== seen.at(-1)) seen.push(where(s));
  }
  assert.deepEqual(seen, ['Floor', 'Wall', 'Roof']);
});

const spots = { Floor: [12, -6.5, 5], Roof: [12, 6.5, 8], Wall: [12, 0, 29.5], Pillar: [26.1, 0, 0] };
for (const [name, p] of Object.entries(spots))
  test(`a jump from the ${name} returns to it`, () => {
    const s = at(p), start = s.pos, surface = where(s);
    let top = 0, ticks = 0;
    step(s, { ...idle, jump: true }, TICK);
    while (s.mode === 'air' && ticks++ < 500) { step(s, idle, TICK); top = Math.max(top, field(s.pos)); }
    assert.equal(where(s), surface);
    assert.ok(top > 1.2 && top < 1.6, `height ${top}`);
    assert.ok(Math.hypot(...s.pos.map((v, i) => v - start[i])) < 0.3);
  });

test('jumpAnywhere: false limits the jump key to the floor', () => {
  const t = { ...DEFAULTS, jumpAnywhere: false }, jump = { ...idle, jump: true };
  for (const [name, p] of Object.entries(spots)) assert.equal(step(at(p), jump, TICK, t), name === 'Floor' ? 'jump' : null);
});

PADS.forEach((pad, i) => test(`pad ${i} flips you to the opposite side`, () => {
  const s = at(padPoint(pad)), heading = s.fwd;
  assert.equal(step(s, idle, TICK), 'pad');
  let time = 0;
  while (s.mode === 'flip' && time < 2) { step(s, idle, TICK); time += TICK; }
  for (let j = 0; j < 60; j++) step(s, idle, TICK);
  assert.equal(where(s), pad.side < 0 ? 'Roof' : 'Floor');
  assert.ok(time < 0.6, `took ${time}`);
  assert.ok(dot(heading, s.fwd) > 0.99, 'still facing the same way');
  assert.equal(s.mode, 'ground');
}));

for (const size of [1, 1.4, 2]) test('minutes of random play: stays in the arena, eye clear of walls, floor and roof only swap via a wall or pad, at size ' + size, () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let minEye = 9, pads = 0; const seen = new Set();
  for (let b = 0; b < 10; b++) {
    const s = spawn(); s.size = size; let cmd = run, yaw = 0, surface = where(s), viaPad = false;
    for (let i = 0; i < 20 / TICK; i++) {
      if (i % 40 === 0) { cmd = { forward: rnd() < 0.85 ? 1 : -1, right: Math.round(rnd() * 2 - 1), jump: rnd() < 0.4 }; yaw = (rnd() - 0.5) * 5; }
      look(s, yaw * TICK, 0);
      const ev = step(s, cmd, TICK);
      if (ev === 'pad') { pads++; viaPad = true; }
      assert.ok(s.pos.every(Number.isFinite));
      assert.ok(field(s.pos) > -0.02);
      assert.ok(Math.abs(dot(s.up, s.fwd)) < 1e-6);
      minEye = Math.min(minEye, field(eye(s)));
      if (s.mode === 'air' && where(s) === 'Wall') surface = 'Wall';
      if (s.mode === 'ground') {
        const now = where(s); seen.add(now);
        if (!viaPad && surface !== 'Wall' && now !== 'Wall') assert.equal(now, surface);
        surface = now; viaPad = false;
      }
    }
  }
  assert.ok(minEye > 0.25, `eye clearance ${minEye}`);
  assert.equal(seen.size, 3); assert.ok(pads > 1, `pads used ${pads}`);
});

test('hopping keeps momentum only when each jump is pressed at the right time', () => {
  // Start at 16 m/s on the long floor hall and hop three times. press(s) decides the jump key each tick.
  const hop = (press) => {
    const s = at([-30, -6.5, 9], [1, 0, 0]);
    s.vel = [16, 0, 0]; let jumps = 0;
    for (let i = 0; i < 1.5 / TICK; i++) if (step(s, { ...idle, forward: 1, jump: press(s, i) }, TICK, { ...DEFAULTS, speed: 10 }) === 'jump') jumps++;
    return { jumps, flat: len(flat(s.vel, s.up)) };
  };
  const falling = (s, h) => s.mode === 'air' && dot(s.vel, s.up) < 0 && field(s.pos) < h;
  const timed = hop((s, i) => i === 0 || falling(s, 0.5));
  const held = hop(() => true);
  const early = hop((s, i) => i === 0 || (s.mode === 'air' && dot(s.vel, s.up) > 0 && dot(s.vel, s.up) < 4));
  const late = hop((s, i) => i === 0 || (s.mode === 'ground' && s.landed > 0.2));
  assert.equal(timed.jumps, 3); assert.ok(timed.flat > 15.5, `timed ${timed.flat}`);
  assert.equal(held.jumps, 1); assert.ok(held.flat < 11, `held ${held.flat}`);
  assert.equal(early.jumps, 1);
  assert.ok(late.flat < 12.5, `late ${late.flat}`);
});
