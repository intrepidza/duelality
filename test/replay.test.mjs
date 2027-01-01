import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame } from '../src/game.js';
import { createMatch, stepMatch } from '../src/match.js';
import { createBot } from '../src/bot.js';
import { buildNav } from '../src/nav.js';
import { TICK, DEFAULTS, eye } from '../src/sim.js';
import { add, len } from '../src/vec.js';
import { createRecorder, openReplay, pack, unpack } from '../src/replay.js';

const nav = buildNav();
const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647; // the same match every run
/** Two bots fight. Keeps where everyone truly was on every tick. */
function fight(seconds, seed = 7) {
  const w = createGame(['Ann', 'Bob'], seed), bots = [1, 2].map((k) => createBot(nav, 'hard', seeded(seed * 10 + k))), truth = [], happened = [];
  const rec = createRecorder(w, { mode: 'bot', type: 'frags', limit: 10 });
  const note = () => truth.push(w.players.map((p) => ({ eye: eye(p.s), health: p.health, dead: !!p.dead, frags: p.frags, weapon: p.weapon })).concat({ drops: w.drops.map((d) => d.id) }));
  note();
  for (let t = 1; t <= seconds / TICK; t++) {
    const events = stepGame(w, w.players.map((p, i) => bots[i](w, p, TICK)), TICK);
    rec.tick(events);
    for (const e of events) happened.push([t, e.type]);
    note();
  }
  return { w, truth, happened, ...rec.finish(0) };
}
const match = fight(90);

test('a replay shows everyone where they were, and every event once, in order', () => {
  const film = openReplay(match.text), shown = [];
  const hops = match.happened.filter(([, type]) => ['spawn', 'portal', 'travel'].includes(type)).map(([t]) => t);
  let soon = 0, worst = 0, worstHop = 0, sum = 0, count = 0; // a sudden push, pad or jump across the map is smoothed over a few ticks
  for (let t = 0; t < match.truth.length - 1; t++) {
    film.advance(TICK, (e) => shown.push([t + 1, e.type]));
    for (const r of film.w.rockets) if (r.soon < 0.02) soon++;
    assert.deepEqual(film.w.drops.map((d) => d.id), match.truth[t + 1].at(-1).drops, `drops at ${t}`);
    film.w.players.forEach((p, i) => {
      const was = match.truth[t + 1][i];
      assert.equal(!!p.dead, was.dead, `dead at ${t}`);
      if (was.dead) return;
      const off = len(add(eye(p.s), was.eye, -1));
      if (hops.some((h) => Math.abs(h - t - 1) <= 5)) worstHop = Math.max(worstHop, off); else worst = Math.max(worst, off);
      sum += off; count++;
    });
  }
  assert.ok(sum / count < 0.03, `${sum / count} m out on average`);
  assert.ok(worst < 1.6, `${worst} m out`);
  assert.ok(worstHop < 2.5, `${worstHop} m out at a jump`);
  assert.deepEqual(shown, match.happened);
  assert.ok(match.happened.some(([, type]) => type === 'kill') && match.happened.some(([, type]) => type === 'explode'));
  assert.ok(match.happened.some(([, type]) => type === 'drop'));
  assert.ok(match.happened.some(([, type]) => type === 'split'));
  assert.ok(soon > 0, 'a rocket about to split says so');
  assert.ok(film.over);
  film.w.players.forEach((p, i) => assert.equal(p.frags, match.w.players[i].frags));
});

test('jumping to a time gives the same picture as playing up to it', () => {
  const a = openReplay(match.text), b = openReplay(match.text);
  for (let i = 0; i < 40 * 125; i++) a.advance(TICK, () => {});
  b.seek(80); b.seek(a.time);
  assert.deepEqual(JSON.parse(JSON.stringify(b.w)), JSON.parse(JSON.stringify(a.w)));
});

test('it packs small and comes back the same', async () => {
  const data = await pack(match.text);
  console.log(`90 s: ${match.text.length} characters, ${data.length} packed`);
  assert.match(data, /^H4sI[A-Za-z0-9+/]+={0,2}$/);
  assert.ok(data.length < 250000);
  assert.equal(await unpack(data), match.text);
});

test('what the list shows is right', () => {
  assert.equal(match.meta.seconds, 90);
  assert.deepEqual(match.meta.players.map((p) => p.name), ['Ann', 'Bob']);
  assert.deepEqual(match.meta.players.map((p) => p.frags), match.w.players.map((p) => p.frags));
});

test('replays from when Cannonball could be played still show them', () => {
  const r = JSON.parse(match.text);
  r.players[0].look = 'cannonball';
  assert.equal(openReplay(JSON.stringify(r)).w.players[0].look, 'cannonball');
});

test('damaged or hostile replays are refused, or made safe', () => {
  const change = (f) => { const r = JSON.parse(match.text); f(r); return JSON.stringify(r); };
  for (const f of [
    (r) => (r.format = 99), (r) => (r.ticks = 1e12), (r) => r.people.pop(), (r) => (r.people[0][0] = []), (r) => (r.people[0][13][0] = 40), (r) => (r.people[0][0][3] = 'x'), (r) => (r.players[0].look = '__proto__'),
    (r) => r.events.unshift([0, { type: 'kill', who: 9, by: 0, weapon: 'rocket', pos: [0, 0, 0] }]), (r) => r.events.unshift([0, { type: 'shot', who: 0, weapon: 'constructor', from: [0, 0, 0] }]),
    (r) => r.events.unshift([0, { type: 'explode', id: 1, weapon: 'rocket', pos: [0, 'a', 0] }]), (r) => (r.shots[0].owner = 5), (r) => r.events.unshift([0, { type: 'drop', who: 0, id: 1, kind: 'health', pos: [0, 0, 0], left: 20 }]),
  ]) assert.throws(() => openReplay(change(f)), undefined, f.toString());
  const film = openReplay(change((r) => { r.players[0].name = 'x'.repeat(99) + '\u202e'; r.players[1].name = ' \n '; r.events.unshift([0, { type: 'later' }]); }));
  assert.deepEqual(film.w.players.map((p) => p.name), ['x'.repeat(20), 'Player']);
});

test('a whole match, from the countdown to the last kill, plays back to the same result', () => {
  const w = createGame(['Ann', 'Bot'], 3), bots = [createBot(nav, 'hard'), createBot(nav, 'hard')];
  w.match = createMatch();
  for (const p of w.players) p.bot = true;
  let rec = null, over = null;
  for (let t = 0; t < 600 / TICK && !over; t++) {
    const events = stepMatch(w, w.players.map((p, i) => bots[i](w, p, TICK)), TICK, { ...DEFAULTS, match: 'kills', kills: 3 });
    rec?.tick(events);
    if (events.some((e) => e.type === 'go')) rec = createRecorder(w, { mode: 'bot', type: 'kills', limit: 3 });
    over = events.find((e) => e.type === 'over');
  }
  const { meta, text } = rec.finish(over.winner), film = openReplay(text);
  let kills = 0;
  film.advance(0.01, () => {});
  assert.deepEqual(film.w.players.map((p) => p.frags), [0, 0]);
  film.advance(9999, (e) => { if (e.type === 'kill') kills++; });
  assert.equal(film.w.players[over.winner].frags, 3);
  assert.deepEqual(film.w.players.map((p) => p.frags), meta.players.map((p) => p.frags));
  assert.ok(kills >= 3 && film.over);
  assert.deepEqual(film.about, { type: 'kills', limit: 3, mode: 'bot', winner: over.winner });
});

test('a replay remembers its map, and older ones play on the original', () => {
  const r = JSON.parse(match.text); assert.equal(r.map, 'tight');
  for (const [map, want] of [['tight', 'tight'], [undefined, 'wide'], ['toString', 'wide']]) assert.equal(openReplay(JSON.stringify({ ...r, map })).w.map, want);
});
