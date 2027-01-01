// Portals placed with the portal gun: a ring clamped to whatever surface it was fired at, round a live view of the
// other end. Yours are teal and orange. The other player's are violet and closed to the eye, because only the player
// who placed them can go through.
import * as THREE from 'three';
import { project, normal } from './arena.js';
import { add, cross, norm, dot } from './vec.js';
import { GATE_RADIUS, gateWindow } from './sim.js';
import { merge } from './mesh.js';

const MINE = ['#2fe6b0', '#ff8a1f'], THEIRS = ['#a06bff', '#a06bff'];
export const gateColour = (mine, i) => (mine ? MINE : THEIRS)[i];
const HALO = GATE_RADIUS * 1.75, RINGS = 14, SPOKES = 64, LIFT = 0.06, CLAMPS = 8, MOTES = 50, S = 1.6; // S: how heavy the ring is
const VIEW_RANGE = 32; // metres; past this a portal shows only its energy, to save drawing the arena again
const V = (a) => new THREE.Vector3(...a);

const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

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
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const colour = { value: new THREE.Color() }, open = { value: 0 }, wave = { value: 9 }, clear = { value: 0 }, seed = { value: Math.random() * 50 };
  const seen = { value: target.texture }, screen = { value: new THREE.Vector2(1, 1) }, tall = { value: 700 };
  const disc = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time, colour, open, wave, clear, seen, screen, seed },
    vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float time, open, wave, clear, seed; uniform vec3 colour; uniform sampler2D seen; uniform vec2 screen; varying vec2 q;
      ${NOISE}
      void main() {
        float r = length(q) / ${GATE_RADIUS.toFixed(2)}, a = atan(q.y, q.x), turn = a / 6.28318;
        vec3 pale = mix(colour, vec3(1.0), 0.6);
        float ring = exp(-pow(r - wave * 3.0, 2.0) * 14.0) * exp(-wave * 3.0);

        // Energy drawn round and in. Dim and slow until the other portal is placed.
        float spin = a + 2.2 * log(r + 0.15) + time * mix(0.5, 1.6, open);
        vec2 flow = vec2(cos(spin), sin(spin)) * (1.4 + r * 2.2) + seed;
        float cloud = noise(flow * 2.0 + time * 0.35) * 0.6 + noise(flow * 5.5 - time * 0.6) * 0.4;
        float arms = pow(0.5 + 0.5 * sin(spin * 3.0 + cloud * 3.2), 2.5);
        float threads = pow(1.0 - abs(noise(flow * 3.5 + vec2(time * 0.5, 0.0)) * 2.0 - 1.0), 9.0);
        vec3 energy = colour * (0.12 + cloud * 0.3 + arms * 0.75) * mix(0.45, 1.0, open) + pale * threads * mix(0.12, 0.45, open);
        energy += vec3(1.0) * exp(-r * r * 18.0) * open * (1.0 - clear) * 0.8;

        // The other end, seen through the middle and bent by the swirl. It is drawn as in a mirror, so flip it back.
        vec2 at = gl_FragCoord.xy / screen;
        vec2 bend = vec2(cos(spin), sin(spin)) * (0.003 + 0.018 * r * r) * arms + normalize(q + 1e-4) * ring * 0.03;
        vec3 far = texture2D(seen, vec2(1.0 - at.x, at.y) + bend).rgb;
        far = mix(far, far * (0.5 + colour), 0.3);
        float veil = clamp(smoothstep(0.5, 1.0, r) * 0.85 + arms * 0.16 * r + threads * 0.25 * r + 0.03, 0.0, 1.0);
        vec3 c = mix(energy, mix(far, energy, veil), clear);

        // Two rows of marks turning opposite ways inside the rim, and a bright edge that crackles.
        float slot = turn * 28.0 + time * 0.8, cell = floor(slot), part = fract(slot);
        float mark = step(0.18, part) * step(part, 0.7) * step(0.83, r) * step(r, 0.885) * step(0.4, hash(vec2(mod(cell, 28.0), 4.0 + floor(seed))));
        float dial = turn * 60.0 - time * 1.4, tick = step(0.72, fract(dial)) * step(0.765, r) * step(r, mix(0.79, 0.81, step(0.8, hash(vec2(mod(floor(dial), 60.0), 1.0)))));
        c += pale * (mark * (0.55 + 0.45 * sin(time * 3.0 + cell)) + tick * 0.6) * mix(0.35, 1.0, open);
        float edge = 0.945 + 0.045 * (noise(vec2(cos(a), sin(a)) * 5.0 + time * 2.5) - 0.5);
        c += pale * exp(-abs(r - edge) * 40.0) * 1.4 + vec3(1.0) * ring * 0.8;
        float inside = 1.0 - smoothstep(0.985, 1.0, r);

        // Outside the ring: light on the surface, and sparks that jump from clamp to clamp and lick outward.
        float beyond = max(r - 1.0, 0.0), fade = smoothstep(1.75, 1.25, r);
        float rays = 0.7 + 0.3 * sin(a * ${CLAMPS}.0 + time) * sin(a * 3.0 - time * 1.3);
        float glow = exp(-beyond * 4.5) * rays * fade * (0.45 + 0.9 * exp(-wave * 4.0));
        vec2 round = vec2(cos(a), sin(a));
        float bolt = abs(r - 1.2 - 0.2 * (noise(round * 4.0 + floor(time * 14.0) * 3.1 + seed) - 0.5) - 0.07 * (noise(round * 17.0 + floor(time * 14.0) * 1.7) - 0.5));
        float strike = smoothstep(0.55, 0.75, noise(round * 1.6 + floor(time * 7.0) * 5.3 + seed)) * open;
        float arc = exp(-bolt * 55.0) * strike;
        vec3 spill = colour * glow + pale * arc * 1.6;
        gl_FragColor = vec4(mix(spill / max(max(glow, arc), 0.001), c, inside), max(inside, clamp(max(glow * 0.6, arc), 0.0, 1.0)));
        #include <colorspace_fragment>
      }`,
  }));
  disc.renderOrder = 1;

  // The ring. Its shape follows the surface, so it is cut afresh for each place it is fired at.
  const empty = new THREE.BufferGeometry(), lit = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
  const glowing = new THREE.MeshBasicMaterial(), lamp = new THREE.MeshBasicMaterial();
  const collar = new THREE.Mesh(empty, lit('#262a38', 0.2, 0.55)), plates = new THREE.Mesh(empty, lit('#dcd8d0', 0.05, 0.5)), lines = new THREE.Mesh(empty, glowing), lamps = new THREE.Mesh(empty, lamp);

  // Motes that drift up off the surface and are pulled in.
  const motes = new THREE.BufferGeometry();
  motes.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: MOTES * 3 }, Math.random), 3));
  const basis = { value: new THREE.Matrix3() };
  const points = new THREE.Points(motes, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time, tall, basis, colour, open },
    vertexShader: `
      uniform float time, tall, open; uniform mat3 basis; varying float fade;
      void main() {
        float t = fract(time * (0.25 + position.z * 0.2) + position.x), left = 1.0 - t;
        float r = 0.15 + ${(GATE_RADIUS * 1.25).toFixed(2)} * left, a = position.y * 6.28318 + t * t * 5.0;
        vec4 p = modelViewMatrix * vec4(basis * vec3(cos(a) * r, sin(a) * r, 0.1 + 3.2 * t * left * (0.3 + position.z)), 1.0);
        fade = smoothstep(0.0, 0.2, t) * smoothstep(1.0, 0.8, t) * open;
        gl_PointSize = min(12.0, tall * (0.03 + 0.03 * position.z) / -p.z);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 colour; varying float fade;
      void main() {
        gl_FragColor = vec4(mix(colour, vec3(1.0), 0.4) * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)) * fade, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  points.renderOrder = 2;
  const group = new THREE.Group();
  group.add(collar, plates, lines, lamps, disc, points);
  group.traverse((o) => (o.frustumCulled = false));
  group.visible = false;
  scene.add(group);

  /** Lay every part on the surface around pos. */
  function build(pos) {
    const n = normal(pos), side = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), top = cross(n, side);
    const on = (x, y) => project(add(add(pos, side, x), top, y), 4), local = (p, m, lift) => add(add(p, pos, -1), m, lift);
    const rim = (r, a, lift) => { const p = on(Math.cos(a) * r, Math.sin(a) * r); return local(p, normal(p), lift); };
    for (let i = 0; i < uv.length / 2; i++) { const p = on(uv[2 * i], uv[2 * i + 1]); spots.setXYZ(i, ...local(p, normal(p), LIFT)); }
    spots.needsUpdate = true;
    basis.value.set(side[0], top[0], n[0], side[1], top[1], n[1], side[2], top[2], n[2]);

    const hoop = (r, thick, lift) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 32 }, (_, k) => V(rim(r, (k / 32) * Math.PI * 2, lift))), true), 72, thick, 8, true);
    const R = GATE_RADIUS, dark = [hoop(R + 0.08 * S, 0.085 * S, 0.02)], light = [], shine = [hoop(R + 0.01, 0.022 * S, 0.09 * S), hoop(R + 0.175 * S, 0.012 * S, 0.05 * S)], bulbs = [];
    for (let k = 0; k < CLAMPS; k++) {
      const a = ((k + 0.5) / CLAMPS) * Math.PI * 2, big = k % 2, at = on(Math.cos(a) * (R + 0.1 * S), Math.sin(a) * (R + 0.1 * S)), up = normal(at), out = add(rim(R + 0.3, a, 0), rim(R - 0.1, a, 0), -1);
      const away = norm(add(out, up, -dot(out, up)));
      const frame = new THREE.Matrix4().makeBasis(V(cross(away, up)), V(away), V(up)).scale(new THREE.Vector3(S, S, S)).setPosition(V(local(at, up, 0)));
      const box = (list, w, h, d, y, z) => list.push(new THREE.BoxGeometry(w, h, d).translate(0, y, z).applyMatrix4(frame));
      box(dark, big ? 0.34 : 0.24, 0.34, 0.16, 0.02, 0.05);
      box(light, big ? 0.24 : 0.15, big ? 0.46 : 0.26, 0.12, big ? 0.08 : 0.02, 0.12);
      box(bulbs, big ? 0.08 : 0.05, big ? 0.26 : 0.14, 0.03, big ? 0.08 : 0.02, 0.19);
      // A prong reaching in over the rim.
      if (big) light.push(new THREE.ConeGeometry(0.045, 0.24, 6).rotateZ(Math.PI).translate(0, -0.2, 0.13).applyMatrix4(frame));
    }
    [[collar, dark], [plates, light], [lines, shine], [lamps, bulbs]].forEach(([mesh, list]) => { if (mesh.geometry !== empty) mesh.geometry.dispose(); mesh.geometry = merge(list); for (const g of list) g.dispose(); });
    group.position.set(...pos);
  }

  let key = '', grown = 0, close = 0;
  const white = new THREE.Color('#ffffff');
  return {
    group, target, clear, screen,
    pos: null,
    ripple() { wave.value = 0; },
    /** pos: where it is, or null. seeing: is its live view being drawn? */
    update(pos, paired, tint, dt) {
      this.pos = pos;
      group.visible = !!pos;
      if (!pos) { key = ''; clear.value = 0; return; }
      const now = pos.map((v) => v.toFixed(2)).join();
      if (now !== key) { key = now; grown = 0; wave.value = 0; build(pos); }
      grown += (1 - grown) * Math.min(1, dt * 12);
      group.scale.setScalar(Math.max(0.01, grown));
      colour.value.set(tint);
      open.value += ((paired ? 1 : 0) - open.value) * Math.min(1, dt * 8);
      wave.value += dt;
      glowing.color.copy(colour.value).multiplyScalar(0.35 + 0.65 * open.value).lerp(white, 0.25 * open.value);
      lamp.color.copy(colour.value).lerp(white, Math.max(Math.exp(-wave.value * 4), open.value * (0.4 + 0.25 * Math.sin(time.value * 5))));
    },
    /** How clearly the other end should show from here, 0 to 1, easing in after both are open. */
    clarity(want, dt) { close += (want * open.value - close) * Math.min(1, dt * 10); clear.value = close; return close; },
    size(w, h, high) { if (target.width !== w || target.height !== h) target.setSize(w, h); tall.value = high; },
  };
}

export function createGates(scene, time) {
  const all = [0, 1].map(() => [0, 1].map(() => createGate(scene, time)));
  const through = new THREE.PerspectiveCamera(), frustum = new THREE.Frustum(), ball = new THREE.Sphere(new THREE.Vector3(), HALO), size = new THREE.Vector2(), view = new THREE.Matrix4(), flip = new THREE.Matrix4().makeScale(-1, 1, 1);
  return {
    update(players, me, dt) {
      all.forEach((pair, id) => pair.forEach((g, i) => { const gates = players[id]?.gates; g.update(gates?.[i], gates?.[0] && gates[1], gateColour(id === me, i), dt); }));
    },
    ripple(id) { for (const g of all[id]) g.ripple(); },
    /** Which of this player's portals is at p, or -1. */
    at: (id, p) => (all[id] ?? []).findIndex((g) => g.pos && Math.hypot(...add(g.pos, p, -1)) < GATE_RADIUS + 0.6),
    /** Run fn with the live views switched off, for pictures taken from anywhere but the player's own camera. */
    plain(fn) { const was = all.flat().map((g) => g.clear.value); for (const g of all.flat()) g.clear.value = 0; fn(); all.flat().forEach((g, i) => (g.clear.value = was[i])); },
    /**
     * Draw what shows through your nearest portal in sight. Only one is live at a time, so this costs at most one more
     * picture of the arena. hidden: things to leave out of it. fwd: the way you face.
     */
    draw(renderer, camera, me, fwd, hidden, dt) {
      const pair = all[me] ?? [], both = pair[0]?.pos && pair[1]?.pos;
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      renderer.getDrawingBufferSize(size);
      const range = pair.map((g) => {
        if (!both) return Infinity;
        ball.center.set(...g.pos);
        const from = add(camera.position.toArray(), g.pos, -1);
        return dot(from, normal(g.pos)) > 0 && frustum.intersectsSphere(ball) ? Math.hypot(...from) : Infinity;
      });
      const live = range[0] <= range[1] ? 0 : 1;
      pair.forEach((g, i) => {
        g.screen.value.copy(size);
        const want = i === live && range[i] < VIEW_RANGE ? 1 - THREE.MathUtils.smoothstep(range[i], VIEW_RANGE - 8, VIEW_RANGE) : 0;
        g.size(Math.ceil(size.x / 2), Math.ceil(size.y / 2), size.y);
        if (i !== live || range[i] === Infinity) { g.clarity(0, 1); return; }
        if (g.clarity(want, dt) < 0.02) return;
        // Going in at one and out of the other swaps "into the surface" for "out of the surface" and otherwise turns you
        // as gateTurn does. Shots fly the same way, so you hit what you see. That is a mirror image, so draw it flipped with an ordinary camera and flip it back.
        const from = g.pos, to = pair[1 - i].pos, map = gateWindow(from, to, fwd);
        const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(map);
        const move = new THREE.Matrix4().makeBasis(V(x), V(y), V(z)).setPosition(V(add(to, map(from), -1)));
        view.multiplyMatrices(move, camera.matrixWorld).multiply(flip);
        view.decompose(through.position, through.quaternion, through.scale);
        through.updateMatrixWorld();
        through.projectionMatrix.copy(camera.projectionMatrix);
        through.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
        const away = [...hidden, ...all.flat().map((o) => o.group)].filter((o) => o.visible);
        for (const o of away) o.visible = false;
        renderer.setRenderTarget(g.target);
        renderer.clear();
        renderer.render(scene, through);
        renderer.setRenderTarget(null);
        for (const o of away) o.visible = true;
      });
    },
  };
}
