// The five characters: TV-gladiator sports armour in matte metal, built in code from flat faces with hard edges. Each is about 1.85 tall and faces
// -z with its feet at y = 0. Their names are CHARACTERS and RETIRED in game.js.
import * as THREE from 'three';
import { merge } from './mesh.js';
import { surface, strip, halo, haloGeometry } from './finish.js';

const PI = Math.PI, V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const gauss = (d, w) => Math.exp(-(d * d) / (w * w));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* ---------- surfaces: a function (angle, y) -> point. Angle 0 is the front, +90 degrees is +x. ---------- */

// Outlines seen from above, front to back down the right side, as [across, forward] on a unit square.
const BOX = [[0.62, 1], [1, 0.5], [1, -0.5], [0.62, -1]], KEEL = [[0, 1.12], [0.72, 0.74], [1, 0.1], [0.62, -0.92]];
const CHEST = [[0, 1.06], [0.62, 0.98], [1, 0.42], [1, -0.4], [0.62, -0.98]];
// Flat faces between the corners of an outline at each level. corner(x, f, level) places one corner.
function facets(outline, levels, corner) {
  const ring = [...outline.filter(([x]) => x).map(([x, f]) => [-x, f]).reverse(), ...outline].sort((a, b) => Math.atan2(...a) - Math.atan2(...b)), n = ring.length;
  const angles = ring.map(([x, f]) => Math.atan2(x, f)), grid = levels.map((l) => ring.map(([x, f]) => corner(x, f, l)));
  const P = (a, y) => {
    a = wrap(a);
    let k = angles.findIndex((q) => q > a); if (k < 0) k = 0;
    const i = (k + n - 1) % n, [x0, f0] = ring[i], dx = ring[k][0] - x0, df = ring[k][1] - f0, sin = Math.sin(a), cos = Math.cos(a);
    const s = (f0 * sin - x0 * cos) / (dx * cos - df * sin);
    let j = 0; while (j < levels.length - 2 && y > levels[j + 1]) j++;
    const t = clamp((y - levels[j]) / (levels[j + 1] - levels[j]), 0, 1), at = (g) => g[i].clone().lerp(g[k], s);
    return at(grid[j]).lerp(at(grid[j + 1]), t);
  };
  return Object.assign(P, { angles, levels, range: [levels[0], levels[levels.length - 1]] });
}
// Tube through rings of [y, half-width, half-depth, z offset]. bump(x, f, y) pushes single corners outwards.
function surf(rings, { outline = BOX, bump } = {}) {
  const R = [...rings].sort((a, b) => a[0] - b[0]);
  return facets(outline, R.map((r) => r[0]), (x, f, y) => { const [, w, d, z = 0] = R.find((r) => r[0] === y), b = bump ? bump(Math.atan2(x, f), y) : 0; return V(x * (w + b), y, -f * (d + b) + z); });
}
// Chiselled block with a flat top and bottom: y runs from -1 (bottom) to 1 (top).
function dome(rx, ry, rz, outline = BOX) {
  const at = { [-1]: [0.6, -0.96], [-0.45]: [1, -0.4], 0.3: [1, 0.36], 0.8: [0.62, 0.98], 1: [0.02, 1] };
  return facets(outline, [-1, -0.45, 0.3, 0.8, 1], (x, f, t) => V(x * at[t][0] * rx, at[t][1] * ry, -f * at[t][0] * rz));
}
function outward(P, a, y) {
  const [lo, hi] = P.range, e = (hi - lo) * 0.004, yy = clamp(y, lo + e * 2, hi - e * 2);
  return P(a, yy + e).sub(P(a, yy - e)).cross(P(a + 0.01, yy).sub(P(a - 0.01, yy))).normalize();
}
// Every four-sided face gets its own flat shading.
function gridGeometry(pts, na, ny, closed) {
  const pos = [], nor = [], face = [], index = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < na - (closed ? 0 : 1); i++) {
    const k = (i + 1) % na, q = [pts[j * na + i], pts[j * na + k], pts[(j + 1) * na + i], pts[(j + 1) * na + k]], b = pos.length / 3;
    const n = q[3].clone().sub(q[0]).cross(q[1].clone().sub(q[2])).normalize();
    for (const p of q) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); }
    const w = (q[0].distanceTo(q[1]) + q[2].distanceTo(q[3])) / 2, h = (q[0].distanceTo(q[2]) + q[1].distanceTo(q[3])) / 2;
    face.push(0, 0, w, h, w, 0, w, h, 0, h, w, h, w, h, w, h); // where each corner is on the face, and the face's size, in metres
    index.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('face', new THREE.Float32BufferAttribute(face, 4));
  g.setIndex(index);
  return g;
}
const flat = (geo) => { const g = geo.index ? geo.toNonIndexed() : geo; g.computeVertexNormals(); return g; };
const between = (list, lo, hi, gap) => list.filter((v) => v > lo + gap && v < hi - gap);
function solid(P, [lo, hi] = P.range) {
  const ys = [lo, ...between(P.levels, lo, hi, 1e-4), hi], n = P.angles.length;
  return gridGeometry(ys.flatMap((y) => P.angles.map((a) => P(a, y))), n, ys.length, true);
}
// A sheet of armour hugging a surface, with bevelled edges and an optional raised rim. It creases where the surface does.
// a: [centre, half-width], y: [low, high] or a function of -1..1 across the plate returning that.
function plate(P, { a: [ac, aw], y, o = 0.006, th = 0.014, rim = 0, edge = 0.007, swell = 0 }) {
  const yr = typeof y === 'function' ? y : () => y, closed = aw >= 3.14;
  const [m0, m1] = yr(0), mid = (m0 + m1) / 2;
  let la = 0; for (let i = 0; i < 8; i++) la += P(ac - aw + aw * i / 4, mid).distanceTo(P(ac - aw + aw * (i + 1) / 4, mid));
  const ly = P(ac, m0).distanceTo(P(ac, m1));
  const steps = (L, creases) => {
    const e = Math.min(0.2, edge * 2 / L), s = [[-1, -0.4], [-1, 0.6], [-1 + e, 1 + rim]];
    let k = -1 + e;
    if (rim) { s.push([-1 + 2.4 * e, 1 + rim], [-1 + 3.2 * e, 1]); k = -1 + 3.2 * e; }
    const half = [...s];
    for (const c of between(creases, k, -k, 0.02)) s.push([c, 1]);
    for (const [q, f] of half.reverse()) s.push([-q, f]);
    return s;
  };
  // Where the surface's own corners and levels fall across the plate, plus its middle if its outline or bulge needs one.
  const across = closed ? [] : P.angles.flatMap((c) => [-1, 0, 1].map((t) => (c + t * 2 * PI - ac) / aw)), up = P.levels.map((l) => 2 * (l - m0) / (m1 - m0) - 1);
  if (!closed && (typeof y === 'function' || swell) && !across.some((c) => Math.abs(c) < 0.12)) across.push(0);
  if (swell) up.push(0);
  const order = (list) => list.sort((a, b) => a - b).filter((v, i, l) => !i || v - l[i - 1] > 0.02);
  const A = closed ? P.angles.map((c) => [wrap(c - ac) / PI, 9]).sort((p, q) => p[0] - q[0]) : steps(la, order(across)), Y = steps(ly, order(up)), pts = [];
  for (const [v, fv] of Y) for (const [u, fu] of A) {
    const [lo, hi] = yr(u), yy = lo + (hi - lo) * (v + 1) / 2, aa = ac + (closed ? PI : aw) * u;
    const f = Math.min(fu, fv) < 1 ? Math.min(fu, fv) : Math.max(fu === 9 ? 0 : fu, fv);
    pts.push(P(aa, yy).addScaledVector(outward(P, aa, yy), o + th * f + swell * (1 - v * v) * (closed ? 1 : 1 - u * u)));
  }
  return gridGeometry(pts, A.length, Y.length, closed);
}
const ball = (r) => (r > 0.03 ? solid(dome(r * 1.04, r, r * 1.04)) : new THREE.IcosahedronGeometry(r * 1.1, 0));
const rod = (r, l, r2 = r) => new THREE.CylinderGeometry(r, r2, l, r < 0.015 ? 4 : 8).rotateY(PI / 8);
const hoop = (R, r) => new THREE.TorusGeometry(R * 1.03, r * 1.15, 4, 8).rotateZ(PI / 8);
const block = (w, h, d, b = 0.006) => {
  const s = new THREE.Shape(), x = w / 2 - b, y = h / 2 - b;
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 1 }).translate(0, 0, -d / 2 + b);
};
// Straight square bars from point to point.
const pipe = (pts, r) => merge(pts.slice(1).map((q, i) => {
  const d = q.clone().sub(pts[i]), l = d.length();
  return flat(new THREE.CylinderGeometry(r * 1.2, r * 1.2, l + r, 4).rotateY(PI / 4)).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate((pts[i].x + q.x) / 2, (pts[i].y + q.y) / 2, (pts[i].z + q.z) / 2);
}));
function star(r, d = 0.01) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = i * PI / 5, q = i % 2 ? r * 0.42 : r; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * q, Math.cos(a) * q); }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 }).rotateY(PI);
}
function blade(points, d = 0.012) { // flat fin in the y/z plane; points are [z, y]
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 }).translate(0, 0, -d / 2).rotateY(PI / 2);
}

/* ---------- body ---------- */

const HIP = 0.94, UPPER = 0.29, FORE = 0.27, THIGH = 0.44, SHIN = 0.41;

function body(spec) {
  const { chest: c = 1, waist: w = 1, arm = 1, leg = 1, hips = 1, bust = 0 } = spec;
  const root = new THREE.Group(), bones = {}, lists = {};
  const bone = (name, parent, x, y, z) => { const b = new THREE.Group(); b.name = name; b.position.set(x, y, z); parent.add(b); bones[name] = b; lists[name] = {}; return b; };
  const spine = bone('spine', root, 0, HIP, 0);
  bone('head', spine, 0, 0.735, -0.012);
  const sx = 0.2 * c;
  for (const [n, s] of [['L', -1], ['R', 1]]) {
    bone('lower' + n, bone('upper' + n, spine, s * sx, 0.465, 0), 0, -UPPER, 0);
    bone('hand' + n, bones['lower' + n], 0, -FORE, 0);
    bone('shin' + n, bone('thigh' + n, spine, s * 0.095 * hips, -0.02, 0), 0, -THIGH, 0);
    bone('foot' + n, bones['shin' + n], 0, -SHIN, 0);
  }
  // Add a part to a bone. Everything is merged by bone and material at the end.
  const put = (b, mat, geo, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    geo = flat(geo).applyMatrix4(new THREE.Matrix4().compose(V(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(...scale)));
    (lists[b][mat] ||= []).push(geo);
  };
  const S = {
    torso: surf([[-0.13, 0.03, 0.05], [-0.1, 0.105 * hips, 0.095], [-0.02, 0.168 * hips, 0.122, 0.006], [0.06, 0.16 * hips, 0.115], [0.15, 0.138 * w, 0.102 * w], [0.26, 0.162 * (c + w) / 2, 0.115 * (c + w) / 2], [0.38, 0.2 * c, 0.135 * c], [0.47, 0.19 * c, 0.118 * c, 0.006], [0.53, 0.125 * c, 0.088 * c, 0.008], [0.58, 0.066, 0.068, 0.004], [0.7, 0.06, 0.064, -0.006]], {
      outline: CHEST,
      bump: (a, y) => (0.012 + bust) * gauss(Math.abs(a) - 0.55, 0.3) * gauss(y - 0.38, 0.05) // chest
        + 0.02 * gauss(Math.abs(a) - 2.6, 0.4) * gauss(y + 0.02, 0.06), // glutes
    }),
    upper: surf([[0.05, 0.02 * arm, 0.02 * arm], [0.035, 0.05 * arm, 0.05 * arm], [-0.03, 0.07 * arm, 0.071 * arm], [-0.16, 0.057 * arm, 0.063 * arm, -0.004], [-0.29, 0.044 * arm, 0.044 * arm], [-0.32, 0.02, 0.02]]),
    lower: surf([[0.035, 0.02, 0.02], [0, 0.044 * arm, 0.044 * arm], [-0.08, 0.054 * arm, 0.052 * arm], [-0.24, 0.032 * arm, 0.028 * arm], [-0.28, 0.03, 0.026]]),
    thigh: surf([[0.07, 0.05 * leg, 0.05 * leg], [0.02, 0.09 * leg, 0.1 * leg], [-0.16, 0.094 * leg, 0.104 * leg, -0.003], [-0.43, 0.056 * leg, 0.058 * leg], [-0.48, 0.03, 0.03]]),
    shin: surf([[0.045, 0.025, 0.025], [0, 0.056 * leg, 0.056 * leg], [-0.13, 0.06 * leg, 0.062 * leg, 0.012], [-0.36, 0.036 * leg, 0.038 * leg], [-0.43, 0.036, 0.038]], { outline: KEEL }),
    boot: surf([[-0.09, 0.052, 0.135, -0.05], [-0.075, 0.057, 0.142, -0.05], [-0.04, 0.056, 0.138, -0.048], [-0.005, 0.052, 0.105, -0.03], [0.03, 0.047, 0.064, -0.004], [0.09, 0.047, 0.052, 0.002], [0.17, 0.053 * leg, 0.058 * leg, 0.004]]),
    fist: surf([[0.02, 0.024, 0.026], [-0.01, 0.034, 0.036], [-0.05, 0.038, 0.046, -0.004], [-0.085, 0.034, 0.042, -0.004], [-0.1, 0.015, 0.02]]),
    head: surf([[-0.125, 0.02, 0.025, -0.045], [-0.112, 0.045, 0.05, -0.035], [-0.075, 0.066, 0.078, -0.014], [-0.02, 0.076, 0.092], [0.05, 0.08, 0.098, 0.004], [0.1, 0.062, 0.075, 0.006], [0.125, 0.02, 0.025, 0.006]]),
  };
  const m = { torso: 'suit', upper: 'skin', lower: 'skin', thigh: 'suit', shin: 'suit', boot: 'dark', head: 'skin', ...spec.wear };
  put('spine', m.torso, solid(S.torso, [-0.13, 0.56]));
  put('spine', m.neck || m.head, solid(S.torso, [0.55, 0.7]));
  put('head', m.head, solid(S.head));
  put('head', 'dark', block(0.05, 0.006, 0.01, 0.002), [0, -0.083, -0.088]);
  for (const [n] of ['L', 'R']) {
    put('upper' + n, m.upper, solid(S.upper)); put('lower' + n, m.lower, solid(S.lower));
    put('hand' + n, 'dark', solid(S.fist)); put('hand' + n, 'dark', rod(0.013, 0.05, 0.014), [n === 'R' ? -0.032 : 0.032, -0.045, -0.03], [0.6, 0, 0]);
    put('thigh' + n, m.thigh, solid(S.thigh)); put('shin' + n, m.shin, solid(S.shin));
    put('foot' + n, m.boot, solid(S.boot, [-0.09, spec.boot || 0.17])); put('foot' + n, 'dark', plate(S.boot, { a: [0, PI], y: [-0.09, -0.065], th: 0.005, o: 0 }));
    put('foot' + n, 'dark', block(0.1, 0.01, 0.25), [0, -0.087, -0.05]);
  }
  // Shorthands: a plate on a named surface; rivets along it.
  const on = (b, surfName, mat, opts, ...t) => put(b, mat, plate(typeof surfName === 'string' ? S[surfName] : surfName, opts), ...t);
  const rivets = (b, P, spots, o = 0.024, r = 0.007, mat = 'steel', pos = [0, 0, 0], rot) => {
    P = typeof P === 'string' ? S[P] : P;
    for (const [a, y] of spots) { const q = P(a, y).addScaledVector(outward(P, a, y), o); put(b, mat, ball(r).translate(q.x, q.y, q.z), pos, rot); }
  };
  const finish = () => {
    for (const b in lists) for (const k in lists[b]) {
      const geo = merge(lists[b][k]), n = geo.attributes.normal, tint = [];
      // The arena light is even, so sideways and downward faces are painted a little darker to make the edges read.
      for (let i = 0; i < n.count; i++) { const t = 0.72 + 0.28 * Math.abs(n.getZ(i)) + 0.22 * n.getY(i) - 0.05 * n.getX(i); tint.push(t, t, t); }
      geo.setAttribute('face', new THREE.Float32BufferAttribute(lists[b][k].flatMap((g) => g.attributes.face ? [...g.attributes.face.array] : Array(g.attributes.position.count).fill([0.008, 0.008, 0.02, 0.02]).flat()), 4));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
      const mesh = new THREE.Mesh(geo); mesh.name = k; // which material it gets
      bones[b].add(mesh);
    }
    return root;
  };
  return { S, put, on, rivets, finish, sx, sides: [['L', -1], ['R', 1]] };
}

/* ---------- shared armour pieces ---------- */

function knee(B, n, mat = 'steel', k = 1) {
  B.on('shin' + n, dome(0.075 * k, 0.082 * k, 0.074 * k), mat, { a: [0, 1.35], y: [-0.72, 0.72], th: 0.012, rim: 0.5, o: 0 }, [0, 0.01, -0.004]);
}
function greave(B, n, { mat = 'steel', y = [-0.36, -0.085], w = 1.5, stripe } = {}) {
  B.on('shin' + n, 'shin', mat, { a: [0, w], y: (k) => [y[0], y[1] - 0.03 * k * k], rim: 0.5, o: 0.008, th: 0.013 });
  if (stripe) B.on('shin' + n, 'shin', stripe, { a: [0, 0.32], y: [y[0] + 0.02, y[1] - 0.02], o: 0.016, th: 0.01 });
}
function sabaton(B, n, mat = 'steel') {
  for (const [i, z] of [-0.09, -0.052, -0.014].entries()) B.on('foot' + n, dome(0.063 - i * 0.002, 0.07 + i * 0.012, 0.075), mat, { a: [0, 1.5], y: [0.04, 0.92], o: 0, th: 0.01 }, [0, -0.055, z]);
}
function bracer(B, n, s, { mat = 'steel', y = [-0.235, -0.045], w = 2.3 } = {}) {
  B.on('lower' + n, 'lower', mat, { a: [s * 1.2, w], y, o: 0.007, th: 0.013, rim: 0.6 });
}
const knuckles = (B, n, s, mat = 'steel') => B.on('hand' + n, 'fist', mat, { a: [s * 1.5, 1.1], y: [-0.085, -0.005], o: 0.004, th: 0.01 });
function belt(B, mat = 'steel', y = [0.035, 0.095]) { B.on('spine', 'torso', mat, { a: [0, PI], y, o: 0.006, th: 0.014, rim: 0.4 }); }

function pouches(B, k = 1.12) { // on a belt: two at each side and one behind
  for (const s of [-1, 1]) for (const a of [0.95, 1.6, 2.35]) {
    const q = B.S.torso(s * a, 0.05), w = a === 1.6 ? 0.085 : 0.065;
    B.put('spine', 'hide', block(w, 0.08, 0.045, 0.01), [q.x * k, 0.045, q.z * (k + 0.04)], [0, -s * a, 0]); B.put('spine', 'steel', block(0.016, 0.02, 0.05, 0.003), [q.x * k, 0.066, q.z * (k + 0.04)], [0, -s * a, 0]);
  }
}
const strap = (B, b, P, y, o = 0.004) => B.on(b, P, 'hide', { a: [0, PI], y: [y - 0.014, y + 0.014], o, th: 0.009 });
// Glowing strips: on a shin, a forearm, down the back, and low on the back of the helmet, so you can tell who it is from behind.
const shinLight = (B, n, o) => B.on('shin' + n, 'shin', 'glow', { a: [0, 0.05], y: [-0.32, -0.14], o, th: 0.005 });
const armLight = (B, n, s, o, a = 1.2) => B.on('lower' + n, 'lower', 'glow', { a: [s * a, 0.09], y: [-0.19, -0.09], o, th: 0.005 });
const backLight = (B, o, y = [0.17, 0.45]) => B.on('spine', 'torso', 'glow', { a: [PI, 0.035], y, o, th: 0.006 });
const tailLights = (B, H, at, y = [-0.34, -0.24]) => { for (const s of [-1, 1]) B.on('head', H, 'glow', { a: [PI - s * 0.42, 0.16], y, o: 0.012, th: 0.006 }, at); };

/* ---------- the five ---------- */

const build = {
  // American-football shoulder pads and caged helmet, recast in plate steel.
  gridiron() {
    const B = body({ chest: 1.16, waist: 1.1, arm: 1.2, leg: 1.12, wear: { torso: 'suit', thigh: 'suit' } }), { on, put, rivets } = B;
    // chest shell with a deep V hem, plus a split down the breastbone
    for (const s of [-1, 1]) {
      on('spine', 'torso', 'paint', { a: [s * 0.72, 0.68], y: (k) => [0.27 + 0.05 * Math.abs(k * s + 1) / 2, 0.5 - 0.02 * (1 - k * s)], o: 0.016, th: 0.018, rim: 0.5 });
      on('spine', 'torso', 'paint', { a: [PI - s * 0.72, 0.68], y: [0.28, 0.5], o: 0.016, th: 0.018, rim: 0.5 });
      rivets('spine', 'torso', [[s * 0.2, 0.46], [s * 0.2, 0.34], [s * 1.25, 0.34]], 0.038, 0.008);
      for (const y of [0.2, 0.135]) on('spine', 'torso', 'steel', { a: [s * 1.45, 0.72], y: [y - 0.028, y + 0.028], o: 0.01, th: 0.014 });
    }
    {
      put('spine', 'steel', rod(0.062, 0.022, 0.07), [0, 0.372, -0.204], [PI / 2 + 0.1, 0, 0]); put('spine', 'glow', star(0.04, 0.008), [0, 0.373, -0.216], [0.1, 0, 0]);
      belt(B, 'hide', [0.03, 0.1]); put('spine', 'steel', block(0.07, 0.06, 0.02), [0, 0.065, -0.158]);
      for (const s of [-1, 1]) {
        on('spine', 'torso', 'hide', { a: [s * 0.42, 0.085], y: [0.09, 0.31], o: 0.006, th: 0.01 });
      }
      pouches(B);
      // a spine guard, lit down the middle
      on('spine', 'torso', 'steel', { a: [PI, 0.2], y: [0.12, 0.5], o: 0.03, th: 0.016, rim: 0.4 });
      backLight(B, 0.045);
    }
    // collar roll
    put('spine', 'dark', hoop(0.1, 0.026).rotateX(PI / 2), [0, 0.555, 0.004], [-0.12, 0, 0], [1.18, 1, 1]);
    for (const [n, s] of B.sides) {
      // the pads: arch, cap and flap, each overlapping the one below
      const pos = [s * 0.25, 0.47, 0], pad = dome(0.17, 0.135, 0.165);
      on('spine', pad, 'steel', { a: [s * PI / 2, 1.75], y: [-0.5, 0.05], o: -0.012, th: 0.016, rim: 0.5 }, [pos[0] + s * 0.012, pos[1] - 0.012, 0], [0, 0, s * 0.18]);
      on('spine', pad, 'paint', { a: [s * PI / 2, PI], y: [-0.08, 0.97], o: 0.004, th: 0.018, rim: 0.6 }, pos, [0, 0, -s * 0.12]);
      for (const z of [-1, 1]) on('spine', pad, 'steel', { a: [s * PI / 2 + z * 0.36, 0.13], y: [0.02, 0.8], o: 0.016, th: 0.012 }, pos, [0, 0, -s * 0.12]);
      rivets('spine', pad, [-1.2, 1.2].map((a) => [s * PI / 2 + a, 0.1]), 0.026, 0.009, 'steel', pos, [0, 0, -s * 0.12]);
      bracer(B, n, s, { mat: 'steel' }); on('lower' + n, 'lower', 'paint', { a: [s * 1.2, 0.5], y: [-0.215, -0.065], o: 0.018, th: 0.01 });
      on('lower' + n, dome(0.062, 0.066, 0.062), 'steel', { a: [PI, 1.4], y: [-0.7, 0.7], th: 0.012, rim: 0.4 });
      knuckles(B, n, s);
      on('thigh' + n, 'thigh', 'steel', { a: [s * 0.35, 1.05], y: (k) => [-0.33 + 0.03 * k * k, -0.09 - 0.03 * k * k], o: 0.008, th: 0.016, rim: 0.5 });
      on('thigh' + n, 'thigh', 'paint', { a: [s * 0.35, 0.3], y: [-0.31, -0.11], o: 0.018, th: 0.01 });
      knee(B, n, 'steel', 1.12); greave(B, n, { stripe: 'paint' }); sabaton(B, n);
      {
        const lit = [0, 0, -s * 0.12];
        on('spine', pad, 'glow', { a: [s * PI / 2, 0.05], y: [0.0, 0.82], o: 0.018, th: 0.008 }, pos, lit);
        on('spine', pad, 'steel', { a: [s * PI / 2, 2.4], y: [-0.2, -0.06], o: 0.012, th: 0.012, rim: 0.4 }, pos, lit);
        shinLight(B, n, 0.027); armLight(B, n, s, 0.028);
        for (const y of [-0.36, -0.06]) strap(B, 'thigh' + n, 'thigh', y);
        strap(B, 'upper' + n, 'upper', -0.2, 0.002);
        rivets('thigh' + n, 'thigh', [[s * 0.35 - 0.8, -0.13], [s * 0.35 + 0.8, -0.13], [s * 0.35 - 0.8, -0.29], [s * 0.35 + 0.8, -0.29]], 0.026, 0.007);
      }
    }
    // helmet: shell, centre stripe, bar cage
    const H = dome(0.122, 0.142, 0.142);
    tailLights(B, H, [0, 0.005, 0.008]);
    on('head', H, 'paint', { a: [0, PI], y: [0.17, 0.99], o: 0, th: 0.014 }, [0, 0.005, 0.008]);
    on('head', H, 'paint', { a: [PI, 1.98], y: [-0.58, 0.2], o: 0, th: 0.014 }, [0, 0.005, 0.008]);
    on('head', H, 'steel', { a: [0, 0.16], y: [0.2, 0.96], o: 0.012, th: 0.009 }, [0, 0.005, 0.008]);
    on('head', H, 'steel', { a: [PI, 0.16], y: [-0.5, 0.96], o: 0.012, th: 0.009 }, [0, 0.005, 0.008]);
    on('head', dome(0.1, 0.12, 0.118), 'glow', { a: [0, 1.15], y: [-0.17, 0.2], o: 0, th: 0.006 }, [0, 0.008, 0.004]);
    const arc = (y, r, w = 1.2) => [-w, -w / 2, 0, w / 2, w].map((a) => V(Math.sin(a) * 0.128, y, -Math.cos(a) * r));
    for (const [y, r] of [[-0.035, 0.172], [-0.072, 0.176], [-0.11, 0.168]]) put('head', 'steel', pipe(arc(y, r), 0.0075));
    for (const x of [-0.035, 0.035]) put('head', 'steel', pipe([V(x, 0.045, -0.152), V(x, -0.03, -0.172), V(x, -0.075, -0.174), V(x * 0.9, -0.112, -0.165)], 0.0075));
    for (const s of [-1, 1]) { put('head', 'steel', rod(0.026, 0.014), [s * 0.134, -0.02, 0.01], [0, 0, PI / 2]); put('head', 'dark', rod(0.012, 0.02), [s * 0.136, -0.02, 0.01], [0, 0, PI / 2]); }
    return B;
  },

  // The joust: rolled bolster padding turned to steel, ear-domed headgear.
  pugil() {
    const B = body({ chest: 1.06, arm: 1.08, leg: 1.05, wear: { torso: 'suit', upper: 'skin', lower: 'suit' } }), { on, put } = B;
    const roll = (b, P, mat, a, y0, y1, n, sw = 0.012, o = 0.006) => { const h = (y1 - y0) / n; for (let i = 0; i < n; i++) on(b, P, mat, { a, y: [y0 + i * h + 0.0015, y0 + (i + 1) * h - 0.0015], o, th: 0.008, swell: sw, edge: 0.004 }); };
    roll('spine', 'torso', 'paint', [0, 1.28], 0.165, 0.475, 5, 0.016, 0.012);
    roll('spine', 'torso', 'paint', [PI, 1.28], 0.165, 0.475, 5, 0.013, 0.008);
    for (const s of [-1, 1]) { // side buckles
      for (const y of [0.22, 0.33]) { on('spine', 'torso', 'dark', { a: [s * PI / 2, 0.36], y: [y - 0.016, y + 0.016], o: 0.014, th: 0.012 }); put('spine', 'gold', block(0.012, 0.045, 0.045), [s * (B.S.torso(PI / 2, y).x + 0.032), y, 0]); }
      on('spine', 'torso', 'steel', { a: [s * 0.62, 0.2], y: [0.18, 0.51], o: 0.03, th: 0.008 });
      on('spine', 'torso', 'steel', { a: [PI - s * 0.62, 0.2], y: [0.18, 0.51], o: 0.024, th: 0.008 });
    }
    for (const s of [-1, 1]) on('spine', 'torso', 'glow', { a: [s * 0.62, 0.035], y: [0.21, 0.48], o: 0.037, th: 0.006 });
    backLight(B, 0.041, [0.19, 0.46]); pouches(B, 1.14);
    belt(B, 'hide', [0.04, 0.12]); put('spine', 'gold', rod(0.05, 0.02, 0.054), [0, 0.085, -0.145], [PI / 2, 0, 0]); put('spine', 'steel', star(0.034, 0.008), [0, 0.085, -0.156]);
    put('spine', 'steel', hoop(0.092, 0.018).rotateX(PI / 2), [0, 0.55, 0.004], [-0.1, 0, 0], [1.2, 1, 1]);
    for (const [n, s] of B.sides) {
      for (const [i, y] of [0, -0.052, -0.1].entries()) on('upper' + n, 'upper', i ? 'steel' : 'paint', { a: [s * PI / 2, 2.0 - i * 0.15], y: [y - 0.034, y + (i ? 0.02 : 0.043)], o: 0.024 - i * 0.007, th: 0.012, swell: 0.013 });
      roll('lower' + n, 'lower', 'steel', [s * 1.4, 2.45], -0.25, -0.03, 4, 0.02, 0.006); on('lower' + n, 'lower', 'paint', { a: [s * 1.4, 0.42], y: [-0.245, -0.035], o: 0.031, th: 0.009 });
      on('lower' + n, dome(0.06, 0.06, 0.062), 'steel', { a: [PI, 1.4], y: [-0.7, 0.7], th: 0.014 });
      knuckles(B, n, s, 'paint');
      roll('thigh' + n, 'thigh', 'steel', [s * 0.4, 1.15], -0.34, -0.12, 3, 0.016);
      roll('shin' + n, 'shin', 'steel', [0, 1.75], -0.37, -0.085, 4, 0.018, 0.006); on('shin' + n, 'shin', 'paint', { a: [0, 0.32], y: [-0.36, -0.095], o: 0.027, th: 0.009 });
      shinLight(B, n, 0.045); armLight(B, n, s, 0.049, 1.4); strap(B, 'thigh' + n, 'thigh', -0.37);
      knee(B, n, 'paint'); sabaton(B, n);
    }
    // headgear: three fat ridges over the skull, brow roll, ear domes, chin cup
    const H = dome(0.108, 0.133, 0.128), at = [0, 0.004, 0.006];
    tailLights(B, H, at);
    on('head', H, 'paint', { a: [0, PI], y: [0.3, 0.98], o: 0, th: 0.012 }, at);
    on('head', H, 'paint', { a: [PI, 1.75], y: [-0.55, 0.32], o: 0, th: 0.012 }, at);
    on('head', H, 'steel', { a: [0, PI], y: [0.2, 0.4], o: 0.004, th: 0.01, swell: 0.012 }, at);
    for (const x of [-0.05, 0, 0.05]) put('head', 'steel', pipe([V(x, 0.055, -0.146), V(x, 0.142, -0.085), V(x, 0.142, 0.095), V(x, 0.05, 0.15), V(x, -0.05, 0.148)], 0.015));
    on('head', dome(0.092, 0.115, 0.113), 'glow', { a: [0, 1.25], y: [-0.17, 0.24], o: 0, th: 0.006 }, at);
    for (const s of [-1, 1]) {
      put('head', 'steel', hoop(0.043, 0.012), [s * 0.114, -0.02, 0.012], [0, PI / 2, 0]);
      put('head', 'gold', ball(0.038), [s * 0.11, -0.02, 0.012], [0, 0, 0], [0.55, 1, 1]);
      put('head', 'dark', pipe([V(s * 0.105, -0.05, 0), V(s * 0.082, -0.1, -0.04), V(s * 0.04, -0.128, -0.076)], 0.009));
    }
    on('head', 'head', 'steel', { a: [0, 1.0], y: [-0.121, -0.096], o: 0.003, th: 0.012 });
    return B;
  },

  // The rolling cage-ball event as a person: heavy banded blocks and a caged head.
  cannonball() {
    const B = body({ chest: 1.2, waist: 1.42, arm: 1.22, leg: 1.2, hips: 1.18, boot: 0.07, wear: { torso: 'dark', upper: 'dark', lower: 'dark', thigh: 'dark', shin: 'dark', head: 'dark' } }), { on, put, rivets } = B;
    // barrel: hoops stacked over the belly
    const barrel = surf([[0.02, 0.2, 0.158], [0.24, 0.236, 0.212, -0.006], [0.43, 0.262, 0.212, 0.002], [0.55, 0.16, 0.14, 0.01]]);
    put('spine', 'paint', solid(barrel));
    for (const y of [0.05, 0.145, 0.24, 0.335, 0.43]) on('spine', barrel, 'steel', { a: [0, PI], y: [y - 0.016, y + 0.016], o: 0, th: 0.013 });
    for (const a of [-1.05, 1.05, PI - 1.05, PI + 1.05]) on('spine', barrel, 'steel', { a: [a, 0.09], y: [0.04, 0.5], o: 0.002, th: 0.016 });
    rivets('spine', barrel, [0.05, 0.145, 0.24, 0.335, 0.43].flatMap((y) => [-1.05, 1.05, PI - 1.05, PI + 1.05].map((a) => [a, y])), 0.02, 0.01, 'gold');
    // round hatch on the chest
    put('spine', 'steel', hoop(0.075, 0.016), [0, 0.29, -0.224]); put('spine', 'dark', rod(0.075, 0.02, 0.075), [0, 0.29, -0.214], [PI / 2, 0, 0]);
    put('spine', 'glow', star(0.048, 0.008), [0, 0.29, -0.224]);
    for (const [n, s] of B.sides) {
      const D = dome(0.135, 0.135, 0.135), p = [s * 0.018, 0.0, 0];
      on('upper' + n, D, 'paint', { a: [0, PI], y: [-0.42, 0.99], o: 0, th: 0.012 }, p, [0, 0, s * 0.35]);
      for (const r of [0, PI / 2]) put('upper' + n, 'steel', hoop(0.147, 0.01).rotateY(r), p, [0, 0, s * 0.35]);
      put('upper' + n, 'steel', hoop(0.138, 0.015).rotateX(PI / 2).translate(0, -0.055, 0), p, [0, 0, s * 0.35]);
      put('upper' + n, 'gold', ball(0.024), [p[0] - s * 0.05, 0.138, 0]);
      const fore = surf([[-0.262, 0.06, 0.06], [-0.09, 0.09, 0.09], [-0.025, 0.055, 0.055]]);
      put('lower' + n, 'paint', solid(fore)); for (const y of [-0.24, -0.09]) on('lower' + n, fore, 'steel', { a: [0, PI], y: [y - 0.012, y + 0.012], o: 0, th: 0.011 });
      put('lower' + n, 'steel', ball(0.062)); knuckles(B, n, s);
      const cuisse = surf([[-0.34, 0.1, 0.104], [-0.12, 0.127, 0.136], [-0.04, 0.108, 0.114]]);
      on('thigh' + n, cuisse, 'paint', { a: [s * 0.5, 1.9], y: [-0.335, -0.05], o: 0, th: 0.014, rim: 0.5 });
      on('thigh' + n, cuisse, 'steel', { a: [s * 0.5, 1.9], y: [-0.205, -0.175], o: 0.008, th: 0.013 });
      put('shin' + n, 'steel', ball(0.088), [0, 0.008, -0.008]); put('shin' + n, 'gold', ball(0.028), [0, 0.008, -0.086]);
      const bell = surf([[-0.37, 0.112, 0.122, 0.008], [-0.1, 0.086, 0.094, 0.012], [-0.055, 0.066, 0.072, 0.006]]);
      put('shin' + n, 'paint', solid(bell)); for (const y of [-0.35, -0.21]) on('shin' + n, bell, 'steel', { a: [0, PI], y: [y - 0.016, y + 0.016], o: 0, th: 0.012 });
      sabaton(B, n);
    }
    // ball helmet inside a hooped cage
    const r = 0.148, at = [0, 0.012, 0];
    put('head', 'paint', ball(r - 0.014), at);
    on('head', dome(r - 0.012, r - 0.012, r - 0.012), 'glow', { a: [0, 0.95], y: [-0.16, 0.2], o: 0, th: 0.005 }, at);
    for (const q of [0.3, -0.3, PI / 2]) put('head', 'steel', hoop(r + 0.012, 0.0095).rotateY(PI / 2 + q), at);
    for (const y of [0.075, -0.075]) put('head', 'steel', hoop(Math.sqrt((r + 0.012) ** 2 - y * y), 0.0095).rotateX(PI / 2).translate(0, y, 0), at);
    put('head', 'gold', ball(0.026), [0, 0.17, 0]);
    put('spine', 'steel', hoop(0.125, 0.026).rotateX(PI / 2), [0, 0.555, 0]);
    return B;
  },

  // Built for running walls: one big shoulder, bladed calves, swept helmet.
  slipstream() {
    const B = body({ chest: 0.88, waist: 0.84, arm: 0.86, leg: 0.98, hips: 1.04, bust: 0.012, wear: { torso: 'suit', upper: 'skin', lower: 'suit', thigh: 'suit' } }), { on, put } = B;
    on('spine', 'torso', 'paint', { a: [0, 1.2], y: (k) => [0.285 + 0.035 * Math.abs(k), 0.475 - 0.05 * k * k], o: 0.006, th: 0.012, rim: 0.4 });
    on('spine', 'torso', 'steel', { a: [0, 0.5], y: (k) => [0.115 + 0.05 * Math.abs(k), 0.265 + 0.025 * Math.abs(k)], o: 0.006, th: 0.011 });
    on('spine', 'torso', 'paint', { a: [PI, 1.15], y: (k) => [0.24 + 0.1 * Math.abs(k), 0.49], o: 0.006, th: 0.012, rim: 0.4 });
    for (let i = 0; i < 4; i++) put('spine', 'steel', block(0.05, 0.036, 0.024), [0, 0.085 + i * 0.045, 0.108 + (i === 3 ? 0.006 : 0)]);
    for (const s of [-1, 1]) on('spine', 'torso', 'steel', { a: [s * 1.45, 0.62], y: (k) => [-0.02 - 0.05 * k * s, 0.085], o: 0.008, th: 0.012, rim: 0.4 });
    for (let i = 0; i < 3; i++) put('spine', 'glow', block(0.03, 0.01, 0.006, 0.002), [0, 0.085 + i * 0.045, 0.122]);
    backLight(B, 0.028, [0.29, 0.46]); belt(B, 'hide', [0.05, 0.1]); pouches(B, 1.1);
    put('spine', 'glow', star(0.03, 0.008), [0, 0.415, -0.158], [-0.1, 0, 0]);
    put('spine', 'steel', hoop(0.076, 0.012).rotateX(PI / 2), [0, 0.568, 0.004], [-0.12, 0, 0]);
    // left shoulder: three swept leaves and a fin; right shoulder: a small cap
    const D = dome(0.115, 0.115, 0.12);
    for (let i = 0; i < 3; i++) on('upperL', D, i === 1 ? 'steel' : 'paint', { a: [-PI / 2, 1.9 - i * 0.22], y: (k) => [-0.35 - 0.2 * (1 - k * k), 0.75 - i * 0.12], o: 0.012 - i * 0.004, th: 0.012, rim: 0.4 }, [-0.006 - i * 0.006, 0.012 - i * 0.045, 0], [0, 0, -0.1 - i * 0.05]);
    on('upperL', D, 'glow', { a: [-PI / 2, 0.05], y: [0.0, 0.62], o: 0.026, th: 0.006 }, [-0.006, 0.012, 0], [0, 0, -0.1]);
    put('upperL', 'steel', blade([[-0.07, 0], [-0.02, 0.07], [0.15, 0.13], [0.1, 0.05], [0.08, 0]]), [-0.075, 0.095, 0], [0, 0, 0.5]);
    on('upperR', 'upper', 'steel', { a: [PI / 2, 1.7], y: [-0.07, 0.045], o: 0.006, th: 0.012, rim: 0.5 });
    for (const [n, s] of B.sides) {
      on('upper' + n, 'upper', 'dark', { a: [0, PI], y: [-0.2, -0.175], o: 0, th: 0.007 });
      bracer(B, n, s, { mat: 'paint', y: [-0.24, -0.07] }); knuckles(B, n, s);
      put('lower' + n, 'steel', blade([[-0.0, -0.21], [0.045, -0.12], [0.1, 0.02], [0.045, -0.02], [0.0, -0.06]], 0.01), [s * 0.012, 0, 0.03]);
      on('thigh' + n, 'thigh', 'paint', { a: [s * 1.1, 0.72], y: (k) => [-0.36 + 0.05 * Math.abs(k), -0.06 - 0.1 * Math.abs(k)], o: 0.006, th: 0.012, rim: 0.4 });
      B.on('shin' + n, dome(0.066, 0.1, 0.07), 'steel', { a: [0, 1.15], y: (k) => [-0.6, 0.62 + 0.25 * (1 - Math.abs(k))], o: 0, th: 0.011 }, [0, 0.012, -0.002]);
      greave(B, n, { mat: 'paint', y: [-0.37, -0.075], w: 1.35 }); shinLight(B, n, 0.026); armLight(B, n, s, 0.027); strap(B, 'thigh' + n, 'thigh', -0.39);
      put('shin' + n, 'steel', blade([[0.05, -0.36], [0.075, -0.2], [0.17, 0.01], [0.09, -0.04], [0.05, -0.1]]), [0, 0, 0.004]);
      on('shin' + n, 'shin', 'steel', { a: [PI, 0.7], y: [-0.36, -0.09], o: 0.004, th: 0.011 }); on('foot' + n, dome(0.06, 0.075, 0.09), 'steel', { a: [0, 1.3], y: [0.04, 0.85], o: 0, th: 0.01 }, [0, -0.055, -0.085]);
    }
    // helmet: teardrop shell, wrap visor, three trailing fins
    const H = surf([[-0.075, 0.075, 0.092, 0.02], [0.045, 0.102, 0.134, 0.014], [0.132, 0.05, 0.09, 0.045], [0.142, 0.004, 0.006, 0.05]]);
    on('head', H, 'paint', { a: [0, PI], y: [0.042, 0.141], o: 0, th: 0.01 });
    on('head', H, 'paint', { a: [PI, 1.75], y: [-0.074, 0.05], o: 0, th: 0.01 });
    tailLights(B, H, undefined, [-0.045, -0.025]);
    on('head', H, 'glow', { a: [0, 1.42], y: (k) => [-0.026 + 0.02 * k * k, 0.044], o: -0.004, th: 0.007 });
    put('head', 'steel', blade([[-0.1, 0.105], [-0.03, 0.155], [0.09, 0.165], [0.24, 0.12], [0.14, 0.075], [0.03, 0.1]]));
    for (const s of [-1, 1]) { put('head', 'steel', blade([[-0.06, -0.012], [0.02, 0.025], [0.2, 0.05], [0.12, -0.015], [0.02, -0.05]], 0.01), [s * 0.108, 0.005, 0], [0, s * 0.12, 0]);
      on('head', 'head', 'steel', { a: [s * 0.95, 0.3], y: [-0.1, -0.03], o: 0.004, th: 0.01 }); }
    return B;
  },

  // The Roman one: crest, banded sword arm, skirt of steel strips, title belt.
  centurion() {
    const B = body({ chest: 1.08, waist: 1, arm: 1.12, leg: 1.08, wear: { torso: 'suit', upper: 'skin', lower: 'skin', thigh: 'skin', shin: 'skin' } }), { on, put, rivets } = B;
    // muscle cuirass: hugs the sculpted torso
    on('spine', 'torso', 'steel', { a: [0, 1.45], y: (k) => [0.1 + 0.05 * k * k, 0.505 - 0.05 * (1 - k * k)], o: 0.008, th: 0.013, rim: 0.5 });
    on('spine', 'torso', 'steel', { a: [PI, 1.5], y: [0.13, 0.505], o: 0.006, th: 0.013, rim: 0.5 });
    for (const s of [-1, 1]) {
      on('spine', 'torso', 'gold', { a: [s * 0.62, 0.17], y: [0.435, 0.53], o: 0.022, th: 0.012 });
      for (const y of [0.2, 0.32]) on('spine', 'torso', 'gold', { a: [s * PI / 2, 0.2], y: [y - 0.014, y + 0.014], o: 0.018, th: 0.01 });
    }
    // painted sash of stripes, shoulder to hip
    for (const d of [-0.055, 0, 0.055]) on('spine', 'torso', d ? 'paint' : 'glow', { a: [0, 0.95], y: (k) => [0.315 - 0.13 * k + d - 0.018, 0.315 - 0.13 * k + d + 0.018], o: 0.017, th: 0.008, edge: 0.004 });
    // title belt
    on('spine', 'torso', 'dark', { a: [0, PI], y: [0.035, 0.105], o: 0.008, th: 0.012 });
    put('spine', 'gold', rod(0.078, 0.018, 0.084), [0, 0.07, -0.15], [PI / 2, PI / 8, 0]); put('spine', 'steel', star(0.056, 0.01), [0, 0.07, -0.162]);
    for (const s of [-1, 1]) on('spine', 'torso', 'gold', { a: [s * 0.95, 0.2], y: [0.035, 0.105], o: 0.018, th: 0.01 });
    // skirt of strips
    const skirt = surf([[-0.2, 0.25, 0.215, 0.002], [-0.07, 0.226, 0.185, 0.002], [0.05, 0.176, 0.132]]);
    for (let i = 0; i < 16; i++) { const a = (i + 0.5) / 16 * PI * 2, lo = -0.165 - 0.03 * Math.abs(Math.cos(a));
      on('spine', skirt, i % 2 ? 'paint' : 'steel', { a: [a, 0.172], y: (k) => [lo - 0.018 * (1 - Math.abs(k)), 0.042], o: i % 2 ? 0.002 : 0.008, th: 0.009 }); rivets('spine', skirt, [[a, lo + 0.02]], 0.02, 0.009, 'gold'); }
    // sword arm: overlapping bands from shoulder to wrist
    for (let i = 0; i < 6; i++) on('upperR', 'upper', i % 2 ? 'steel' : 'paint', { a: [PI / 2, 2.15], y: [-0.03 - i * 0.04, 0.02 - i * 0.04], o: 0.016 - i * 0.0012, th: 0.01, swell: 0.004 });
    for (let i = 0; i < 5; i++) on('lowerR', 'lower', i % 2 ? 'paint' : 'steel', { a: [PI / 2, 2.15], y: [-0.075 - i * 0.04, -0.025 - i * 0.04], o: 0.013 - i * 0.001, th: 0.01, swell: 0.004 });
    const D = dome(0.13, 0.12, 0.135), pr = [B.sx + 0.03, 0.475, 0];
    on('spine', D, 'steel', { a: [PI / 2, PI], y: [-0.12, 0.98], o: 0, th: 0.014, rim: 0.7 }, pr, [0, 0, -0.25]);
    on('spine', D, 'gold', { a: [PI / 2, 0.12], y: [-0.05, 0.9], o: 0.01, th: 0.01 }, pr, [0, 0, -0.25]); on('spine', D, 'glow', { a: [PI / 2, 0.045], y: [0, 0.82], o: 0.02, th: 0.007 }, pr, [0, 0, -0.25]);
    backLight(B, 0.026, [0.17, 0.47]);
    // guard plate standing up beside the neck
    put('spine', 'steel', plate(surf([[0, 0.12, 0.15], [0.16, 0.13, 0.16]]), { a: [PI / 2, 0.75], y: (k) => [0, 0.125 - 0.05 * k * k], o: 0, th: 0.012, rim: 0.6 }), [0.07, 0.535, 0], [0, 0, -0.1]);
    on('upperL', 'upper', 'steel', { a: [-PI / 2, 1.75], y: [-0.08, 0.045], o: 0.012, th: 0.013, rim: 0.6 }); on('upperL', 'upper', 'paint', { a: [-PI / 2, 1.5], y: [-0.115, -0.065], o: 0.008, th: 0.01 });
    bracer(B, 'L', -1, { mat: 'steel' }); on('lowerL', 'lower', 'gold', { a: [-1.2, 0.35], y: [-0.215, -0.065], o: 0.018, th: 0.008 });
    for (const [n, s] of B.sides) {
      knuckles(B, n, s); knee(B, n, 'gold', 1.02); greave(B, n, { mat: 'steel', y: [-0.37, -0.07], w: 1.9, stripe: 'paint' }); sabaton(B, n);
      shinLight(B, n, 0.027); armLight(B, n, s, 0.028);
      on('thigh' + n, 'thigh', 'dark', { a: [0, PI], y: [-0.38, -0.35], o: 0, th: 0.008 });
      strap(B, 'thigh' + n, 'thigh', -0.3, 0.002);
    }
    // helmet: dome, brow, cheek guards, tall crest of steel plates
    const H = dome(0.112, 0.138, 0.132), at = [0, 0.002, 0.004];
    tailLights(B, H, at);
    on('head', H, 'steel', { a: [0, PI], y: [0.2, 0.98], o: 0, th: 0.013 }, at);
    on('head', H, 'steel', { a: [PI, 1.7], y: [-0.55, 0.23], o: 0, th: 0.013 }, at);
    on('head', H, 'gold', { a: [0, 1.7], y: (k) => [0.15 + 0.05 * Math.abs(k), 0.3], o: 0.008, th: 0.014 }, at);
    on('head', dome(0.096, 0.12, 0.118), 'glow', { a: [0, 1.3], y: [-0.16, 0.2], o: 0, th: 0.006 }, at);
    for (const s of [-1, 1]) on('head', dome(0.1, 0.135, 0.125), 'steel', { a: [s * 1.02, 0.52], y: (k) => [-0.72 - 0.06 * k * s * -1, -0.1], o: 0, th: 0.012, rim: 0.4 }, at);
    put('head', 'steel', block(0.02, 0.1, 0.014), [0, -0.012, -0.136], [-0.06, 0, 0]);
    on('head', dome(0.13, 0.05, 0.16), 'steel', { a: [PI, 1.2], y: [-0.1, 0.35], o: 0, th: 0.01 }, [0, -0.115, 0.012]);
    for (let i = 0; i < 15; i++) { const q = -0.95 + i * 0.205, r = 0.146; put('head', i % 2 ? 'steel' : 'paint', block(0.03, 0.085 - 0.012 * Math.abs(i - 6) / 6, 0.034, 0.005).translate(0, 0.04, 0), [0, 0.002 + Math.cos(q) * r, 0.004 + Math.sin(q) * r * 0.95], [q, 0, 0]); }
    put('head', 'gold', pipe([-1.0, -0.5, 0, 0.5, 1, 1.5, 2].map((q) => V(0, 0.002 + Math.cos(q) * 0.154, 0.004 + Math.sin(q) * 0.146)), 0.012));
    return B;
  },
};

const SKIN = { gridiron: '#e2ae8c', pugil: '#6b4128', cannonball: '#a56a47', slipstream: '#d39a76', centurion: '#8a5636' };
const models = {}; // each character's geometry is built once and shared

// Adds the haze around the strips to a finished body.
function lit(root) {
  const strips = [];
  root.traverse((o) => { if (o.isMesh && o.name === 'glow') strips.push(o); });
  for (const o of strips) { const m = new THREE.Mesh(haloGeometry(o.geometry)); m.name = 'halo'; m.renderOrder = 5; o.parent.add(m); }
  return root;
}
/** One character, ready to pose. colours: { paint, suit, glow, rim, glimmer, narrow, haze }: haze is the colour and strength of the air around glowing strips, rim is the light along their outline, glimmer
 *  how strong it is, and a lower narrow makes it wider. envMap is the light around them. */
export function gladiator(key, colours, envMap) {
  const { rim, glimmer, narrow } = colours, real = (kind, colour, shine = 1, soft = 1) => surface(kind, colour, rim, envMap, { shine, narrow, glimmer: glimmer * soft });
  const mats = { steel: real('steel', '#62676f'), paint: real('paint', colours.paint), gold: real('steel', '#b98a3c'), dark: real('hide', '#26272b', 0.8), hide: real('hide', '#3a261a', 0.8), suit: real('suit', colours.suit, 0.9), skin: real('skin', SKIN[key], 0.8, 0.5), glow: strip(colours.glow), halo: halo(...colours.haze) };
  const root = (models[key] ??= lit(build[key]().finish())).clone(), bones = {};
  root.traverse((o) => { if (o.isMesh) o.material = mats[o.name]; else if (o.name) bones[o.name] = o; });
  const hands = new THREE.Group();
  bones.spine.add(hands);
  return { root, bones, hands, mats, key, run: 0, air: 0, stride: 0, way: [0, -1] };
}

/** The arena as polished metal sees it: red floor, cream walls, blue roof and lamps. */
export function arenaReflections(renderer) {
  const env = new THREE.Scene(), flat = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide });
  const panel = (w, h, colour, k, at) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), flat(colour, k)); m.position.set(...at); m.lookAt(0, 0, 0); env.add(m); };
  env.add(new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), ['#6d6252', '#6d6252', '#1b7f86', '#d4512f', '#5c544c', '#5c544c'].map((c, i) => flat(c, i === 2 || i === 3 ? 0.55 : 1))));
  // Lamps sit at mid-height and the same above and below, so armour shines alike on the floor and the roof.
  for (const x of [-6, 6]) for (const z of [-7, 7]) panel(2, 8, '#fff3dc', 7, [x, 0, z]);
  for (const y of [-5.4, 5.4]) panel(7, 1.4, '#fff3dc', 6, [0, y, 0]);
  for (const x of [-9, 9]) panel(1.5, 7, '#d9efff', 5, [x, 0, 0]);
  const pm = new THREE.PMREMGenerator(renderer), { texture } = pm.fromScene(env, 0.02);
  pm.dispose();
  return texture;
}

/* ---------- posing ---------- */

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
/** Bend two bones so the lower one's end reaches the target. sign: 1 for elbows, -1 for knees. */
function limb(upper, lower, l1, l2, target, pole, sign) {
  const d = target.clone().sub(upper.position), L = clamp(d.length(), 0.1, (l1 + l2) * 0.998); d.normalize();
  const n = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(), ca = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1);
  const joint = d.clone().multiplyScalar(ca * l1).addScaledVector(n, Math.sqrt(1 - ca * ca) * l1), u = joint.clone().normalize();
  const f = d.clone().multiplyScalar(L).sub(joint).normalize(), x = u.clone().cross(f).multiplyScalar(sign).normalize(), y = u.clone().negate();
  upper.quaternion.setFromRotationMatrix(M.makeBasis(x, y, x.clone().cross(y)));
  lower.rotation.set(sign * Math.acos(clamp(u.dot(f), -1, 1)), 0, 0);
}
/** Where each joint ends up when the body lies dead, as [bone, turn]. back: lying on its back; yaw: which way the chest turns. */
export function limp(g, back, yaw) {
  const q = (x, y, z) => new THREE.Quaternion().setFromEuler(E.set(x, y, z)), s = back ? -1 : 1, b = g.bones;
  return [[b.spine, q(0, yaw, 0)], [b.head, q(back ? -0.12 : -0.25, 0.55, 0.1)],
    [b.upperR, q(0.12 * s, 0, 1.15)], [b.lowerR, q(0.3, 0, 0)], [b.upperL, q(0.12 * s, 0, back ? -0.7 : -2.1)], [b.lowerL, q(0.35, 0, 0)],
    [b.thighR, q(0.02, 0, 0.2)], [b.shinR, q(-0.08, 0, 0)], [b.thighL, q(back ? 0.6 : 0.05, 0, -0.26)], [b.shinL, q(back ? -1.05 : -0.1, 0, 0)],
    [b.footR, q(-0.5, -0.5, 0)], [b.footL, q(back ? 0 : -0.7, 0.4, 0)]];
}
const STANCE = { gridiron: 1.15, pugil: 1.05, cannonball: 1.35, slipstream: 0.95, centurion: 1.05 };
// Everyone stands side-on with the gun out past their right side, so it shows from behind as well as from the front.
const TURN = -0.95, SIDE = { gridiron: 0.38, pugil: 0.35, cannonball: 0.42, slipstream: 0.32, centurion: 0.37 };
const UP = V(0, 1, 0), square = (v) => v.applyAxisAngle(UP, -TURN); // from the way they face to their turned body
const REACH = { machine: 0.27, rocket: 0.24, sniper: 0.25, grenade: 0.22, shotgun: 0.3, plasma: 0.22, gate: 0.24 }; // how far along each gun the left hand holds

const footfalls = (stride) => Math.floor(stride / PI + 0.5); // how many times a foot has come down by this point of the stride
/** Move the running legs on. Returns whether a foot came down. */
export function walk(g, dt, speed, grounded) {
  const before = footfalls(g.stride);
  g.stride += dt * (5 + Math.min(speed, 18) * 0.65);
  return grounded && speed > 2.5 && footfalls(g.stride) !== before;
}

/** speed in m/s; way: [right, back] direction of travel seen from the character; pitch: aim, up is positive; dip: 0 is aiming, 1 is the gun
 *  down by the hip, halfway through a weapon swap. Returns whether a foot came down. */
export function pose(g, time, dt, { speed = 0, way = [0, -1], grounded = true, pitch = 0, weapon = 'machine', dip = 0 }) {
  const { bones: b, hands } = g, wide = STANCE[g.key], ease = 1 - Math.exp(-dt * 12);
  g.run += ((grounded ? Math.min(speed / 7, 1) : 0) - g.run) * ease;
  g.air += (+!grounded - g.air) * ease;
  if (speed > 0.5) g.way = g.way.map((v, i) => v + (way[i] - v) * ease);
  const stepped = walk(g, dt, speed, grounded);
  const { run, air } = g, still = (1 - run) * (1 - air), lean = -0.2 * run * -g.way[1], breath = Math.sin(time * 1.8);
  b.spine.position.y = HIP - 0.025 + breath * 0.003 * still - run * (0.03 - 0.03 * Math.abs(Math.sin(g.stride)));
  b.spine.rotation.set(lean, TURN, 0);
  b.head.rotation.set(clamp(pitch * 0.6, -0.7, 0.6) - lean, -TURN, 0, 'YXZ');
  // The gun swings about the shoulders, and both hands follow it.
  const down = dip * dip * (3 - 2 * dip);
  E.set(pitch - lean - down * (1.25 + pitch * 0.8), 0, 0);
  hands.quaternion.setFromEuler(E).premultiply(Q.setFromAxisAngle(UP, -TURN));
  hands.position.set(SIDE[g.key], -0.16 + run * 0.012 * Math.sin(g.stride * 2) + breath * 0.002, -0.27).applyQuaternion(hands.quaternion).add(V(0, 0.42 - down * 0.06, 0));
  const grip = (x, y, z) => V(x, y, z).applyQuaternion(hands.quaternion).add(hands.position);
  limb(b.upperR, b.lowerR, UPPER, FORE + 0.05, grip(0.012, -0.055, 0.05), square(V(0.5, -1, 0.35)), 1);
  // The left hand holds as far along the gun as the arm can stretch.
  let along = REACH[weapon], left = grip(-0.035, -0.045, -along);
  while (along > 0.1 && left.distanceTo(b.upperL.position) > UPPER + FORE + 0.045) left = grip(-0.035, -0.045, -(along -= 0.015));
  left.lerp(square(V(-0.02, 0.06, -0.24)), down); // it lets go to pass the next gun up from the belt
  limb(b.upperL, b.lowerL, UPPER, FORE + 0.05, left, square(V(-0.6, -1, -0.2)), 1);
  const ground = -b.spine.position.y;
  for (const [n, s] of [['L', -1], ['R', 1]]) {
    // A foot swings through the air in the direction of travel, then pushes back along the ground.
    const q = g.stride + (s > 0 ? PI : 0), swing = -Math.sin(q) * 0.36, lift = Math.max(0, -Math.cos(q)), z = swing * g.way[1];
    const foot = V(s * 0.125 * wide, 0.1 + ground, s * 0.07)
      .lerp(V(s * 0.09 * wide + swing * g.way[0] * 0.7, 0.12 + ground + lift * 0.26 + Math.max(0, z) * 0.28, z), run)
      .lerp(V(s * 0.12 * wide, 0.32 + ground - s * 0.08, s > 0 ? 0.3 : -0.12), air);
    limb(b['thigh' + n], b['shin' + n], THIGH, SHIN, square(foot), square(V(s * 0.25, 0, -1)), -1);
    E.set((z > 0 ? -z * 2.5 : -z * 0.7) * run - air * 0.5, -s * 0.22 * still, 0);
    b['foot' + n].quaternion.copy(b['thigh' + n].quaternion).multiply(b['shin' + n].quaternion).invert().multiply(Q.setFromAxisAngle(UP, -TURN)).multiply(Q.setFromEuler(E));
  }
  return stepped;
}
