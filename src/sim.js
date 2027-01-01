// Player movement. No rendering, input or clock in here: state + command + dt gives the next state,
// so bots can drive it now and a server can later. State is plain JSON.
import { add, mul, dot, len, cross, norm, flat, rot } from './vec.js';
import { field, normal, project, surfacePoint, throughPortal, PADS, PAD_RADIUS, BOOSTS, PORTALS, PORTAL_RADIUS, SPAWNS } from './arena.js';

export const TICK = 1 / 125;
// Body measurements at size 1, in metres above the feet.
export const EYE = 1.6;
const MAX_RISE = 14; // caps how fast a blast or a portal can throw you off the surface
export const GATE_RADIUS = 2.6; // of a portal placed with the portal gun
export const CENTRE = 0.9; // body centre above the feet; pad flips turn around it

// Metres and seconds. Quake 3's own values at 32 units to the metre.
export const DEFAULTS = {
  speed: 12, accel: 10, airAccel: 1, friction: 6, stopSpeed: 3,
  gravity: 25, jump: 8.4, padSpeed: 30, maxSpeed: 28,
  boostSpeed: 50, boostLift: 18, // forward pads: along the pad's direction, and off the surface. Lands you half way up the end wall
  wallBoost: 0.2, // extra run speed on walls: 0.2 is 20% faster
  // Every hop needs its own press. Pressed up to hopEarly seconds before landing it fires on touchdown;
  // friction starts hopLate seconds after landing. Between those, a hop keeps all its speed.
  hopEarly: 0.12, hopLate: 0.06,
  size: 1.4, // how big characters are: model, hit areas and eye height together
  doubleJump: 8.4, // speed of the second jump, in mid-air. 0 turns it off
  split: 20, // a rocket that has flown this far without hitting anything splits into a cluster of missiles
  jumpAnywhere: true, // false: the jump key only works on the floor
};

export const spawn = ([x, z, side] = SPAWNS[0]) => ({
  pos: surfacePoint({ x, z, side }), vel: [0, 0, 0], up: [0, -side, 0], fwd: norm([-x, 0, -z]), pitch: 0,
  mode: 'ground', // ground | air | flip (crossing after a jump pad)
  target: null, // up direction being flipped to. In the air: up on the surface a rocket jump left
  doubled: false, // second jump used since last on a surface?
  held: false, pressed: 99, landed: 99, // jump key down? seconds since it was pressed, and since landing
  size: DEFAULTS.size,
  portal: -1, // portal you came out of, ignored until stepped off
  gate: -1, // portal-gun portal you came out of, ignored until stepped off
  turns: 0, // times a portal or respawn has turned you round
  thrown: false, // going faster than maxSpeed because a forward pad threw you?
  pad: -1, // pad last used, ignored until stepped off
});

/** Turn up and heading together, so running over a curve never twists the view. */
function turnUp(s, target, maxAngle) {
  const c = Math.max(-1, Math.min(1, dot(s.up, target)));
  const ang = Math.min(Math.acos(c), maxAngle);
  if (ang < 1e-6) return;
  // Exactly opposite has no unique axis: roll around the heading, which keeps you facing the same way.
  const axis = c < -0.999 ? s.fwd : norm(cross(s.up, target));
  s.up = norm(rot(s.up, axis, ang));
  s.fwd = norm(flat(rot(s.fwd, axis, ang), s.up));
}

/** Hitting a curve at full speed can outrun the smooth turn. Turn further, just enough to keep your eyes out of the wall. */
function clearEyes(s) { for (let i = 0; i < 80 && field(eye(s)) < 0.3; i++) turnUp(s, normal(s.pos), 0.04); }

export function look(s, yaw, pitch) {
  s.fwd = norm(flat(rot(s.fwd, s.up, yaw), s.up));
  s.pitch = Math.max(-1.54, Math.min(1.54, s.pitch + pitch));
}

export const eye = (s) => add(s.pos, s.up, (s.mode === 'flip' ? EYE - CENTRE : EYE) * s.size);
/** Feet position in every mode (during a flip, pos is the body centre). */
export const feet = (s) => (s.mode === 'flip' ? add(s.pos, s.up, -CENTRE * s.size) : s.pos);
export const viewDir = (s) => add(mul(s.fwd, Math.cos(s.pitch)), s.up, Math.sin(s.pitch));

/** Push a player. Enough lift throws them into the air. Only their own rocket gets a higher maxRise, and can carry them to another side. */
export function knock(s, push, maxRise = MAX_RISE) {
  if (s.mode === 'flip') return;
  const lift = dot(push, s.up);
  if (s.mode === 'ground') {
    if (lift > 3) s.mode = 'air';
    else push = flat(push, s.up);
  }
  s.vel = add(s.vel, push);
  const rise = dot(s.vel, s.up);
  if (rise > maxRise) s.vel = add(s.vel, s.up, maxRise - rise);
  if (maxRise > MAX_RISE && s.mode === 'air') s.target ??= [...s.up];
}

/** Run speed: the full boost on walls, easing in over the curves. */
export function runSpeed(n, t) {
  const wall = Math.max(0, Math.min(1, (0.85 - Math.abs(n[1])) / 0.15));
  return t.speed * (1 + t.wallBoost * wall);
}
export const surfaceOf = (n) => (n[1] > 0.7 ? 'Floor' : n[1] < -0.7 ? 'Roof' : 'Wall');

function accelerate(s, wish, wishSpeed, accel, dt) {
  const gain = wishSpeed - dot(s.vel, wish);
  if (gain > 0) s.vel = add(s.vel, wish, Math.min(accel * wishSpeed * dt, gain));
}

function wishDir(s, cmd, n) {
  const w = add(mul(s.fwd, cmd.forward), cross(s.fwd, s.up), cmd.right);
  const f = flat(w, n), l = len(f);
  return l > 1e-4 ? { dir: mul(f, 1 / l), amount: Math.min(len(w), 1) } : { dir: [0, 0, 0], amount: 0 };
}

/** Pads first, then forward pads. */
const ALL_PADS = [...PADS, ...BOOSTS];
function touchedPad(s) {
  if (field(s.pos) > 0.6) return -1;
  return ALL_PADS.findIndex((p) => p.side * s.pos[1] > 3 && Math.hypot(s.pos[0] - p.x, s.pos[2] - p.z) < PAD_RADIUS);
}

function touchedPortal(s) {
  if (field(s.pos) > 1) return -1;
  return PORTALS.findIndex(([x]) => x * s.pos[0] > 0 && Math.abs(s.pos[0]) > 30 && Math.hypot(s.pos[1], s.pos[2]) < PORTAL_RADIUS);
}

/** Is p, on or close to a surface, within the ring of a placed portal g? The ring is a flat disc pressed onto the surface, so
 * go back along the surface's own direction at p to the flat disc. That gives the ring as drawn, on curves and pillars too. */
export function onGate(p, g) {
  const d = add(p, g, -1);
  if (len(d) > GATE_RADIUS + 0.6) return false;
  const n = normal(g), m = normal(p), lean = dot(n, m);
  return lean > 0.2 && len(add(d, m, -dot(d, n) / lean)) < GATE_RADIUS;
}

/** Which of a player's own two portals they are at, if both are placed. */
function touchedGate(s, gates) {
  if (!gates?.[0] || !gates[1]) return -1;
  const over = (g) => { const n = normal(g), d = add(s.pos, g, -1), h = dot(d, n); return h > -1 && h < 6 && len(flat(d, n)) < GATE_RADIUS; };
  // One you just came out of stays off until you step off it sideways, so landing back on it doesn't send you round again.
  if (s.gate >= 0 && !over(gates[s.gate])) s.gate = -1;
  return field(s.pos) > 0.6 ? -1 : gates.findIndex((g, i) => i !== s.gate && onGate(s.pos, g));
}

/** How directions turn between a pair of portals. fwd settles it when they face exactly opposite ways. */
export function gateTurn(from, to, fwd) {
  const a = normal(from), b = normal(to), c = Math.max(-1, Math.min(1, dot(a, b)));
  let level = flat(fwd, a);
  if (len(level) < 0.01) level = cross(a, Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  const axis = norm(c < -0.999 ? level : cross(a, b));
  return (v) => (c > 0.9999 ? v : rot(v, axis, Math.acos(c)));
}

/** As gateTurn, but for looks and shots: what goes into one surface comes up out of the other, as if through a window. */
export function gateWindow(from, to, fwd) {
  const turn = gateTurn(from, to, fwd), n = normal(from);
  return (v) => turn(add(v, n, -2 * dot(v, n)));
}

/** Go in at one portal and out of its partner, the shortest turn round from one surface to the other. Falling in throws you out as fast. */
function throughGate(s, from, to) {
  const a = normal(from), turn = gateTurn(from, to, s.fwd);
  const speed = s.mode === 'air' ? Math.min(MAX_RISE, Math.abs(dot(s.vel, a))) : 0;
  const pos = project(add(to, turn(flat(add(s.pos, from, -1), a))), 5), n = normal(pos);
  const along = flat(s.vel, a);
  s.vel = add(mul(norm(flat(turn(along), n)), len(s.mode === 'air' ? along : s.vel)), n, speed);
  s.fwd = norm(flat(turn(s.fwd), n));
  s.up = n;
  s.target = null;
  s.pos = s.mode === 'air' ? add(pos, n, 0.05) : pos;
  s.turns++;
}

/** Advance one tick. cmd: { forward, right: -1..1, jump: bool }. gates: this player's two portal-gun portals, if any.
 * Returns 'jump', 'double', 'pad', 'boost', 'portal', 'travel', 'land' or null. */
export function step(s, cmd, dt, t = DEFAULTS, gates = null) {
  let event = null;
  s.pressed = cmd.jump && !s.held ? 0 : s.pressed + dt;
  s.held = cmd.jump;
  s.landed += dt;

  if (s.mode === 'flip') {
    s.vel = add(s.vel, s.target, -t.gravity * dt);
    s.pos = add(s.pos, s.vel, dt);
    turnUp(s, s.target, Math.PI * (t.padSpeed / 12) * dt);
    const n = normal(s.pos);
    if (field(s.pos) <= CENTRE * s.size && dot(s.vel, n) < 0) {
      s.pos = project(s.pos);
      s.vel = flat(s.vel, n);
      s.mode = 'ground';
      s.target = null;
      s.landed = 0;
      clearEyes(s);
      event = 'land';
    }
    return event;
  }

  let n = normal(s.pos);
  if (s.mode === 'ground') {
    s.doubled = false;
    const canJump = s.pressed <= t.hopEarly && (t.jumpAnywhere || surfaceOf(n) === 'Floor');
    if (canJump) {
      s.vel = add(s.vel, n, t.jump);
      s.mode = 'air';
      s.pressed = 99;
      event = 'jump';
    } else {
      const v = len(s.vel);
      if (v > 0 && s.landed > t.hopLate) s.vel = mul(s.vel, Math.max(v - Math.max(v, t.stopSpeed) * t.friction * dt, 0) / v);
      const w = wishDir(s, cmd, n);
      accelerate(s, w.dir, runSpeed(n, t) * w.amount, t.accel, dt);
      const speed = len(s.vel);
      s.pos = project(add(s.pos, s.vel, dt)); // always held to the surface
      n = normal(s.pos);
      s.vel = mul(norm(flat(s.vel, n)), speed); // curves redirect speed, never cost it
    }
  }
  if (s.mode === 'air') {
    // Gravity follows the nearest surface, but may only swing gradually: a jump can't swap floor for roof.
    if (dot(n, s.up) < 0.2) n = s.up;
    // A rocket jump is pulled straight back while it rises. Once the body is nearer the opposite side, or past its
    // peak and nearer another surface, gravity switches and it turns over to land there, as from a jump pad.
    const home = s.target ?? s.up, rising = !!s.target && dot(s.vel, home) > 0.5;
    if (s.target) {
      const middle = add(s.pos, s.up, CENTRE * s.size), near = normal(middle);
      if (dot(near, home) < (rising ? -0.5 : 0.2)) {
        s.pos = middle;
        s.target = near;
        s.mode = 'flip';
        return null;
      }
    }
    if (rising) n = home;
    // A press just before touchdown is saved for the hop, so it never uses up the second jump.
    const rise = dot(s.vel, n), landing = rise < 0 && field(s.pos) < -rise * t.hopEarly;
    if (s.pressed === 0 && !s.doubled && !landing && t.doubleJump && (t.jumpAnywhere || surfaceOf(n) === 'Floor')) {
      s.vel = add(s.vel, n, Math.max(0, t.doubleJump - rise));
      s.doubled = true;
      s.pressed = 99;
      event = 'double';
    }
    const w = wishDir(s, cmd, n);
    accelerate(s, w.dir, t.speed * w.amount, t.airAccel, dt);
    s.vel = add(s.vel, n, -t.gravity * dt);
    s.pos = add(s.pos, s.vel, dt);
    const head = eye(s);
    if (field(head) < 0.4 && dot(s.vel, home) > 0 && dot(normal(head), home) < -0.3) s.vel = flat(s.vel, home); // bumped the far side
    if (field(s.pos) <= 0) {
      s.pos = project(s.pos);
      n = normal(s.pos);
      if (dot(s.vel, n) <= 0) {
        s.vel = flat(s.vel, n);
        if (!rising) {
          s.mode = 'ground';
          s.target = null;
          s.landed = 0;
          event = 'land';
        } else n = home; // slide up along the wall
      }
    }
  }
  const v = len(s.vel);
  if (v <= t.maxSpeed) s.thrown = false;
  else if (!s.thrown) s.vel = mul(s.vel, t.maxSpeed / v);
  turnUp(s, n, Math.acos(Math.max(-1, Math.min(1, dot(s.up, n)))) * (1 - Math.exp(-18 * dt)));
  clearEyes(s);

  const portal = touchedPortal(s);
  if (portal < 0) s.portal = -1;
  else if (portal !== s.portal) {
    for (const k of ['pos', 'vel', 'up', 'fwd', 'target']) if (s[k]) s[k] = throughPortal(s[k]);
    s.portal = 1 - portal;
    s.turns++;
    return 'portal';
  }

  const gate = touchedGate(s, gates);
  if (gate >= 0) {
    throughGate(s, gates[gate], gates[1 - gate]);
    s.gate = 1 - gate;
    return 'travel';
  }

  const pad = touchedPad(s);
  if (pad < 0) s.pad = -1;
  else if (pad !== s.pad) {
    s.pad = pad;
    const { dir } = ALL_PADS[pad];
    if (dir) {
      n = normal(s.pos);
      s.vel = add(mul(norm(flat(dir, n)), t.boostSpeed), n, t.boostLift);
      s.mode = 'air';
      s.thrown = true;
      s.target = null;
      return 'boost';
    }
    const away = [0, -PADS[pad].side, 0];
    s.pos = add(s.pos, s.up, CENTRE * s.size);
    s.vel = add(flat(s.vel, away), away, t.padSpeed);
    s.target = mul(away, -1);
    s.mode = 'flip';
    event = 'pad';
  }
  return event;
}
