// How the arena can look. Each look is a piece of GLSL that fills in paint, glow and gloss for a point on the surface.
// D is metres along the surface from the seam at mid-height; past FLAT you are on the level floor or roof.
import * as THREE from 'three';
import { industrialMaterial } from './industrial.js';

// Flat colours that step up the curves.
const STRIPES = `
      float up = (FLAT - D) / 1.9, i = clamp(floor(up), -1.0, 4.0), t = smoothstep(0.0, max(fwidth(up) * 1.5, 0.012), up - i);
      float s = clamp(i + t, 0.0, 4.0) / 4.0;
      paint = mix(tone, wallC, s);
      // Keep the steps in between rich instead of muddy.
      paint = max(vec3(0.0), mix(vec3(dot(paint, vec3(0.3, 0.6, 0.1))), paint, 1.0 + 2.6 * s * (1.0 - s))) * (1.0 + 0.8 * s * (1.0 - s));
      glow = vec3(1.0, 0.93, 0.75) * band(P.y, 0.0, 0.14); gloss = 0.22;`;

// floor, wall, roof: the three surface colours. fog, lamp, amb, lit: how the air and lamps look.
// rival: how much an opponent's colours shine by themselves, so they stand out from a dark arena.
// dial: the floor and roof on the on-screen dial.
// Optional: figures, how strongly players, guns and pickups are lit; dirt, how grimy the players are; bulb, the size of
// the lamps; material, a whole material in place of glsl.
export const LOOKS = {
  stripes: {
    name: 'Sunset stripes', dial: ['#ff7a52', '#3fc0c8'], rival: 0, floor: '#d9452b', wall: '#f7dfae', roof: '#14727f', fog: '#4a2b2c', lamp: '#fff1d0', amb: 0.46, lit: 0.8,
    glsl: STRIPES,
  },
  meadow: {
    name: 'Meadow stripes', dial: ['#5fce61', '#7d9dff'], rival: 0, floor: '#3a9a3c', wall: '#f7dfae', roof: '#2a4fb8', fog: '#4a2b2c', lamp: '#fff1d0', amb: 0.46, lit: 0.8,
    glsl: STRIPES,
  },
  lagoon: {
    name: 'Lagoon stripes', dial: ['#5fce61', '#3fc0c8'], rival: 0, floor: '#3a9a3c', wall: '#f7dfae', roof: '#14727f', fog: '#4a2b2c', lamp: '#fff1d0', amb: 0.46, lit: 0.8,
    glsl: STRIPES,
  },
  night: {
    name: 'Night grid', dial: ['#ff7a52', '#3fc0c8'], rival: 0.5, floor: '#ff4326', wall: '#c9d2ff', roof: '#12c4f5', fog: '#07080f', lamp: '#dfe6ff', amb: 0.5, lit: 0.7,
    glsl: `
      float k = smoothstep(0.35, 0.92, D / FLAT);
      vec3 hue = mix(wallC, tone, k);
      paint = mix(vec3(0.007, 0.008, 0.018), hue, 0.012 + 0.03 * k);
      float fine = lines(P, n, 2.0, 0.022), wide = lines(P, n, 2.0, 0.16);
      glow = hue * (fine * 0.85 + wide * 0.035) + hue * band(D, FLAT, 0.09) * 1.3;
      glow += vec3(1.0) * band(P.y, 0.0, 0.07) + hue * band(P.y, 0.0, 0.4) * 0.12; gloss = 0.07;`,
  },
  industrial: {
    name: 'Industrial', dial: ['#ff7a52', '#3fc0c8'], rival: 0.35, floor: '#8a3a2c', wall: '#8b93a0', roof: '#1f6f86', lamp: '#eaf4ff',
    figures: 0.6, dirt: 1, bulb: 0.55, material: industrialMaterial,
  },
};

export function arenaMaterials(lampSpots, GLOWS) {
  const glows = { value: Array.from({ length: GLOWS }, () => new THREE.Vector4()) }, bright = { value: 1 }, curve = { value: 6 }, rich = { value: 1 }; // the lighting slider, the radius of the map's curves, and whether to draw reflections
  const lamps = { value: lampSpots.map((l) => new THREE.Vector3(...l)) }, N = lampSpots.length;
  const materials = {};
  for (const [key, look] of Object.entries(LOOKS)) materials[key] = look.material ? look.material(lampSpots, { glows, bright, curve, rich }) : new THREE.ShaderMaterial({
    uniforms: {
      glows, bright, lamps, floorC: { value: new THREE.Color(look.floor) }, wallC: { value: new THREE.Color(look.wall) }, roofC: { value: new THREE.Color(look.roof) },
      fogC: { value: new THREE.Color(look.fog) }, amb: { value: look.amb }, lit: { value: look.lit },
    },
    vertexShader: `
      attribute float open, reach; varying vec3 P, N; varying float O, R;
      void main() { P = position; N = normal; O = open; R = reach; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      #define FLAT 10.425
      uniform vec3 floorC, wallC, roofC, fogC, lamps[${N}]; uniform vec4 glows[${GLOWS}]; uniform float amb, lit, bright;
      varying vec3 P, N; varying float O, R;
      // Anti-aliased lines on world planes; an axis fades out where the surface faces along it.
      float lines(vec3 p, vec3 n, float gap, float w) {
        vec3 q = p / gap, f = fwidth(q) + 1e-4, d = abs(fract(q - 0.5) - 0.5) * gap, px = f * gap;
        vec3 l = (1.0 - smoothstep(vec3(w), vec3(w) + px * 1.5, d)) * min(vec3(1.0), 2.0 * w / px + 0.15);
        l *= 1.0 - smoothstep(0.8, 0.95, abs(n));
        return max(l.x, max(l.y, l.z));
      }
      float band(float x, float at, float w) { return 1.0 - smoothstep(w, w + fwidth(x) * 1.5, abs(x - at)); }
      void main() {
        vec3 n = normalize(N), v = normalize(cameraPosition - P), paint = vec3(1.0), glow = vec3(0.0);
        float D = R > 1.0 ? R : abs(P.y), gloss = 0.2;
        vec3 tone = P.y > 0.0 ? roofC : floorC;
        ${look.glsl}
        vec3 light = vec3(amb); float shine = 0.0;
        for (int i = 0; i < ${N}; i++) {
          vec3 l = lamps[i] - P; float r = length(l); l /= r;
          float a = 1.0 / (1.0 + r * r * 0.012);
          light += vec3(1.0, 0.96, 0.9) * a * max(dot(n, l) * 0.8 + 0.2, 0.0) * lit;
          shine += a * pow(max(dot(n, normalize(l + v)), 0.0), 60.0);
        }
        light *= mix(0.5, 1.0, clamp(O, 0.0, 1.0)) * bright;
        for (int i = 0; i < ${GLOWS}; i++) {
          vec3 l = glows[i].xyz - P; float r2 = dot(l, l);
          light += vec3(1.0, 0.5, 0.16) * glows[i].w * max(dot(n, l) / sqrt(r2 + 0.01) * 0.8 + 0.2, 0.0) / (1.0 + r2 * 0.45);
        }
        vec3 c = paint * light;
        c /= max(1.0, max(c.r, max(c.g, c.b))); // turned right up, colours stay themselves instead of washing out
        c += (glow + shine * gloss) * bright;
        c = mix(c, fogC * bright, 1.0 - exp(-distance(cameraPosition, P) * 0.007));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return { materials, glows, bright, curve, rich };
}
