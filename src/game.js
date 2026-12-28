// The match: players, weapons, rockets, grenades, pickups and scores. Like sim.js, no rendering or input.
// One command per player goes in, and a list of events comes out for the view and sound to act on.
// Online, the player who joined runs this too, to show their own moves before the host confirms them. Their copy
// sets w.me, which makes it a guess: it moves and pushes that one player, but never decides damage or pickups.
import { add, mul, dot, len, cross, norm, flat } from './vec.js';
import { field, normal, raycast, surfacePoint, PICKUPS, SPAWNS } from './arena.js';
import { spawn, step, look, eye, feet, viewDir, knock, DEFAULTS, CENTRE } from './sim.js';

// refire in seconds, spread in radians
export const WEAPONS = {
  machine: { name: 'Machine gun', damage: 7, refire: 0.1, spread: 0.014, start: 100, pickup: 50, max: 200 },
  rocket: { name: 'Rocket launcher', damage: 100, refire: 0.8, speed: 28, splash: 3.75, start: 0, pickup: 10, max: 30 },
  sniper: { name: 'Sniper rifle', damage: 70, head: 2, refire: 1.4, spread: 0, start: 0, pickup: 8, max: 20 },
  grenade: { name: 'Grenade launcher', damage: 100, refire: 0.8, speed: 21, lob: 3, fuse: 2.5, splash: 4.5, start: 0, pickup: 8, max: 20 },
};
export const WEAPON_KEYS = Object.keys(WEAPONS);
export const MAX_HEALTH = 100;
const HEAL = 25, HEALTH_RETURN = 15, GUN_RETURN = 10, PICKUP_REACH = 1.3, RESPAWN = 2, SWITCH = 0.25;
const PUSH = 0.14; // metres per second of knockback per point of damage
// Explosions throw enemies: a base shove plus lift, so they leave the ground and friction can't stop them.
const BLAST_SHOVE = 6, BLAST_LIFT = 5;
const GRENADE_GRAVITY = 22, GRENADE_BOUNCE = 0.5, GRENADE_GRIP = 0.82, GRENADE_RADIUS = 0.12;
const BODY = { low: 0.4, high: 1.25, radius: 0.42 }, HEAD = { height: 1.62, radius: 0.28 };

const guessing = (w) => w.me !== undefined;
const random = (w) => (w.seed = (w.seed * 16807) % 2147483647) / 2147483647;
/** A number from 0 to 1 that depends only on which shot this is, so both computers scatter bullets alike. */
const scatter = (p, k) => { const v = Math.sin(p.shots * 12.9898 + p.id * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
export const centre = (p) => add(feet(p.s), p.s.up, CENTRE * p.s.size);

const loadout = () => ({
  health: MAX_HEALTH, weapon: 'machine', cool: 0, dead: 0,
  ammo: Object.fromEntries(WEAPON_KEYS.map((k) => [k, WEAPONS[k].start])),
  owned: Object.fromEntries(WEAPON_KEYS.map((k) => [k, k === 'machine'])),
});

export function createGame(names, seed = 1) {
  const w = { time: 0, seed, rockets: [], grenades: [], events: [], players: [], pickups: PICKUPS.map((p) => ({ ...p, pos: surfacePoint(p), wait: 0 })) };
  names.forEach((name, id) => w.players.push({ id, name, frags: 0, shots: 0, s: spawn(SPAWNS[id ? 5 : 0]), ...loadout() }));
  return w;
}

function respawn(w, p) {
  const others = w.players.filter((o) => o !== p && !o.dead).map((o) => o.s.pos);
  const room = (sp) => Math.min(99, ...others.map((o) => len(add(o, surfacePoint({ x: sp[0], z: sp[1], side: sp[2] }), -1)))) + random(w) * 12;
  const best = SPAWNS.map((sp) => [room(sp), sp]).sort((a, b) => b[0] - a[0])[0][1];
  Object.assign(p, loadout(), { s: { ...spawn(best), turns: p.s.turns + 1 } });
  w.events.push({ type: 'spawn', who: p.id });
}

export function hurt(w, target, by, amount, push, head = false, weapon = by.weapon) {
  if (target.dead) return;
  if (guessing(w) && target.id !== w.me) return;
  knock(target.s, push);
  if (guessing(w)) return;
  const damage = Math.round(target === by ? amount / 2 : amount);
  if (damage <= 0) return;
  target.health -= damage;
  w.events.push({ type: 'hurt', who: target.id, by: by.id, damage, head });
  if (target.health > 0) return;
  target.health = 0;
  target.dead = RESPAWN;
  by.frags += target === by ? -1 : 1;
  w.events.push({ type: 'kill', who: target.id, by: by.id, weapon, head, pos: centre(target) });
}

/** First hit of a ray on a sphere, or Infinity. */
function hitSphere(from, dir, c, r) {
  const o = add(from, c, -1), b = dot(o, dir), q = b * b - dot(o, o) + r * r;
  const t = -b - Math.sqrt(Math.max(q, 0));
  return q >= 0 && t > 0 ? t : Infinity;
}
function hitPlayer(from, dir, s) {
  const f = feet(s), k = s.size, head = hitSphere(from, dir, add(f, s.up, HEAD.height * k), HEAD.radius * k);
  let body = Infinity;
  for (let i = 0; i <= 4; i++) body = Math.min(body, hitSphere(from, dir, add(f, s.up, (BODY.low + ((BODY.high - BODY.low) * i) / 4) * k), BODY.radius * k));
  return { t: Math.min(head, body), head: head < body };
}

/** What a shot from `from` along `dir` meets first. seen: where the shooter saw the others, if not where they are now. */
export function trace(w, from, dir, ignore, seen = {}) {
  const best = { t: raycast(from, dir), player: null, head: false };
  for (const p of w.players) {
    if (p === ignore || p.dead) continue;
    const h = hitPlayer(from, dir, seen[p.id] ?? p.s);
    if (h.t < best.t) Object.assign(best, { t: h.t, player: p, head: h.head });
  }
  return best;
}
export function canSee(a, b) {
  const d = add(b, a, -1), l = len(d);
  return raycast(a, mul(d, 1 / l), l) >= l - 0.05;
}

function fire(w, p, seen) {
  const gun = WEAPONS[p.weapon], from = eye(p.s);
  let dir = viewDir(p.s);
  p.ammo[p.weapon]--;
  p.shots++;
  p.cool = gun.refire;
  if (gun.speed) {
    const shot = { id: p.shots * 2 + p.id, owner: p.id, pos: add(from, dir, 0.5), vel: mul(dir, gun.speed) };
    if (gun.fuse) w.grenades.push({ ...shot, vel: add(shot.vel, p.s.up, gun.lob), up: p.s.up, fuse: gun.fuse });
    else w.rockets.push(shot);
    w.events.push({ type: 'shot', who: p.id, weapon: p.weapon, from });
    return;
  }
  if (gun.spread) {
    const a = scatter(p, 1) * Math.PI * 2, r = Math.sqrt(scatter(p, 2)) * gun.spread, side = cross(p.s.fwd, p.s.up);
    dir = norm(add(add(dir, side, Math.cos(a) * r), cross(side, dir), Math.sin(a) * r));
  }
  const hit = trace(w, from, dir, p, seen);
  w.events.push({ type: 'shot', who: p.id, weapon: p.weapon, from, to: add(from, dir, hit.t), hit: hit.player?.id ?? null });
  if (hit.player) hurt(w, hit.player, p, gun.damage * (hit.head && gun.head ? gun.head : 1), mul(dir, gun.damage * PUSH), hit.head && !!gun.head);
}

function explode(w, shot, kind, direct) {
  const { damage, splash } = WEAPONS[kind], by = w.players[shot.owner];
  const at = add(shot.pos, normal(shot.pos), 0.15);
  w.events.push({ type: 'explode', pos: at, id: shot.id });
  for (const p of w.players) {
    if (p.dead) continue;
    const away = add(centre(p), at, -1), gap = Math.max(len(away) - BODY.radius * p.s.size, 0);
    const amount = p === direct ? damage : damage * (1 - gap / splash);
    if (amount <= 0 || (p !== direct && !canSee(at, centre(p)))) continue;
    let push = mul(norm(away), amount * PUSH);
    if (p !== by) push = add(add(push, norm(away), BLAST_SHOVE), p.s.up, BLAST_LIFT);
    hurt(w, p, by, amount, push, false, kind);
  }
}

/** Who a rocket or grenade can hit. A guess leaves hits on the other player to the host. */
const targets = (w, shot) => w.players.filter((p) => p.id !== shot.owner && !p.dead && (!guessing(w) || p.id === w.me));

function moveRocket(w, r, dt) {
  const dir = norm(r.vel), dist = len(r.vel) * dt, hit = trace({ players: targets(w, r) }, r.pos, dir);
  r.pos = add(r.pos, dir, Math.min(hit.t, dist));
  if (hit.t > dist) return true;
  explode(w, r, 'rocket', hit.player);
  return false;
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
    const gun = WEAPONS[item.kind], fresh = !p.owned[item.kind];
    if (!fresh && p.ammo[item.kind] >= gun.max) return;
    p.owned[item.kind] = true;
    p.ammo[item.kind] = Math.min(gun.max, p.ammo[item.kind] + gun.pickup);
    item.wait = GUN_RETURN;
    if (fresh) selectWeapon(p, item.kind);
  }
  w.events.push({ type: 'pickup', who: p.id, kind: item.kind });
}

/** One command from one player. */
function act(w, p, cmd, dt, tune) {
  // aim is an absolute heading. It is stale if a portal or respawn has turned the player since it was sent.
  if (cmd.aim && cmd.turns === p.s.turns) {
    const fwd = flat(cmd.aim, p.s.up);
    if (len(fwd) > 0.01) p.s.fwd = norm(fwd);
    p.s.pitch = cmd.pitch;
  } else if (cmd.yaw || (cmd.pitch && !cmd.aim)) look(p.s, cmd.yaw || 0, cmd.pitch || 0);
  const moved = step(p.s, cmd, dt, tune);
  if (moved) w.events.push({ type: moved, who: p.id });

  p.cool = Math.max(0, p.cool - dt);
  if (cmd.weapon) selectWeapon(p, cmd.weapon);
  if (!p.ammo[p.weapon]) selectWeapon(p, ['rocket', 'sniper', 'grenade', 'machine'].find((k) => p.owned[k] && p.ammo[k]));
  if (cmd.fire && p.cool <= 0 && p.ammo[p.weapon]) fire(w, p, cmd.seen);
  if (p.dead || guessing(w)) return;
  for (const item of w.pickups) if (!item.wait && len(add(feet(p.s), item.pos, -1)) < PICKUP_REACH) collect(w, p, item);
}

/**
 * Advance one tick. cmds[id]: { forward, right, jump, fire, weapon?, yaw?, pitch? }, or { aim, pitch, turns } to face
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
    for (const cmd of [cmds[p.id] ?? []].flat()) if (!p.dead) act(w, p, cmd, dt, tune);
  }
  w.rockets = w.rockets.filter((r) => moveRocket(w, r, dt));
  w.grenades = w.grenades.filter((g) => moveGrenade(w, g, dt));
  if (!guessing(w)) for (const item of w.pickups) item.wait = Math.max(0, item.wait - dt);
  return w.events;
}
