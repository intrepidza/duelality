// The Industrial look: gunmetal panels, white light strips and a wet floor, with red light along the floor and blue along the roof.
import * as THREE from 'three';

// x, y, z, colour, strength, reach in metres. The arena's own lamps come first, then coloured light by the centre wall and in the corners.
const RED = '#ff5030', BLUE = '#22c8e0';
const TINTS = [[14, -5.6, -13, RED, 1.5, 4], [-14, -5.6, 13, RED, 1.5, 4], [4, -5.6, 4, RED, 1.3, 4], [-4, -5.6, -4, RED, 1.3, 4],
  [14, 5.6, 13, BLUE, 1.5, 4], [-14, 5.6, -13, BLUE, 1.5, 4], [4, 5.6, -4, BLUE, 1.3, 4], [-4, 5.6, 4, BLUE, 1.3, 4]];

/** Random values for the shader's noise: green is red moved by (37, 239), so one reading gives two layers of a 3D pattern. */
function noiseTexture() {
  const S = 256, v = new Uint8Array(S * S), data = new Uint8Array(S * S * 4);
  let seed = 7;
  for (let i = 0; i < v.length; i++) v[i] = (seed = (seed * 16807) % 2147483647) % 256;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (x + y * S) * 4;
    data[i] = v[((x + 37) % S) + ((y + 239) % S) * S]; data[i + 1] = v[x + y * S]; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
const grain = { value: null };
export const grainTexture = () => { grain.value ??= noiseTexture(); return grain; };
export const NOISE = `
  float noise(vec3 p) {
    vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
    vec2 two = texture2D(grain, (i.xy + vec2(37.0, 239.0) * i.z + f.xy + 0.5) / 256.0).yx;
    return mix(two.x, two.y, f.z);
  }
  float fbm(vec3 p) { return (noise(p) * 0.5 + noise(p * 2.03 + 1.7) * 0.25 + noise(p * 4.1 + 5.3) * 0.125) / 0.875; }`;

/** Let a material get dirty: `dirt` is a shared uniform, 0 for clean. The pattern is fixed to each part of the body. */
export function weather(material, dirt) {
  grain.value ??= noiseTexture();
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { grain, dirt });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 spot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nspot = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 spot; uniform sampler2D grain; uniform float dirt;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float smear = smoothstep(0.42, 0.68, fbm(spot * 9.0)), chips = smoothstep(0.66, 0.7, noise(spot * 42.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.3 + vec3(0.012, 0.01, 0.008), dirt * max(smear * 0.75, chips * 0.6));`);
  };
}

/** shared: uniforms every look has (glows, bright), curve, the radius of the map's curves, and rich, 0 to leave out the reflections. */
export function industrialMaterial(lampSpots, { glows, bright, curve, rich }) {
  grain.value ??= noiseTexture();
  const lights = [...lampSpots.map(([x, y, z]) => [x, y, z, '#dcebff', 2, 8]), ...TINTS], N = lights.length, LAMPS = lampSpots.length;
  return new THREE.ShaderMaterial({
    uniforms: {
      glows, bright, curve, rich, grain,
      spots: { value: lights.map(([x, y, z, , , reach]) => new THREE.Vector4(x, y, z, 2.2 / reach ** 2)) },
      hues: { value: lights.map(([, , , c, k]) => new THREE.Color(c).multiplyScalar(k)) },
    },
    vertexShader: `
      attribute float open, reach; varying vec3 P, N; varying float O, R;
      void main() { P = position; N = normal; O = open; R = reach; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      #define FLAT 10.425
      uniform vec4 spots[${N}], glows[${glows.value.length}]; uniform vec3 hues[${N}]; uniform float bright, curve, rich; uniform sampler2D grain;
      varying vec3 P, N; varying float O, R;
      const vec3 AIR = vec3(0.0021, 0.003, 0.0048), AMBIENT = vec3(0.013, 0.018, 0.026), WHITE = vec3(2.2, 2.6, 3.0), RED = vec3(1.0, 0.13, 0.05), BLUE = vec3(0.05, 0.75, 1.0);
      ${NOISE}
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      /** Distance to the edge of the tile p is in, and a number of its own from 0 to 1. */
      vec2 tile(vec2 p, vec2 size) { vec2 c = floor(p / size), e = size * 0.5 - abs(p - (c + 0.5) * size); return vec2(min(e.x, e.y), hash(c)); }
      float every(float x, float gap) { return abs(fract(x / gap) - 0.5) * gap; }

      // The arena again, as in arena.js, for the reflections.
      float room(vec2 p, vec3 r) { vec2 q = abs(p) - r.xy + r.z; return r.z - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0); }
      float plan(vec2 p) {
        float a = room(p, vec3(38.0, 18.0, 11.0)), b = room(p, vec3(19.0, 30.0, 11.0)), h = max(6.0 - abs(a - b), 0.0) / 6.0;
        float s = min(max(a, b) + h * h * 1.5, length(vec2(abs(p.x) - 24.0, p.y)) - 2.0);
        return min(s, length(vec2(p.x, max(abs(p.y) - 9.0, 0.0))) - 1.2);
      }
      float field(vec3 p) { vec2 q = curve - vec2(plan(p.xz), 7.0 - abs(p.y)); return curve - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0); }

      /** What a wet floor shows: the roof and walls with their lights, kept simple. */
      vec3 mirror(vec3 from, vec3 dir) {
        float t = 0.15;
        for (int i = 0; i < 28; i++) { float s = field(from + dir * t); if (s < 0.03 || t > 60.0) break; t += max(s, 0.05); }
        vec3 h = from + dir * t, c = vec3(0.0); float d = plan(h.xz), blur = 0.02 + t * 0.006;
        vec3 paint = h.y > 0.0 ? vec3(0.06, 0.1, 0.12) : vec3(0.1, 0.07, 0.065);
        for (int i = 0; i < ${LAMPS}; i++) { vec3 l = spots[i].xyz - h; float a = 1.0 / (1.0 + dot(l, l) * spots[i].w); c += paint * hues[i] * (a * a + 0.35 * a); }
        c += WHITE * (1.0 - smoothstep(0.13 - blur, 0.13 + blur, abs(h.y))) * step(d, 1.5) * 0.8;
        float edge = abs(d - curve - 0.15);
        if (h.y > 0.0) c += BLUE * (1.5 * (1.0 - smoothstep(0.05 - blur, 0.05 + blur, edge)) * min(1.0, 0.06 / blur) + 0.12 * exp(-edge * 2.0));
        return c * exp(-t * 0.016);
      }

      void main() {
        vec3 n = normalize(N), v = normalize(cameraPosition - P), paint, glow = vec3(0.0);
        float far = distance(cameraPosition, P), D = R > 1.0 ? R : abs(P.y), px = length(fwidth(P)) * 0.6 + 0.002, high = 0.0, rough, wet = 0.0;
        bool below = P.y < 0.0;
        vec3 side = below ? vec3(0.15, 0.062, 0.048) : vec3(0.045, 0.115, 0.135), line = below ? RED : BLUE;
        float fine = fbm(P * 9.0), grime = smoothstep(0.42, 0.72, fbm(P * 0.8));
        if (D > FLAT) {
          // Floor and roof: big plates, some with anti-slip tread, and puddles below.
          vec2 p = P.xz + vec2(mod(floor(P.z / 4.0), 2.0) * 2.0, 0.0), t = tile(p, vec2(4.0));
          high = -0.04 * (1.0 - smoothstep(0.02, 0.05 + px, t.x)) + 0.003 * fine;
          paint = mix(vec3(0.085, 0.09, 0.1), side, 0.62) * (0.72 + 0.5 * t.y);
          if (t.y > 0.66 && t.x > 0.3 && px < 0.03) {
            vec2 g = P.xz * 4.0, f = fract(g) - 0.5; float turn = mod(floor(g.x) + floor(g.y), 2.0);
            high += 0.012 * (1.0 - smoothstep(0.3, 0.42, length(f * (turn > 0.5 ? vec2(1.0, 3.2) : vec2(3.2, 1.0))))) * (1.0 - smoothstep(0.01, 0.03, px));
          }
          paint *= (1.0 - 0.25 * grime) * (0.35 + 0.65 * smoothstep(0.0, 0.05 + px, t.x));
          rough = 0.3 + 0.3 * fine;
          if (below) {
            float pool = smoothstep(0.47, 0.56, fbm(P * 0.33 + 7.0));
            wet = 0.25 + 0.75 * pool; high *= 1.0 - pool; paint *= 1.0 - 0.5 * pool; rough = mix(rough, 0.08, pool);
          }
          float edge = abs((D - FLAT) * curve / 6.0 - 0.15);
          glow = line * (1.9 * (1.0 - smoothstep(0.05, 0.05 + px, edge)) + 0.16 * exp(-edge * 2.5));
        } else {
          // Walls and curves: panels in rows, some with vents, black ribs with a coloured light, and the white strip half way up.
          float up = D > 1.001 ? 7.0 - curve + (D - 1.0) * curve / 6.0 : abs(P.y), along = abs(n.x) > abs(n.z) ? P.z : P.x;
          vec2 w = vec2(along, sign(P.y) * up), t = tile(w + vec2(0.0, 0.8), vec2(3.0, 1.6));
          high = 0.05 * smoothstep(0.02, 0.09 + px, t.x) + 0.003 * fine;
          paint = mix(vec3(0.12, 0.13, 0.145), vec3(0.19, 0.2, 0.215), t.y);
          paint = mix(paint, side * 1.25, 0.65 * smoothstep(1.0, 8.0, D));
          if (t.y > 0.55) {
            high -= 0.03 * smoothstep(0.3, 0.35 + px, t.x);
            if (t.y > 0.82 && t.x > 0.4) { float slat = mix(every(w.y, 0.16) / 0.16, 0.25, smoothstep(0.03, 0.09, px)); high += 0.03 * smoothstep(0.1, 0.35, slat); paint *= 0.35 + 1.3 * slat; }
          }
          paint *= (1.0 - 0.28 * grime) * (0.3 + 0.7 * smoothstep(0.0, 0.05 + px, t.x));
          rough = 0.38 + 0.25 * fine;
          float y = abs(P.y), rib = every(along + 6.0, 12.0);
          if (rib < 0.5) { high = 0.16; paint = vec3(0.075, 0.08, 0.09); if (D > 1.2) glow = line * 1.3 * (1.0 - smoothstep(0.05, 0.05 + px, rib)); }
          if (y < 0.34) { high = 0.0; paint = vec3(0.03); glow = WHITE * (1.0 - smoothstep(0.13, 0.13 + px, y)) * (1.0 - smoothstep(2.75, 2.75 + px, every(along, 6.0))); }
          glow += vec3(0.03, 0.0375, 0.05) * exp(-max(y - 0.13, 0.0) * 1.3);
        }

        // Tilt the surface by its relief, fading out before it is too small to see.
        vec3 dx = dFdx(P), dy = dFdy(P), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1);
        vec2 slope = clamp(vec2(dFdx(high), dFdy(high)), -0.05, 0.05) * 0.9 / (1.0 + far * far * 0.0012);
        vec3 b = normalize(abs(det) * n - sign(det) * (slope.x * r1 + slope.y * r2) + n * 1e-7);

        vec3 shiny = paint * 1.7 + 0.05, c = paint * AMBIENT; float tight = 2.0 / pow(rough + 0.05, 2.5) + 2.0, sheen = (tight + 8.0) / 25.0;
        for (int i = 0; i < ${N}; i++) {
          vec3 l = spots[i].xyz - P; float r2 = dot(l, l), a = 1.0 / (1.0 + r2 * spots[i].w); l /= sqrt(r2);
          c += hues[i] * (a * a + 0.35 * a) * max(dot(b, l) * 0.9 + 0.1, 0.0) * (paint * 1.9 + shiny * sheen * pow(max(dot(b, normalize(l + v)), 0.0), tight));
        }
        c *= mix(0.35, 1.0, clamp(O, 0.0, 1.0));
        c += glow;
        if (rich > 0.0 && wet > 0.0 && far < 50.0) {
          vec3 m = normalize(n + vec3(noise(P * 1.7) - 0.5, 0.0, noise(P * 1.7 + 9.0) - 0.5) * 0.01); float face = 1.0 - max(dot(m, v), 0.0), much = wet * (0.12 + 0.88 * face * face * face * face) * (1.0 - smoothstep(35.0, 50.0, far));
          if (much > 0.03) c = mix(c, c * 0.6 + mirror(P + n * 0.08, reflect(-v, m)), much);
        }
        for (int i = 0; i < ${glows.value.length}; i++) if (glows[i].w > 0.0) {
          vec3 l = glows[i].xyz - P; float r2 = dot(l, l);
          c += (paint * 3.0 + 0.05) * vec3(1.0, 0.5, 0.16) * glows[i].w * max(dot(b, l) / sqrt(r2 + 0.01) * 0.8 + 0.2, 0.0) / (1.0 + r2 * 0.45);
        }
        // Haze: darker with distance, and glowing round each light along the line of sight. From outside, only the arena's own depth counts.
        c = mix(c, AIR, 1.0 - exp(-min(far, 45.0) * 0.016));
        for (int i = 0; i < ${N}; i++) {
          vec3 o = spots[i].xyz - cameraPosition; float k = dot(o, -v), h = sqrt(max(dot(o, o) - k * k, 0.0) + 0.25);
          c += hues[i] * 0.007 * (atan((far - k) / h) + atan(k / h)) / h;
        }
        c *= bright * 1.2; // as light at the slider's normal 80% as it was drawn to be
        c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14);
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
