// Everything drawn: arena, pads, portals, pickups, players, guns and effects. Reads game state and never changes it.
import * as THREE from 'three';
import { arenaGeometry } from './mesh.js';
import { healthKit, grenade, plasmaBall } from './models.js';
import { gunsmith, GUN_COLOURS } from './guns.js';
import { gladiator, pose as poseGladiator, arenaReflections } from './gladiators.js';
import { jet } from './puffs.js';
import { createEffects } from './effects.js';
import { createPortal, PORTAL } from './portal.js';
import { PADS, PAD_RADIUS, BOOSTS, PORTALS, padPoint, portalPoint, normal, field, project } from './arena.js';
import { add, mul, dot, cross, len, lerp, norm, flat } from './vec.js';
import { EYE, TICK, eye, feet } from './sim.js';
import { trace, WEAPONS, WEAPON_KEYS } from './game.js';

const FLOOR = '#d4512f', WALL = '#f0e2c8', ROOF = '#1b7f86', PAD = '#ffd23c', BOOST = '#c6ff4a';
// Lamps hang at mid-height so the floor and the roof are lit alike.
const LAMPS = [[12, 0, 0], [-12, 0, 0], [0, 0, 20], [0, 0, -20], [31, 0, 9], [-31, 0, -9]];
const V = (a) => new THREE.Vector3(...a);

const GLOWS = 4; // blasts and rockets that can light the arena at once
const arenaMaterial = () => new THREE.ShaderMaterial({
  uniforms: {
    floorC: { value: new THREE.Color(FLOOR) }, wallC: { value: new THREE.Color(WALL) }, roofC: { value: new THREE.Color(ROOF) },
    lamps: { value: LAMPS.map(V) }, glows: { value: Array.from({ length: GLOWS }, () => new THREE.Vector4()) },
  },
  vertexShader: `
    attribute float open; varying vec3 P, N; varying float O;
    void main() { P = position; N = normal; O = open; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform vec3 floorC, wallC, roofC, lamps[${LAMPS.length}]; uniform vec4 glows[${GLOWS}];
    varying vec3 P, N; varying float O;
    // Anti-aliased lines on world planes; an axis fades out where the surface faces along it.
    float lines(vec3 p, vec3 n, float gap, float w) {
      vec3 q = p / gap, f = fwidth(q) + 1e-4, d = abs(fract(q - 0.5) - 0.5) * gap;
      vec3 px = f * gap;
      vec3 l = (1.0 - smoothstep(vec3(w), vec3(w) + px * 1.5, d)) * min(vec3(1.0), 2.0 * w / px + 0.15);
      l *= 1.0 - smoothstep(0.8, 0.95, abs(n));
      return max(l.x, max(l.y, l.z));
    }
    void main() {
      vec3 n = normalize(N), v = normalize(cameraPosition - P);
      vec3 base = mix(wallC, floorC, smoothstep(0.35, 0.8, n.y));
      base = mix(base, roofC, smoothstep(0.35, 0.8, -n.y));
      vec3 cell = floor(P / 4.0) * step(abs(n), vec3(0.7));
      base *= 0.95 + 0.1 * fract(sin(dot(cell.xz, vec2(12.99, 78.23))) * 43758.5);
      vec3 light = vec3(0.34, 0.33, 0.36);
      float shine = 0.0;
      for (int i = 0; i < ${LAMPS.length}; i++) {
        vec3 l = lamps[i] - P; float r = length(l); l /= r;
        float a = 1.0 / (1.0 + r * r * 0.012);
        light += vec3(1.0, 0.95, 0.86) * a * max(dot(n, l) * 0.8 + 0.2, 0.0) * 0.8;
        shine += a * pow(max(dot(n, normalize(l + v)), 0.0), 60.0);
      }
      light *= mix(0.5, 1.0, clamp(O, 0.0, 1.0));
      for (int i = 0; i < ${GLOWS}; i++) {
        vec3 l = glows[i].xyz - P; float r2 = dot(l, l);
        light += vec3(1.0, 0.5, 0.16) * glows[i].w * max(dot(n, l) / sqrt(r2 + 0.01) * 0.8 + 0.2, 0.0) / (1.0 + r2 * 0.45);
      }
      vec3 c = base * light;
      c = mix(c, c * 0.5, lines(P, n, 4.0, 0.045) * 0.8);
      c = mix(c, c * 0.72, lines(P, n, 1.0, 0.012) * 0.45);
      c += shine * 0.16;
      // The seam: halfway between the two worlds.
      float seam = 1.0 - smoothstep(0.10, 0.10 + fwidth(P.y) * 1.5, abs(P.y));
      c = mix(c, vec3(1.0, 0.86, 0.42) * 1.15, seam);
      c = mix(c, vec3(0.42, 0.25, 0.22), 1.0 - exp(-distance(cameraPosition, P) * 0.007));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
});

function padMesh(pad) {
  const g = new THREE.Group(), p = padPoint(pad), up = normal(p);
  g.position.set(...p);
  g.quaternion.setFromUnitVectors(V([0, 1, 0]), V(up));
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(PAD_RADIUS, PAD_RADIUS + 0.25, 0.14, 40), new THREE.MeshBasicMaterial({ color: '#2a1c1a' }));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(PAD_RADIUS, 0.09, 10, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: PAD }));
  rim.position.y = 0.09;
  const core = new THREE.Mesh(new THREE.CircleGeometry(0.55, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: PAD }));
  core.position.y = 0.09;
  g.add(disc, rim, core);
  const rings = [0, 1, 2, 3].map(() => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(PAD_RADIUS * 0.8, 0.05, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: PAD, transparent: true, depthWrite: false }));
    g.add(r);
    return r;
  });
  // A thin hoop on the far side marks where this pad lands you.
  const q = project([pad.x, -pad.side * 6.5, pad.z], 5);
  const mark = new THREE.Mesh(new THREE.RingGeometry(PAD_RADIUS * 0.8, PAD_RADIUS * 0.92, 40), new THREE.MeshBasicMaterial({ color: PAD, transparent: true, opacity: 0.75 }));
  mark.position.set(...add(q, normal(q), 0.04));
  mark.quaternion.setFromUnitVectors(V([0, 0, 1]), V(normal(q)));
  return { group: g, mark, rings };
}

/** A forward pad: a dark plate with arrows running the way it throws you. */
function boostMesh(pad) {
  const p = padPoint(pad), up = normal(p), ahead = norm(flat(pad.dir, up)), g = new THREE.Group(), LONG = 2.9, WIDE = 2.3;
  g.position.set(...p);
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(cross(ahead, up)), V(up), V(mul(ahead, -1))));
  const box = (w, h, d, colour, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: colour })); m.position.set(x, y, z); g.add(m); };
  box(WIDE, 0.14, LONG, '#2a1c1a', 0, 0, 0);
  for (const x of [-1, 1]) box(0.09, 0.1, LONG, BOOST, (x * WIDE) / 2, 0.06, 0);
  const arrow = new THREE.Shape([[-0.8, -0.35], [0, 0.3], [0.8, -0.35], [0.8, 0], [0, 0.65], [-0.8, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  const flat3 = new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2);
  const arrows = [0.85, 0, -0.85].map((z) => {
    const m = new THREE.Mesh(flat3, new THREE.MeshBasicMaterial({ color: BOOST, transparent: true }));
    m.position.set(0, 0.09, z + 0.15);
    g.add(m);
    return m.material;
  });
  return { group: g, arrows };
}

// You, then your opponent, whichever characters you are.
const TEAM = [{ paint: '#f3ead6', suit: '#1d4aa3', glow: PAD }, { paint: '#7a3df0', suit: '#2a1f52', glow: '#7dffb0' }];
const HOLD = { machine: [0.2, -0.17, -0.5], rocket: [0.23, -0.22, -0.6], sniper: [0.18, -0.17, -0.5], grenade: [0.2, -0.17, -0.5], shotgun: [0.2, -0.17, -0.5], plasma: [0.21, -0.18, -0.52] }, HELD_SCALE = 0.72, HELD_FOV = 55;
const KICK = { machine: 0.025, rocket: 0.13, grenade: 0.09, sniper: 0.16, shotgun: 0.17, plasma: 0.035 };

function pickupMesh(item, gun) {
  const g = new THREE.Group(), up = normal(item.pos), health = item.kind === 'health';
  g.position.set(...item.pos);
  g.quaternion.setFromUnitVectors(V([0, 1, 0]), V(up));
  const colour = health ? '#ffffff' : GUN_COLOURS[item.kind];
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.1, 6), new THREE.MeshBasicMaterial({ color: '#2a1c1a' }));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.045, 8, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 6), new THREE.MeshBasicMaterial({ color: colour }));
  rim.position.y = 0.08;
  const model = health ? healthKit() : gun(item.kind);
  model.scale.setScalar(health ? 1.15 : 1.8);
  g.add(base, rim, model);
  return { group: g, model, rim };
}

export function createView(canvas, w0) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.autoClear = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(75, 1, 0.05, 200);
  const light = () => new THREE.HemisphereLight('#fff4e0', '#8a6a60', 2.4);
  const arena = arenaMaterial();
  scene.add(new THREE.Mesh(arenaGeometry(), arena), light());
  for (const l of LAMPS) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16), new THREE.MeshBasicMaterial({ color: '#fff4d8' }));
    m.position.set(...l);
    scene.add(m);
  }
  const pads = PADS.map(padMesh);
  for (const p of pads) scene.add(p.group, p.mark);
  const boosts = BOOSTS.map(boostMesh);
  for (const b of boosts) scene.add(b.group);
  const clock = { value: 0 }, portals = PORTALS.map((_, i) => createPortal(i, clock));
  for (const p of portals) scene.add(p.group);
  /** Set off a wave on the portal nearest p. */
  const ripple = (p) => portals[p[0] > 0 ? 0 : 1].ripple(p);
  const reflections = arenaReflections(renderer), gun = gunsmith(reflections), fighters = new Map();
  const pickups = w0.pickups.map((item) => pickupMesh(item, gun));
  for (const p of pickups) scene.add(p.group);
  /** The model for a side and a character, built the first time it is needed. */
  function fighter(side, look) {
    const key = side + look;
    if (!fighters.has(key)) {
      const body = gladiator(look, TEAM[side], reflections), group = new THREE.Group(), guns = Object.fromEntries(WEAPON_KEYS.map((k) => [k, gun(k)]));
      group.add(body.root);
      body.hands.add(...Object.values(guns));
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color: '#1a0f0d', transparent: true, opacity: 0.35, depthWrite: false }));
      scene.add(group, shadow);
      fighters.set(key, { body, group, guns, shadow });
    }
    return fighters.get(key);
  }
  const shots = new Map(), fx = createEffects(scene);
  function rocket() {
    const g = gun('rocketShot'), flame = jet(0.05, 0.75);
    flame.position.z = 0.17;
    g.add(flame);
    g.userData.flame = flame.userData.time;
    return g;
  }

  // Your own gun is drawn last in a scene of its own, so it never pokes into a wall. The rig turns with your view,
  // so the arena's reflections slide over the metal as you look around.
  const handScene = new THREE.Scene(), handCam = new THREE.PerspectiveCamera(HELD_FOV, 1, 0.01, 10), rig = new THREE.Group(), held = {};
  rig.add(light());
  handScene.add(rig);
  for (const k of WEAPON_KEYS) { held[k] = gun(k); held[k].scale.setScalar(HELD_SCALE); rig.add(held[k]); }
  const spins = []; // for each player: how far their gun's moving part has turned, and has still to turn
  /** Turn a gun's barrels or drum. The machine gun runs down after firing; the grenade drum clicks round once a shot. */
  function turnGun(g, id) { if (g.userData.spin) g.userData.spin.rotation.z = spins[id]?.angle ?? 0; }
  function runSpins(dt) { for (const s of spins) if (s) { const k = 1 - Math.exp(-dt * s.pace), by = s.left * k; s.angle += by; s.left -= by; } }
  let kick = 0, sway = 0, raise = 0, inHand = '', zoomed = 1, muzzle = [0, 0, 0];

  const aim = (obj, right, up, back) => obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(right), V(up), V(back)));

  function drawFighter(f, p, pose, time, dt) {
    f.group.visible = f.shadow.visible = true;
    const { up, fwd } = pose, size = p.s.size, foot = add(pose.eye, up, -EYE * size);
    f.group.position.set(...foot);
    f.group.scale.setScalar(size);
    f.shadow.scale.setScalar(size);
    aim(f.group, cross(fwd, up), up, mul(fwd, -1));
    for (const k of WEAPON_KEYS) f.guns[k].visible = k === p.weapon;
    turnGun(f.guns[p.weapon], p.id);
    const along = flat(p.s.vel, up), speed = len(along), way = speed > 0.01 ? [dot(along, cross(fwd, up)) / speed, -dot(along, fwd) / speed] : [0, -1];
    poseGladiator(f.body, time, dt / Math.sqrt(size), { speed, way, grounded: p.s.mode === 'ground', pitch: pose.pitch, weapon: p.weapon });
    const s = project(foot, 4), n = normal(s);
    f.shadow.position.set(...add(s, n, 0.03));
    f.shadow.quaternion.setFromUnitVectors(V([0, 0, 1]), V(n));
  }

  /** poses[i] is player i blended between ticks. behind: metres from the eye to the third-person camera. Returns where the crosshair belongs, in pixels from centre. */
  function render(w, poses, time, dt, { me = 0, alpha = 1, third = false, fov = 75, zoom = false, behind = 4.5 } = {}) {
    const cw = canvas.clientWidth, ch = canvas.clientHeight, size = renderer.getSize(new THREE.Vector2());
    if (size.x !== cw || size.y !== ch) renderer.setSize(cw, ch, false);
    zoomed += ((zoom ? 0.28 : 1) - zoomed) * Math.min(1, dt * 18);
    camera.aspect = handCam.aspect = cw / ch;
    camera.fov = fov * zoomed;
    camera.updateProjectionMatrix();
    handCam.updateProjectionMatrix();

    const mine = w.players[me], pose = poses[me], { up, fwd, pitch } = pose, right = cross(fwd, up);
    const dir = add(mul(fwd, Math.cos(pitch)), up, Math.sin(pitch)), top = add(mul(up, Math.cos(pitch)), fwd, -Math.sin(pitch));
    let cam = pose.eye;
    const outside = third || mine.dead > 0;
    if (outside) {
      const back = norm(add(add(mul(dir, -1), top, 0.22), right, 0.12));
      for (let d = 0; d < behind && field(add(cam, back, 0.15)) > 0.3; d += 0.15) cam = add(cam, back, 0.15);
    }
    camera.position.set(...cam);
    aim(camera, right, top, mul(dir, -1));
    camera.updateMatrixWorld();

    clock.value = time;
    runSpins(dt);
    for (const f of fighters.values()) f.group.visible = f.shadow.visible = false;
    for (const p of w.players) if (!p.dead && (p.id !== me || third)) drawFighter(fighter(p.id === me ? 0 : 1, p.look), p, poses[p.id], time + p.id, dt);
    for (const p of pads) p.rings.forEach((r, i) => {
      const t = (time * 0.7 + i / 4) % 1;
      r.position.y = 0.15 + t * t * 4.5;
      r.scale.setScalar(1 - t * 0.35);
      r.material.opacity = (1 - t) * 0.9;
    });
    for (const b of boosts) b.arrows.forEach((m, i) => (m.opacity = 0.25 + 0.75 * Math.max(0, Math.sin(time * 7 - i * 1.1)) ** 2));
    pickups.forEach((p, i) => {
      const ready = !w.pickups[i].wait;
      p.model.visible = p.rim.visible = ready;
      p.model.position.y = 0.85 + Math.sin(time * 2.2 + i) * 0.1;
      p.model.rotation.y = time * 1.6 + i;
    });

    const flying = [...w.rockets, ...w.grenades];
    for (const [id, m] of shots) if (!flying.some((r) => r.id === id)) { scene.remove(m); shots.delete(id); }
    for (const r of flying) {
      let m = shots.get(r.id);
      const lobbed = r.fuse !== undefined;
      if (!m) { m = lobbed ? grenade() : r.ball ? plasmaBall(WEAPONS.plasma.balls[r.ball - 1].radius) : rocket(); if (!r.ball) m.scale.setScalar(1.25); m.userData.puff = 0.07; m.userData.from = r.pos; shots.set(r.id, m); scene.add(m); }
      const at = add(r.pos, r.vel, (alpha - 1) * TICK);
      m.position.set(...at);
      if (lobbed) { m.rotateX(dt * len(r.vel) * 0.8); m.rotateZ(dt * 2); }
      else m.lookAt(...add(at, r.vel, -1));
      if (r.ball) m.scale.setScalar(1 + Math.sin(time * 40 + r.id) * 0.07);
      else if (lobbed) { if ((m.userData.puff -= dt) <= 0 && dt) { m.userData.puff = 0.05; fx.smoke(at, 0.6); } }
      else {
        const tail = add(at, norm(r.vel), -0.7), { from } = m.userData;
        m.userData.flame.value += dt;
        // Start where the rocket left the gun, and don't draw a line across the map when a portal carries it.
        if (len(add(tail, from, -1)) < 4) { if (dt && dot(add(tail, from, -1), r.vel) > 0) { fx.trail(from, tail, cam); m.userData.from = tail; } }
        else m.userData.from = tail;
      }
    }
    fx.update(dt, camera.position);
    const glows = fx.glows(w.rockets.filter((r) => !r.ball).map((r) => r.pos), GLOWS);
    arena.uniforms.glows.value.forEach((u, i) => (glows[i] ? u.set(...glows[i][0], glows[i][1]) : u.set(0, 0, 0, 0)));

    portals.forEach((p) => p.draw(renderer, scene, camera, portals, dt));
    renderer.clear();
    renderer.render(scene, camera);

    kick *= Math.exp(-dt * 12);
    if (inHand !== mine.weapon) { inHand = mine.weapon; raise = 1; }
    raise = Math.max(0, raise - dt * 5);
    const pace = mine.s.mode === 'ground' ? len(mine.s.vel) : 0;
    sway += dt * pace * 0.9;
    const h = HOLD[mine.weapon], narrow = Math.min(1, camera.aspect);
    for (const k of WEAPON_KEYS) held[k].visible = k === mine.weapon;
    const g = held[mine.weapon];
    turnGun(g, me);
    rig.quaternion.copy(camera.quaternion);
    handCam.quaternion.copy(camera.quaternion);
    g.position.set(h[0] * narrow + Math.sin(sway) * 0.006, h[1] - raise * 0.2 - Math.abs(Math.cos(sway)) * 0.006, h[2] + kick);
    g.rotation.set(kick * 0.8 - raise * 0.6, 0.03, 0);
    // The hand camera is narrower than the world camera, so spread the muzzle to match on screen.
    const spread = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((HELD_FOV * Math.PI) / 360);
    muzzle = [h[0] * narrow * spread, (h[1] + 0.03) * spread, h[2] - g.userData.muzzle * HELD_SCALE];
    if (!outside && zoomed > 0.8) { renderer.clearDepth(); renderer.render(handScene, handCam); }

    if (!third) return [0, 0];
    const hit = trace(w, pose.eye, dir, mine), v = V(add(pose.eye, dir, hit.t)).project(camera);
    return [(v.x * cw) / 2, (-v.y * ch) / 2];
  }

  /** Where shots should appear to leave from. */
  function muzzleOf(p, me, third) {
    const s = p.s, right = cross(s.fwd, s.up);
    const dir = add(mul(s.fwd, Math.cos(s.pitch)), s.up, Math.sin(s.pitch)), top = add(mul(s.up, Math.cos(s.pitch)), s.fwd, -Math.sin(s.pitch));
    const from = eye(s), k = s.size;
    if (p.id === me && !third) return add(add(add(from, right, muzzle[0]), top, muzzle[1]), dir, -muzzle[2]);
    return add(add(add(from, right, 0.13 * k), s.up, -0.3 * k), dir, 0.9 * k);
  }

  function show(event, w, { me = 0, third = false } = {}) {
    const team = (id) => TEAM[id === me ? 0 : 1];
    if (event.type === 'shot') {
      const p = w.players[event.who], own = event.who === me && !third, m = muzzleOf(p, me, third);
      const { step } = held[event.weapon].userData, spin = (spins[event.who] ??= { angle: 0, left: 0, pace: 1 });
      if (step) Object.assign(spin, { left: spin.left + step, pace: 12 }); // on to the next chamber
      else if (event.weapon === 'machine') Object.assign(spin, { left: Math.min(spin.left + 3, 9), pace: 3.5 });
      if (event.who === me) kick = Math.max(kick, KICK[event.weapon] * (event.ball ?? 1));
      if (!own || zoomed > 0.8) fx.flash(m, GUN_COLOURS[event.weapon], own ? 0.045 : 0.16);
      const many = event.paths?.length > 1;
      for (const { to, hit, via } of event.paths ?? []) {
        for (const [a, b] of via ? [[m, via[0]], [via[1], to]] : [[m, to]]) {
          if (event.weapon === 'sniper') fx.beam(a, b, '#cdb0ff', 0.05, 0.7);
          else fx.beam(a, b, '#fff0b0', many ? 0.01 : 0.014, many ? 0.1 : 0.07);
        }
        if (via) for (const p of via) ripple(p);
        if (hit === null) fx.sparks(add(to, normal(to), 0.05), '#fff0c8', event.weapon === 'sniper' ? 12 : many ? 2 : 4);
        else fx.sparks(to, team(hit).paint, many ? 2 : 6, 3);
      }
    }
    if (event.type === 'explode') { if (event.ball) fx.plasma(event.pos, GUN_COLOURS.plasma, WEAPONS.plasma.balls[event.ball - 1].splash); else fx.explosion(event.pos); }
    if (event.type === 'double' && !(event.who === me && !third)) { const { s } = w.players[event.who]; fx.burst(feet(s), '#ffffff', 0.9 * s.size); }
    if (event.type === 'warp') for (const p of [event.from, event.pos]) { ripple(p); fx.sparks(p, '#a9dcff', 10, 4, 0.08); }
    if (event.type === 'portal') PORTALS.forEach((_, i) => { ripple(portalPoint(i)); const q = portalPoint(i); fx.sparks(add(q, normal(q), 0.6), '#a9dcff', 22, 6, 0.1); fx.burst(add(q, normal(q), 0.4), PORTAL, 2.4); });
    if (event.type === 'kill') { fx.sparks(event.pos, team(event.who).paint, 40, 7, 0.2); fx.sparks(event.pos, team(event.who).glow, 14, 6, 0.12); }
  }
  return { render, show };
}

/** Blend two simulation snapshots for display. */
export function blend(a, b, t) {
  const up = norm(lerp(a.up, b.up, t));
  return { eye: lerp(a.eye, b.eye, t), up, fwd: norm(flat(lerp(a.fwd, b.fwd, t), up)), pitch: b.pitch };
}
