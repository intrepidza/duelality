// Real surfaces for armour: scuffed paint over bare metal, brushed steel, ribbed fabric, leather and skin. All worked
// out in the shader from where a point lies on its body part, so there are no pictures to load.
import * as THREE from 'three';
import { NOISE, grainTexture } from './industrial.js';

const KINDS = {
  paint: `
    float patches = fbm(spot * 7.0), fine = noise(spot * 90.0), nick = noise(spot * 38.0 + 9.0);
    // Paint goes first along the edges, then in chips and long scratches.
    float bare = smoothstep(0.66, 0.74, edge * 0.55 + nick * 0.45 + patches * 0.16);
    bare = max(bare, smoothstep(0.76, 0.79, nick) * smoothstep(0.45, 0.6, patches));
    float scratch = smoothstep(0.8, 0.85, noise(vec3(spot.x * 16.0 + spot.y * 20.0, spot.y * 210.0 - spot.x * 120.0, spot.z * 16.0))) * smoothstep(0.5, 0.62, fbm(spot * 5.0 + 3.0)) * near(200.0);
    bare = max(bare, scratch * 0.7);
    float soot = smoothstep(0.4, 0.68, fbm(spot * 5.5 + 11.0));
    diffuseColor.rgb *= (0.86 + 0.22 * patches) * mix(1.0, 0.3, soot * 0.85);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.35, 0.37) * (0.7 + 0.5 * fine), bare);
    diffuseColor.rgb *= 1.0 - 0.7 * groove;
    metal = bare * 0.9; rough = mix(0.5 + 0.2 * patches + 0.2 * soot, 0.36 + 0.2 * fine, bare); high = -bare * 0.0009 + fine * 0.00012 * near(90.0);`,
  steel: `
    float patches = fbm(spot * 8.0 + 4.0), streak = noise(vec3(spot.x * 24.0, spot.y * 420.0, spot.z * 24.0));
    float soot = smoothstep(0.42, 0.72, fbm(spot * 6.5 + 2.0));
    diffuseColor.rgb *= (0.7 + 0.5 * patches) * mix(1.0, 0.86 + 0.28 * streak, near(420.0)) * mix(1.0, 0.4, soot);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.52, 0.55), smoothstep(0.62, 0.9, edge * 0.5 + noise(spot * 34.0) * 0.55) * 0.7);
    diffuseColor.rgb *= 1.0 - 0.6 * groove;
    metal = 0.88 - 0.35 * soot; rough = 0.34 + 0.16 * patches + 0.3 * soot; high = streak * 0.00022 * near(420.0);`,
  suit: `
    // Padded ribs across the limb, and a weave up close.
    float rib = abs(fract(spot.y * 44.0) - 0.5) * 2.0, weave = sin(spot.y * 1700.0) * sin((spot.x + spot.z) * 1700.0) * near(540.0);
    float seam = 1.0 - smoothstep(0.0, 0.22, rib), patches = fbm(spot * 9.0);
    diffuseColor.rgb *= (0.78 + 0.34 * patches) * mix(1.0, 0.45, seam * near(44.0) * 0.8) * (1.0 + weave * 0.28);
    metal = 0.0; rough = 0.82 - 0.16 * patches; high = (smoothstep(0.0, 0.5, rib) * 0.0007 * near(44.0) + weave * 0.00022);`,
  hide: `
    float pores = noise(spot * 190.0), folds = fbm(spot * 24.0), patches = fbm(spot * 8.0);
    diffuseColor.rgb *= (0.65 + 0.5 * folds) * mix(1.0, 0.85 + 0.3 * pores, near(190.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 2.0 + 0.02, smoothstep(0.5, 0.9, edge * 0.7 + patches * 0.35) * 0.35);
    metal = 0.0; rough = 0.5 + 0.25 * patches; high = pores * 0.00035 * near(190.0) + folds * 0.0012;`,
  skin: `
    float patches = fbm(spot * 14.0), smear = smoothstep(0.52, 0.74, fbm(spot * 8.0 + 6.0));
    diffuseColor.rgb *= vec3(0.94, 0.9, 0.88) + vec3(0.14, 0.1, 0.1) * patches;
    diffuseColor.rgb *= mix(1.0, 0.5, smear * 0.7);
    metal = 0.0; rough = 0.52 + 0.14 * patches; high = patches * 0.0006;`,
};

/** kind: one of KINDS. rim: colour of the faint light around the outline, which keeps a player easy to spot. */
export function surface(kind, colour, rim, envMap, { shine, glimmer, narrow }) {
  const m = new THREE.MeshStandardMaterial({ color: colour, metalness: 1, roughness: 1, envMap, envMapIntensity: shine, vertexColors: true, side: THREE.DoubleSide });
  m.customProgramCacheKey = () => 'finish-' + kind;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { grain: grainTexture(), rimC: { value: new THREE.Color(rim).multiplyScalar(glimmer) }, narrow: { value: narrow } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 face; varying vec3 spot; varying vec4 quad;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nspot = position; quad = face;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 spot; varying vec4 quad; uniform sampler2D grain; uniform vec3 rimC; uniform float narrow; float metal, rough, high = 0.0; ${NOISE}
        // 1 up close, falling to 0 where a pattern this many times a metre would be too small to draw
        float near(float many) { return 1.0 - smoothstep(0.25, 0.7, length(fwidth(spot)) * many); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 in1 = min(quad.xy, quad.zw - quad.xy); float thin = min(quad.z, quad.w);
        float edge = max(1.0 - smoothstep(0.0, 0.005, min(in1.x, in1.y)), (1.0 - smoothstep(0.006, 0.012, thin)) * 0.8);
        // A groove just inside the border of every larger plate
        float rimmed = min(in1.x, in1.y), groove = (1.0 - smoothstep(0.0009, 0.0026, abs(rimmed - 0.0105))) * smoothstep(0.034, 0.045, thin) * near(160.0);
        edge *= smoothstep(0.4, 0.62, fbm(spot * 17.0 + 21.0)); // worn in places, not outlined
        ${KINDS[kind]}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <normal_fragment_maps>', `
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px);
        float det = dot(px, r1);
        normal = normalize(abs(det) * normal - sign(det) * (dFdx(high) * r1 + dFdy(high) * r2));`)
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance += rimC * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), narrow);`);
  };
  return m;
}

/** Light strips: white-hot in the middle, the player's colour at the sides. */
export function strip(colour) {
  const color = new THREE.Color(colour);
  return Object.assign(new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { c: { value: color } },
    vertexShader: 'attribute vec4 face; varying vec4 quad; void main() { quad = face; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 c; varying vec4 quad;
      void main() {
        vec2 q = abs(quad.xy / max(quad.zw, 1e-4) * 2.0 - 1.0); float k = quad.z < quad.w ? q.x : q.y;
        gl_FragColor = vec4(mix(mix(c, vec3(1.0), 0.55), c, smoothstep(0.1, 0.8, k)), 1.0);
        #include <colorspace_fragment>
      }`,
  }), { color });
}

/** The haze of light around neon strips, one soft bar facing the camera for each strip in haloGeometry. */
export function halo(colour, strength, reach = 0.1) {
  const color = new THREE.Color(colour);
  return Object.assign(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, side: THREE.DoubleSide, uniforms: { c: { value: color }, reach: { value: reach }, strength: { value: strength } },
    vertexShader: `attribute vec3 tip, out1; attribute vec3 corner; uniform float reach; varying vec2 p; varying float len, wide, seen, far;
      void main() {
        // position and tip are the two ends of the strip; corner is which end, which side, and the strip's half-width
        vec3 a = (modelViewMatrix * vec4(position, 1.0)).xyz, b = (modelViewMatrix * vec4(tip, 1.0)).xyz, mid = (a + b) * 0.5;
        vec2 d = b.xy - a.xy; len = length(d) * 0.5; d = len > 1e-5 ? normalize(d) : vec2(1.0, 0.0); wide = corner.z * length(modelViewMatrix[0].xyz);
        float k = length(modelViewMatrix[0].xyz), r = reach * k + wide; far = reach * k; p = vec2(corner.x * (len + r), corner.y * r);
        vec3 at = mid + vec3(d * p.x + vec2(-d.y, d.x) * p.y, 0.0);
        seen = smoothstep(-0.15, 0.35, dot(normalize(mat3(modelViewMatrix) * out1), normalize(-mid)));
        gl_Position = projectionMatrix * vec4(at * (1.0 - 0.09 / max(length(at), 0.2)), 1.0); // just in front of the armour
      }`,
    fragmentShader: `uniform vec3 c; uniform float strength; varying vec2 p; varying float len, wide, seen, far;
      void main() {
        float d = max(length(vec2(max(abs(p.x) - len, 0.0), p.y)) - wide, 0.0) / far, k = max(1.0 - d, 0.0);
        gl_FragColor = vec4(c * (k * k * k * strength * seen), 0.0); // adds light and hides nothing
        #include <colorspace_fragment>
      }`,
  }), { color });
}
/** Finds the separate strips in a mesh of glowing parts and returns the bars for halo(). */
export function haloGeometry(geo) {
  const P = geo.attributes.position, N = geo.attributes.normal, ix = geo.index, count = ix ? ix.count : P.count, v = (i) => (ix ? ix.getX(i) : i);
  const up = new Map(), find = (k) => { while (up.get(k) !== k) k = up.get(k); return k; }, key = (i) => [P.getX(i), P.getY(i), P.getZ(i)].map((q) => Math.round(q * 5e3)).join();
  for (let i = 0; i < P.count; i++) up.set(key(i), key(i));
  for (let i = 0; i < count; i += 3) for (const k of [1, 2]) up.set(find(key(v(i + k))), find(key(v(i))));
  const parts = new Map(), at = (i) => new THREE.Vector3().fromBufferAttribute(P, i);
  for (let i = 0; i < count; i += 3) {
    const k = find(key(v(i))), q = parts.get(k) ?? { pts: [], out: new THREE.Vector3() }, [a, b, c] = [0, 1, 2].map((j) => at(v(i + j)));
    q.pts.push(a, b, c); q.out.addScaledVector(new THREE.Vector3().fromBufferAttribute(N, v(i)), b.clone().sub(a).cross(c.clone().sub(a)).length());
    parts.set(k, q);
  }
  const out = { position: [], tip: [], out1: [], corner: [] }, index = [];
  for (const { pts, out: n } of parts.values()) {
    const mid = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3()), far = pts.reduce((m, p) => (p.distanceTo(mid) > m.distanceTo(mid) ? p : m)), axis = far.clone().sub(mid).normalize();
    n.normalize(); axis.addScaledVector(n, -axis.dot(n)).normalize();
    const side = n.clone().cross(axis), most = (d) => Math.max(...pts.map((p) => Math.abs(p.clone().sub(mid).dot(d)))), w = most(side), l = Math.max(most(axis) - w, 0);
    const a = mid.clone().addScaledVector(axis, -l), b = mid.clone().addScaledVector(axis, l), base = out.position.length / 3;
    for (const x of [-1, 1]) for (const y of [-1, 1]) { out.position.push(...a); out.tip.push(...b); out.out1.push(...n); out.corner.push(x, y, w); }
    index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const g = new THREE.BufferGeometry();
  for (const k in out) g.setAttribute(k, new THREE.Float32BufferAttribute(out[k], 3));
  g.setIndex(index);
  return g;
}

/** The Industrial room as armour reflects it: dark walls, a white strip round the middle, red light low and blue light high. */
export function industrialReflections(renderer) {
  const env = new THREE.Scene(), flat = (c, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide });
  const panel = (w, h, colour, k, at) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), flat(colour, k)); m.position.set(...at); m.lookAt(0, 0, 0); env.add(m); };
  env.add(new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), ['#2c323c', '#2c323c', '#1c4453', '#4a2a26', '#262b34', '#262b34'].map((c) => flat(c, 1.1))));
  for (const s of [-1, 1]) {
    panel(18, 0.7, '#eaf4ff', 7, [0, 0.4, s * 9]); panel(18, 0.7, '#eaf4ff', 7, [s * 9, 0.4, 0]);
    panel(15, 1, '#ff4a28', 4.5, [0, -5.2, s * 8]); panel(15, 1, '#ff4a28', 4.5, [s * 8, -5.2, 0]);
    panel(15, 1, '#25cdea', 4.5, [0, 5.2, s * 8]); panel(15, 1, '#25cdea', 4.5, [s * 8, 5.2, 0]);
    panel(3, 3, '#e4efff', 9, [s * 6, 3.4, -s * 6]); panel(3, 3, '#e4efff', 9, [s * 6, -3.4, s * 6]);
  }
  const pm = new THREE.PMREMGenerator(renderer), { texture } = pm.fromScene(env, 0.015);
  pm.dispose();
  return texture;
}
