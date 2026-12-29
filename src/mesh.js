import * as THREE from 'three';
import { surfaceNet } from './surface.js';

export function arenaGeometry() {
  const { pos, nor, open, index } = surfaceNet(0.6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('open', new THREE.Float32BufferAttribute(open, 1));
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
