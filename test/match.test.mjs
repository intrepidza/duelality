import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, hurt } from '../src/game.js';
import { createMatch, stepMatch, goalText, cleanName } from '../src/match.js';
import { createHost, createGuest } from '../src/duel.js';
import { TICK, DEFAULTS } from '../src/sim.js';

const idle = { forward: 0, right: 0, jump: false, fire: false }, F1 = { ...idle, ready: true };
const setup = (rules, bot = true) => {
  const w = createGame(['A', 'B']), log = [], tune = { ...DEFAULTS, ...rules };
  w.match = createMatch(); w.players[1].bot = bot;
  const run = (seconds, cmds = [idle, idle]) => { for (let i = 0; i < seconds / TICK; i++) log.push(...stepMatch(w, cmds, TICK, tune)); };
  const kill = (who, by) => { const p = w.players[who]; p.dead = 0; p.health = 1; hurt(w, p, w.players[by], 50, [0, 0, 0]); run(TICK); };
  return { w, m: w.match, log, tune, run, kill, start() { run(TICK, [F1, bot ? idle : F1]); run(5.1); assert.equal(w.match.phase, 'live'); } };
};
test('warm-up kills do not count, and F1 starts a countdown against the bot', () => {
  const g = setup({ match: 'kills', kills: 3 });
  g.run(0.1); g.kill(1, 0); g.run(0.1);
  assert.equal(g.m.phase, 'warmup'); assert.equal(g.w.players[0].frags, 0);
  g.w.players[0].owned.rocket = true; g.w.players[0].gates = [[0, -7, 0], null];
  g.run(TICK, [F1, idle]); assert.equal(g.m.phase, 'countdown');
  g.run(4.8); assert.equal(g.m.phase, 'countdown');
  g.run(0.3); assert.equal(g.m.phase, 'live');
  assert.ok(!g.w.players[0].owned.rocket && g.w.players[0].health === 100); assert.deepEqual(g.w.players[0].gates, [null, null]);
  assert.equal(g.log.filter((e) => e.type === 'go').length, 1);
});
test('pressing F1 again stops the countdown', () => {
  const g = setup({}); g.run(TICK, [F1, idle]); g.run(2); g.run(TICK, [F1, idle]);
  assert.equal(g.m.phase, 'warmup'); g.run(6); assert.equal(g.m.phase, 'warmup');
});
test('two people both have to be ready', () => {
  const g = setup({}, false); g.run(TICK, [F1, idle]); g.run(6); assert.equal(g.m.phase, 'warmup');
  g.run(TICK, [idle, F1]); assert.equal(g.m.phase, 'countdown');
});
test('first to X: the kill that reaches it ends the match, the score stays, and F1 starts a rematch from nil', () => {
  const g = setup({ match: 'kills', kills: 2 }); g.start();
  g.kill(1, 0); assert.equal(g.m.phase, 'live'); g.kill(0, 1); g.kill(1, 0);
  assert.equal(g.m.phase, 'over'); assert.equal(g.m.winner, 0); assert.equal(g.w.players[0].ready, false);
  g.run(0.1); Object.assign(g.w.players[0], { dead: 0, health: 100 }); hurt(g.w, g.w.players[0], g.w.players[1], 500, [0, 0, 0]); assert.equal(g.w.players[0].health, 100, 'nothing hurts while the result shows');
  g.run(5); g.kill(1, 0); g.run(0.1);
  assert.deepEqual(g.w.players.map((p) => p.frags), [2, 1]);
  g.start(); assert.deepEqual(g.w.players.map((p) => p.frags), [0, 0]);
});
test('most kills in X minutes: the leader wins when time runs out', () => {
  const g = setup({ match: 'time', minutes: 1 }); g.start();
  g.kill(0, 1); g.run(58); assert.equal(g.m.phase, 'live'); g.run(2.1);
  assert.equal(g.m.phase, 'over'); assert.equal(g.m.winner, 1);
});
test('level when time runs out: the next kill wins', () => {
  const g = setup({ match: 'time', minutes: 1 }); g.start();
  g.run(65); assert.equal(g.m.phase, 'live'); assert.ok(g.m.sudden); assert.equal(g.log.filter((e) => e.type === 'sudden').length, 1);
  g.kill(1, 0); assert.equal(g.m.phase, 'over'); assert.equal(g.m.winner, 0);
});
test('changing the type during a match waits for the next one', () => {
  const g = setup({ match: 'kills', kills: 5 }); g.start(); Object.assign(g.tune, { match: 'time', minutes: 2 }); g.run(1);
  assert.equal(goalText(g.m), 'First to 5 kills');
});
test('a guest readies up through a connection that loses messages, and sees the match the host runs', () => {
  const w = createGame(['A', 'B']); w.match = createMatch();
  let n = 0, now = 1, host; const log = [], tune = { ...DEFAULTS, match: 'kills', kills: 1 };
  const guest = createGuest((t) => { if (++n % 3) host.receive(t, now); });
  host = createHost(w, 1, (t) => log.push(...guest.receive(t, now, tune)));
  const run = (s, a = idle, b = idle) => { for (let i = 0; i < s / TICK; i++) { now += TICK; host.step(a, tune); guest.pass(TICK); guest.step(b, now, tune); guest.flush(); } };
  run(0.5); run(TICK, idle, F1); run(0.5);
  assert.ok(w.players[1].ready && guest.w.players[1].ready); assert.equal(guest.w.match.phase, 'warmup');
  run(TICK, F1); run(5.5); assert.equal(guest.w.match.phase, 'live');
  w.players[1].health = 1; hurt(w, w.players[1], w.players[0], 50, [0, 0, 0]); run(0.5);
  assert.equal(guest.w.match.phase, 'over'); assert.equal(guest.w.match.winner, 0);
  assert.deepEqual(log.filter((e) => ['go', 'over'].includes(e.type)).map((e) => e.type), ['go', 'over']);
});
test('names are one line, without invisible characters, and at most 20 long', () => {
  assert.equal(cleanName('  Ann \n\u202e\u0000 Lee '), 'Ann Lee'); assert.equal(cleanName('x'.repeat(50)).length, 20); assert.equal(cleanName(null), ''); assert.equal(cleanName({}), '[object Object]');
});
