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
