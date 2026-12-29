// What shots leave behind on the arena: bullet holes, scorches and plasma burns. Each lasts MARK_LIFE seconds.
// They lie on the true surface, so big ones bend round the curves. Looks only: the match knows nothing of them.
import * as THREE from 'three';
import { project, normal } from './arena.js';
import { add, cross, norm } from './vec.js';

export const MARK_LIFE = 20;
const FADE = 3; // of those seconds, the last ones spent fading out
const LIFT = 0.03; // the drawn arena is made of flat triangles, so stay a little clear of it
// Per weapon: radius in metres, and the shader's kind. Sizes for plasma come from the ball.
const KINDS = { machine: [0.2, 0], shotgun: [0.15, 0], sniper: [0.5, 1], rocket: [1.7, 2], grenade: [2, 2], plasma: [0, 3] };
const BIGGEST_BURN = 2.6;

/** A ring of patches of grid x grid squares. The oldest gives way once `room` are down, which full fire never reaches. */
function pool(room, grid, material) {
  const side = grid + 1, each = side * side, geo = new THREE.BufferGeometry(), index = [];
  const make = (name, size) => { const a = new THREE.BufferAttribute(new Float32Array(room * each * size), size); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
  const position = make('position', 3), spot = make('spot', 2), about = make('about', 3); // about: born, kind, seed
  about.array.fill(-1e9);
  for (let m = 0; m < room; m++) for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
    const a = m * each + y * side + x;
    index.push(a, a + 1, a + side, a + side, a + 1, a + side + 1);
  }
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  let next = 0;
  return {
    mesh,
    add(at, radius, kind, born) {
      const n = normal(at), turn = Math.random() * Math.PI * 2, seed = Math.random() * 100;
      const a = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), b = cross(n, a), c = Math.cos(turn) * radius, s = Math.sin(turn) * radius;
      const first = next * each;
      for (let i = 0; i < each; i++) {
        const u = ((i % side) / grid) * 2 - 1, v = (Math.floor(i / side) / grid) * 2 - 1;
        let p = add(add(at, a, u * c - v * s), b, u * s + v * c);
        if (grid > 1) { p = project(p, 3); p = add(p, normal(p), LIFT); } else p = add(p, n, LIFT);
        position.setXYZ(first + i, ...p);
        spot.setXY(first + i, u, v);
        about.setXYZ(first + i, born, kind, seed);
      }
      for (const t of [position, spot, about]) { t.addUpdateRange(first * t.itemSize, each * t.itemSize); t.needsUpdate = true; }
      next = (next + 1) % room;
    },
    clear() { about.array.fill(-1e9); about.clearUpdateRanges(); about.needsUpdate = true; },
  };
}

export function createMarks(scene) {
  const now = { value: 0 };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide, uniforms: { now },
    vertexShader: `
      attribute vec2 spot; attribute vec3 about; uniform float now; varying vec2 q; varying vec3 k;
      void main() {
        q = spot; k = vec3(now - about.x, about.yz);
        gl_Position = k.x < ${MARK_LIFE.toFixed(1)} ? projectionMatrix * modelViewMatrix * vec4(position, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `
      varying vec2 q; varying vec3 k;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float age = k.x, r = length(q);
        if (r > 1.0) discard;
        vec2 dir = q / max(r, 0.001), s = vec2(k.z, k.z * 1.7);
        float rough = noise(dir * 3.0 + s) * 0.6 + noise(dir * 9.0 + s) * 0.4; // the same all along a spoke
        float grain = noise(q * 7.0 + s) * 0.6 + noise(q * 19.0 + s) * 0.4;
        vec3 soot = vec3(0.012, 0.01, 0.014), c; float a;
        if (k.y < 0.5) { // bullet: a hole, a chipped pale rim, a hot moment
          float hole = 1.0 - smoothstep(0.26, 0.36, r + (rough - 0.5) * 0.12), chip = 1.0 - smoothstep(0.42, 0.62, r + (rough - 0.5) * 0.5);
          c = mix(vec3(0.42, 0.36, 0.32) * (0.6 + grain * 0.6), soot, hole);
          a = max(hole, chip * 0.85);
          a = max(a, (1.0 - smoothstep(0.5, 1.0, r)) * 0.35);
          c += vec3(1.0, 0.45, 0.08) * hole * exp(-age * 5.0) * 2.0;
        } else if (k.y < 1.5) { // sniper: a deep hole with cracks, violet while it cools
          float hole = 1.0 - smoothstep(0.17, 0.23, r + (rough - 0.5) * 0.06);
          float crack = smoothstep(0.62, 0.78, noise(dir * 6.0 + s + r * 0.6)) * (1.0 - smoothstep(0.35, 0.95, r));
          float ring = exp(-abs(r - 0.25) * 22.0);
          c = mix(soot, vec3(0.4, 0.35, 0.34), ring * 0.7 * (1.0 - hole));
          a = max(max(hole, crack * 0.9), max(ring * 0.8, (1.0 - smoothstep(0.2, 0.8, r)) * 0.4));
          c += vec3(0.5, 0.25, 1.0) * (ring + crack) * exp(-age * 1.3) * 1.6;
        } else if (k.y < 2.5) { // rocket and grenade: soot thrown outward, embers in the middle
          float reach = r + (rough - 0.5) * 0.75;
          a = (1.0 - smoothstep(0.25, 0.85, reach)) * (0.72 + 0.28 * grain);
          a = max(a, smoothstep(0.66, 0.8, noise(dir * 14.0 + s)) * (1.0 - smoothstep(0.5, 0.98, r)) * 0.5);
          c = mix(soot, vec3(0.16, 0.13, 0.12), smoothstep(0.35, 0.8, grain) * smoothstep(0.5, 0.1, r));
          float ember = smoothstep(0.5, 0.75, noise(q * 11.0 - s)) * (1.0 - smoothstep(0.1, 0.55, r));
          c += vec3(1.0, 0.32, 0.05) * ember * exp(-age * 0.7) * 1.8;
        } else { // plasma: a burnt ring round a glassy, glowing pool
          float edge = r + (rough - 0.5) * 0.22;
          float pool = 1.0 - smoothstep(0.45, 0.62, edge), ring = exp(-pow((edge - 0.66) * 7.0, 2.0));
          float veins = pow(1.0 - abs(noise(q * 5.0 + s) * 2.0 - 1.0), 5.0);
          c = mix(vec3(0.11, 0.015, 0.075), soot, ring);
          a = max(pool * 0.7, ring * 0.85) * (1.0 - smoothstep(0.88, 1.0, r));
          c += vec3(1.0, 0.16, 0.62) * (veins * pool + ring * 0.35) * (0.12 + 1.3 * exp(-age * 0.6));
        }
        gl_FragColor = vec4(c, a * smoothstep(0.0, ${FADE.toFixed(1)}, ${MARK_LIFE.toFixed(1)} - age));
        #include <colorspace_fragment>
      }`,
  });
  // Two players at full fire leave at most about 450 small marks and 60 big ones in MARK_LIFE seconds.
  const small = pool(600, 1, material), big = pool(120, 10, material);
  scene.add(small.mesh, big.mesh);
  return {
    /** weapon: what made it. size: for plasma, how big the ball had grown. */
    add(weapon, at, size = 0, scale = 1) {
      const [radius, kind] = KINDS[weapon], on = project(at, 5);
      if (kind < 2) small.add(on, radius * (0.85 + Math.random() * 0.3), kind, now.value);
      else big.add(on, radius * scale || Math.min(BIGGEST_BURN, 0.25 + size * 1.3), kind, now.value);
    },
    update(dt) { now.value += dt; },
    clear() { small.clear(); big.clear(); },
  };
}
