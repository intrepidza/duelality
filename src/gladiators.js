// The five characters: TV-gladiator sports armour made of metal, built in code. Each is about 1.85 tall and faces
// -z with its feet at y = 0. Their names are CHARACTERS in game.js.
import * as THREE from 'three';

const PI = Math.PI, V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const gauss = (d, w) => Math.exp(-(d * d) / (w * w));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* ---------- surfaces: a function (angle, y) -> point. Angle 0 is the front, +90 degrees is +x. ---------- */

// Smooth tube through rings of [y, half-width, half-depth, z offset].
function surf(rings, { p = 2, bump } = {}) {
  const R = [...rings].sort((a, b) => a[0] - b[0]).map((r) => [r[0], r[1], r[2], r[3] || 0]);
  const slope = (i, k) => { const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)]; return (b[k] - a[k]) / (b[0] - a[0]); };
  const pw = (v) => Math.sign(v) * Math.abs(v) ** (2 / p);
  const P = (a, y) => {
    let i = 0; while (i < R.length - 2 && y > R[i + 1][0]) i++;
    const h = R[i + 1][0] - R[i][0], t = clamp((y - R[i][0]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
    const at = (k) => (2 * t3 - 3 * t2 + 1) * R[i][k] + (t3 - 2 * t2 + t) * h * slope(i, k) + (3 * t2 - 2 * t3) * R[i + 1][k] + (t3 - t2) * h * slope(i + 1, k);
    const b = bump ? bump(wrap(a), y) : 0;
    return V(pw(Math.sin(a)) * (at(1) + b), y, -pw(Math.cos(a)) * (at(2) + b) + at(3));
  };
  P.range = [R[0][0], R[R.length - 1][0]];
  return P;
}
// Ellipsoid: y runs from -1 (bottom) through 0 (equator) to 1 (top).
function dome(rx, ry, rz) {
  const P = (a, t) => { const f = t * PI / 2, c = Math.cos(f); return V(Math.sin(a) * c * rx, Math.sin(f) * ry, -Math.cos(a) * c * rz); };
  P.range = [-1, 1];
  return P;
}
function outward(P, a, y) {
  const [lo, hi] = P.range, e = (hi - lo) * 0.004, yy = clamp(y, lo + e * 2, hi - e * 2);
  return P(a, yy + e).sub(P(a, yy - e)).cross(P(a + 0.01, yy).sub(P(a - 0.01, yy))).normalize();
}
function gridGeometry(pts, na, ny, closed) {
  const pos = [], index = [];
  for (const p of pts) pos.push(p.x, p.y, p.z);
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < na - (closed ? 0 : 1); i++) {
    const a = j * na + i, b = j * na + (i + 1) % na, c = a + na, d = b + na;
    index.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index); g.computeVertexNormals();
  return g;
}
function solid(P, na = 22, ny = 18, [lo, hi] = P.range) {
  const pts = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < na; i++) pts.push(P((i / na) * PI * 2, lo + (hi - lo) * j / (ny - 1)));
  return gridGeometry(pts, na, ny, true);
}
// A sheet of armour hugging a surface, with rounded edges and an optional raised rim.
// a: [centre, half-width], y: [low, high] or a function of -1..1 across the plate returning that.
function plate(P, { a: [ac, aw], y, o = 0.006, th = 0.014, rim = 0, na = 14, ny = 7, edge = 0.007, swell = 0 }) {
  const yr = typeof y === 'function' ? y : () => y, closed = aw >= 3.14;
  const [m0, m1] = yr(0), mid = (m0 + m1) / 2;
  let la = 0; for (let i = 0; i < 8; i++) la += P(ac - aw + aw * i / 4, mid).distanceTo(P(ac - aw + aw * (i + 1) / 4, mid));
  const ly = P(ac, m0).distanceTo(P(ac, m1));
  const steps = (n, L) => {
    const e = Math.min(0.2, edge * 2 / L), s = [[-1, -0.4], [-1, 0.6], [-1 + e, 1 + rim]];
    let k = -1 + e;
    if (rim) { s.push([-1 + 2.4 * e, 1 + rim], [-1 + 3.2 * e, 1]); k = -1 + 3.2 * e; }
    const half = [...s];
    for (let i = 1; i < n; i++) s.push([k + (-2 * k) * i / n, 1]);
    for (const [q, f] of half.reverse()) s.push([-q, f]);
    return s;
  };
  const A = closed ? Array.from({ length: na * 2 }, (_, i) => [-1 + 2 * i / (na * 2), 9]) : steps(na, la), Y = steps(ny, ly), pts = [];
  for (const [v, fv] of Y) for (const [u, fu] of A) {
    const [lo, hi] = yr(u), yy = lo + (hi - lo) * (v + 1) / 2, aa = ac + aw * u;
    const f = Math.min(fu, fv) < 1 ? Math.min(fu, fv) : Math.max(fu === 9 ? 0 : fu, fv);
    pts.push(P(aa, yy).addScaledVector(outward(P, aa, yy), o + th * f + swell * (1 - v * v) * (closed ? 1 : 1 - u * u)));
  }
  return gridGeometry(pts, A.length, Y.length, closed);
}
const ball = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const rod = (r, l, r2 = r, n = 14) => new THREE.CylinderGeometry(r, r2, l, n);
const block = (w, h, d, b = 0.006) => {
  const s = new THREE.Shape(), x = w / 2 - b, y = h / 2 - b;
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 2 }).translate(0, 0, -d / 2 + b);
};
const pipe = (pts, r, n = 20) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, 7);
function star(r, d = 0.01) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = i * PI / 5, q = i % 2 ? r * 0.42 : r; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * q, Math.cos(a) * q); }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 }).rotateY(PI);
}
function blade(points, d = 0.012) { // flat fin in the y/z plane; points are [z, y]
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -d / 2).rotateY(PI / 2);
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
    geo.applyMatrix4(new THREE.Matrix4().compose(V(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(...scale)));
    (lists[b][mat] ||= []).push(geo);
  };
  const S = {
    torso: surf([[-0.13, 0.03, 0.05], [-0.1, 0.105 * hips, 0.095], [-0.02, 0.168 * hips, 0.122, 0.006], [0.06, 0.16 * hips, 0.115], [0.15, 0.138 * w, 0.102 * w], [0.26, 0.162 * (c + w) / 2, 0.115 * (c + w) / 2], [0.38, 0.2 * c, 0.135 * c], [0.47, 0.19 * c, 0.118 * c, 0.006], [0.53, 0.125 * c, 0.088 * c, 0.008], [0.58, 0.066, 0.068, 0.004], [0.7, 0.06, 0.064, -0.006]], {
      p: 2.25,
      bump: (a, y) => (0.02 + bust) * gauss(Math.abs(a) - 0.5, 0.36) * gauss(y - 0.385, 0.065) // chest
        + 0.007 * gauss(Math.abs(a) - 0.2, 0.15) * (gauss(y - 0.27, 0.025) + gauss(y - 0.205, 0.025) + gauss(y - 0.14, 0.025)) // abs
        - 0.008 * gauss(Math.abs(a) - PI, 0.12) * gauss(y - 0.25, 0.16)
        + 0.014 * gauss(Math.abs(a) - 2.5, 0.35) * gauss(y - 0.4, 0.1) // back
        + 0.02 * gauss(Math.abs(a) - 2.65, 0.4) * gauss(y + 0.05, 0.06), // glutes
    }),
    upper: surf([[0.05, 0.02 * arm, 0.02 * arm], [0.035, 0.05 * arm, 0.05 * arm], [-0.02, 0.071 * arm, 0.071 * arm], [-0.08, 0.064 * arm, 0.067 * arm], [-0.15, 0.057 * arm, 0.063 * arm, -0.004], [-0.22, 0.048 * arm, 0.05 * arm], [-0.29, 0.044 * arm, 0.044 * arm], [-0.32, 0.02, 0.02]]),
    lower: surf([[0.035, 0.02, 0.02], [0, 0.044 * arm, 0.044 * arm], [-0.06, 0.054 * arm, 0.052 * arm], [-0.13, 0.047 * arm, 0.045 * arm], [-0.24, 0.032 * arm, 0.028 * arm], [-0.28, 0.03, 0.026]]),
    thigh: surf([[0.07, 0.05 * leg, 0.05 * leg], [0.02, 0.09 * leg, 0.1 * leg], [-0.08, 0.096 * leg, 0.106 * leg], [-0.2, 0.086 * leg, 0.094 * leg, -0.006], [-0.33, 0.066 * leg, 0.07 * leg], [-0.43, 0.056 * leg, 0.058 * leg], [-0.48, 0.03, 0.03]]),
    shin: surf([[0.045, 0.025, 0.025], [0, 0.056 * leg, 0.056 * leg], [-0.05, 0.055 * leg, 0.056 * leg, 0.004], [-0.13, 0.06 * leg, 0.062 * leg, 0.014], [-0.24, 0.046 * leg, 0.048 * leg, 0.006], [-0.36, 0.036 * leg, 0.038 * leg], [-0.43, 0.036, 0.038]]),
    boot: surf([[-0.09, 0.052, 0.135, -0.05], [-0.075, 0.057, 0.142, -0.05], [-0.04, 0.056, 0.138, -0.048], [-0.005, 0.052, 0.105, -0.03], [0.03, 0.047, 0.064, -0.004], [0.09, 0.047, 0.052, 0.002], [0.17, 0.053 * leg, 0.058 * leg, 0.004]], { p: 2.5 }),
    fist: surf([[0.02, 0.024, 0.026], [-0.01, 0.034, 0.036], [-0.05, 0.038, 0.046, -0.004], [-0.085, 0.034, 0.042, -0.004], [-0.1, 0.015, 0.02]], { p: 2.8 }),
    head: surf([[-0.125, 0.02, 0.025, -0.045], [-0.112, 0.045, 0.05, -0.035], [-0.075, 0.066, 0.078, -0.014], [-0.02, 0.076, 0.092], [0.05, 0.08, 0.098, 0.004], [0.1, 0.062, 0.075, 0.006], [0.125, 0.02, 0.025, 0.006]], { p: 2.2 }),
  };
  const m = { torso: 'suit', upper: 'skin', lower: 'skin', thigh: 'suit', shin: 'suit', boot: 'dark', head: 'skin', ...spec.wear };
  put('spine', m.torso, solid(S.torso, 40, 44, [-0.13, 0.56]));
  put('spine', m.neck || m.head, solid(S.torso, 20, 6, [0.55, 0.7]));
  put('head', m.head, solid(S.head, 24, 20));
  put('head', 'dark', block(0.05, 0.006, 0.01, 0.002), [0, -0.083, -0.088]);
  for (const [n] of ['L', 'R']) {
    put('upper' + n, m.upper, solid(S.upper, 18, 16)); put('lower' + n, m.lower, solid(S.lower, 18, 14));
    put('hand' + n, 'dark', solid(S.fist, 14, 10)); put('hand' + n, 'dark', rod(0.013, 0.05, 0.014, 8), [n === 'R' ? -0.032 : 0.032, -0.045, -0.03], [0.6, 0, 0]);
    put('thigh' + n, m.thigh, solid(S.thigh, 20, 16)); put('shin' + n, m.shin, solid(S.shin, 18, 16));
    put('foot' + n, m.boot, solid(S.boot, 22, 14, [-0.09, spec.boot || 0.17])); put('foot' + n, 'dark', plate(S.boot, { a: [0, PI], y: [-0.09, -0.065], th: 0.005, o: 0, ny: 2 }));
    put('foot' + n, 'dark', block(0.1, 0.01, 0.25), [0, -0.087, -0.05]);
  }
  // Shorthands: a plate on a named surface; rivets along it.
  const on = (b, surfName, mat, opts, ...t) => put(b, mat, plate(typeof surfName === 'string' ? S[surfName] : surfName, opts), ...t);
  const rivets = (b, P, spots, o = 0.024, r = 0.007, mat = 'steel', pos = [0, 0, 0], rot) => {
    P = typeof P === 'string' ? S[P] : P;
    for (const [a, y] of spots) { const q = P(a, y).addScaledVector(outward(P, a, y), o); put(b, mat, ball(r, 7, 5).translate(q.x, q.y, q.z), pos, rot); }
  };
  const finish = () => {
    for (const b in lists) for (const k in lists[b]) {
      const pos = [], nor = [], index = []; let base = 0;
      for (const g of lists[b][k]) {
        const p = g.attributes.position, n = g.attributes.normal;
        pos.push(...p.array); nor.push(...n.array);
        if (g.index) for (const i of g.index.array) index.push(i + base); else for (let i = 0; i < p.count; i++) index.push(i + base);
        base += p.count;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(index);
      const mesh = new THREE.Mesh(g); mesh.name = k; // which material it gets
      bones[b].add(mesh);
    }
    return root;
  };
  return { S, put, on, rivets, finish, sx, sides: [['L', -1], ['R', 1]] };
}

/* ---------- shared armour pieces ---------- */

function knee(B, n, mat = 'steel', k = 1) {
  B.on('shin' + n, dome(0.075 * k, 0.082 * k, 0.074 * k), mat, { a: [0, 1.35], y: [-0.72, 0.72], th: 0.012, rim: 0.5, o: 0, na: 12, ny: 8 }, [0, 0.01, -0.004]);
}
function greave(B, n, { mat = 'steel', y = [-0.36, -0.085], w = 1.5, stripe } = {}) {
  B.on('shin' + n, 'shin', mat, { a: [0, w], y: (k) => [y[0], y[1] - 0.03 * k * k], rim: 0.5, o: 0.008, th: 0.013, na: 14, ny: 8 });
  if (stripe) B.on('shin' + n, 'shin', stripe, { a: [0, 0.32], y: [y[0] + 0.02, y[1] - 0.02], o: 0.016, th: 0.01, na: 6, ny: 8 });
}
function sabaton(B, n, mat = 'steel') {
  for (const [i, z] of [-0.09, -0.052, -0.014].entries()) B.on('foot' + n, dome(0.063 - i * 0.002, 0.07 + i * 0.012, 0.075), mat, { a: [0, 1.5], y: [0.04, 0.92], o: 0, th: 0.01, na: 10, ny: 5 }, [0, -0.055, z]);
}
function bracer(B, n, s, { mat = 'steel', y = [-0.235, -0.045], w = 2.3 } = {}) {
  B.on('lower' + n, 'lower', mat, { a: [s * 1.2, w], y, o: 0.007, th: 0.013, rim: 0.6, na: 18, ny: 6 });
}
const knuckles = (B, n, s, mat = 'steel') => B.on('hand' + n, 'fist', mat, { a: [s * 1.5, 1.1], y: [-0.085, -0.005], o: 0.004, th: 0.01, na: 8, ny: 4 });
function belt(B, mat = 'steel', y = [0.035, 0.095]) { B.on('spine', 'torso', mat, { a: [0, PI], y, o: 0.006, th: 0.014, rim: 0.4, ny: 3, na: 20 }); }

/* ---------- the five ---------- */

const build = {
  // American-football shoulder pads and caged helmet, recast in plate steel.
  gridiron() {
    const B = body({ chest: 1.16, waist: 1.1, arm: 1.2, leg: 1.12, wear: { torso: 'suit', thigh: 'suit' } }), { on, put, rivets } = B;
    // chest shell with a deep V hem, plus a split down the breastbone
    for (const s of [-1, 1]) {
      on('spine', 'torso', 'paint', { a: [s * 0.72, 0.68], y: (k) => [0.27 + 0.05 * Math.abs(k * s + 1) / 2, 0.5 - 0.02 * (1 - k * s)], o: 0.016, th: 0.018, rim: 0.5, ny: 9, na: 14 });
      on('spine', 'torso', 'paint', { a: [PI - s * 0.72, 0.68], y: [0.28, 0.5], o: 0.016, th: 0.018, rim: 0.5, ny: 8, na: 12 });
      rivets('spine', 'torso', [[s * 0.2, 0.46], [s * 0.2, 0.34], [s * 1.25, 0.34]], 0.038, 0.008);
      for (const y of [0.2, 0.135]) on('spine', 'torso', 'steel', { a: [s * 1.45, 0.72], y: [y - 0.028, y + 0.028], o: 0.01, th: 0.014, ny: 3 });
    }
    put('spine', 'gold', star(0.062, 0.012), [0, 0.375, -0.212], [0.1, 0, 0]);
    belt(B, 'dark');
    // collar roll
    put('spine', 'dark', new THREE.TorusGeometry(0.1, 0.026, 10, 26).rotateX(PI / 2), [0, 0.555, 0.004], [-0.12, 0, 0], [1.18, 1, 1]);
    for (const [n, s] of B.sides) {
      // the pads: arch, cap and flap, each overlapping the one below
      const pos = [s * 0.25, 0.47, 0], pad = dome(0.17, 0.135, 0.165);
      on('spine', pad, 'steel', { a: [s * PI / 2, 1.75], y: [-0.5, 0.05], o: -0.012, th: 0.016, rim: 0.5, na: 20, ny: 6 }, [pos[0] + s * 0.012, pos[1] - 0.012, 0], [0, 0, s * 0.18]);
      on('spine', pad, 'paint', { a: [s * PI / 2, PI], y: [-0.08, 0.97], o: 0.004, th: 0.018, rim: 0.6, na: 18, ny: 10 }, pos, [0, 0, -s * 0.12]);
      for (const z of [-1, 1]) on('spine', pad, 'steel', { a: [s * PI / 2 + z * 0.36, 0.13], y: [0.02, 0.8], o: 0.016, th: 0.012, na: 4, ny: 9 }, pos, [0, 0, -s * 0.12]);
      rivets('spine', pad, [-1.2, 1.2].map((a) => [s * PI / 2 + a, 0.1]), 0.026, 0.009, 'steel', pos, [0, 0, -s * 0.12]);
      bracer(B, n, s, { mat: 'steel' }); on('lower' + n, 'lower', 'paint', { a: [s * 1.2, 0.5], y: [-0.215, -0.065], o: 0.018, th: 0.01, na: 6 });
      on('lower' + n, dome(0.062, 0.066, 0.062), 'steel', { a: [PI, 1.4], y: [-0.7, 0.7], th: 0.012, rim: 0.4, na: 10 });
      knuckles(B, n, s);
      on('thigh' + n, 'thigh', 'steel', { a: [s * 0.35, 1.05], y: (k) => [-0.33 + 0.03 * k * k, -0.09 - 0.03 * k * k], o: 0.008, th: 0.016, rim: 0.5, ny: 8 });
      on('thigh' + n, 'thigh', 'paint', { a: [s * 0.35, 0.3], y: [-0.31, -0.11], o: 0.018, th: 0.01, na: 6 });
      knee(B, n, 'steel', 1.12); greave(B, n, { stripe: 'paint' }); sabaton(B, n);
    }
    // helmet: shell, centre stripe, bar cage
    const H = dome(0.122, 0.142, 0.142);
    on('head', H, 'paint', { a: [0, PI], y: [0.17, 0.99], o: 0, th: 0.014, na: 20, ny: 10 }, [0, 0.005, 0.008]);
    on('head', H, 'paint', { a: [PI, 1.98], y: [-0.58, 0.2], o: 0, th: 0.014, na: 26, ny: 8 }, [0, 0.005, 0.008]);
    on('head', H, 'steel', { a: [0, 0.16], y: [0.2, 0.96], o: 0.012, th: 0.009, na: 4, ny: 10 }, [0, 0.005, 0.008]);
    on('head', H, 'steel', { a: [PI, 0.16], y: [-0.5, 0.96], o: 0.012, th: 0.009, na: 4, ny: 12 }, [0, 0.005, 0.008]);
    on('head', dome(0.1, 0.12, 0.118), 'glow', { a: [0, 1.15], y: [-0.17, 0.2], o: 0, th: 0.006, na: 14, ny: 4 }, [0, 0.008, 0.004]);
    const arc = (y, r, w = 1.2) => [-w, -w / 2, 0, w / 2, w].map((a) => V(Math.sin(a) * 0.128, y, -Math.cos(a) * r));
    for (const [y, r] of [[-0.035, 0.172], [-0.072, 0.176], [-0.11, 0.168]]) put('head', 'steel', pipe(arc(y, r), 0.0075));
    for (const x of [-0.035, 0.035]) put('head', 'steel', pipe([V(x, 0.045, -0.152), V(x, -0.03, -0.172), V(x, -0.075, -0.174), V(x * 0.9, -0.112, -0.165)], 0.0075));
    for (const s of [-1, 1]) { put('head', 'steel', rod(0.026, 0.014), [s * 0.134, -0.02, 0.01], [0, 0, PI / 2]); put('head', 'dark', rod(0.012, 0.02), [s * 0.136, -0.02, 0.01], [0, 0, PI / 2]); }
    return B;
  },

  // The joust: rolled bolster padding turned to steel, ear-domed headgear, and the stick slung on the back.
  pugil() {
    const B = body({ chest: 1.06, arm: 1.08, leg: 1.05, wear: { torso: 'suit', upper: 'skin', lower: 'suit' } }), { on, put } = B;
    const roll = (b, P, mat, a, y0, y1, n, sw = 0.012, o = 0.006) => { const h = (y1 - y0) / n; for (let i = 0; i < n; i++) on(b, P, mat, { a, y: [y0 + i * h + 0.0015, y0 + (i + 1) * h - 0.0015], o, th: 0.008, swell: sw, ny: 5, na: 14, edge: 0.004 }); };
    roll('spine', 'torso', 'paint', [0, 1.28], 0.165, 0.475, 5, 0.016, 0.012);
    roll('spine', 'torso', 'paint', [PI, 1.28], 0.165, 0.475, 5, 0.013, 0.008);
    for (const s of [-1, 1]) { // side buckles
      for (const y of [0.22, 0.33]) { on('spine', 'torso', 'dark', { a: [s * PI / 2, 0.36], y: [y - 0.016, y + 0.016], o: 0.014, th: 0.012, ny: 2, na: 5 }); put('spine', 'gold', block(0.012, 0.045, 0.045), [s * (B.S.torso(PI / 2, y).x + 0.032), y, 0]); }
      on('spine', 'torso', 'steel', { a: [s * 0.62, 0.2], y: [0.18, 0.51], o: 0.03, th: 0.008, na: 4, ny: 10 });
      on('spine', 'torso', 'steel', { a: [PI - s * 0.62, 0.2], y: [0.18, 0.51], o: 0.024, th: 0.008, na: 4, ny: 10 });
    }
    belt(B, 'steel', [0.05, 0.12]); put('spine', 'gold', rod(0.05, 0.02, 0.054, 24), [0, 0.085, -0.145], [PI / 2, 0, 0]); put('spine', 'steel', star(0.034, 0.008), [0, 0.085, -0.156]);
    put('spine', 'steel', new THREE.TorusGeometry(0.092, 0.018, 10, 26).rotateX(PI / 2), [0, 0.55, 0.004], [-0.1, 0, 0], [1.2, 1, 1]);
    for (const [n, s] of B.sides) {
      for (const [i, y] of [0, -0.052, -0.1].entries()) on('upper' + n, 'upper', i ? 'steel' : 'paint', { a: [s * PI / 2, 2.0 - i * 0.15], y: [y - 0.034, y + (i ? 0.02 : 0.043)], o: 0.024 - i * 0.007, th: 0.012, swell: 0.013, ny: 6, na: 16 });
      roll('lower' + n, 'lower', 'steel', [s * 1.4, 2.45], -0.25, -0.03, 4, 0.02, 0.006); on('lower' + n, 'lower', 'paint', { a: [s * 1.4, 0.42], y: [-0.245, -0.035], o: 0.031, th: 0.009, na: 5 });
      on('lower' + n, dome(0.06, 0.06, 0.062), 'steel', { a: [PI, 1.4], y: [-0.7, 0.7], th: 0.014, na: 10 });
      knuckles(B, n, s, 'paint');
      roll('thigh' + n, 'thigh', 'steel', [s * 0.4, 1.15], -0.34, -0.12, 3, 0.016);
      roll('shin' + n, 'shin', 'steel', [0, 1.75], -0.37, -0.085, 4, 0.018, 0.006); on('shin' + n, 'shin', 'paint', { a: [0, 0.32], y: [-0.36, -0.095], o: 0.027, th: 0.009, na: 5 });
      knee(B, n, 'paint'); sabaton(B, n);
    }
    // headgear: three fat ridges over the skull, brow roll, ear domes, chin cup
    const H = dome(0.108, 0.133, 0.128), at = [0, 0.004, 0.006];
    on('head', H, 'paint', { a: [0, PI], y: [0.3, 0.98], o: 0, th: 0.012, na: 18, ny: 8 }, at);
    on('head', H, 'paint', { a: [PI, 1.75], y: [-0.55, 0.32], o: 0, th: 0.012, na: 20, ny: 8 }, at);
    on('head', H, 'steel', { a: [0, PI], y: [0.2, 0.4], o: 0.004, th: 0.01, swell: 0.012, na: 20, ny: 5 }, at);
    for (const x of [-0.052, 0, 0.052]) put('head', 'steel', pipe([V(x, 0.075, -0.112 + Math.abs(x) * 0.3), V(x, 0.137 - Math.abs(x) * 0.4, -0.04), V(x, 0.135 - Math.abs(x) * 0.4, 0.06), V(x, 0.04, 0.138 - Math.abs(x) * 0.3), V(x, -0.05, 0.124 - Math.abs(x) * 0.3)], 0.015));
    on('head', dome(0.092, 0.115, 0.113), 'glow', { a: [0, 1.25], y: [-0.17, 0.24], o: 0, th: 0.006, na: 14, ny: 4 }, at);
    for (const s of [-1, 1]) {
      put('head', 'steel', new THREE.TorusGeometry(0.043, 0.012, 8, 22), [s * 0.114, -0.02, 0.012], [0, PI / 2, 0]);
      put('head', 'gold', ball(0.038), [s * 0.11, -0.02, 0.012], [0, 0, 0], [0.55, 1, 1]);
      put('head', 'dark', pipe([V(s * 0.105, -0.05, 0), V(s * 0.082, -0.1, -0.04), V(s * 0.04, -0.128, -0.076)], 0.009));
    }
    on('head', 'head', 'steel', { a: [0, 1.0], y: [-0.121, -0.096], o: 0.003, th: 0.012, na: 8, ny: 4 });
    // pugil stick across the back
    const tilt = [0, 0, 0.72], c = [0, 0.3, 0.205], along = (d) => [-Math.sin(0.72) * d, c[1] + Math.cos(0.72) * d, c[2]];
    put('spine', 'dark', rod(0.017, 0.7), c, tilt);
    for (const d of [-1, 1]) {
      const cap = surf([[-0.155, 0.02, 0.02], [-0.145, 0.05, 0.05], [-0.11, 0.066, 0.066], [0.11, 0.066, 0.066], [0.145, 0.05, 0.05], [0.155, 0.02, 0.02]]);
      put('spine', d > 0 ? 'paint' : 'steel', solid(cap, 20, 14), along(d * 0.36), tilt);
      for (const y of [-0.075, 0, 0.075]) put('spine', d > 0 ? 'steel' : 'paint', new THREE.TorusGeometry(0.067, 0.009, 7, 22).rotateX(PI / 2).translate(0, y, 0), along(d * 0.36), tilt);
    }
    put('spine', 'dark', block(0.09, 0.09, 0.07), [0, 0.3, 0.165]);
    return B;
  },

  // The rolling cage-ball event as a person: everything is a sphere or a hoop.
  cannonball() {
    const B = body({ chest: 1.2, waist: 1.42, arm: 1.22, leg: 1.2, hips: 1.18, boot: 0.07, wear: { torso: 'dark', upper: 'dark', lower: 'dark', thigh: 'dark', shin: 'dark', head: 'dark' } }), { on, put, rivets } = B;
    // barrel: hoops stacked over the belly
    const barrel = surf([[0.02, 0.2, 0.15], [0.1, 0.225, 0.19, -0.004], [0.2, 0.24, 0.212, -0.008], [0.3, 0.25, 0.212, -0.005], [0.4, 0.254, 0.205, 0.006], [0.48, 0.24, 0.185, 0.01], [0.55, 0.15, 0.135, 0.01]]);
    put('spine', 'paint', solid(barrel, 36, 20));
    for (const y of [0.05, 0.145, 0.24, 0.335, 0.43]) on('spine', barrel, 'steel', { a: [0, PI], y: [y - 0.016, y + 0.016], o: 0, th: 0.013, na: 18, ny: 2 });
    for (const a of [-1.05, 1.05, PI - 1.05, PI + 1.05]) on('spine', barrel, 'steel', { a: [a, 0.09], y: [0.04, 0.5], o: 0.002, th: 0.016, na: 3, ny: 14 });
    rivets('spine', barrel, [0.05, 0.145, 0.24, 0.335, 0.43].flatMap((y) => [-1.05, 1.05, PI - 1.05, PI + 1.05].map((a) => [a, y])), 0.02, 0.01, 'gold');
    // round hatch on the chest
    put('spine', 'steel', new THREE.TorusGeometry(0.075, 0.016, 10, 30), [0, 0.29, -0.224]); put('spine', 'dark', rod(0.075, 0.02, 0.075, 28), [0, 0.29, -0.214], [PI / 2, 0, 0]);
    put('spine', 'glow', star(0.048, 0.008), [0, 0.29, -0.224]);
    for (const [n, s] of B.sides) {
      const D = dome(0.135, 0.135, 0.135), p = [s * 0.018, 0.0, 0];
      on('upper' + n, D, 'paint', { a: [0, PI], y: [-0.42, 0.99], o: 0, th: 0.012, na: 18, ny: 12 }, p, [0, 0, s * 0.35]);
      for (const r of [0, PI / 2]) put('upper' + n, 'steel', new THREE.TorusGeometry(0.147, 0.01, 7, 34).rotateY(r), p, [0, 0, s * 0.35]);
      put('upper' + n, 'steel', new THREE.TorusGeometry(0.138, 0.015, 8, 32).rotateX(PI / 2).translate(0, -0.055, 0), p, [0, 0, s * 0.35]);
      put('upper' + n, 'gold', ball(0.024), [p[0] - s * 0.05, 0.138, 0]);
      const fore = surf([[-0.262, 0.045, 0.045], [-0.235, 0.075, 0.075], [-0.14, 0.092, 0.092], [-0.05, 0.078, 0.078], [-0.025, 0.05, 0.05]]);
      put('lower' + n, 'paint', solid(fore, 24, 12)); for (const y of [-0.23, -0.14, -0.05]) on('lower' + n, fore, 'steel', { a: [0, PI], y: [y - 0.012, y + 0.012], o: 0, th: 0.011, na: 12, ny: 2 });
      put('lower' + n, 'steel', ball(0.062)); knuckles(B, n, s);
      const cuisse = surf([[-0.34, 0.09, 0.09], [-0.29, 0.112, 0.116], [-0.17, 0.127, 0.134], [-0.07, 0.122, 0.13], [-0.04, 0.1, 0.105]]);
      on('thigh' + n, cuisse, 'paint', { a: [s * 0.5, 1.9], y: [-0.335, -0.05], o: 0, th: 0.014, rim: 0.5, na: 18, ny: 9 });
      on('thigh' + n, cuisse, 'steel', { a: [s * 0.5, 1.9], y: [-0.205, -0.175], o: 0.008, th: 0.013, na: 14, ny: 2 });
      put('shin' + n, 'steel', ball(0.088, 22, 16), [0, 0.008, -0.008]); put('shin' + n, 'gold', ball(0.028), [0, 0.008, -0.086]);
      const bell = surf([[-0.37, 0.1, 0.108, 0.006], [-0.32, 0.1, 0.116, 0.016], [-0.2, 0.1, 0.122, 0.028], [-0.1, 0.086, 0.094, 0.012], [-0.075, 0.06, 0.066, 0.01]]);
      put('shin' + n, 'paint', solid(bell, 26, 12)); for (const y of [-0.35, -0.21]) on('shin' + n, bell, 'steel', { a: [0, PI], y: [y - 0.016, y + 0.016], o: 0, th: 0.012, na: 12, ny: 2 });
      sabaton(B, n);
    }
    // ball helmet inside a hooped cage
    const r = 0.148, at = [0, 0.012, 0];
    put('head', 'paint', ball(r - 0.014, 32, 22), at);
    on('head', dome(r - 0.012, r - 0.012, r - 0.012), 'glow', { a: [0, 0.95], y: [-0.16, 0.2], o: 0, th: 0.005, na: 14, ny: 4 }, at);
    for (const q of [0.3, -0.3, PI / 2]) put('head', 'steel', new THREE.TorusGeometry(r + 0.012, 0.0095, 8, 44).rotateY(PI / 2 + q), at);
    for (const y of [0.075, -0.075]) put('head', 'steel', new THREE.TorusGeometry(Math.sqrt((r + 0.012) ** 2 - y * y), 0.0095, 8, 40).rotateX(PI / 2).translate(0, y, 0), at);
    put('head', 'gold', ball(0.026), [0, 0.17, 0]);
    put('spine', 'steel', new THREE.TorusGeometry(0.125, 0.026, 10, 30).rotateX(PI / 2), [0, 0.555, 0]);
    return B;
  },

  // Built for running walls: one big shoulder, bladed calves, swept helmet.
  slipstream() {
    const B = body({ chest: 0.88, waist: 0.84, arm: 0.86, leg: 0.98, hips: 1.04, bust: 0.012, wear: { torso: 'suit', upper: 'skin', lower: 'suit', thigh: 'suit' } }), { on, put } = B;
    on('spine', 'torso', 'paint', { a: [0, 1.2], y: (k) => [0.285 + 0.035 * Math.abs(k), 0.475 - 0.05 * k * k], o: 0.006, th: 0.012, rim: 0.4, na: 24, ny: 10 });
    on('spine', 'torso', 'steel', { a: [0, 0.5], y: (k) => [0.115 + 0.05 * Math.abs(k), 0.265 + 0.025 * Math.abs(k)], o: 0.006, th: 0.011, na: 14, ny: 6 });
    on('spine', 'torso', 'paint', { a: [PI, 1.15], y: (k) => [0.24 + 0.1 * Math.abs(k), 0.49], o: 0.006, th: 0.012, rim: 0.4, na: 18, ny: 9 });
    for (let i = 0; i < 4; i++) put('spine', 'steel', block(0.05, 0.036, 0.024), [0, 0.085 + i * 0.045, 0.108 + (i === 3 ? 0.006 : 0)]);
    for (const s of [-1, 1]) on('spine', 'torso', 'steel', { a: [s * 1.45, 0.62], y: (k) => [-0.02 - 0.05 * k * s, 0.085], o: 0.008, th: 0.012, rim: 0.4, ny: 6 });
    put('spine', 'gold', star(0.03, 0.008), [0, 0.415, -0.158], [-0.1, 0, 0]);
    put('spine', 'steel', new THREE.TorusGeometry(0.076, 0.012, 8, 26).rotateX(PI / 2), [0, 0.568, 0.004], [-0.12, 0, 0]);
    // left shoulder: three swept leaves and a fin; right shoulder: a small cap
    const D = dome(0.115, 0.115, 0.12);
    for (let i = 0; i < 3; i++) on('upperL', D, i === 1 ? 'steel' : 'paint', { a: [-PI / 2, 1.9 - i * 0.22], y: (k) => [-0.35 - 0.2 * (1 - k * k), 0.75 - i * 0.12], o: 0.012 - i * 0.004, th: 0.012, rim: 0.4, na: 18, ny: 9 }, [-0.006 - i * 0.006, 0.012 - i * 0.045, 0], [0, 0, -0.1 - i * 0.05]);
    put('upperL', 'steel', blade([[-0.07, 0], [-0.02, 0.07], [0.15, 0.13], [0.1, 0.05], [0.08, 0]]), [-0.075, 0.095, 0], [0, 0, 0.5]);
    on('upperR', 'upper', 'steel', { a: [PI / 2, 1.7], y: [-0.07, 0.045], o: 0.006, th: 0.012, rim: 0.5, na: 14, ny: 7 });
    for (const [n, s] of B.sides) {
      on('upper' + n, 'upper', 'dark', { a: [0, PI], y: [-0.2, -0.175], o: 0, th: 0.007, ny: 2 });
      bracer(B, n, s, { mat: 'paint', y: [-0.24, -0.07] }); knuckles(B, n, s);
      put('lower' + n, 'steel', blade([[-0.0, -0.21], [0.045, -0.12], [0.1, 0.02], [0.045, -0.02], [0.0, -0.06]], 0.01), [s * 0.012, 0, 0.03]);
      on('thigh' + n, 'thigh', 'paint', { a: [s * 1.1, 0.72], y: (k) => [-0.36 + 0.05 * Math.abs(k), -0.06 - 0.1 * Math.abs(k)], o: 0.006, th: 0.012, rim: 0.4, ny: 9 });
      B.on('shin' + n, dome(0.066, 0.1, 0.07), 'steel', { a: [0, 1.15], y: (k) => [-0.6, 0.62 + 0.25 * (1 - Math.abs(k))], o: 0, th: 0.011, na: 12, ny: 9 }, [0, 0.012, -0.002]);
      greave(B, n, { mat: 'paint', y: [-0.37, -0.075], w: 1.35 });
      put('shin' + n, 'steel', blade([[0.05, -0.36], [0.075, -0.2], [0.17, 0.01], [0.09, -0.04], [0.05, -0.1]]), [0, 0, 0.004]);
      on('shin' + n, 'shin', 'steel', { a: [PI, 0.7], y: [-0.36, -0.09], o: 0.004, th: 0.011, ny: 7 }); on('foot' + n, dome(0.06, 0.075, 0.09), 'steel', { a: [0, 1.3], y: [0.04, 0.85], o: 0, th: 0.01, na: 12 }, [0, -0.055, -0.085]);
    }
    // helmet: teardrop shell, wrap visor, three trailing fins
    const H = surf([[-0.075, 0.075, 0.09, 0.02], [-0.02, 0.098, 0.122, 0.012], [0.05, 0.1, 0.13, 0.016], [0.1, 0.078, 0.108, 0.028], [0.135, 0.035, 0.06, 0.04], [0.142, 0.004, 0.006, 0.045]]);
    on('head', H, 'paint', { a: [0, PI], y: [0.042, 0.141], o: 0, th: 0.01, na: 18, ny: 9 });
    on('head', H, 'paint', { a: [PI, 1.75], y: [-0.074, 0.05], o: 0, th: 0.01, na: 20, ny: 7 });
    on('head', H, 'glow', { a: [0, 1.42], y: (k) => [-0.026 + 0.02 * k * k, 0.044], o: -0.004, th: 0.007, na: 20, ny: 5 });
    put('head', 'steel', blade([[-0.1, 0.105], [-0.03, 0.155], [0.09, 0.165], [0.24, 0.12], [0.14, 0.075], [0.03, 0.1]]));
    for (const s of [-1, 1]) { put('head', 'steel', blade([[-0.06, -0.012], [0.02, 0.025], [0.2, 0.05], [0.12, -0.015], [0.02, -0.05]], 0.01), [s * 0.108, 0.005, 0], [0, s * 0.12, 0]);
      on('head', 'head', 'steel', { a: [s * 0.95, 0.3], y: [-0.1, -0.03], o: 0.004, th: 0.01, na: 5 }); }
    return B;
  },

  // The Roman one: crest, banded sword arm, skirt of steel strips, title belt.
  centurion() {
    const B = body({ chest: 1.08, waist: 1, arm: 1.12, leg: 1.08, wear: { torso: 'suit', upper: 'skin', lower: 'skin', thigh: 'skin', shin: 'skin' } }), { on, put, rivets } = B;
    // muscle cuirass: hugs the sculpted torso
    on('spine', 'torso', 'steel', { a: [0, 1.45], y: (k) => [0.1 + 0.05 * k * k, 0.505 - 0.05 * (1 - k * k)], o: 0.008, th: 0.013, rim: 0.5, na: 34, ny: 26 });
    on('spine', 'torso', 'steel', { a: [PI, 1.5], y: [0.13, 0.505], o: 0.006, th: 0.013, rim: 0.5, na: 24, ny: 16 });
    for (const s of [-1, 1]) {
      on('spine', 'torso', 'gold', { a: [s * 0.62, 0.17], y: [0.435, 0.53], o: 0.022, th: 0.012, na: 5 });
      for (const y of [0.2, 0.32]) on('spine', 'torso', 'gold', { a: [s * PI / 2, 0.2], y: [y - 0.014, y + 0.014], o: 0.018, th: 0.01, na: 4, ny: 2 });
    }
    // painted sash of stripes, shoulder to hip
    for (const d of [-0.055, 0, 0.055]) on('spine', 'torso', 'paint', { a: [0, 0.95], y: (k) => [0.315 - 0.13 * k + d - 0.018, 0.315 - 0.13 * k + d + 0.018], o: 0.017, th: 0.008, na: 30, ny: 3, edge: 0.004 });
    // title belt
    on('spine', 'torso', 'dark', { a: [0, PI], y: [0.035, 0.105], o: 0.008, th: 0.012, na: 20, ny: 3 });
    put('spine', 'gold', rod(0.078, 0.018, 0.084, 8), [0, 0.07, -0.15], [PI / 2, PI / 8, 0]); put('spine', 'steel', star(0.056, 0.01), [0, 0.07, -0.162]);
    for (const s of [-1, 1]) on('spine', 'torso', 'gold', { a: [s * 0.95, 0.2], y: [0.035, 0.105], o: 0.018, th: 0.01, na: 5 });
    // skirt of strips
    const skirt = surf([[-0.2, 0.235, 0.19, 0.004], [-0.08, 0.208, 0.162, 0.004], [0.05, 0.172, 0.128]]);
    for (let i = 0; i < 16; i++) { const a = (i + 0.5) / 16 * PI * 2, lo = -0.165 - 0.03 * Math.abs(Math.cos(a));
      on('spine', skirt, i % 2 ? 'paint' : 'steel', { a: [a, 0.172], y: (k) => [lo - 0.018 * (1 - Math.abs(k)), 0.042], o: i % 2 ? 0.002 : 0.008, th: 0.009, na: 4, ny: 6 }); rivets('spine', skirt, [[a, lo + 0.02]], 0.02, 0.009, 'gold'); }
    // sword arm: overlapping bands from shoulder to wrist
    for (let i = 0; i < 6; i++) on('upperR', 'upper', i % 2 ? 'steel' : 'paint', { a: [PI / 2, 2.15], y: [-0.03 - i * 0.04, 0.02 - i * 0.04], o: 0.016 - i * 0.0012, th: 0.01, swell: 0.004, na: 16, ny: 3 });
    for (let i = 0; i < 5; i++) on('lowerR', 'lower', i % 2 ? 'paint' : 'steel', { a: [PI / 2, 2.15], y: [-0.075 - i * 0.04, -0.025 - i * 0.04], o: 0.013 - i * 0.001, th: 0.01, swell: 0.004, na: 16, ny: 3 });
    const D = dome(0.13, 0.12, 0.135), pr = [B.sx + 0.03, 0.475, 0];
    on('spine', D, 'steel', { a: [PI / 2, PI], y: [-0.12, 0.98], o: 0, th: 0.014, rim: 0.7, na: 16, ny: 9 }, pr, [0, 0, -0.25]);
    on('spine', D, 'gold', { a: [PI / 2, 0.12], y: [-0.05, 0.9], o: 0.01, th: 0.01, na: 3, ny: 9 }, pr, [0, 0, -0.25]);
    // guard plate standing up beside the neck
    put('spine', 'steel', plate(surf([[0, 0.12, 0.15], [0.16, 0.13, 0.16]]), { a: [PI / 2, 0.75], y: (k) => [0, 0.125 - 0.05 * k * k], o: 0, th: 0.012, rim: 0.6, ny: 6 }), [0.07, 0.535, 0], [0, 0, -0.1]);
    on('upperL', 'upper', 'steel', { a: [-PI / 2, 1.75], y: [-0.08, 0.045], o: 0.012, th: 0.013, rim: 0.6, na: 16, ny: 7 }); on('upperL', 'upper', 'paint', { a: [-PI / 2, 1.5], y: [-0.115, -0.065], o: 0.008, th: 0.01, na: 12, ny: 3 });
    bracer(B, 'L', -1, { mat: 'steel' }); on('lowerL', 'lower', 'gold', { a: [-1.2, 0.35], y: [-0.215, -0.065], o: 0.018, th: 0.008, na: 5 });
    for (const [n, s] of B.sides) {
      knuckles(B, n, s); knee(B, n, 'gold', 1.02); greave(B, n, { mat: 'steel', y: [-0.37, -0.07], w: 1.9, stripe: 'paint' }); sabaton(B, n);
      on('thigh' + n, 'thigh', 'dark', { a: [0, PI], y: [-0.38, -0.35], o: 0, th: 0.008, ny: 2 });
    }
    // helmet: dome, brow, cheek guards, tall crest of steel plates
    const H = dome(0.112, 0.138, 0.132), at = [0, 0.002, 0.004];
    on('head', H, 'steel', { a: [0, PI], y: [0.2, 0.98], o: 0, th: 0.013, na: 18, ny: 9 }, at);
    on('head', H, 'steel', { a: [PI, 1.7], y: [-0.55, 0.23], o: 0, th: 0.013, na: 20, ny: 7 }, at);
    on('head', H, 'gold', { a: [0, 1.7], y: (k) => [0.15 + 0.05 * Math.abs(k), 0.3], o: 0.008, th: 0.014, na: 18, ny: 3 }, at);
    on('head', dome(0.096, 0.12, 0.118), 'glow', { a: [0, 1.3], y: [-0.16, 0.2], o: 0, th: 0.006, na: 14, ny: 4 }, at);
    for (const s of [-1, 1]) on('head', dome(0.1, 0.135, 0.125), 'steel', { a: [s * 1.02, 0.52], y: (k) => [-0.72 - 0.06 * k * s * -1, -0.1], o: 0, th: 0.012, rim: 0.4, na: 10, ny: 7 }, at);
    put('head', 'steel', block(0.02, 0.1, 0.014), [0, -0.012, -0.136], [-0.06, 0, 0]);
    on('head', dome(0.13, 0.05, 0.16), 'steel', { a: [PI, 1.2], y: [-0.1, 0.35], o: 0, th: 0.01, na: 12, ny: 3 }, [0, -0.115, 0.012]);
    for (let i = 0; i < 15; i++) { const q = -0.95 + i * 0.205, r = 0.146; put('head', i % 2 ? 'steel' : 'paint', block(0.03, 0.085 - 0.012 * Math.abs(i - 6) / 6, 0.034, 0.005).translate(0, 0.04, 0), [0, 0.002 + Math.cos(q) * r, 0.004 + Math.sin(q) * r * 0.95], [q, 0, 0]); }
    put('head', 'gold', pipe([-1.0, -0.5, 0, 0.5, 1, 1.5, 2].map((q) => V(0, 0.002 + Math.cos(q) * 0.154, 0.004 + Math.sin(q) * 0.146)), 0.012, 26));
    return B;
  },
};

const LOOK = { gridiron: ['#a8adb5', '#a56a47'], pugil: ['#b9bec6', '#6b4128'], cannonball: ['#80858d', '#a56a47'], slipstream: ['#c3c8cf', '#d39a76'], centurion: ['#b4b6b8', '#8a5636'] }; // steel, skin
const models = {}; // each character's geometry is built once and shared

/** One character, ready to pose. colours: { paint, suit, glow }. envMap is what the metal reflects. */
export function gladiator(key, colours, envMap) {
  const [steel, skin] = LOOK[key], std = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness, envMap, side: THREE.DoubleSide });
  const mats = { steel: std(steel, 1, 0.27), paint: std(colours.paint, 0.82, 0.3), gold: std('#e0a63a', 1, 0.28), dark: std('#26272c', 0.2, 0.6), suit: std(colours.suit, 0, 0.62), skin: std(skin, 0, 0.55), glow: new THREE.MeshBasicMaterial({ color: colours.glow, side: THREE.DoubleSide }) };
  const root = (models[key] ??= build[key]().finish()).clone(), bones = {};
  root.traverse((o) => { if (o.isMesh) o.material = mats[o.name]; else if (o.name) bones[o.name] = o; });
  const hands = new THREE.Group();
  bones.spine.add(hands);
  return { root, bones, hands, key, run: 0, air: 0, stride: 0, way: [0, -1] };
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
const STANCE = { gridiron: 1.15, pugil: 1.05, cannonball: 1.35, slipstream: 0.95, centurion: 1.05 };
const REACH = { machine: 0.27, rocket: 0.24, sniper: 0.25, grenade: 0.22, shotgun: 0.3, plasma: 0.22 }; // how far along each gun the left hand holds

/** speed in m/s; way: [right, back] direction of travel seen from the character; pitch: aim, up is positive. */
export function pose(g, time, dt, { speed = 0, way = [0, -1], grounded = true, pitch = 0, weapon = 'machine' }) {
  const { bones: b, hands } = g, wide = STANCE[g.key], ease = 1 - Math.exp(-dt * 12);
  g.run += ((grounded ? Math.min(speed / 7, 1) : 0) - g.run) * ease;
  g.air += (+!grounded - g.air) * ease;
  if (speed > 0.5) g.way = g.way.map((v, i) => v + (way[i] - v) * ease);
  g.stride += dt * (5 + Math.min(speed, 18) * 0.65);
  const { run, air } = g, still = (1 - run) * (1 - air), lean = -0.2 * run * -g.way[1], breath = Math.sin(time * 1.8);
  b.spine.position.y = HIP - 0.025 + breath * 0.003 * still - run * (0.03 - 0.03 * Math.abs(Math.sin(g.stride)));
  b.spine.rotation.x = lean;
  b.head.rotation.x = clamp(pitch * 0.6, -0.7, 0.6) - lean;
  // The gun swings about the shoulders, and both hands follow it.
  E.set(pitch - lean, 0, 0);
  hands.quaternion.setFromEuler(E);
  hands.position.set(0, -0.13 + run * 0.012 * Math.sin(g.stride * 2) + breath * 0.002, g.key === 'cannonball' ? -0.39 : -0.33).applyQuaternion(hands.quaternion).add(V(0.13, 0.42, 0));
  const grip = (x, y, z) => V(x, y, z).applyQuaternion(hands.quaternion).add(hands.position);
  limb(b.upperR, b.lowerR, UPPER, FORE + 0.05, grip(0.012, -0.055, 0.05), V(0.75, -0.8, 0.5), 1);
  limb(b.upperL, b.lowerL, UPPER, FORE + 0.05, grip(-0.035, -0.045, -REACH[weapon]), V(-0.75, -0.75, 0.1), 1);
  const ground = -b.spine.position.y;
  for (const [n, s] of [['L', -1], ['R', 1]]) {
    // A foot swings through the air in the direction of travel, then pushes back along the ground.
    const q = g.stride + (s > 0 ? PI : 0), swing = -Math.sin(q) * 0.36, lift = Math.max(0, -Math.cos(q)), z = swing * g.way[1];
    const foot = V(s * 0.125 * wide, 0.1 + ground, s * 0.07)
      .lerp(V(s * 0.09 * wide + swing * g.way[0] * 0.7, 0.12 + ground + lift * 0.26 + Math.max(0, z) * 0.28, z), run)
      .lerp(V(s * 0.12 * wide, 0.32 + ground - s * 0.08, s > 0 ? 0.3 : -0.12), air);
    limb(b['thigh' + n], b['shin' + n], THIGH, SHIN, foot, V(s * 0.25, 0, -1), -1);
    E.set((z > 0 ? -z * 2.5 : -z * 0.7) * run - air * 0.5, -s * 0.22 * still, 0);
    b['foot' + n].quaternion.copy(b['thigh' + n].quaternion).multiply(b['shin' + n].quaternion).invert().multiply(Q.setFromEuler(E));
  }
}
