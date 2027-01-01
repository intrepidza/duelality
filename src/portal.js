// One wall portal: a live window onto the other end, swirling energy over it, and a mechanical frame.
import * as THREE from 'three';
import { portalPoint, project, normal, PORTAL_RADIUS } from './arena.js';
import { add, cross, norm } from './vec.js';

export const PORTAL = '#4aa8ff';
const WINDOW_RANGE = 45; // metres; beyond this the view through isn't drawn, to save time
const CLAMPS = 12, MOTES = 80, HALO = PORTAL_RADIUS + 2.4; // the halo stays on the wall: more would fold over floor and roof
const S = 1.6; // how heavy the frame is
const V = (a) => new THREE.Vector3(...a);
const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

export function createPortal(index, time) {
  const centre = portalPoint(index), out = -Math.sign(centre[0]), group = new THREE.Group();
  /** A point on the wall at radius r and angle a, lifted clear of it. Follows the wall where it starts to curve. */
  const on = (r, a, lift = 0) => { const q = project([centre[0], Math.sin(a) * r, Math.cos(a) * r], 4); return add(q, normal(q), lift); };

  function disc(radius, lift, material) {
    const RINGS = 12, SPOKES = 64, pos = [], uv = [], faces = [];
    for (let r = 0; r <= RINGS; r++) for (let k = 0; k <= SPOKES; k++) {
      const t = r / RINGS, a = (k / SPOKES) * Math.PI * 2;
      pos.push(...on(t * radius, a, lift)); uv.push(t * Math.cos(a), t * Math.sin(a));
      if (r < RINGS && k < SPOKES) { const n = r * (SPOKES + 1) + k; faces.push(n, n + 1, n + SPOKES + 1, n + 1, n + SPOKES + 2, n + SPOKES + 1); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(faces);
    const mesh = new THREE.Mesh(geo, material);
    group.add(mesh);
    return mesh;
  }

  // Light spilling onto the wall around the frame.
  const wave = { value: new THREE.Vector3(0, 0, 9) }; // where the last thing went through (z, y) and seconds since
  disc(HALO, 0.03, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { time, wave },
    vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float time; uniform vec3 wave; varying vec2 q;
      void main() {
        float r = length(q) * ${HALO.toFixed(2)}, a = atan(q.y, q.x);
        float rays = 0.75 + 0.25 * sin(a * 12.0 + time * 0.6) * sin(a * 5.0 - time * 0.9);
        float glow = exp(-(r - ${PORTAL_RADIUS.toFixed(2)}) * 1.5) * rays * smoothstep(${HALO.toFixed(2)}, ${(HALO - 1.6).toFixed(2)}, r);
        gl_FragColor = vec4(vec3(0.1, 0.38, 1.0) * glow * (0.2 + 0.8 * exp(-wave.z * 4.0)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const seen = { value: target.texture }, screen = { value: new THREE.Vector2(1, 1) }, clear = { value: 0 };
  disc(PORTAL_RADIUS, 0.05, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { time, wave, seen, screen, clear },
    vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float time, clear; uniform vec3 wave; uniform sampler2D seen; uniform vec2 screen; varying vec2 q;
      ${NOISE}
      void main() {
        float r = length(q), a = atan(q.y, q.x);
        // A ring that spreads from wherever a player or shot passed through.
        float d = length(q * ${PORTAL_RADIUS.toFixed(2)} - wave.xy), front = d - wave.z * 9.0;
        float ring = exp(-front * front * 3.0) * exp(-wave.z * 2.5);

        float spin = a + 2.4 * log(r + 0.12) + time * 0.8;
        vec2 flow = vec2(cos(spin), sin(spin)) * (1.5 + r * 2.0);
        float cloud = noise(flow * 2.0 + time * 0.3) * 0.6 + noise(flow * 5.0 - time * 0.5) * 0.4;
        float arms = pow(0.5 + 0.5 * sin(spin * 3.0 + cloud * 3.0), 3.0);
        vec3 energy = mix(vec3(0.01, 0.04, 0.2), vec3(0.05, 0.36, 1.0), cloud) + vec3(0.3, 0.7, 1.0) * arms * 0.7;
        energy += vec3(0.7, 0.9, 1.0) * exp(-r * r * 26.0) * (1.0 - clear) * 0.8;

        // The far end shows through the middle, bent a little by the swirl, and the energy thickens toward the rim.
        vec2 bend = vec2(cos(spin), sin(spin)) * (0.004 + 0.02 * r * r) * arms + q * ring * 0.04;
        vec3 far = texture2D(seen, gl_FragCoord.xy / screen + bend).rgb * vec3(0.8, 0.95, 1.12);
        float veil = mix(1.0, clamp(smoothstep(0.5, 1.0, r) * 0.9 + arms * 0.13 * r + 0.03, 0.0, 1.0), clear);
        vec3 c = mix(far, energy, veil);

        // Runes turning just inside the rim, and a bright edge that crackles.
        float slot = a / 6.28318 * 36.0 + time * 0.9, cell = floor(slot), in01 = fract(slot);
        float mark = step(0.2, in01) * step(in01, 0.72) * step(0.845, r) * step(r, 0.9) * step(0.35, hash(vec2(mod(cell, 36.0), 4.0)));
        c += vec3(0.55, 0.85, 1.0) * mark * (0.5 + 0.5 * sin(time * 3.0 + cell));
        float edge = 0.945 + 0.03 * (noise(vec2(a * 6.0, time * 3.0)) - 0.5);
        c += vec3(0.5, 0.85, 1.0) * exp(-abs(r - edge) * 45.0) * 1.3;
        c += vec3(0.6, 0.85, 1.0) * ring * 1.6;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  // Frame: a dark collar with two light lines, held by clamps.
  const hoop = (r, thick, lift, colour) => {
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, k) => V(on(r, (k / 48) * Math.PI * 2, lift))), true);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 144, thick, 10, true), new THREE.MeshBasicMaterial({ color: colour })));
  };
  const metal = new THREE.MeshStandardMaterial({ color: '#3a4a72', roughness: 0.4, metalness: 0.2 }), dark = new THREE.MeshStandardMaterial({ color: '#1a2340', roughness: 0.5 });
  hoop(PORTAL_RADIUS + 0.16 * S, 0.2 * S, 0, '#16203f');
  hoop(PORTAL_RADIUS + 0.02 * S, 0.05 * S, 0.16 * S, '#c4e8ff');
  hoop(PORTAL_RADIUS + 0.36 * S, 0.03 * S, 0.08 * S, PORTAL);
  const lights = [];
  for (let k = 0; k < CLAMPS; k++) {
    const a = ((k + 0.5) / CLAMPS) * Math.PI * 2, at = on(PORTAL_RADIUS + 0.22 * S, a), n = normal(at), away = norm(add(on(PORTAL_RADIUS + 0.4 * S, a), at, -1));
    const clamp = new THREE.Group(), big = k % 3 === 1;
    const part = (w, h, d, mat, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(0, y, z); clamp.add(m); return m; };
    part(big ? 0.62 : 0.4, 0.62, 0.34, dark, 0, 0.08);
    part(big ? 0.44 : 0.26, big ? 0.9 : 0.5, 0.3, metal, big ? 0.12 : 0, 0.16);
    const lamp = part(big ? 0.16 : 0.09, big ? 0.55 : 0.3, 0.04, new THREE.MeshBasicMaterial({ color: '#ffffff' }), big ? 0.12 : 0, 0.32);
    lights.push(lamp.material);
    clamp.position.set(...at);
    clamp.scale.setScalar(S);
    clamp.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(cross(away, n)), V(away), V(n)));
    group.add(clamp);
  }

  // Motes that spiral in from the room and vanish into the middle.
  const seeds = Array.from({ length: MOTES }, () => [Math.random(), Math.random(), Math.random()]).flat();
  const motes = new THREE.BufferGeometry();
  motes.setAttribute('position', new THREE.Float32BufferAttribute(seeds, 3));
  const points = new THREE.Points(motes, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time, tall: { value: 700 } },
    vertexShader: `
      uniform float time, tall; varying float fade;
      void main() {
        float t = fract(time * (0.18 + position.z * 0.16) + position.x), left = 1.0 - t;
        float r = 0.5 + ${(PORTAL_RADIUS * 1.1).toFixed(2)} * left, a = position.y * 6.28318 + t * t * 5.0;
        vec4 p = viewMatrix * vec4(${centre[0].toFixed(3)} + ${out.toFixed(1)} * (0.15 + 2.2 * left * left * position.z), sin(a) * r, cos(a) * r, 1.0);
        fade = smoothstep(0.0, 0.25, t) * smoothstep(1.0, 0.8, t);
        gl_PointSize = min(14.0, tall * (0.035 + 0.04 * position.z) / -p.z);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying float fade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(0.5, 0.82, 1.0) * smoothstep(0.5, 0.1, d) * fade, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  group.add(points);

  const through = new THREE.PerspectiveCamera(), frustum = new THREE.Frustum(), bounds = new THREE.Sphere(V(centre), PORTAL_RADIUS), size = new THREE.Vector2();
  const lampColour = new THREE.Color(PORTAL), white = new THREE.Color('#ffffff');
  return {
    group,
    ripple([, y, z]) { wave.value.set(z, y, 0); },
    /** Animate, and draw what can be seen through the portal from this camera. Call before the main picture. */
    draw(renderer, scene, camera, portals, dt) {
      wave.value.z += dt;
      const flare = Math.exp(-wave.value.z * 4);
      lights.forEach((m, k) => m.color.copy(lampColour).lerp(white, Math.max(flare, 0.5 + 0.5 * Math.sin(time.value * 2.5 - (k / CLAMPS) * Math.PI * 4))));
      renderer.getDrawingBufferSize(size);
      screen.value.copy(size);
      points.material.uniforms.tall.value = size.y;

      const gap = camera.position.distanceTo(bounds.center), front = (camera.position.x - centre[0]) * out > 0;
      frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      clear.value = front ? 1 - THREE.MathUtils.smoothstep(gap, WINDOW_RANGE - 12, WINDOW_RANGE) : 0;
      if (!clear.value || !frustum.intersectsSphere(bounds)) return;
      // The other end is the same view moved straight across the arena. Walls are one-sided, so it sees in from outside.
      const w = Math.ceil(size.x / 2), h = Math.ceil(size.y / 2);
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      through.projectionMatrix.copy(camera.projectionMatrix);
      through.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      through.position.copy(camera.position);
      through.position.x -= 2 * centre[0];
      through.quaternion.copy(camera.quaternion);
      for (const p of portals) p.group.visible = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, through);
      renderer.setRenderTarget(null);
      for (const p of portals) p.group.visible = true;
    },
  };
}
