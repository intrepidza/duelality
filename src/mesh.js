import * as THREE from 'three';
import { surfaceNet } from './surface.js';
import { plan, CURVE, HALF_HEIGHT } from './arena.js';

/** How far along the surface from the seam at mid-height: up to 1 on the upright wall, 10.4 where the curve meets the
 *  flat, and metres beyond that. So the colours fill the curve on every map, and the flat is always red or blue. */
function reach(x, y, z) {
  const d = plan(x, z);
  if (Math.abs(y) < HALF_HEIGHT - CURVE && d < 1) return Math.min(1, Math.abs(y));
  const flat = Math.max(0, d - CURVE);
  // The same steepness carries on for the first 2 m of flat: a bend right at the edge of a stripe would make that edge ragged.
  return 1 + 6 * Math.acos(Math.max(0, Math.min(1, (CURVE - d) / CURVE))) + flat + (6 / CURVE - 1) * Math.min(flat, 2);
}

export function arenaGeometry() {
  const { pos, nor, open, index } = surfaceNet(0.6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('open', new THREE.Float32BufferAttribute(open, 1));
  geo.setAttribute('reach', new THREE.Float32BufferAttribute(open.map((_, i) => reach(...pos.slice(i * 3, i * 3 + 3))), 1));
  geo.setIndex(index);
  return geo;
}

/** Many geometries as one. Only positions and normals are kept. */
export function merge(list) {
  const pos = [], nor = [], index = [];
  for (const g of list) {
    const p = g.attributes.position, base = pos.length / 3;
    for (const v of p.array) pos.push(v);
    for (const v of g.attributes.normal.array) nor.push(v);
    if (g.index) for (const i of g.index.array) index.push(i + base); else for (let i = 0; i < p.count; i++) index.push(i + base);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(index);
  return g;
}
