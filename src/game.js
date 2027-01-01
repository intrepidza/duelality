// The match: players, weapons, rockets, grenades, pickups and scores. Like sim.js, no rendering or input.
// One command per player goes in, and a list of events comes out for the view and sound to act on.
// Online, the player who joined runs this too, to show their own moves before the host confirms them. Their copy
// sets w.me, which makes it a guess: it moves and pushes that one player, but never decides damage or pickups.
import { add, mul, dot, len, cross, norm, flat } from './vec.js';
import { MAP, field, normal, project, raycast, surfacePoint, atPortal, portalExit, padPoint, portalPoint, PADS, PAD_RADIUS, BOOSTS, PORTALS, PORTAL_RADIUS, PICKUPS, SPAWNS } from './arena.js';
import { spawn, step, look, eye, feet, viewDir, knock, DEFAULTS, CENTRE, GATE_RADIUS, gateWindow } from './sim.js';

// refire in seconds, spread in radians, damage per bullet or pellet
export const WEAPONS = {
  // Starts slow and speeds up while the trigger is held: `from` to `to` times its middle rate, over `seconds`.
  machine: { name: 'Machine gun', damage: 7, refire: 0.104, ramp: { from: 0.8, to: 1.2, seconds: 5 }, spread: 0.014, endless: true, start: 1, max: 1 },
  rocket: { name: 'Rocket launcher', damage: 100, refire: 0.8, speed: 28, splash: 3.75, start: 0, pickup: 10, max: 30 },
  sniper: { name: 'Sniper rifle', damage: 70, head: 2, refire: 1.4, spread: 0, start: 0, pickup: 8, max: 20 },
  grenade: { name: 'Grenade launcher', damage: 100, refire: 0.8, speed: 21, lob: 3, fuse: 2.5, splash: 9, start: 0, pickup: 8, max: 20 },
  // Two barrels, `refire` seconds apart. Every shot starts the reload again, and it fills both even if only one was fired.
  shotgun: { name: 'Shotgun', damage: 8, pellets: 10, refire: 0.18, barrels: 2, reload: 0.9, spread: 0.075, start: 0, pickup: 10, max: 30 },
  // Four balls, each bigger than the last, then `recharge` seconds before the first again. damage and splash are the
  // biggest ball's. In flight each grows without limit, by its starting size again every `growth` metres and ever
  // faster, or it would look the same size to whoever fired it. Its damage stays the same.
  plasma: {
    name: 'Plasma gun', damage: 50, refire: 0.28, speed: 32, splash: 2.75, growth: 5, recharge: 2, start: 0, pickup: 20, max: 60,
    balls: [{ radius: 0.13, damage: 14, splash: 0.9 }, { radius: 0.2, damage: 22, splash: 1.4 }, { radius: 0.3, damage: 34, splash: 2 }, { radius: 0.44, damage: 50, splash: 2.75 }],
  },
  // Harmless. Fire places your first portal and the second button your second. Never runs out.
  gate: { name: 'Portal gun', refire: 0.4, endless: true, start: 1, max: 1 },
};
export const WEAPON_KEYS = Object.keys(WEAPONS);
export const MAX_HEALTH = 100;
/** Who a player can be. Looks only: everyone is the same size and speed. Drawn by gladiators.js. */
export const CHARACTERS = ['gridiron', 'pugil', 'slipstream', 'centurion'];
export const RETIRED = ['cannonball']; // nobody can be these any more, but older replays still show them
const HEAL = 25, HEALTH_RETURN = 15, GUN_RETURN = 10, PICKUP_REACH = 1.3, RESPAWN = 2, SWITCH = 0.25;
const PUSH = 0.14; // metres per second of knockback per point of damage
// Explosions throw enemies: a base shove plus lift, so they leave the ground and friction can't stop them.
const BLAST_SHOVE = 6, BLAST_LIFT = 5;
// Rocket jumps: your own rocket throws you harder and hurts you less than another blast of yours would.
// With a jump it reaches past half way, and you land on the opposite side.
// The extra lift reaches full speed even if the rocket comes a little late or lands a little off.
const JUMP_PUSH = 0.2, JUMP_LIFT = 0.25, JUMP_COST = 0.3, JUMP_RISE = 20, STANDING_RISE = 16;
const MAX_WARPS = 6; // so nothing can loop between the portals for ever
export const DROP_STAY = 20; // seconds a dropped gun waits to be picked up
// A rocket that has flown tune.split metres becomes ten missiles: one straight on, and rings of [how many, how
// many radians wide] opening around it. A missile only hurts a player it hits. Its number is its rocket's plus a multiple of `ids`.
export const CLUSTER = { rings: [[1, 0], [3, 0.055], [6, 0.12]], share: 0.2, ids: 1e6 };
export const isMissile = (shot) => !shot.ball && shot.id >= CLUSTER.ids;
const GRENADE_GRAVITY = 22, GRENADE_BOUNCE = 0.5, GRENADE_GRIP = 0.82, GRENADE_RADIUS = 0.12;
const BODY = { low: 0.4, high: 1.25, radius: 0.42 }, HEAD = { height: 1.62, radius: 0.28 };

/** How big a plasma ball is by now. */
export const ballRadius = (r) => WEAPONS.plasma.balls[r.ball - 1].radius * (1 + r.flown / WEAPONS.plasma.growth + (r.flown / 15) ** 2);

const guessing = (w) => w.me !== undefined;
/** While a result shows, everyone stands still and nothing hurts. */
const frozen = (w) => w.match?.phase === 'over' && w.match.left > 0;
const random = (w) => (w.seed = (w.seed * 16807) % 2147483647) / 2147483647;
/** A number from 0 to 1 that depends only on which shot this is, so both computers scatter bullets alike. */
const scatter = (p, k) => { const v = Math.sin(p.shots * 12.9898 + p.id * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
export const centre = (p) => add(feet(p.s), p.s.up, CENTRE * p.s.size);

const loadout = () => ({
  health: MAX_HEALTH, weapon: 'machine', cool: 0, dead: 0,
  held: 0, // seconds the machine gun has been firing without a break
  barrels: 0, reload: 0, // shotgun barrels fired, and seconds until both are loaded again
  balls: 0, rest: 0, // plasma balls fired since the last recharge, and seconds until they are back
  ammo: Object.fromEntries(WEAPON_KEYS.map((k) => [k, WEAPONS[k].start])),
  owned: Object.fromEntries(WEAPON_KEYS.map((k) => [k, k === 'machine' || k === 'gate'])),
});

/** Give players the characters they chose. wants: for each player, a character or nothing. Two may choose the same one, but anybody without a choice looks different. */
export function dress(w, wants) {
  const chose = (p) => CHARACTERS.includes(wants[p.id]);
  for (const p of w.players) if (chose(p)) p.look = wants[p.id];
  for (const p of w.players) if (!chose(p) && w.players.some((o) => o !== p && o.look === p.look)) p.look = CHARACTERS.find((k) => w.players.every((o) => o.look !== k)) ?? p.look;
}

/** The seed also picks a character for each player who has not chosen one in `wants`, never the same one for both. */
export function createGame(names, seed = 1, wants = []) {
  const n = CHARACTERS.length, first = seed % n, skip = 1 + (Math.floor(seed / n) % (n - 1));
  const w = { map: MAP, time: 0, seed, rockets: [], grenades: [], drops: [], dropped: 0, events: [], players: [], pickups: PICKUPS.map((p) => ({ ...p, pos: surfacePoint(p), wait: 0 })) };
  names.forEach((name, id) => w.players.push({ id, name, look: CHARACTERS[(first + id * skip) % n], frags: 0, deaths: 0, shots: 0, gates: [null, null], s: spawn(SPAWNS[id ? 5 : 0]), ...loadout() }));
  dress(w, wants);
  return w;
}

function respawn(w, p) {
  const others = w.players.filter((o) => o !== p && !o.dead).map((o) => o.s.pos);
  const room = (sp) => Math.min(99, ...others.map((o) => len(add(o, surfacePoint({ x: sp[0], z: sp[1], side: sp[2] }), -1)))) + random(w) * 12;
  const best = SPAWNS.map((sp) => [room(sp), sp]).sort((a, b) => b[0] - a[0])[0][1];
  Object.assign(p, loadout(), { s: { ...spawn(best), turns: p.s.turns + 1 } });
  w.events.push({ type: 'spawn', who: p.id });
}

/** Everyone back to a spawn point with nothing carried over, and an empty arena. */
export function freshStart(w) {
  w.rockets = [];
  w.grenades = [];
  w.drops = [];
  for (const item of w.pickups) item.wait = 0;
  for (const p of w.players) { p.frags = p.deaths = 0; p.gates = [null, null]; respawn(w, p); }
}

/** Leave the gun p was holding, with the ammo left in it, on the surface below. Returns its id, or undefined if there is nothing to leave. */
function drop(w, p) {
  const { weapon: kind, s } = p, ammo = p.ammo[kind];
  if (WEAPONS[kind].endless || kind === 'gate' || !ammo) return undefined;
  const from = centre(p), down = mul(s.up, -1), id = ++w.dropped;
  const item = { id, kind, ammo, pos: project(add(from, down, raycast(from, down))), left: DROP_STAY };
  w.drops.push(item);
  w.events.push({ type: 'drop', who: p.id, id, kind, pos: item.pos, left: DROP_STAY });
  return id;
}

export function hurt(w, target, by, amount, push, head = false, weapon = by.weapon) {
  if (target.dead || frozen(w)) return;
  if (guessing(w) && target.id !== w.me) return;
  const jump = target === by && weapon === 'rocket';
  knock(target.s, push, jump ? (target.s.mode === 'ground' ? STANDING_RISE : JUMP_RISE) : undefined);
  if (guessing(w)) return;
  const damage = Math.round(amount * (jump ? JUMP_COST : target === by ? 0.5 : 1));
  if (damage <= 0) return;
  target.health -= damage;
  w.events.push({ type: 'hurt', who: target.id, by: by.id, damage, head });
  if (target.health > 0) return;
  target.health = 0;
  target.dead = RESPAWN;
  target.deaths++;
  by.frags += target === by ? -1 : 1;
  w.events.push({ type: 'kill', who: target.id, by: by.id, weapon, head, pos: centre(target), drop: drop(w, target) });
}

/** First hit of a ray on a sphere, or Infinity. */
function hitSphere(from, dir, c, r) {
  const o = add(from, c, -1), b = dot(o, dir), q = b * b - dot(o, o) + r * r;
  const t = -b - Math.sqrt(Math.max(q, 0));
  return q >= 0 && t > 0 ? t : Infinity;
}
function hitPlayer(from, dir, s, grow = 0) {
  const f = feet(s), k = s.size;
  if (grow && len(add(from, add(f, s.up, CENTRE * k), -1)) < grow + BODY.radius * k) return { t: 0, head: false }; // already touching
  const head = hitSphere(from, dir, add(f, s.up, HEAD.height * k), HEAD.radius * k + grow);
  let body = Infinity;
  for (let i = 0; i <= 4; i++) body = Math.min(body, hitSphere(from, dir, add(f, s.up, (BODY.low + ((BODY.high - BODY.low) * i) / 4) * k), BODY.radius * k + grow));
  return { t: Math.min(head, body), head: head < body };
}

/** What a shot from `from` along `dir` meets first. seen: where the shooter saw the others, if not where they are now. */
export function trace(w, from, dir, ignore, seen = {}, grow = 0) {
  const best = { t: raycast(from, dir) - grow, player: null, head: false };
  for (const p of w.players) {
    if (p === ignore || p.dead) continue;
    const h = hitPlayer(from, dir, seen[p.id] ?? p.s, grow);
    if (h.t < best.t) Object.assign(best, { t: h.t, player: p, head: h.head });
  }
  return best;
}
/**
 * Where a shot that meets a surface at `at` goes on: through its owner's own pair of portals, or a wall portal, or null.
 * Gives the new place, `gap` clear of the surface, and `turn` for directions. face settles the turn, as in gateTurn.
 */
function passage(w, owner, at, face, reach = 0.1, gap = 0.05) {
  const gates = w.players[owner]?.gates;
  if (gates?.[0] && gates[1] && field(at) < reach) {
    const i = gates.findIndex((g) => { const n = normal(g), d = add(at, g, -1); return Math.abs(dot(d, n)) < reach + 0.6 && len(flat(d, n)) < GATE_RADIUS; });
    if (i >= 0) {
      const map = gateWindow(gates[i], gates[1 - i], face), spot = project(add(gates[1 - i], map(add(at, gates[i], -1))), 8), n = normal(spot);
      // Always at least a little out of the surface, which may curve up in front of it.
      const turn = (v) => { const u = map(v), low = 0.05 * len(v) - dot(u, n); return low > 0 ? mul(norm(add(u, n, low)), len(v)) : u; };
      return { pos: add(spot, n, gap), turn, gate: true };
    }
  }
  return atPortal(at, reach) ? { pos: portalExit(at, gap), turn: (v) => v } : null;
}
/** A bullet's whole flight: like trace, but portals carry it on. `via` then lists each place it went in and came out. */
function shootRay(w, from, dir, shooter, seen) {
  const via = [];
  for (let face = shooter.s.fwd; ; ) {
    const hit = trace(w, from, dir, shooter, seen), to = add(from, dir, hit.t);
    const on = !hit.player && via.length < 2 * MAX_WARPS && passage(w, shooter.id, to, face);
    if (!on) return { ...hit, to, dir, via: via.length ? via : undefined };
    via.push(to, on.pos);
    from = on.pos; dir = on.turn(dir); face = on.turn(face);
  }
}
export function canSee(a, b) {
  const d = add(b, a, -1), l = len(d);
  return raycast(a, mul(d, 1 / l), l) >= l - 0.05;
}

const FIXTURES = [...[...PADS, ...BOOSTS].map((p) => [padPoint(p), PAD_RADIUS]), ...PORTALS.map((_, i) => [portalPoint(i), PORTAL_RADIUS])];
/** Put portal i where the player is looking. It flies past people, and won't overlap a pad, a wall portal or its own partner. */
function placeGate(w, p, i) {
  p.cool = WEAPONS.gate.refire;
  p.shots++;
  const from = eye(p.s), { to, via } = shootRay({ players: [] }, from, viewDir(p.s), p), at = project(to), other = p.gates[1 - i];
  const clear = (spot, r) => len(add(at, spot, -1)) > r + GATE_RADIUS;
  const ok = FIXTURES.every(([spot, r]) => clear(spot, r)) && (!other || clear(other, GATE_RADIUS + 0.2));
  if (ok) { p.gates = p.gates.map((g, k) => (k === i ? at : g)); if (p.s.gate === i) p.s.gate = -1; }
  w.events.push({ type: 'shot', who: p.id, weapon: 'gate', from, gate: i, ok, paths: [{ to, hit: null, via }] });
}

function fire(w, p, seen) {
  const gun = WEAPONS[p.weapon], from = eye(p.s);
  const dir = viewDir(p.s);
  if (!gun.endless) p.ammo[p.weapon]--;
  p.shots++;
  // What is left over from the last tick counts towards the next bullet, or the ramp would climb in steps.
  p.cool = gun.ramp ? p.cool + gun.refire / (gun.ramp.from + (gun.ramp.to - gun.ramp.from) * (p.held / gun.ramp.seconds)) : gun.refire;
  if (gun.barrels) { p.reload = gun.reload; p.barrels++; }
  if (gun.speed) {
    const shot = { id: p.shots * 2 + p.id, owner: p.id, pos: add(from, dir, 0.5), vel: mul(dir, gun.speed), face: p.s.fwd };
    if (gun.fuse) w.grenades.push({ ...shot, vel: add(shot.vel, p.s.up, gun.lob), up: p.s.up, fuse: gun.fuse });
    else if (gun.balls) { shot.ball = ++p.balls; shot.flown = 0; p.rest = gun.recharge; w.rockets.push(shot); }
    else w.rockets.push({ ...shot, flown: 0 });
    w.events.push({ type: 'shot', who: p.id, weapon: p.weapon, from, ball: shot.ball });
    return;
  }
  // Every pellet is traced on its own, but each player hit is hurt once with the total.
  const paths = [], hits = new Map(), side = cross(p.s.fwd, p.s.up), top = cross(side, dir);
  for (let i = 0; i < (gun.pellets ?? 1); i++) {
    const a = scatter(p, 2 * i + 1) * Math.PI * 2, r = Math.sqrt(scatter(p, 2 * i + 2)) * gun.spread;
    const way = gun.spread ? norm(add(add(dir, side, Math.cos(a) * r), top, Math.sin(a) * r)) : dir;
    const hit = shootRay(w, from, way, p, seen), sum = hits.get(hit.player) ?? { amount: 0, head: false, way: hit.dir };
    paths.push({ to: hit.to, hit: hit.player?.id ?? null, via: hit.via });
    if (!hit.player) continue;
    const head = hit.head && !!gun.head;
    hits.set(hit.player, { amount: sum.amount + gun.damage * (head ? gun.head : 1), head: sum.head || head, way: sum.way });
  }
  w.events.push({ type: 'shot', who: p.id, weapon: p.weapon, from, paths });
  for (const [target, { amount, head, way }] of hits) hurt(w, target, p, amount, mul(way, (head ? amount / gun.head : amount) * PUSH), head);
}

function explode(w, shot, kind, direct) {
  const missile = kind === 'rocket' && isMissile(shot), by = w.players[shot.owner];
  const { damage, splash } = shot.ball ? WEAPONS.plasma.balls[shot.ball - 1] : missile ? { damage: WEAPONS.rocket.damage * CLUSTER.share, splash: 0 } : WEAPONS[kind];
  const at = add(shot.pos, normal(shot.pos), 0.15);
  w.events.push({ type: 'explode', pos: at, id: shot.id, weapon: kind, ball: shot.ball, size: shot.ball && ballRadius(shot) });
  for (const p of w.players) {
    if (p.dead || (missile && p !== direct)) continue;
    const away = add(centre(p), at, -1), gap = Math.max(len(away) - BODY.radius * p.s.size, 0);
    const amount = p === direct ? damage : damage * (1 - gap / splash);
    if (amount <= 0 || (p !== direct && !canSee(at, centre(p)))) continue;
    let push = mul(norm(away), amount * (p === by && kind === 'rocket' ? JUMP_PUSH : PUSH));
    if (p === by && kind === 'rocket') push = add(push, p.s.up, amount * JUMP_LIFT);
    // A grenade reaches so far that its shove fades over the outer half.
    if (p !== by) { const k = (damage / 100) * (kind === 'grenade' ? Math.min(1, (2 * amount) / damage) : 1); push = add(add(push, norm(away), BLAST_SHOVE * k), p.s.up, BLAST_LIFT * k); }
    hurt(w, p, by, amount, push, false, kind);
  }
}

/** Who a rocket or grenade can hit. A guess leaves hits on the other player to the host. */
const targets = (w, shot) => w.players.filter((p) => p.id !== shot.owner && !p.dead && (!guessing(w) || p.id === w.me));

/** Send a rocket, ball or grenade out of the other portal, just as fast, if it is at one. */
function warp(w, shot, reach, gap) {
  const from = shot.pos, on = !(shot.warps >= MAX_WARPS) && passage(w, shot.owner, from, shot.face, reach, gap);
  if (!on) return null;
  shot.pos = on.pos;
  shot.vel = on.turn(shot.vel);
  shot.face = on.turn(shot.face);
  shot.warps = (shot.warps ?? 0) + 1;
  w.events.push({ type: 'warp', owner: shot.owner, from, pos: shot.pos });
  return on;
}

/**
 * Rockets and plasma balls fly straight. A ball meets walls with its starting size, so it can swell without bursting on
 * the floor it flies along, but it meets players with its full size, if nothing solid stands between them and its middle.
 */
function moveRocket(w, r, dt) {
  const dir = norm(r.vel), dist = len(r.vel) * dt, grow = r.ball ? WEAPONS.plasma.balls[r.ball - 1].radius : 0;
  const hit = trace({ players: r.ball ? [] : targets(w, r) }, r.pos, dir, null, {}, grow);
  if (r.ball) {
    for (const p of targets(w, r)) {
      const h = hitPlayer(r.pos, dir, p.s, canSee(r.pos, centre(p)) ? ballRadius(r) : grow);
      if (h.t < hit.t) Object.assign(hit, { t: h.t, player: p });
    }
  }
  r.flown += Math.min(hit.t, dist);
  r.pos = add(r.pos, dir, Math.max(0, Math.min(hit.t, dist)));
  if (hit.t > dist) return true;
  if (!hit.player && warp(w, r, grow + 0.1, grow + 0.05)) return true;
  explode(w, r, r.ball ? 'plasma' : 'rocket', hit.player);
  return false;
}

/** What is in the air in place of rocket r: itself, or its cluster once it has flown far enough. */
function split(w, r, far = DEFAULTS.split) {
  if (r.ball || isMissile(r) || r.flown < far) return [r];
  w.events.push({ type: 'split', owner: r.owner, id: r.id, pos: r.pos });
  const dir = norm(r.vel), speed = len(r.vel), side = norm(cross(dir, Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), top = cross(side, dir);
  let number = 0;
  return CLUSTER.rings.flatMap(([n, k]) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + r.id; // turned by the rocket's number, so both computers agree
    return { ...r, id: r.id + CLUSTER.ids * ++number, vel: mul(norm(add(add(dir, side, Math.cos(a) * k), top, Math.sin(a) * k)), speed) };
  }));
}

/** Grenades fall toward the surface they last touched, bounce, and go off on an enemy or when the fuse ends. */
function moveGrenade(w, g, dt) {
  g.fuse -= dt;
  const n = normal(g.pos);
  if (dot(n, g.up) > 0.2) g.up = n;
  g.vel = add(g.vel, g.up, -GRENADE_GRAVITY * dt);
  const dir = norm(g.vel), dist = len(g.vel) * dt;
  let direct = null;
  for (const p of targets(w, g)) if (hitPlayer(g.pos, dir, p.s).t < dist + GRENADE_RADIUS) direct = p;
  if (direct || g.fuse <= 0) { explode(w, g, 'grenade', direct); return false; }
  g.pos = add(g.pos, g.vel, dt);
  const depth = GRENADE_RADIUS - field(g.pos);
  if (depth > 0) {
    const wall = normal(g.pos), into = dot(g.vel, wall);
    const on = into < -1.5 && warp(w, g, GRENADE_RADIUS, GRENADE_RADIUS + 0.05);
    if (on) {
      if (on.gate || dot(g.up, wall) > 0.5) g.up = normal(g.pos);
      return true;
    }
    g.pos = add(g.pos, wall, depth);
    g.up = wall;
    if (into < 0) {
      const bounce = into < -1.5 ? -into * GRENADE_BOUNCE : 0;
      g.vel = add(mul(add(g.vel, wall, -into), bounce ? GRENADE_GRIP : Math.exp(-3 * dt)), wall, bounce);
      if (bounce) w.events.push({ type: 'bounce', pos: g.pos, speed: -into, owner: g.owner });
    }
  }
  return true;
}

export function selectWeapon(p, k) {
  if (k === p.weapon || !p.owned[k] || !p.ammo[k]) return;
  p.weapon = k;
  p.cool = Math.max(p.cool, SWITCH);
}

function collect(w, p, item) {
  if (item.kind === 'health') {
    if (p.health >= MAX_HEALTH) return;
    p.health = Math.min(MAX_HEALTH, p.health + HEAL);
    item.wait = HEALTH_RETURN;
  } else {
    const gun = WEAPONS[item.kind];
    if (p.owned[item.kind] && p.ammo[item.kind] >= gun.max) return;
    p.owned[item.kind] = true;
    p.ammo[item.kind] = Math.min(gun.max, p.ammo[item.kind] + gun.pickup);
    item.wait = GUN_RETURN;
  }
  w.events.push({ type: 'pickup', who: p.id, kind: item.kind });
}

/** Pick up a dropped gun. Returns whether it is still there. */
function salvage(w, p, item) {
  const { kind, id } = item, { max } = WEAPONS[kind];
  if (len(add(feet(p.s), item.pos, -1)) >= PICKUP_REACH || (p.owned[kind] && p.ammo[kind] >= max)) return true;
  p.owned[kind] = true;
  p.ammo[kind] = Math.min(max, p.ammo[kind] + item.ammo);
  w.events.push({ type: 'pickup', who: p.id, kind, drop: id });
  return false;
}

/** One command from one player. */
function act(w, p, cmd, dt, tune) {
  // aim is an absolute heading. It is stale if a portal or respawn has turned the player since it was sent.
  if (cmd.aim && cmd.turns === p.s.turns) {
    const fwd = flat(cmd.aim, p.s.up);
    if (len(fwd) > 0.01) p.s.fwd = norm(fwd);
    p.s.pitch = cmd.pitch;
  } else if (cmd.yaw || (cmd.pitch && !cmd.aim)) look(p.s, cmd.yaw || 0, cmd.pitch || 0);
  const moved = step(p.s, cmd, dt, tune, p.gates);
  if (moved) w.events.push({ type: moved, who: p.id });

  p.cool = Math.max(WEAPONS[p.weapon].ramp ? -dt : 0, p.cool - dt);
  p.rest = Math.max(0, p.rest - dt);
  if (!p.rest) p.balls = 0;
  p.reload = Math.max(0, p.reload - dt);
  if (!p.reload) p.barrels = 0;
  if (cmd.weapon) selectWeapon(p, cmd.weapon);
  if (!p.ammo[p.weapon]) selectWeapon(p, ['rocket', 'plasma', 'shotgun', 'sniper', 'grenade', 'machine'].find((k) => p.owned[k] && p.ammo[k]));
  p.held = cmd.fire && WEAPONS[p.weapon].ramp ? Math.min(WEAPONS[p.weapon].ramp.seconds, p.held + dt) : 0;
  const charged = p.weapon === 'plasma' ? p.balls < WEAPONS.plasma.balls.length : p.weapon !== 'shotgun' || p.barrels < WEAPONS.shotgun.barrels;
  if (p.weapon === 'gate') { if ((cmd.fire || cmd.alt) && p.cool <= 0) placeGate(w, p, cmd.alt ? 1 : 0); }
  else if (cmd.fire && charged && p.cool <= 0 && p.ammo[p.weapon]) fire(w, p, cmd.seen);
  if (p.dead || guessing(w)) return;
  for (const item of w.pickups) if (!item.wait && len(add(feet(p.s), item.pos, -1)) < PICKUP_REACH) collect(w, p, item);
  w.drops = w.drops.filter((item) => salvage(w, p, item));
}

/**
 * Advance one tick. cmds[id]: { forward, right, jump, fire, alt?, weapon?, yaw?, pitch? }, or { aim, pitch, turns } to face
 * an absolute way. Online it can also be a list: none if a command is late, two to catch up.
 */
export function stepGame(w, cmds, dt, tune = DEFAULTS) {
  w.time += dt;
  w.events = [];
  for (const p of w.players) {
    p.s.size = tune.size;
    if (p.dead) {
      if (guessing(w)) continue;
      p.dead -= dt;
      if (p.dead <= 0) respawn(w, p);
      continue;
    }
    for (const cmd of [cmds[p.id] ?? []].flat()) if (!p.dead) act(w, p, frozen(w) ? { ...cmd, forward: 0, right: 0, jump: false, fire: false, alt: false, weapon: null } : cmd, dt, tune);
  }
  w.rockets = w.rockets.flatMap((r) => (moveRocket(w, r, dt) ? split(w, r, tune.split) : []));
  w.grenades = w.grenades.filter((g) => moveGrenade(w, g, dt));
  if (!guessing(w)) {
    for (const item of w.pickups) item.wait = Math.max(0, item.wait - dt);
    for (const item of w.drops) item.left -= dt;
    w.drops = w.drops.filter((item) => item.left > 0);
  }
  return w.events;
}
