// The seven guns, in detail. Guns point along -z with the grip at the origin; the left hand holds each at REACH in gladiators.js.
import * as THREE from 'three';
import { merge } from './mesh.js';

// The rocket in flight is made here too, from the same parts and metals: gunsmith(...)('rocketShot').
export const GUN_COLOURS = { machine: '#ffd23c', rocket: '#ff5a2c', grenade: '#7ed957', sniper: '#b48cff', shotgun: '#8fd0ff', plasma: '#ff4fb8', gate: '#2fe6b0' };
const PI = Math.PI, V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Collects parts by material, for one rigid piece. */
function kit() {
  const parts = {};
  const put = (mat, geo, x = 0, y = 0, z = 0, turn = [0, 0, 0]) => { (parts[mat] ??= []).push(geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(x, y, z))); };
  /** A plate cut to a side-on outline of [z, y] points, w thick. */
  const slab = (mat, points, w, x = 0, b = 0.004) => {
    const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
    put(mat, new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelSize: b, bevelOffset: -b, bevelThickness: b, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, b - w / 2).rotateY(PI / 2), x);
  };
  const box = (mat, w, h, d, x, y, z, turn = [0, 0, 0], b = Math.min(0.004, w / 4, h / 4, d / 4)) => {
    const s = new THREE.Shape([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => new THREE.Vector2(i * w / 2, j * h / 2)));
    put(mat, new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelSize: b, bevelOffset: -b, bevelThickness: b, bevelSegments: 1 }).translate(0, 0, b - d / 2), x, y, z, turn);
  };
  /** A turned part on the barrel line: [z, radius] points from front to back. Edges stay crisp. End on radius 0 to close it. */
  const turned = (mat, profile, x = 0, y = 0, n = 22) => {
    const pos = [], nor = [], index = [];
    for (let i = 1; i < profile.length; i++) {
      const [z0, r0] = profile[i - 1], [z1, r1] = profile[i], l = Math.hypot(z1 - z0, r1 - r0) || 1, base = pos.length / 3;
      for (let k = 0; k <= n; k++) {
        const c = Math.cos((k / n) * PI * 2), s = Math.sin((k / n) * PI * 2), out = (z1 - z0) / l, along = (r0 - r1) / l;
        pos.push(c * r0, s * r0, z0, c * r1, s * r1, z1);
        nor.push(c * out, s * out, along, c * out, s * out, along);
        if (k < n) { const a = base + k * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(index);
    put(mat, g, x, y);
  };
  /** An open barrel with a dark bore. */
  const barrel = (mat, front, back, r, x, y, n = 18, lip = 0.7) => {
    turned(mat, [[front + 0.03, r * lip], [front, r * lip], [front, r * 0.94], [front + r * 0.06, r], [back, r], [back, 0]], x, y, n);
    turned('bore', [[front + 0.012, 0], [front + 0.012, r * lip]], x, y, n);
  };
  const hoop = (mat, r, thick, x, y, z, n = 28) => put(mat, new THREE.TorusGeometry(r, thick, 8, n), x, y, z);
  const pipe = (mat, points, r, n = 18) => put(mat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => V(...p))), n, r, 7));
  const pin = (mat, r, l, x, y, z, n = 12) => put(mat, new THREE.CylinderGeometry(r, r, l, n), x, y, z, [0, 0, PI / 2]); // lies across the gun
  const bolts = (spots, half, r = 0.006) => { for (const [z, y] of spots) for (const s of [-1, 1]) { pin('steel', r, 0.006, s * half, y, z, 6); pin('bore', r * 0.45, 0.0066, s * half, y, z, 6); } };
  const rail = (front, back, y, w = 0.03) => {
    box('dark', w * 0.7, 0.01, back - front, 0, y, (front + back) / 2);
    for (let z = front + 0.008; z < back - 0.004; z += 0.018) box('dark', w, 0.008, 0.01, 0, y + 0.007, z);
  };
  const vents = (front, step, count, y, half, h = 0.03, lean = 0.35) => { for (let i = 0; i < count; i++) for (const s of [-1, 1]) box('bore', 0.003, h, 0.009, s * half, y, front + i * step, [lean, 0, 0]); };
  const handle = (mat = 'black') => {
    slab(mat, [[-0.012, -0.005], [0.058, -0.005], [0.066, -0.03], [0.094, -0.135], [0.088, -0.148], [0.05, -0.15], [0.04, -0.14], [0.004, -0.04]], 0.04, 0, 0.008);
    for (let i = 0; i < 5; i++) box('dark', 0.043, 0.006, 0.036, 0, -0.055 - i * 0.018, 0.041 + i * 0.0055, [0.25, 0, 0]);
    pipe('dark', [[0, -0.012, -0.075], [0, -0.055, -0.07], [0, -0.066, -0.035], [0, -0.055, 0.008]], 0.0045);
    pipe('steel', [[0, -0.015, -0.028], [0, -0.034, -0.032], [0, -0.048, -0.044]], 0.004, 8);
  };
  return { parts, put, slab, box, turned, barrel, hoop, pipe, pin, bolts, rail, vents, handle };
}

const build = {
  // Three spinning barrels, fed by a belt from a drum.
  machine() {
    const k = kit(), spin = kit();
    k.handle();
    k.slab('gun', [[0.14, -0.018], [0.14, 0.05], [0.11, 0.076], [-0.19, 0.076], [-0.215, 0.055], [-0.215, -0.022], [-0.18, -0.04], [0.1, -0.04]], 0.074);
    k.slab('paint', [[0.095, 0.022], [0.095, 0.05], [0.08, 0.06], [-0.13, 0.06], [-0.165, 0.03], [-0.165, 0.022]], 0.084);
    k.box('glow', 0.0865, 0.006, 0.13, 0, 0.034, -0.01);
    k.vents(-0.15, 0.022, 4, -0.004, 0.037, 0.026);
    k.bolts([[0.115, 0.035], [0.115, -0.015], [-0.195, 0.045], [0.04, -0.018]], 0.038);
    k.rail(-0.18, 0.05, 0.079);
    // rear: buffer tube, pad and charging handles
    k.turned('dark', [[0.13, 0.026], [0.2, 0.026], [0.205, 0.02], [0.205, 0]], 0, 0.02);
    k.slab('black', [[0.195, -0.055], [0.195, 0.065], [0.215, 0.072], [0.228, 0.06], [0.224, -0.05], [0.212, -0.062]], 0.05, 0, 0.006);
    for (const y of [-0.03, 0.0, 0.03]) k.box('dark', 0.044, 0.006, 0.006, 0, y + 0.005, 0.228);
    for (const s of [-1, 1]) { k.box('steel', 0.03, 0.012, 0.016, s * 0.05, 0.066, 0.09); k.box('steel', 0.006, 0.026, 0.016, s * 0.013, 0.102, 0.06); }
    k.box('dark', 0.036, 0.012, 0.022, 0, 0.09, 0.06); k.box('steel', 0.004, 0.024, 0.006, 0, 0.102, -0.165); k.box('glow', 0.005, 0.005, 0.0065, 0, 0.114, -0.165);
    // drum, and the belt climbing into the left side
    k.pin('dark', 0.068, 0.078, 0, -0.105, -0.125, 28); k.pin('gun', 0.056, 0.086, 0, -0.105, -0.125, 28); k.pin('paint', 0.03, 0.09, 0, -0.105, -0.125, 20); k.pin('steel', 0.012, 0.096, 0, -0.105, -0.125, 6);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; for (const s of [-1, 1]) k.pin('bore', 0.007, 0.002, s * 0.0435, -0.105 + Math.sin(a) * 0.043, -0.125 + Math.cos(a) * 0.043, 10); }
    for (let i = 0; i < 7; i++) {
      const t = i / 6, x = -0.05 - Math.sin(t * PI) * 0.022, y = -0.062 + t * 0.078;
      k.turned('brass', [[-0.128, 0.0065], [-0.085, 0.0065], [-0.085, 0]], x, y, 9); k.turned('steel', [[-0.146, 0], [-0.137, 0.004], [-0.128, 0.0055]], x, y, 9); k.box('dark', 0.015, 0.009, 0.01, x, y, -0.105);
    }
    // shroud and foregrip
    k.turned('gun', [[-0.285, 0.044], [-0.285, 0.052], [-0.275, 0.058], [-0.225, 0.058], [-0.215, 0.05]], 0, 0.022, 26); k.turned('bore', [[-0.284, 0], [-0.284, 0.044]], 0, 0.022, 26);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2 + 0.39; k.box('bore', 0.012, 0.003, 0.032, Math.cos(a) * 0.0575, 0.022 + Math.sin(a) * 0.0575, -0.25, [0, 0, a - PI / 2]); }
    k.slab('black', [[-0.2, -0.02], [-0.32, -0.03], [-0.325, -0.048], [-0.31, -0.06], [-0.22, -0.06], [-0.2, -0.045]], 0.046, 0, 0.008);
    // the part that turns
    for (let i = 0; i < 3; i++) { const a = PI / 2 + (i / 3) * PI * 2; spin.barrel('steel', -0.6, -0.27, 0.0145, Math.cos(a) * 0.0285, Math.sin(a) * 0.0285, 14, 0.62); spin.turned('dark', [[-0.585, 0.0145], [-0.585, 0.018], [-0.555, 0.018], [-0.555, 0.0145]], Math.cos(a) * 0.0285, Math.sin(a) * 0.0285, 14); }
    spin.turned('dark', [[-0.52, 0], [-0.52, 0.008], [-0.27, 0.008]], 0, 0, 10);
    for (const z of [-0.5, -0.37]) spin.turned(z < -0.4 ? 'paint' : 'gun', [[z - 0.012, 0], [z - 0.012, 0.045], [z - 0.008, 0.049], [z + 0.008, 0.049], [z + 0.012, 0.045], [z + 0.012, 0]], 0, 0, 24);
    return { body: k, spin, axis: 0.022, muzzle: 0.6 };
  },

  // A flared tube with a loaded warhead in its mouth and an optic on the near side.
  rocket() {
    const k = kit(), y = 0.05;
    k.handle();
    k.slab('gun', [[-0.09, -0.02], [-0.07, -0.045], [0.07, -0.045], [0.1, -0.015]], 0.05); k.slab('gun', [[-0.12, 0.0], [-0.1, -0.03], [0.08, -0.03], [0.11, 0.0]], 0.07);
    k.turned('gun', [[-0.44, 0.084], [0.12, 0.084], [0.15, 0.072], [0.17, 0.072], [0.235, 0.104], [0.24, 0.104], [0.24, 0.094], [0.17, 0.05]], 0, y, 32); k.turned('bore', [[0.171, 0.051], [0.171, 0]], 0, y, 32);
    // mouth: painted collar with teeth, dark throat, warhead
    k.turned('paint', [[-0.545, 0.079], [-0.545, 0.1], [-0.535, 0.108], [-0.455, 0.108], [-0.44, 0.094], [-0.43, 0.084]], 0, y, 32); k.turned('steel', [[-0.44, 0.07], [-0.552, 0.07], [-0.552, 0.081], [-0.54, 0.081]], 0, y, 32); k.turned('bore', [[-0.45, 0], [-0.45, 0.07]], 0, y, 32);
    k.turned('paint', [[-0.532, 0], [-0.525, 0.014], [-0.505, 0.03], [-0.48, 0.042], [-0.45, 0.046]], 0, y, 20); k.turned('steel', [[-0.542, 0], [-0.542, 0.006], [-0.528, 0.008]], 0, y, 10);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2; k.box('bore', 0.022, 0.004, 0.03, Math.cos(a) * 0.107, y + Math.sin(a) * 0.107, -0.495, [0, 0, a + PI / 2], 0.0008); }
    for (const z of [-0.36, -0.13, 0.1]) { k.turned('steel', [[z - 0.012, 0.084], [z - 0.012, 0.09], [z - 0.008, 0.093], [z + 0.008, 0.093], [z + 0.012, 0.09], [z + 0.012, 0.084]], 0, y, 32); for (const s of [-1, 1]) k.box('dark', 0.014, 0.024, 0.02, s * 0.094, y, z); }
    k.turned('glow', [[-0.408, 0.0845], [-0.408, 0.087], [-0.398, 0.087], [-0.398, 0.0845]], 0, y, 32);
    for (let i = 0; i < 6; i++) k.turned('black', [[-0.335 + i * 0.031, 0.084], [-0.333 + i * 0.031, 0.092], [-0.313 + i * 0.031, 0.092], [-0.311 + i * 0.031, 0.084]], 0, y, 28); // grip ribs
    for (let i = 0; i < 5; i++) k.box('black', 0.075, 0.012, 0.022, 0, y + 0.086, -0.07 + i * 0.03); // heat shield
    // fuel line along the near side
    k.pipe('brass', [[-0.088, y - 0.02, -0.13], [-0.097, y - 0.035, -0.08], [-0.097, y - 0.04, 0.02], [-0.088, y - 0.02, 0.1]], 0.006); k.pipe('dark', [[-0.088, y + 0.02, -0.36], [-0.102, y + 0.03, -0.25], [-0.088, y + 0.02, -0.13]], 0.005);
    // optic
    k.box('dark', 0.03, 0.03, 0.05, -0.065, y + 0.085, -0.1, [0, 0, 0.6]); k.box('gun', 0.05, 0.056, 0.13, -0.085, y + 0.125, -0.1); k.box('black', 0.056, 0.01, 0.15, -0.085, y + 0.157, -0.105); k.box('paint', 0.053, 0.016, 0.05, -0.085, y + 0.125, -0.1);
    k.box('bore', 0.04, 0.042, 0.004, -0.085, y + 0.125, -0.0345); k.hoop('glow', 0.012, 0.0014, -0.085, y + 0.125, -0.032, 20); k.box('glow', 0.03, 0.0016, 0.001, -0.085, y + 0.125, -0.032); k.box('glow', 0.0016, 0.03, 0.001, -0.085, y + 0.125, -0.032);
    k.box('glass', 0.036, 0.036, 0.004, -0.085, y + 0.125, -0.166);
    k.bolts([[-0.05, -0.015], [0.05, -0.015]], 0.036);
    return { body: k, muzzle: 0.58 };
  },

  // A six-shot revolver for grenades. The coloured caps show in the open chambers.
  grenade() {
    const k = kit(), drum = kit(), y = 0.052;
    k.handle();
    k.slab('gun', [[0.17, -0.02], [0.17, 0.055], [0.14, 0.085], [0.12, 0.125], [0.0, 0.125], [0.0, -0.035], [0.13, -0.035]], 0.062);
    k.slab('gun', [[0.06, 0.112], [0.06, 0.13], [-0.19, 0.13], [-0.2, 0.112]], 0.034); k.slab('gun', [[0.02, -0.095], [0.02, -0.03], [-0.02, -0.088], [-0.17, -0.088], [-0.19, -0.03], [-0.2, -0.085], [-0.18, -0.105], [0.0, -0.105]].filter((_, i) => i !== 1 && i !== 4), 0.034);
    k.slab('gun', [[-0.165, -0.1], [-0.165, 0.13], [-0.2, 0.13], [-0.215, 0.08], [-0.215, -0.03], [-0.19, -0.1]], 0.05);
    k.slab('paint', [[0.145, 0.0], [0.145, 0.05], [0.12, 0.075], [0.02, 0.075], [0.02, 0.0]], 0.07); k.box('glow', 0.072, 0.006, 0.09, 0, 0.016, 0.08); k.bolts([[0.125, 0.056], [0.035, 0.06], [0.105, 0.1]], 0.034);
    // drum, turning on the pin below the barrel
    for (let i = 0; i < 6; i++) {
      const a = PI / 2 + (i / 6) * PI * 2, cx = Math.cos(a) * 0.052, cy = Math.sin(a) * 0.052, b = a + PI / 6;
      drum.turned('steel', [[-0.155, 0.02], [-0.155, 0.0275], [-0.15, 0.03], [-0.02, 0.03], [-0.015, 0.0275], [-0.015, 0.02]], cx, cy, 18);
      drum.turned('paint', [[-0.162, 0], [-0.16, 0.01], [-0.152, 0.018], [-0.145, 0.021]], cx, cy, 14); drum.turned('brass', [[-0.016, 0.022], [-0.011, 0.022], [-0.011, 0.008], [-0.013, 0.007], [-0.013, 0]], cx, cy, 14);
      drum.box('dark', 0.012, 0.012, 0.11, Math.cos(b) * 0.056, Math.sin(b) * 0.056, -0.085, [0, 0, b]);
    }
    drum.turned('dark', [[-0.16, 0], [-0.16, 0.026], [-0.01, 0.026], [-0.01, 0]], 0, 0, 16); for (const z of [-0.12, -0.05]) drum.turned('gun', [[z - 0.008, 0.074], [z - 0.008, 0.084], [z + 0.008, 0.084], [z + 0.008, 0.074]], 0, 0, 30);
    // barrel and ribbed foregrip
    k.barrel('steel', -0.5, -0.2, 0.045, 0, y, 28, 0.78);
    k.turned('paint', [[-0.488, 0.045], [-0.488, 0.058], [-0.48, 0.062], [-0.45, 0.062], [-0.442, 0.058], [-0.442, 0.045]], 0, y, 28); k.turned('glow', [[-0.432, 0.045], [-0.432, 0.0475], [-0.424, 0.0475], [-0.424, 0.045]], 0, y, 28);
    for (let i = 0; i < 6; i++) k.turned('black', [[-0.38 + i * 0.026, 0.045], [-0.378 + i * 0.026, 0.056], [-0.36 + i * 0.026, 0.056], [-0.358 + i * 0.026, 0.045]], 0, y, 24);
    k.slab('black', [[-0.215, 0.0], [-0.4, 0.01], [-0.4, -0.005], [-0.38, -0.018], [-0.215, -0.024]], 0.036, 0, 0.006);
    // ladder sight, and the stock
    k.box('dark', 0.03, 0.01, 0.04, 0, 0.134, -0.01); for (const s of [-1, 1]) k.box('steel', 0.004, 0.05, 0.006, s * 0.012, 0.16, -0.02); for (const h of [0.15, 0.167, 0.184]) k.box('steel', 0.024, 0.003, 0.005, 0, h, -0.02);
    k.box('steel', 0.004, 0.024, 0.012, 0, 0.115, -0.465); k.box('glow', 0.0045, 0.005, 0.0125, 0, 0.127, -0.465);
    k.slab('black', [[0.165, -0.005], [0.165, 0.045], [0.235, 0.04], [0.245, 0.03], [0.245, -0.055], [0.23, -0.06]], 0.042, 0, 0.007); k.box('dark', 0.036, 0.07, 0.006, 0, -0.008, 0.246);
    return { body: k, spin: drum, axis: 0, step: PI / 3, muzzle: 0.5 };
  },

  // A long rail rifle: glowing coils down the barrel, a big scope and an open stock.
  sniper() {
    const k = kit(), y = 0.032;
    k.handle();
    k.slab('gun', [[0.15, -0.02], [0.15, 0.045], [0.13, 0.062], [-0.17, 0.062], [-0.2, 0.045], [-0.2, -0.015], [-0.18, -0.028], [0.12, -0.028]], 0.052);
    k.slab('paint', [[0.02, 0.012], [0.05, 0.045], [-0.17, 0.045], [-0.185, 0.03], [-0.185, 0.012]], 0.058); k.box('glow', 0.06, 0.005, 0.12, 0, 0.02, -0.11);
    k.bolts([[0.12, 0.03], [0.12, -0.008], [-0.03, -0.01], [-0.16, -0.01]], 0.027, 0.005);
    k.slab('dark', [[-0.075, -0.02], [-0.155, -0.02], [-0.165, -0.095], [-0.09, -0.1]], 0.034); for (const h of [-0.045, -0.065, -0.085]) k.box('gun', 0.037, 0.005, 0.06, 0, h, -0.12);
    // stock with a cut-out, cheek rest and pad
    k.slab('black', [[0.14, 0.015], [0.14, 0.05], [0.33, 0.045], [0.33, 0.018]], 0.034, 0, 0.006); k.slab('black', [[0.13, -0.022], [0.13, 0.0], [0.27, -0.055], [0.33, -0.06], [0.33, -0.085], [0.27, -0.08]], 0.03, 0, 0.006); k.slab('black', [[0.3, -0.085], [0.3, 0.045], [0.335, 0.048], [0.335, -0.088]], 0.036, 0, 0.006);
    k.slab('dark', [[0.18, 0.045], [0.19, 0.064], [0.28, 0.062], [0.29, 0.045]], 0.038, 0, 0.007); k.slab('gun', [[0.333, -0.092], [0.333, 0.052], [0.347, 0.048], [0.347, -0.088]], 0.04, 0, 0.005); k.turned('steel', [[0.295, 0.008], [0.305, 0.012], [0.305, 0]], 0, -0.02, 12);
    // bolt handle, on the far side
    k.pin('steel', 0.006, 0.05, 0.045, 0.03, 0.06); k.put('steel', new THREE.SphereGeometry(0.012, 12, 9), 0.074, 0.024, 0.062); k.box('bore', 0.002, 0.014, 0.09, 0.0265, 0.036, 0.07);
    // handguard, barrel, coils and brake
    k.slab('black', [[-0.19, -0.02], [-0.19, 0.052], [-0.4, 0.048], [-0.42, 0.036], [-0.42, 0.005], [-0.39, -0.018]], 0.046, 0, 0.007); k.vents(-0.37, 0.03, 5, 0.017, 0.0225, 0.028); k.rail(-0.4, -0.2, 0.054, 0.024);
    k.barrel('steel', -0.95, -0.4, 0.0155, 0, y, 18, 0.6);
    for (const s of [-1, 1]) k.box('dark', 0.006, 0.012, 0.4, s * 0.0215, y, -0.61);
    for (let i = 0; i < 6; i++) { const z = -0.46 - i * 0.062; k.turned('gun', [[z - 0.012, 0.0155], [z - 0.012, 0.024], [z - 0.008, 0.027], [z + 0.008, 0.027], [z + 0.012, 0.024], [z + 0.012, 0.0155]], 0, y, 20); k.turned('glow', [[z - 0.004, 0.0265], [z - 0.004, 0.0285], [z + 0.004, 0.0285], [z + 0.004, 0.0265]], 0, y, 20); }
    k.turned('paint', [[-0.945, 0.015], [-0.945, 0.024], [-0.938, 0.029], [-0.862, 0.029], [-0.85, 0.022], [-0.84, 0.0155]], 0, y, 20); for (const z of [-0.925, -0.9, -0.875]) k.box('bore', 0.0595, 0.016, 0.01, 0, y, z);
    // folded legs
    for (const s of [-1, 1]) { k.pipe('dark', [[s * 0.012, -0.016, -0.405], [s * 0.019, -0.012, -0.55], [s * 0.022, -0.01, -0.68]], 0.006, 10); k.put('black', new THREE.SphereGeometry(0.01, 10, 8), s * 0.022, -0.01, -0.685); }
    // scope
    const h = 0.122; k.rail(-0.15, 0.1, 0.065, 0.026);
    k.turned('gun', [[-0.215, 0.03], [-0.222, 0.03], [-0.222, 0.037], [-0.16, 0.037], [-0.125, 0.02], [0.03, 0.02], [0.05, 0.03], [0.1, 0.032], [0.108, 0.029], [0.108, 0.024], [0.1, 0.024]], 0, h, 26); k.turned('paint', [[-0.205, 0.037], [-0.205, 0.039], [-0.19, 0.039], [-0.19, 0.037]], 0, h, 26);
    k.turned('glass', [[-0.212, 0], [-0.214, 0.03]], 0, h, 24); k.turned('bore', [[0.1, 0.024], [0.1, 0]], 0, h, 24); k.hoop('glow', 0.016, 0.001, 0, h, 0.102, 24); k.box('glow', 0.034, 0.001, 0.001, 0, h, 0.102); k.box('glow', 0.001, 0.034, 0.001, 0, h, 0.102);
    for (const z of [-0.09, 0.005]) { k.turned('steel', [[z - 0.01, 0.02], [z - 0.01, 0.026], [z + 0.01, 0.026], [z + 0.01, 0.02]], 0, h, 22); k.box('steel', 0.022, 0.034, 0.018, 0, h - 0.036, z); }
    k.put('dark', new THREE.CylinderGeometry(0.012, 0.013, 0.02, 14), 0, h + 0.028, -0.043); k.pin('dark', 0.012, 0.026, -0.026, h, -0.043, 14);
    return { body: k, muzzle: 0.95 };
  },

  // Side-by-side barrels, walnut furniture and spare shells strapped to the near side.
  shotgun() {
    const k = kit(), y = 0.05;
    k.slab('wood', [[-0.005, -0.01], [0.06, -0.005], [0.094, -0.13], [0.05, -0.145], [0.012, -0.05]], 0.038, 0, 0.009); k.pipe('dark', [[0, -0.02, -0.08], [0, -0.06, -0.07], [0, -0.068, -0.035], [0, -0.05, 0.008]], 0.0045); for (const z of [-0.02, -0.045]) k.pipe('brass', [[0, -0.02, z], [0, -0.036, z - 0.003], [0, -0.05, z - 0.013]], 0.0035, 8);
    k.slab('steel', [[0.11, -0.005], [0.1, 0.05], [0.07, 0.078], [-0.1, 0.082], [-0.115, 0.07], [-0.115, -0.015], [-0.09, -0.032], [0.08, -0.03]], 0.072, 0, 0.007);
    k.slab('gun', [[0.075, 0.002], [0.07, 0.04], [0.05, 0.056], [-0.075, 0.06], [-0.09, 0.045], [-0.09, 0.0], [-0.07, -0.012], [0.055, -0.012]], 0.076);
    k.bolts([[0.055, 0.035], [-0.075, 0.04], [-0.07, 0.003]], 0.039, 0.006); k.pin('brass', 0.011, 0.082, 0, -0.005, -0.1, 16); k.box('glow', 0.0775, 0.005, 0.08, 0, 0.024, -0.01);
    for (const s of [-1, 1]) { k.slab('dark', [[0.075, 0.07], [0.06, 0.078], [0.07, 0.112], [0.088, 0.12], [0.092, 0.108], [0.084, 0.1], [0.09, 0.075]], 0.012, s * 0.02, 0.003); } // hammers
    k.box('brass', 0.012, 0.008, 0.045, 0, 0.083, 0.045);
    // barrels
    for (const x of [-0.0265, 0.0265]) { k.barrel('gun', -0.625, -0.11, 0.0265, x, y, 24, 0.76); k.turned('steel', [[-0.618, 0.0265], [-0.618, 0.0285], [-0.6, 0.0285], [-0.6, 0.0265]], x, y, 24); }
    k.box('dark', 0.012, 0.012, 0.5, 0, y + 0.022, -0.36); for (let z = -0.58; z < -0.14; z += 0.035) k.box('steel', 0.01, 0.004, 0.018, 0, y + 0.0295, z);
    k.put('brass', new THREE.SphereGeometry(0.006, 10, 8), 0, y + 0.036, -0.6);
    k.slab('paint', [[-0.52, 0.018], [-0.52, 0.083], [-0.555, 0.083], [-0.555, 0.018]], 0.112, 0, 0.012); k.box('glow', 0.1135, 0.05, 0.005, 0, y, -0.5375);
    // forend
    k.slab('wood', [[-0.13, -0.022], [-0.13, 0.045], [-0.41, 0.045], [-0.44, 0.03], [-0.43, 0.005], [-0.38, -0.018]], 0.084, 0, 0.013); for (let i = 0; i < 6; i++) k.box('bore', 0.0845, 0.022, 0.003, 0, 0.014, -0.21 - i * 0.026, [0.5, 0, 0]); k.box('brass', 0.03, 0.005, 0.07, 0, -0.021, -0.27);
    // stock
    k.slab('wood', [[0.09, -0.02], [0.095, 0.045], [0.16, 0.03], [0.33, 0.012], [0.335, -0.11], [0.31, -0.115], [0.17, -0.055]], 0.044, 0, 0.012); k.slab('black', [[0.33, -0.118], [0.33, 0.016], [0.35, 0.012], [0.35, -0.114]], 0.046, 0, 0.007); k.slab('brass', [[0.322, -0.116], [0.322, 0.015], [0.332, 0.015], [0.332, -0.117]], 0.0475);
    // spare shells
    k.box('black', 0.008, 0.045, 0.13, -0.041, 0.022, -0.015);
    for (let i = 0; i < 5; i++) { const z = -0.067 + i * 0.026; k.put('paint', new THREE.CylinderGeometry(0.0105, 0.0105, 0.045, 14), -0.0525, 0.032, z); k.put('brass', new THREE.CylinderGeometry(0.0112, 0.0118, 0.018, 14), -0.0525, 0.002, z); k.put('bore', new THREE.CylinderGeometry(0.005, 0.005, 0.002, 10), -0.0525, 0.055, z); }
    k.box('black', 0.018, 0.012, 0.135, -0.05, 0.03, -0.015);
    return { body: k, muzzle: 0.63 };
  },

  // A caged ball of plasma held between three claws, with a coolant tank on top.
  plasma() {
    const k = kit(), y = 0.04;
    k.handle();
    k.slab('gun', [[0.17, -0.01], [0.17, 0.06], [0.13, 0.095], [-0.13, 0.095], [-0.17, 0.075], [-0.17, 0.0], [-0.14, -0.035], [0.12, -0.035]], 0.086, 0, 0.01);
    k.slab('paint', [[0.12, -0.005], [0.12, 0.05], [0.09, 0.07], [-0.02, 0.07], [-0.05, 0.05], [-0.09, 0.05], [-0.09, -0.005]], 0.095, 0, 0.006); k.vents(-0.065, 0.02, 4, 0.022, 0.048, 0.034, 0.5); k.bolts([[0.105, 0.045], [0.105, 0.008], [0.03, 0.008], [-0.15, 0.06], [-0.15, 0.01]], 0.049);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.box('glow', 0.003, 0.028, 0.006, s * 0.0478, 0.028, 0.05 + i * 0.016, [0.5, 0, 0]);
    // rear panel: four lights, one for each ball
    k.box('bore', 0.066, 0.03, 0.004, 0, 0.03, 0.171); [0.0045, 0.006, 0.0075, 0.0095].forEach((r, i) => k.put('glow', new THREE.CylinderGeometry(r, r, 0.004, 16), -0.024 + i * 0.0155, 0.03, 0.1735, [PI / 2, 0, 0]));
    k.pipe('steel', [[-0.028, 0.065, 0.165], [-0.028, 0.07, 0.195], [0.028, 0.07, 0.195], [0.028, 0.065, 0.165]], 0.006);
    // tank
    k.put('glow', new THREE.CapsuleGeometry(0.017, 0.12, 6, 16).rotateX(PI / 2), 0, 0.118, 0.02); for (const z of [-0.05, 0.02, 0.09]) { k.turned('steel', [[z - 0.008, 0.017], [z - 0.008, 0.024], [z + 0.008, 0.024], [z + 0.008, 0.017]], 0, 0.118, 20); k.box('dark', 0.034, 0.024, 0.014, 0, 0.1, z); }
    for (const s of [-1, 1]) { k.box('steel', 0.005, 0.005, 0.14, s * 0.022, 0.13, 0.02); k.pipe('black', [[s * 0.02, 0.112, -0.07], [s * 0.05, 0.11, -0.12], [s * 0.055, 0.08, -0.17], [s * 0.04, 0.06, -0.215]], 0.009); }
    // coil barrel
    k.turned('dark', [[-0.33, 0], [-0.33, 0.03], [-0.31, 0.046], [-0.16, 0.046]], 0, y, 26); k.turned('gun', [[-0.2, 0.046], [-0.2, 0.06], [-0.19, 0.066], [-0.165, 0.066], [-0.16, 0.06]], 0, y, 28);
    for (let i = 0; i < 4; i++) { const z = -0.217 - i * 0.027; k.hoop('steel', 0.05, 0.008, 0, y, z); if (i < 3) k.hoop('glow', 0.0465, 0.006, 0, y, z - 0.0135); }
    // ball and claws
    k.put('glow', new THREE.SphereGeometry(0.034, 20, 16), 0, y, -0.395); k.hoop('hot', 0.036, 0.0022, 0, y, -0.395); k.put('hot', new THREE.TorusGeometry(0.036, 0.0022, 8, 28), 0, y, -0.395, [PI / 2, 0.4, 0]);
    for (let i = 0; i < 3; i++) {
      const a = PI / 2 + (i / 3) * PI * 2, at = (r, z) => [Math.cos(a) * r, y + Math.sin(a) * r, z];
      k.pipe('steel', [at(0.05, -0.29), at(0.074, -0.34), at(0.078, -0.41), at(0.062, -0.46), at(0.042, -0.492)], 0.01); k.pipe('paint', [at(0.07, -0.325), at(0.083, -0.355), at(0.086, -0.405), at(0.075, -0.44)], 0.009);
      k.put('hot', new THREE.SphereGeometry(0.008, 10, 8), ...at(0.041, -0.494));
    }
    k.slab('black', [[-0.165, -0.01], [-0.29, -0.012], [-0.3, -0.03], [-0.285, -0.05], [-0.17, -0.045]], 0.05, 0, 0.008);
    return { body: k, muzzle: 0.5 };
  },

  // A smooth white shell round a glowing core, with three prongs that turn as each portal leaves.
  gate() {
    const k = kit(), claw = kit(), y = 0.04;
    k.handle();
    k.slab('dark', [[0.13, -0.015], [0.13, 0.03], [-0.2, 0.03], [-0.2, -0.03], [0.09, -0.035]], 0.06, 0, 0.008);
    k.turned('white', [[0.2, 0.0], [0.198, 0.0216], [0.135, 0.0403], [0.11, 0.0526], [0.08, 0.0576], [0.0, 0.0562], [-0.05, 0.049], [-0.055, 0.0432]], 0, y, 30);
    k.turned('white', [[-0.155, 0.0418], [-0.16, 0.049], [-0.2, 0.0518], [-0.25, 0.0475], [-0.262, 0.0403], [-0.262, 0.0324]], 0, y, 30);
    k.turned('black', [[0.03, 0.0572], [0.032, 0.0598], [0.048, 0.0598], [0.05, 0.0572]], 0, y, 30); k.turned('glow', [[0.062, 0.058], [0.064, 0.0598], [0.072, 0.0598], [0.074, 0.058]], 0, y, 30);
    // the core shows between the two halves of the shell
    k.turned('glow', [[-0.055, 0.0216], [-0.155, 0.0216]], 0, y, 20); for (const z of [-0.075, -0.105, -0.135]) k.hoop('steel', 0.03, 0.006, 0, y, z);
    for (let i = 0; i < 4; i++) { const a = PI / 4 + (i * PI) / 2; k.box('gun', 0.012, 0.012, 0.11, Math.cos(a) * 0.042, y + Math.sin(a) * 0.042, -0.105, [0, 0, a]); }
    k.turned('dark', [[-0.3, 0], [-0.3, 0.032], [-0.262, 0.044]], 0, y, 24); k.turned('hot', [[-0.302, 0], [-0.302, 0.02]], 0, y, 18); k.hoop('glow', 0.026, 0.004, 0, y, -0.302);
    k.pipe('black', [[-0.05, 0.02, 0.1], [-0.07, 0.005, 0.03], [-0.07, 0.005, -0.12], [-0.055, 0.02, -0.21]], 0.008); k.pipe('black', [[0.05, 0.02, 0.1], [0.07, 0.005, 0.03], [0.07, 0.005, -0.12], [0.055, 0.02, -0.21]], 0.008);
    k.box('dark', 0.03, 0.012, 0.05, 0, y + 0.06, 0.0); k.box('glow', 0.016, 0.004, 0.036, 0, y + 0.067, 0.0);
    claw.turned('gun', [[-0.285, 0.046], [-0.285, 0.06], [-0.262, 0.062], [-0.262, 0.046]], 0, 0, 26);
    for (let i = 0; i < 3; i++) {
      const a = PI / 2 + (i / 3) * PI * 2, at = (r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
      claw.pipe('white', [at(0.05, -0.27), at(0.07, -0.32), at(0.074, -0.37), at(0.06, -0.42)], 0.009); claw.pipe('dark', [at(0.06, -0.42), at(0.049, -0.44), at(0.036, -0.45)], 0.0065);
      claw.put('glow', new THREE.SphereGeometry(0.009, 10, 8), ...at(0.039, -0.452));
    }
    return { body: k, spin: claw, axis: y, step: (PI * 2) / 3, muzzle: 0.46 };
  },
};

build.rocketShot = () => {
  const k = kit();
  // nose, warhead, body, and the nozzle the flame leaves by
  k.turned('steel', [[-0.4, 0], [-0.395, 0.007], [-0.36, 0.009], [-0.355, 0.015]], 0, 0, 14);
  k.turned('paint', [[-0.357, 0.014], [-0.335, 0.034], [-0.305, 0.054], [-0.265, 0.069], [-0.215, 0.076], [-0.18, 0.074], [-0.15, 0.056]], 0, 0, 26); k.turned('white', [[-0.238, 0.0742], [-0.236, 0.0765], [-0.218, 0.0775], [-0.216, 0.076]], 0, 0, 26);
  k.turned('white', [[-0.155, 0.05], [-0.15, 0.054], [0.1, 0.054], [0.105, 0.05]], 0, 0, 24);
  for (const z of [-0.145, -0.03, 0.09]) k.turned('gun', [[z - 0.009, 0.054], [z - 0.009, 0.059], [z + 0.009, 0.059], [z + 0.009, 0.054]], 0, 0, 24);
  k.turned('paint', [[-0.115, 0.0545], [-0.115, 0.056], [-0.09, 0.056], [-0.09, 0.0545]], 0, 0, 24);
  k.turned('dark', [[0.1, 0.052], [0.125, 0.034], [0.135, 0.034], [0.19, 0.056], [0.19, 0.048], [0.14, 0.024]], 0, 0, 24); k.turned('hot', [[0.142, 0], [0.142, 0.026]], 0, 0, 18);
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2, c = Math.cos(a), s = Math.sin(a), fin = kit();
    fin.slab('paint', [[-0.01, 0.05], [0.075, 0.125], [0.175, 0.135], [0.165, 0.1], [0.115, 0.05]], 0.009, 0, 0.003); fin.slab('steel', [[0.07, 0.121], [0.077, 0.132], [0.177, 0.142], [0.174, 0.131]], 0.012, 0, 0.003); fin.slab('gun', [[-0.035, 0.05], [-0.01, 0.063], [0.09, 0.063], [0.1, 0.05]], 0.02, 0, 0.004);
    for (const mat in fin.parts) for (const g of fin.parts[mat]) k.put(mat, g, 0, 0, 0, [0, 0, a - PI / 2]);
    k.put('brass', new THREE.SphereGeometry(0.006, 8, 6), c * 0.055, s * 0.055, -0.06);
  }
  return { body: k, muzzle: 0 };
};

const models = {}; // geometry is built once per gun and shared
function model(kind) {
  if (models[kind]) return models[kind];
  const { body, spin, ...rest } = build[kind](), join = ({ parts }) => Object.entries(parts).map(([mat, list]) => [mat, merge(list)]);
  return (models[kind] = { ...rest, body: join(body), spin: spin && join(spin) });
}

/**
 * Returns a function that makes guns whose metal reflects envMap. userData.muzzle is how far ahead the shot leaves.
 * userData.spin, if any, is the part that turns when firing, and userData.step how far it turns for each shot.
 */
export function gunsmith(envMap) {
  const std = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness, envMap, side: THREE.DoubleSide });
  const shared = {
    gun: std('#5b606b', 0.9, 0.36), dark: std('#33363d', 0.85, 0.42), steel: std('#c3c8d0', 1, 0.24), black: std('#1f2024', 0.1, 0.55), brass: std('#d9a441', 1, 0.28),
    white: std('#f1ebdf', 0.25, 0.38), wood: std('#7a4122', 0.05, 0.42), glass: std('#3b2a66', 0.9, 0.08), bore: new THREE.MeshBasicMaterial({ color: '#0c0a0c' }), hot: new THREE.MeshBasicMaterial({ color: '#fff0fa' }),
  };
  const owned = {};
  return (kind) => {
    const { body, spin, axis = 0, step = 0, muzzle } = model(kind), g = new THREE.Group();
    const colour = GUN_COLOURS[kind] ?? GUN_COLOURS.rocket;
    const own = (owned[kind] ??= { paint: std(colour, 0.45, 0.34), glow: new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide }) });
    const fill = (group, parts) => { for (const [mat, geo] of parts) group.add(new THREE.Mesh(geo, own[mat] ?? shared[mat])); return group; };
    fill(g, body);
    g.userData = { muzzle, step };
    if (spin) { g.userData.spin = fill(new THREE.Group(), spin); g.userData.spin.position.y = axis; g.add(g.userData.spin); }
    return g;
  };
}
