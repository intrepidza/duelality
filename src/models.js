// Small models built from primitives: health, rockets, grenades and plasma balls.
import * as THREE from 'three';
import { GUN_COLOURS } from './guns.js';

const DARK = '#4d3b38', STEEL = '#8b8f96', LIGHT = '#f4f0e6';
const lit = (color, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, roughness });
const glow = (color) => new THREE.MeshBasicMaterial({ color });

function builder() {
  const g = new THREE.Group();
  const part = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const box = (w, h, d, mat, x, y, z) => part(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  const tube = (r, l, mat, x, y, z, r2 = r) => part(new THREE.CylinderGeometry(r, r2, l, 18).rotateX(-Math.PI / 2), mat, x, y, z);
  return { g, part, box, tube };
}

export function healthKit() {
  const { g, box } = builder(), red = glow('#1fae5a');
  box(0.62, 0.62, 0.62, lit(LIGHT), 0, 0, 0);
  for (const [w, h, d] of [[0.64, 0.4, 0.14], [0.64, 0.14, 0.4], [0.4, 0.14, 0.64], [0.14, 0.4, 0.64], [0.4, 0.64, 0.14], [0.14, 0.64, 0.4]]) box(w, h, d, red, 0, 0, 0);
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
  const { g, part } = builder(), shell = (r, color, opacity) => part(new THREE.SphereGeometry(r, 40, 28), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), 0, 0, 0);
  part(new THREE.SphereGeometry(radius * 0.6, 16, 12), glow('#fff0fa'), 0, 0, 0);
  shell(radius, GUN_COLOURS.plasma, 0.7);
  shell(radius * 1.35, GUN_COLOURS.plasma, 0.22);
  return g;
}
