// Fire and smoke. One pool of soft, noisy sprites, drawn together from back to front. Each is born hot, cools from
// white through orange to smoke, swells, slows down and breaks up.
import * as THREE from 'three';

const MOST = 900, NOISE = 128;

/** Cloudy noise that tiles, so the shader needs one lookup in place of a sum. */
function cloud() {
  const out = new Float32Array(NOISE * NOISE);
  for (let cells = 4, strength = 0.5; cells <= 64; cells *= 2, strength *= 0.55) {
    const dots = Float32Array.from({ length: cells * cells }, Math.random), at = (x, y) => dots[(y % cells) * cells + (x % cells)], ease = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) {
      const u = (x / NOISE) * cells, v = (y / NOISE) * cells, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
      out[y * NOISE + x] += strength * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
    }
  }
  const lo = Math.min(...out), hi = Math.max(...out), bytes = new Uint8Array(NOISE * NOISE * 4);
  out.forEach((v, i) => bytes.fill(((v - lo) / (hi - lo)) * 255, i * 4, i * 4 + 4));
  const tex = new THREE.DataTexture(bytes, NOISE, NOISE);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = tex.needsUpdate = true;
  return tex;
}

/** Fire's colour from its heat, 0 to 1. Shared by the sprites and the rocket's flame. */
const FIRE = `
  vec3 fire(float h) { return vec3(1.0, 0.16, 0.02) * smoothstep(0.0, 0.35, h) + vec3(0.2, 0.26, 0.02) * smoothstep(0.28, 0.7, h) + vec3(0.1, 0.45, 0.5) * smoothstep(0.7, 1.0, h); }`;
let noise;

export function createPuffs(scene) {
  noise ??= cloud();
  const live = [], quad = new THREE.PlaneGeometry(2, 2), geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  const lane = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; };
  const place = lane(), state = lane(), tint = lane();
  geo.setAttribute('place', place); geo.setAttribute('state', state); geo.setAttribute('tint', tint);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { noise: { value: noise } },
    vertexShader: `
      attribute vec4 place, state, tint; varying vec2 q; varying vec4 S, T; varying float close;
      void main() {
        q = position.xy; S = state; T = tint;
        float c = cos(tint.w), s = sin(tint.w);
        vec4 p = viewMatrix * vec4(place.xyz, 1.0);
        close = smoothstep(0.5, 3.0, -p.z); // thins out right in front of your eyes
        gl_Position = projectionMatrix * (p + vec4(mat2(c, s, -s, c) * position.xy * place.w, 0.0, 0.0));
        // Drawn as if a little nearer, so a wall or floor does not slice it with a straight line.
        vec4 near = projectionMatrix * vec4(p.xy, min(p.z + place.w * 0.8, -0.06), 1.0);
        gl_Position.z = near.z / near.w * gl_Position.w;
      }`,
    // state: age 0 to 1, seed, heat, opacity
    fragmentShader: `
      uniform sampler2D noise; varying vec2 q; varying vec4 S, T; varying float close;
      ${FIRE}
      void main() {
        float d = length(q);
        if (d > 1.0) discard;
        vec2 seed = vec2(S.y, S.y * 7.31);
        float big = texture2D(noise, q * 0.16 + seed + S.x * 0.05).r, small = texture2D(noise, q * 0.42 - seed.yx - S.x * 0.12).r;
        float n = big * 0.6 + small * 0.4, body = 1.0 - d + (n - 0.5) * 1.1 * smoothstep(0.0, 0.5, d + 0.2) - S.x * S.x * 0.45;
        float cover = smoothstep(0.02, 0.5, body) * smoothstep(1.0, 0.75, d) * S.w * close;
        if (cover < 0.004) discard;
        float hot = clamp(S.z * (0.35 + body * 0.9 + (n - 0.5) * 1.3), 0.0, 1.0), flame = smoothstep(0.02, 0.3, hot);
        // Smoke is lit from above, with darker creases.
        float up = sin(T.w) * q.x + cos(T.w) * q.y;
        vec3 smoke = T.rgb * (0.62 + 0.3 * up + 0.75 * (n - 0.35));
        gl_FragColor = vec4(mix(smoke, fire(hot) * 1.15, flame), 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(clamp(gl_FragColor.rgb, 0.0, 1.0) * cover, cover * (1.0 - 0.35 * flame));
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  const colours = {}, at = new THREE.Vector3();
  return {
    /**
     * size: first and last radius. heat: 0 to 1 at birth, gone after `cool` of its life. drag: how fast it slows.
     * lift: a steady push, as a vector.
     */
    add(pos, { life = 1, size = [0.1, 0.4], opacity = 0.6, heat = 0, cool = 0.4, vel = [0, 0, 0], drag = 3, lift = null, colour = '#cfc6bc' }) {
      if (live.length >= MOST) live.shift();
      live.push({ pos: [...pos], vel: [...vel], age: 0, life, size, opacity, heat, cool, drag, lift, colour: (colours[colour] ??= new THREE.Color(colour)), seed: Math.random(), turn: Math.random() * 6.28, spin: (Math.random() - 0.5) * 1.2 });
    },
    update(dt, eye) {
      let n = 0;
      for (const p of live) {
        p.age += dt;
        if (p.age >= p.life) continue;
        const slow = Math.exp(-p.drag * dt);
        for (let i = 0; i < 3; i++) { p.vel[i] = p.vel[i] * slow + (p.lift ? p.lift[i] * dt : 0); p.pos[i] += p.vel[i] * dt; }
        p.turn += p.spin * dt;
        p.far = at.set(...p.pos).distanceToSquared(eye);
        live[n++] = p;
      }
      live.length = n;
      live.sort((a, b) => b.far - a.far);
      live.forEach((p, i) => {
        const t = p.age / p.life, grown = 1 - (1 - t) ** 3;
        place.setXYZW(i, ...p.pos, p.size[0] + (p.size[1] - p.size[0]) * grown);
        state.setXYZW(i, t, p.seed, p.heat * Math.max(0, 1 - t / p.cool), p.opacity * (1 - t * t));
        tint.setXYZW(i, p.colour.r, p.colour.g, p.colour.b, p.turn);
      });
      place.needsUpdate = state.needsUpdate = tint.needsUpdate = true;
      geo.instanceCount = n;
      mesh.visible = n > 0;
    },
  };
}

/** A rocket's exhaust, pointing along +z from its nozzle. userData.time drives it. */
export function jet(radius, length) {
  noise ??= cloud();
  const time = { value: Math.random() * 10 }, g = new THREE.Group();
  g.userData.time = time;
  for (const [wide, long, heat] of [[1, 1, 0.62], [0.55, 0.6, 1.1]]) {
    const cone = new THREE.CylinderGeometry(1, 1, 1, 18, 14, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    g.add(new THREE.Mesh(cone, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { noise: { value: noise }, time },
      vertexShader: `
        uniform float time; varying float t, face; varying vec2 u;
        void main() {
          t = position.z; u = vec2(uv.x, t);
          // Swells out of the nozzle, then narrows to a flickering tip.
          float r = ${(radius * wide).toFixed(4)} * (0.75 + 1.5 * t) * pow(1.0 - t, 0.8) * (1.0 + 0.12 * sin(time * 60.0 + t * 14.0));
          float l = ${(length * long).toFixed(4)} * (1.0 + 0.12 * sin(time * 47.0) + 0.08 * sin(time * 91.0));
          vec4 p = modelViewMatrix * vec4(position.xy * r, t * l, 1.0);
          face = abs(dot(normalize(normalMatrix * vec3(position.xy, 0.25)), normalize(-p.xyz)));
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        uniform sampler2D noise; uniform float time; varying float t, face; varying vec2 u;
        ${FIRE}
        void main() {
          float n = texture2D(noise, vec2(u.x, u.y * 0.5 - time * 2.6)).r;
          float h = clamp(${heat.toFixed(2)} * (1.15 - t) + (n - 0.5) * 0.9 * t, 0.0, 1.0);
          gl_FragColor = vec4(fire(h), 1.0);
          #include <colorspace_fragment>
          gl_FragColor.a = smoothstep(0.0, 0.3, h) * (1.0 - t) * smoothstep(0.0, 0.7, face) * 0.85;
        }`,
    })));
  }
  return g;
}
