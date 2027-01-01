import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, WEAPONS } from '../src/game.js';
import { createHost, createGuest } from '../src/duel.js';
import { field, normal, project, padPoint, PADS } from '../src/arena.js';
import { spawn, eye, viewDir, TICK, DEFAULTS, GATE_RADIUS, gateWindow, onGate } from '../src/sim.js';
import { add, len, dot, norm, flat, cross } from '../src/vec.js';

const idle = { forward: 0, right: 0, jump: false, fire: false }, run = { ...idle, forward: 1 };
const face = (s, at) => { const d = add(at, eye(s), -1); s.fwd = norm(flat(d, s.up)); s.pitch = Math.asin(dot(norm(d), s.up)); };
const SPOTS = { floor: [16, -6.9, 4], floor2: [16, -6.9, -14], roof: [8, 6.9, 14], north: [10, 0, -29.8], south: [10, 0, 29.8], curve: [10, -5, 28.5], roof2: [2, 6.9, -20], pillar: [21.9, 0, 0] };
const at = (k) => project(SPOTS[k], 8);
const solo = () => { const w = createGame(['A', 'B']); w.pickups = []; w.players[1].dead = 1e9; return w; };
const go = (w, cmd, ticks) => { const out = []; for (let i = 0; i < ticks; i++) out.push(...stepGame(w, [cmd, idle], TICK)); return out; };

test('fire places the first portal and the second button the other, and ammo never runs out', () => {
  const w = solo(), [a] = w.players;
  a.s = { ...spawn([10, 14, -1]) };
  go(w, { ...idle, weapon: 'gate' }, 60);
  face(a.s, at('floor')); go(w, { ...idle, fire: true }, 1); go(w, idle, 60);
  face(a.s, at('north')); go(w, { ...idle, alt: true }, 1); go(w, idle, 60);
  assert.ok(len(add(a.gates[0], at('floor'), -1)) < 0.5); assert.ok(len(add(a.gates[1], at('north'), -1)) < 0.5);
  const was = a.gates;
  face(a.s, padPoint(PADS[0]));
  const [shot] = go(w, { ...idle, fire: true }, 1).filter((e) => e.type === 'shot');
  assert.equal(shot.ok, false); assert.deepEqual(a.gates, was);
  assert.equal(a.weapon, 'gate'); assert.ok(a.ammo.gate);
});

test('running into either portal brings you out of the other, on its surface, once, without losing speed', () => {
  for (const from of Object.keys(SPOTS)) for (const to of Object.keys(SPOTS)) {
    if (from === to) continue;
    const w = solo(), [a] = w.players, g = at(from), n = normal(g), side = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    a.gates = [g, at(to)];
    const start = project(add(g, side, GATE_RADIUS + 1), 6), up = normal(start);
    a.s = { ...spawn(), pos: start, up, fwd: norm(flat(add(g, start, -1), up)), vel: [0, 0, 0] };
    let trips = 0;
    for (let i = 0; i < 60 && !trips; i++) {
      const v = len(a.s.vel);
      if (go(w, run, 1).some((e) => e.type === 'travel')) { trips++; assert.ok(Math.abs(len(a.s.vel) - v) < 1.5, `${from} to ${to} speed ${v} ${len(a.s.vel)}`); }
    }
    assert.equal(trips, 1, `${from} to ${to}`);
    assert.ok(len(add(a.s.pos, a.gates[1], -1)) < GATE_RADIUS + 0.3);
    assert.ok(Math.abs(field(a.s.pos)) < 0.02); assert.ok(dot(a.s.up, normal(a.s.pos)) > 0.99); assert.ok(Math.abs(dot(a.s.up, a.s.fwd)) < 1e-6);
    assert.ok(!go(w, run, 25).some((e) => e.type === 'travel'), 'does not bounce back');
  }
});

test('the way in is the ring as it is drawn, on flat ground, curves and pillars', () => {
  for (const k of Object.keys(SPOTS)) {
    const g = at(k), n = normal(g), side = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), top = cross(n, side);
    for (let a = 0; a < 6.28; a += 0.4) for (const [r, want] of [[0.5, true], [0.93, true], [1.07, false], [1.4, false]]) {
      const p = project(add(add(g, side, Math.cos(a) * r * GATE_RADIUS), top, Math.sin(a) * r * GATE_RADIUS), 8);
      assert.equal(onGate(p, g), want, `${k} ${r} ${a}`);
    }
  }
});

test('falling in throws you out as fast, and standing on a portal does not send you round again', () => {
  const w = solo(), [a] = w.players;
  a.gates = [at('floor'), at('north')];
  a.s = { ...spawn(), pos: add(at('floor'), [0, 5, 0]), up: [0, 1, 0], fwd: [0, 0, -1], mode: 'air', vel: [0, 0, 0] };
  let out = 0;
  for (let i = 0; i < 200 && !out; i++) if (go(w, idle, 1).some((e) => e.type === 'travel')) out = dot(a.s.vel, normal(a.gates[1]));
  assert.ok(out > 11, `thrown at ${out}`);
  a.s = { ...spawn(), pos: at('floor'), up: [0, 1, 0], fwd: [0, 0, -1] };
  assert.equal(go(w, idle, 250).filter((e) => e.type === 'travel').length, 1);
});

test('only the player who placed them can use them, both must be placed, and nobody else’s shots go through', () => {
  const w = solo(), [a, b] = w.players;
  b.gates = [at('floor'), at('north')];
  a.s = { ...spawn(), pos: at('floor'), up: [0, 1, 0], fwd: [0, 0, -1] };
  assert.equal(go(w, idle, 100).filter((e) => e.type === 'travel').length, 0);
  a.gates = [at('floor'), null];
  assert.equal(go(w, idle, 100).filter((e) => e.type === 'travel').length, 0);
  a.gates = [null, null]; a.s = { ...spawn([10, 14, -1]) };
  face(a.s, at('floor'));
  const [shot] = go(w, { ...idle, fire: true }, 1).filter((e) => e.type === 'shot');
  assert.equal(shot.paths[0].via, undefined);
});

test('every kind of shot goes in at one of your portals and out of the other, the way the view through it shows', () => {
  for (const from of Object.keys(SPOTS)) for (const to of Object.keys(SPOTS)) for (const k of Object.keys(WEAPONS)) {
    if (from === to || k === 'gate') continue;
    const w = solo(), [a] = w.players, g = at(from), n = normal(g), side = from === 'pillar' ? [0, 1, 0] : norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); // from round a pillar you can't see it
    a.gates = [g, at(to)]; a.owned[k] = true; a.ammo[k] = 9; a.weapon = k;
    const start = project(add(g, side, GATE_RADIUS + 0.7), 6), up = normal(start), name = `${k}, ${from} to ${to}`;
    a.s = { ...spawn(), pos: start, up, fwd: norm(flat(add(g, start, -1), up)) };
    face(a.s, g);
    const aim = viewDir(a.s), want = gateWindow(g, a.gates[1], a.s.fwd)(aim), [shot] = go(w, { ...idle, fire: true }, 1).filter((e) => e.type === 'shot');
    assert.ok(dot(want, normal(a.gates[1])) > 0.2, name);
    if (k === 'grenade') w.grenades[0].vel = aim.map((v) => v * WEAPONS[k].speed); // thrown flat, not lobbed over it
    let out, pos;
    if (shot.paths) { const { via } = shot.paths[0], to = via?.[2] ?? shot.paths[0].to; /* it may go on through a wall portal */ assert.ok(via, name); pos = via[1]; out = norm(add(to, pos, -1)); assert.ok(len(add(to, pos, -1)) > 0.5, name); }
    else for (let i = 0; i < 60 && !pos; i++) if (go(w, idle, 1).some((e) => e.type === 'warp')) { const [r] = [...w.rockets, ...w.grenades]; pos = r.pos; out = norm(r.vel); assert.ok(Math.abs(len(r.vel) - WEAPONS[k].speed) < 6, name); }
    assert.ok(pos, name); assert.ok(field(pos) > 0, name);
    assert.ok(len(add(pos, a.gates[1], -1)) < GATE_RADIUS + 0.6, name);
    if (k !== 'grenade') assert.ok(dot(out, want) > 0.98, `${name} ${dot(out, want)}`);
    go(w, idle, 5); for (const r of [...w.rockets, ...w.grenades]) assert.ok(field(r.pos) > 0, name);
  }
});

test('a shot down a floor portal hits whoever stands before the other one, and pushes them away from it', () => {
  const w = solo(), [a, b] = w.players, out = at('north'), n = normal(out);
  a.gates = [at('floor'), out];
  a.s = { ...spawn(), pos: at('floor'), up: [0, 1, 0], fwd: [0, 0, -1], pitch: -Math.PI / 2 + 0.01, mode: 'air', gate: 0 };
  a.s.pos = add(a.s.pos, [0, 2, 0]);
  b.dead = 0; b.s = { ...spawn(), pos: add(add(out, n, 5), [0, -1, 0]), up: [0, 1, 0], fwd: [1, 0, 0], mode: 'air', vel: [0, 0, 0] };
  a.owned.sniper = true; a.ammo.sniper = 5; a.weapon = 'sniper';
  const hit = go(w, { ...idle, fire: true }, 1).find((e) => e.type === 'hurt');
  assert.equal(hit?.who, 1); assert.ok(dot(b.s.vel, n) > 3);
});

test('online, a guest places and travels at once, and the host agrees', () => {
  let now = 10; const wire = [], log = [], hostLog = [];
  const to = (f) => (text) => wire.push([now + 0.07, f, text]);
  const guest = createGuest(to((t) => host.receive(t, now))), w = createGame(['A', 'B'], 5);
  w.players[1].s = { ...spawn([20, 14, -1]), fwd: [0, 0, -1] };
  const host = createHost(w, 1, to((t) => log.push(...guest.receive(t, now, DEFAULTS))));
  const play = (seconds, cmd) => { for (let f = 0; f < seconds / TICK; f++) { now += TICK; for (const m of wire.filter((m) => m[0] <= now)) { wire.splice(wire.indexOf(m), 1); m[1](m[2]); } guest.pass(TICK); hostLog.push(...host.step(idle, DEFAULTS)); log.push(...guest.step(cmd, now, DEFAULTS)); guest.flush(); } };
  play(0.5, idle); play(0.5, { ...idle, weapon: 'gate' });
  const me = guest.w.players[1];
  face(me.s, at('floor')); play(0.02, { ...idle, fire: true });
  assert.ok(me.gates[0], 'shown before the host has answered');
  play(0.6, idle); face(me.s, at('north')); play(0.02, { ...idle, alt: true }); play(0.6, idle);
  face(me.s, at('floor')); play(1.2, run); play(1, idle);
  for (const l of [log, hostLog]) assert.equal(l.filter((e) => e.type === 'travel' && e.who === 1).length, 1);
  assert.ok(len(add(me.s.pos, w.players[1].s.pos, -1)) < 0.05);
  assert.ok(len(add(me.gates[1], w.players[1].gates[1], -1)) < 0.001);
});
