// Portals placed with the portal gun: a swirling disc that lies on whatever surface it was fired at.
// Yours are teal and orange. The other player's are violet, because only the player who placed them can go through.
import * as THREE from 'three';
import { project, normal } from './arena.js';
import { add, cross, norm, mul } from './vec.js';
import { GATE_RADIUS } from './sim.js';

const MINE = ['#2fe6b0', '#ff8a1f'], THEIRS = ['#a06bff', '#a06bff'];
export const gateColour = (mine, i) => (mine ? MINE : THEIRS)[i];
const HALO = GATE_RADIUS * 1.45, RINGS = 12, SPOKES = 48, LIFT = 0.06;

function createGate(scene, time) {
  const geo = new THREE.BufferGeometry(), uv = [], faces = [];
  for (let r = 0; r <= RINGS; r++) for (let k = 0; k <= SPOKES; k++) {
    const t = (r / RINGS) * HALO, a = (k / SPOKES) * Math.PI * 2;
    uv.push(t * Math.cos(a), t * Math.sin(a));
    if (r < RINGS && k < SPOKES) { const n = r * (SPOKES + 1) + k; faces.push(n, n + SPOKES + 1, n + 1, n + 1, n + SPOKES + 1, n + SPOKES + 2); }
  }
  const spots = new THREE.Float32BufferAttribute(new Float32Array(uv.length * 1.5), 3);
  geo.setAttribute('position', spots);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(faces);
  const colour = { value: new THREE.Color() }, open = { value: 0 }, grow = { value: 0 }, wave = { value: 9 };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time, colour, open, grow, wave },
    vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float time, open, grow, wave; uniform vec3 colour; varying vec2 q;
      void main() {
        float size = ${GATE_RADIUS.toFixed(2)} * grow, r = length(q) / max(size, 0.01), a = atan(q.y, q.x);
        float spin = a + 2.2 * log(r + 0.15) + time * 1.6;
        float arms = pow(0.5 + 0.5 * sin(spin * 3.0 + sin(r * 9.0 - time * 3.0) * 0.6), 2.0);
        float rim = exp(-abs(r - 0.93 - 0.005 * sin(a * 9.0 + time * 6.0)) * 22.0);
        float inside = 1.0 - smoothstep(0.93, 0.97, r), glow = exp(-max(r - 0.95, 0.0) * 9.0) * smoothstep(1.45, 1.2, r);
        float ring = exp(-pow(r - wave * 3.0, 2.0) * 14.0) * exp(-wave * 3.0);
        // Open: bright arms falling into a pale middle. Waiting for its partner: dark, with only the rim lit.
        vec3 deep = colour * mix(0.16, 0.3, open) + colour * arms * mix(0.45, 1.0, open) * smoothstep(0.0, 0.9, r + 0.25 * open);
        deep += mix(vec3(0.0), vec3(1.0), exp(-r * r * 16.0) * open * 0.9);
        vec3 c = deep * inside + mix(colour, vec3(1.0), rim * 0.55) * rim * 1.3 + vec3(1.0) * ring * 0.7;
        float alpha = max(max(inside * 0.96, rim), ring * inside);
        gl_FragColor = vec4(mix(colour, c, clamp(alpha * 1.2, 0.0, 1.0)), max(alpha, glow * 0.4));
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  let at = '';
  return {
    ripple() { wave.value = 0; },
    update(pos, paired, tint, dt) {
      mesh.visible = !!pos;
      if (!pos) { at = ''; return; }
      const key = pos.map((v) => v.toFixed(2)).join();
      if (key !== at) {
        at = key;
        grow.value = 0;
        const n = normal(pos), side = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), top = cross(n, side);
        for (let i = 0; i < uv.length / 2; i++) {
          const p = project(add(add(pos, side, uv[2 * i]), top, uv[2 * i + 1]), 4);
          spots.setXYZ(i, ...add(p, mul(normal(p), LIFT)));
        }
        spots.needsUpdate = true;
      }
      colour.value.set(tint);
      grow.value += (1 - grow.value) * Math.min(1, dt * 14);
      open.value += ((paired ? 1 : 0) - open.value) * Math.min(1, dt * 8);
      wave.value += dt;
    },
  };
}

export function createGates(scene, time) {
  const all = [0, 1].map(() => [0, 1].map(() => createGate(scene, time)));
  return {
    update(players, me, dt) {
      all.forEach((pair, id) => pair.forEach((g, i) => { const gates = players[id]?.gates; g.update(gates?.[i], gates?.[0] && gates[1], gateColour(id === me, i), dt); }));
    },
    ripple(id) { for (const g of all[id]) g.ripple(); },
  };
}
