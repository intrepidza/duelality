// Low-poly models built from primitives. Guns point along -z with the grip at the origin.
import * as THREE from 'three';

const DARK = '#4d3b38', STEEL = '#8b8f96', LIGHT = '#f4f0e6';
export const GUN_COLOURS = { machine: '#ffd23c', rocket: '#ff5a2c', grenade: '#7ed957', sniper: '#b48cff', shotgun: '#8fd0ff', plasma: '#ff4fb8' };
const lit = (color, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, roughness });
const glow = (color) => new THREE.MeshBasicMaterial({ color });

function builder() {
  const g = new THREE.Group();
  const part = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const box = (w, h, d, mat, x, y, z) => part(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  const tube = (r, l, mat, x, y, z, r2 = r) => part(new THREE.CylinderGeometry(r, r2, l, 18).rotateX(-Math.PI / 2), mat, x, y, z);
  return { g, part, box, tube };
}

export function gun(kind) {
  const { g, part, box, tube } = builder(), dark = lit(DARK), steel = lit(STEEL, 0.3), trim = glow(GUN_COLOURS[kind]);
  box(0.05, 0.14, 0.07, dark, 0, -0.08, 0.04).rotation.x = -0.25;
  if (kind === 'machine') {
    box(0.09, 0.11, 0.36, dark, 0, 0.02, -0.06);
    box(0.094, 0.02, 0.24, trim, 0, 0.045, -0.08);
    for (const [x, y] of [[0, 0.05], [0.028, 0.005], [-0.028, 0.005]]) tube(0.016, 0.36, steel, x, y, -0.4);
    tube(0.052, 0.03, dark, 0, 0.02, -0.5);
    box(0.06, 0.14, 0.09, steel, 0, -0.09, -0.12);
    g.userData.muzzle = 0.6;
  } else if (kind === 'rocket') {
    tube(0.085, 0.72, dark, 0, 0.05, -0.16);
    tube(0.105, 0.09, trim, 0, 0.05, -0.5);
    tube(0.1, 0.07, steel, 0, 0.05, 0.2);
    tube(0.07, 0.02, glow('#120a08'), 0, 0.05, -0.545);
    box(0.03, 0.08, 0.14, steel, 0.09, 0.13, -0.1);
    g.userData.muzzle = 0.58;
  } else if (kind === 'grenade') {
    box(0.08, 0.1, 0.34, dark, 0, 0.02, 0.02);
    tube(0.058, 0.34, steel, 0, 0.05, -0.3);
    tube(0.07, 0.05, trim, 0, 0.05, -0.46);
    tube(0.045, 0.02, glow('#120a08'), 0, 0.05, -0.482);
    part(new THREE.CylinderGeometry(0.095, 0.095, 0.14, 8).rotateX(Math.PI / 2), dark, 0, 0.0, -0.08);
    box(0.02, 0.02, 0.15, trim, 0, 0.1, -0.08);
    g.userData.muzzle = 0.5;
  } else if (kind === 'shotgun') {
    box(0.07, 0.1, 0.3, dark, 0, 0.01, 0.02);
    for (const x of [-0.026, 0.026]) { tube(0.026, 0.5, steel, x, 0.05, -0.36); tube(0.018, 0.01, glow('#120a08'), x, 0.05, -0.612); }
    tube(0.034, 0.18, dark, 0, -0.005, -0.32);
    box(0.1, 0.02, 0.05, trim, 0, 0.085, -0.5);
    box(0.074, 0.02, 0.18, trim, 0, 0.04, 0.02);
    box(0.05, 0.1, 0.2, dark, 0, -0.03, 0.24);
    g.userData.muzzle = 0.63;
  } else if (kind === 'plasma') {
    box(0.1, 0.12, 0.36, dark, 0, 0.02, 0);
    tube(0.05, 0.2, steel, 0, 0.04, -0.26);
    for (const [z, r] of [[-0.3, 0.066], [-0.37, 0.072], [-0.44, 0.078]]) part(new THREE.TorusGeometry(r, 0.008, 8, 20), trim, 0, 0.04, z);
    for (const a of [0.5, 2.6, 4.7]) tube(0.01, 0.24, steel, Math.cos(a) * 0.08, 0.04 + Math.sin(a) * 0.08, -0.34);
    part(new THREE.SphereGeometry(0.045, 14, 12), trim, 0, 0.04, -0.4);
    part(new THREE.CapsuleGeometry(0.018, 0.12, 4, 12).rotateX(Math.PI / 2), trim, 0, 0.085, 0.02);
    g.userData.muzzle = 0.5;
  } else {
    box(0.06, 0.09, 0.42, dark, 0, 0.01, 0);
    tube(0.018, 0.72, steel, 0, 0.03, -0.54);
    tube(0.03, 0.08, trim, 0, 0.03, -0.9);
    tube(0.03, 0.22, dark, 0, 0.115, -0.05);
    tube(0.034, 0.02, trim, 0, 0.115, -0.165);
    box(0.02, 0.05, 0.03, steel, 0, 0.07, -0.05);
    box(0.05, 0.1, 0.16, dark, 0, -0.02, 0.24);
    g.userData.muzzle = 0.95;
  }
  return g;
}

export function healthKit() {
  const { g, box } = builder(), red = glow('#1fae5a');
  box(0.62, 0.62, 0.62, lit(LIGHT), 0, 0, 0);
  for (const [w, h, d] of [[0.64, 0.4, 0.14], [0.64, 0.14, 0.4], [0.4, 0.14, 0.64], [0.14, 0.4, 0.64], [0.4, 0.64, 0.14], [0.14, 0.64, 0.4]]) box(w, h, d, red, 0, 0, 0);
  return g;
}

export function rocket() {
  const { g, part, tube } = builder();
  tube(0.07, 0.36, lit(LIGHT), 0, 0, 0);
  part(new THREE.ConeGeometry(0.07, 0.16, 14).rotateX(-Math.PI / 2), glow(GUN_COLOURS.rocket), 0, 0, -0.26);
  part(new THREE.SphereGeometry(0.1, 12, 10), glow('#fff0b0'), 0, 0, 0.22);
  return g;
}

export function grenade() {
  const { g, part } = builder();
  part(new THREE.SphereGeometry(0.13, 14, 12), lit('#39502c', 0.5), 0, 0, 0);
  part(new THREE.TorusGeometry(0.13, 0.025, 8, 20), glow(GUN_COLOURS.grenade), 0, 0, 0);
  part(new THREE.CylinderGeometry(0.04, 0.05, 0.08, 10), lit(STEEL), 0, 0.14, 0);
  return g;
}

export function plasmaBall(radius) {
  const { g, part } = builder(), shell = (r, color, opacity) => part(new THREE.SphereGeometry(r, 18, 14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), 0, 0, 0);
  part(new THREE.SphereGeometry(radius * 0.6, 16, 12), glow('#fff0fa'), 0, 0, 0);
  shell(radius, GUN_COLOURS.plasma, 0.7);
  shell(radius * 1.35, GUN_COLOURS.plasma, 0.22);
  return g;
}

export function fighter(colour, visor) {
  const { g, part, box } = builder(), suit = lit(colour, 0.5), dark = lit(DARK, 0.4);
  part(new THREE.CapsuleGeometry(0.3, 0.45, 6, 16), suit, 0, 1.0, 0);
  part(new THREE.SphereGeometry(0.25, 20, 16), suit, 0, 1.62, 0);
  box(0.38, 0.13, 0.2, glow(visor), 0, 1.65, -0.15);
  box(0.4, 0.45, 0.2, dark, 0, 1.12, 0.32);
  const legs = [-0.16, 0.16].map((x) => part(new THREE.CapsuleGeometry(0.11, 0.5, 4, 10).translate(0, -0.3, 0), dark, x, 0.72, 0));
  const hands = new THREE.Group();
  hands.position.set(0.3, 1.2, -0.25);
  const guns = Object.fromEntries(Object.keys(GUN_COLOURS).map((k) => [k, gun(k)]));
  for (const k in guns) hands.add(guns[k]);
  g.add(hands);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color: '#1a0f0d', transparent: true, opacity: 0.35, depthWrite: false }));
  return { group: g, legs, hands, guns, shadow };
}
