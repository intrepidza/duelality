// The arena is one signed distance field: positive in open air, zero on the surface, negative in rock.
// Collision, gravity and the visible mesh all come from it, so they can't disagree.
import { mul, add, norm } from './vec.js';

export const HALF_HEIGHT = 7;
/** The maps to choose from. curve: the radius of every floor-to-wall and wall-to-roof curve. Nothing else differs, and
 *  the floor, roof and everything on them stay put. The whole game as it was with only `wide` is on the branch arena-wide-curves. */
export const MAPS = { tight: { name: 'Tighter curves', curve: 3 }, wide: { name: 'Original, wide curves', curve: 6 } };
export const DEFAULT_MAP = 'tight';
export let MAP = DEFAULT_MAP, CURVE = MAPS[MAP].curve;
/** Play on another map. A match, its bots and its picture must all use the same one, which createGame notes as w.map. */
export function setMap(key) { MAP = Object.hasOwn(MAPS, key) ? key : DEFAULT_MAP; CURVE = MAPS[MAP].curve; }
export const BOUNDS = { min: [-40, -8.4, -32], max: [40, 8.4, 32] };

// Keep at least 2 * CURVE of open floor between any two walls, or their curves meet in a crease.
const ROOMS = [[38, 18, 11], [19, 30, 11]]; // half x, half z, corner radius
const PILLARS = [[-24, 0, 2], [24, 0, 2]]; // x, z, radius
const SPINE = { halfLength: 9, radius: 1.2 }; // free-standing wall along z through the centre
// Raised areas. 'mounds' is the first design, kept to go back to: change LAYOUT and raise PROTOCOL in duel.js, as both
// players need the same arena. The whole game as it was then is on the branch arena-with-mounds.
const LAYOUTS = { // each hill: x, z, radius, height
  flat: { floor: [], roof: [] },
  mounds: { floor: [[0, 20, 7, 1.5], [0, -20, 7, 1.5]], roof: [[12, 0, 6.5, 1.4], [-12, 0, 6.5, 1.4]] },
};
const LAYOUT = LAYOUTS.flat;

// side: -1 = on the floor, 1 = on the roof. The roof set mirrors the floor set.
export const PAD_RADIUS = 1.6;
export const PADS = [
  [12, 11, -1], [-12, -11, -1], [24, -11, -1], [-24, 11, -1],
  [12, -11, 1], [-12, 11, 1], [24, 11, 1], [-24, -11, 1],
].map(([x, z, side]) => ({ x, z, side }));

// Forward pads throw you along the surface you're on, the way `dir` points. Compass: north is -z, east is +x.
// One each side of the centre wall. West side: floor faces north, roof south. East side: the other way round.
export const NORTH = [0, 0, -1], EAST = [1, 0, 0], SOUTH = [0, 0, 1], WEST = [-1, 0, 0];
export const BOOSTS = [[-9, 0, -1, NORTH], [9, 0, -1, SOUTH], [-9, 0, 1, SOUTH], [9, 0, 1, NORTH]].map(([x, z, side, dir]) => ({ x, z, side, dir }));

const room = (x, z, [hx, hz, r]) => {
  const qx = Math.abs(x) - hx + r, qz = Math.abs(z) - hz + r;
  return r - Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) - Math.min(Math.max(qx, qz), 0);
};
const smoothMax = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
};
const hills = (x, z, list) => {
  let y = 0;
  for (const [hx, hz, r, h] of list) {
    const t = ((x - hx) ** 2 + (z - hz) ** 2) / (r * r);
    if (t < 1) y += h * (1 - t) ** 2;
  }
  return y;
};

/** Distance to the nearest wall on the floor plan. */
export function plan(x, z) {
  let s = smoothMax(room(x, z, ROOMS[0]), room(x, z, ROOMS[1]), 6);
  for (const [px, pz, r] of PILLARS) s = Math.min(s, Math.hypot(x - px, z - pz) - r);
  const along = Math.max(Math.abs(z) - SPINE.halfLength, 0);
  return Math.min(s, Math.hypot(x, along) - SPINE.radius);
}

export function field(p) {
  const [x, y, z] = p;
  const v = Math.min(y + HALF_HEIGHT - hills(x, z, LAYOUT.floor), HALF_HEIGHT - hills(x, z, LAYOUT.roof) - y);
  const a = CURVE - plan(x, z), b = CURVE - v;
  return CURVE - Math.hypot(Math.max(a, 0), Math.max(b, 0)) - Math.min(Math.max(a, b), 0);
}

export function gradient(p) {
  const e = 0.01, [x, y, z] = p;
  return [
    (field([x + e, y, z]) - field([x - e, y, z])) / (2 * e),
    (field([x, y + e, z]) - field([x, y - e, z])) / (2 * e),
    (field([x, y, z + e]) - field([x, y, z - e])) / (2 * e),
  ];
}
/** Unit direction away from the nearest surface: "up" for anyone standing there. */
export const normal = (p) => norm(gradient(p));

/** Move a nearby point exactly onto the surface. */
export function project(p, steps = 3) {
  for (let i = 0; i < steps; i++) {
    const g = gradient(p), gg = g[0] ** 2 + g[1] ** 2 + g[2] ** 2;
    if (gg < 1e-6) break;
    p = add(p, mul(g, -field(p) / gg));
  }
  return p;
}

/** Distance along a ray (unit `dir`) to the first surface, up to `max`. */
export function raycast(from, dir, max = 150) {
  let t = 0;
  while (t < max) {
    const d = field(add(from, dir, t));
    if (d < 0.01) return t;
    t += Math.max(d, 0.02);
  }
  return max;
}

// A linked pair on the far end walls. The arena looks the same turned half way round its vertical axis,
// so going through is exactly that turn: x and z flip, and your speed and heading carry on.
export const PORTAL_RADIUS = 4.4;
export const PORTALS = [[37.5, 0, 0], [-37.5, 0, 0]];
export const throughPortal = ([x, y, z]) => [-x, y, -z];
// A shot flies into the wall, so it comes out of the other portal still heading the way it was aimed, at the same
// height and offset, as if the two were one window.
export const atPortal = (p, reach = 0.1) => Math.abs(p[0]) > 30 && Math.hypot(p[1], p[2]) < PORTAL_RADIUS && field(p) < reach;
/** Where a shot that hits a portal at p comes out, `gap` clear of the wall. */
export function portalExit(p, gap = 0.05) {
  const q = project([-p[0], p[1], p[2]], 5);
  return add(q, normal(q), gap);
}

// Guns and health sit only on the flat red floor and blue roof, never on the cream walls.
export const PICKUPS = [
  ['rocket', 0, -20, -1], ['rocket', 0, 20, 1],
  ['sniper', 12, 0, -1], ['sniper', -12, 0, 1],
  ['shotgun', -24, -11, -1], ['shotgun', 24, -11, 1],
  ['plasma', -12, 15, -1], ['plasma', 12, 15, 1],
  ['grenade', 24, 11, -1], ['grenade', -24, 11, 1],
  ['health', 0, 20, -1], ['health', -12, 0, -1], ['health', 17, -11, -1],
  ['health', 0, -20, 1], ['health', 12, 0, 1], ['health', -17, 11, 1],
].map(([kind, x, z, side]) => ({ kind, x, z, side }));

// x, z, side
export const SPAWNS = [
  [8, 14, -1], [-8, -14, -1], [17, 6, -1], [-17, -6, -1],
  [-8, 14, 1], [8, -14, 1], [-17, -6, 1], [17, 6, 1],
];

/** Point on the floor (side -1) or roof (side 1) at x, z. */
export const surfacePoint = ({ x, z, side }) => project([x, side * (HALF_HEIGHT - 0.5), z], 5);
export const padPoint = surfacePoint;
export const portalPoint = (i) => project(PORTALS[i], 5);
