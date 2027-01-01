// Everything drawn: arena, pads, portals, pickups, players, guns and effects. Reads game state and never changes it.
import * as THREE from 'three';
import { arenaGeometry } from './mesh.js';
import { healthKit, grenade, plasmaBall } from './models.js';
import { gunsmith, GUN_COLOURS } from './guns.js';
import { industrialReflections } from './finish.js';
import { createDeaths, deathBy } from './deaths.js';
import { gladiator, walk, pose as poseGladiator, arenaReflections } from './gladiators.js';
import { jet } from './puffs.js';
import { createEffects } from './effects.js';
import { createArrivals } from './arrivals.js';
import { createMarks } from './marks.js';
import { createPortal, PORTAL } from './portal.js';
import { createGates, gateColour } from './gates.js';
import { MAP, CURVE, PADS, PAD_RADIUS, BOOSTS, PORTALS, padPoint, portalPoint, normal, field, project } from './arena.js';
import { add, mul, dot, cross, len, lerp, norm, flat } from './vec.js';
import { EYE, TICK, eye, feet } from './sim.js';
import { LOOKS, arenaMaterials } from './looks.js';
import { weather } from './industrial.js';
import { trace, ballRadius, isMissile, DROP_STAY, WEAPONS, WEAPON_KEYS } from './game.js';

const PAD = '#ffd23c', BOOST = '#c6ff4a';
// Lamps hang at mid-height so the floor and the roof are lit alike.
const LAMPS = [[12, 0, 0], [-12, 0, 0], [0, 0, 20], [0, 0, -20], [31, 0, 9], [-31, 0, -9]];
const V = (a) => new THREE.Vector3(...a);

const GLOWS = 4; // blasts and rockets that can light the arena at once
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
const FINE_TEAM = [{ paint: '#9c927b', suit: '#15233f', glow: '#ffa51e', rim: '#7fa6cc' }, { paint: '#402183', suit: '#191428', glow: '#b026ff', rim: '#a020ff', neon: '#9d1cff' }];
export const TEAM = [{ paint: '#f3ead6', suit: '#1d4aa3', glow: PAD }, { paint: '#7a3df0', suit: '#2a1f52', glow: '#7dffb0' }];
const HOLD = { machine: [0.2, -0.17, -0.5], rocket: [0.23, -0.22, -0.6], sniper: [0.18, -0.17, -0.5], grenade: [0.2, -0.17, -0.5], shotgun: [0.2, -0.17, -0.5], plasma: [0.21, -0.18, -0.52], gate: [0.2, -0.18, -0.48] }, HELD_SCALE = 0.72, HELD_FOV = 55;
export const ZOOM = 1.4; // how much bigger everything looks while zoomed in
const KICK = { machine: 0.025, rocket: 0.13, grenade: 0.09, sniper: 0.16, shotgun: 0.17, plasma: 0.035, gate: 0.05 };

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

/** A gun left by someone who died: a ring on the surface, with the gun floating over it, clear of the body. */
function dropMesh({ kind, pos }, gun) {
  const g = new THREE.Group(), model = gun(kind);
  g.position.set(...pos);
  g.quaternion.setFromUnitVectors(V([0, 1, 0]), V(normal(pos)));
  const rim = new THREE.Mesh(DROP_RING, new THREE.MeshBasicMaterial({ color: GUN_COLOURS[kind], transparent: true, opacity: 0.85 }));
  rim.position.y = 0.05;
  model.scale.setScalar(1.5);
  g.add(rim, model);
  return { group: g, model, rim };
}
const DROP_RING = new THREE.TorusGeometry(0.5, 0.03, 6, 28).rotateX(Math.PI / 2);
const BALL = new THREE.SphereGeometry(1, 16, 12), WARN = 0.42; // seconds a rocket flashes red for before it splits, three times
const FALL = 0.35, BLINK = 5; // seconds a dropped gun falls for, and blinks before it goes

/** fine: try out the new surfaces on characters. */
export function createView(canvas, w0, { fine: FINE = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.autoClear = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(75, 1, 0.05, 200);
  const hemis = [], light = () => { const l = new THREE.HemisphereLight('#fff4e0', '#8a6a60', 2.4); hemis.push(l); return l; };
  const arena = arenaMaterials(LAMPS, GLOWS), shell = new THREE.Mesh(undefined, arena.materials.stripes), bulb = new THREE.MeshBasicMaterial(), bulbs = [], dirt = { value: 0 };
  scene.add(shell, light());
  for (const l of LAMPS) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16), bulb);
    m.position.set(...l);
    scene.add(m);
    bulbs.push(m);
  }
  const pads = PADS.map(padMesh);
  for (const p of pads) scene.add(p.group, p.mark);
  const boosts = BOOSTS.map(boostMesh);
  for (const b of boosts) scene.add(b.group);
  const clock = { value: 0 }, shapes = {}; // what is moulded to each map, made when first needed
  let portals = [], drawn = null;
  /** Put up the walls and portals of the map being played. */
  function shape() {
    drawn = MAP;
    arena.curve.value = CURVE;
    shapes[MAP] ??= { walls: arenaGeometry(), portals: PORTALS.map((_, i) => createPortal(i, clock)) };
    for (const p of portals) scene.remove(p.group);
    shell.geometry = shapes[MAP].walls;
    ({ portals } = shapes[MAP]);
    for (const p of portals) scene.add(p.group);
  }
  shape();
  const gates = createGates(scene, clock), marks = createMarks(scene);
  let match = null;
  /** Set off a wave on the wall portal nearest p. */
  const ripple = (p) => portals[p[0] > 0 ? 0 : 1].ripple(p);
  /** A player's shot goes through a portal at p, theirs or a wall one. Returns its colour. */
  function pass(id, p, me) {
    const i = gates.at(id, p);
    if (i < 0) { ripple(p); return '#a9dcff'; }
    gates.ripple(id);
    return gateColour(id === me, i);
  }
  let room;
  const reflections = arenaReflections(renderer), gun = gunsmith(reflections), fighters = new Map();
  const pickups = w0.pickups.map((item) => pickupMesh(item, gun));
  for (const p of pickups) scene.add(p.group);
  const drops = new Map(); // by id
  /** Take away the dropped guns that are not in the list. */
  const tidy = (list) => { for (const [id, d] of drops) if (!list.some((o) => o.id === id)) { scene.remove(d.group); d.rim.material.dispose(); drops.delete(id); } };
  /** A character in a side's colours, who can get dirty. */
  function character(look, side) {
    if (FINE) return gladiator(look, FINE_TEAM[side], (room ??= industrialReflections(renderer)), true);
    const body = gladiator(look, TEAM[side], reflections), seen = new Set();
    body.root.traverse(({ material: m }) => { if (m?.isMeshStandardMaterial && !seen.has(m)) { seen.add(m); weather(m, dirt); } });
    return body;
  }
  /** The model for a side and a character, built the first time it is needed. */
  function fighter(side, look) {
    const key = side + look;
    if (!fighters.has(key)) {
      const body = character(look, side), group = new THREE.Group(), guns = Object.fromEntries(WEAPON_KEYS.map((k) => [k, gun(k)]));
      shine(side, body);
      relight(body.root);
      group.add(body.root);
      body.hands.add(...Object.values(guns));
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color: '#1a0f0d', transparent: true, opacity: 0.35, depthWrite: false }));
      if (FINE) { // soft at the edge, dark under the feet
        const g = new THREE.CircleGeometry(0.8, 32); shadow.geometry = g;
        shadow.material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 q; void main() { q = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 q; void main() { float d = length(q); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.8 * pow(max(1.0 - d, 0.0), 1.4)); }' });
      }
      const flames = [0, 1].map(() => { const m = jet(0.075, 0.8); m.visible = false; return m; });
      scene.add(group, shadow, ...flames);
      fighters.set(key, { body, group, guns, shadow, flames });
    }
    return fighters.get(key);
  }
  const stood = []; // where each player was last seen alive
  let blast = null;
  /** Leave a body where a player died. */
  function leaveBody({ who, by, weapon, drop }, w, me) {
    const p = w.players[who], { s } = p, side = who === me ? 0 : 1, size = s.size, last = stood[who];
    const at = last && len(add(last.eye, eye(s), -1)) < 2 ? last : { eye: eye(s), up: s.up, fwd: s.fwd, pitch: s.pitch };
    const group = new THREE.Group(), body = character(p.look, side), held = gun(p.weapon), old = fighters.get(side + p.look);
    shine(side, body); relight(body.root); relight(held);
    group.add(body.root); body.hands.add(held);
    group.position.set(...add(at.eye, at.up, -EYE * size)); group.scale.setScalar(size);
    aim(group, cross(at.fwd, at.up), at.up, mul(at.fwd, -1));
    if (old) for (const k of ['run', 'air', 'stride', 'way']) body[k] = old.body[k];
    const speed = len(s.vel);
    poseGladiator(body, 0, 0, { speed, grounded: s.mode === 'ground', pitch: at.pitch, weapon: p.weapon });
    const away = flat(add(s.pos, w.players[by].s.pos, -1), at.up);
    const kind = deathBy(weapon);
    deaths.add(kind, who, { group, body, gun: held }, { look: p.look, size, up: at.up, fwd: at.fwd, vel: mul(s.vel, Math.min(1, 11 / (speed + 0.01))), push: norm(by === who || len(away) < 0.1 ? mul(at.fwd, -1) : away), blast: kind === 'bits' ? blast : null, kept: !!drop });
  }
  let style = LOOKS.stripes;
  /** Your opponent's armour and suit shine a little in a dark arena. */
  function shine(side, body) {
    if (FINE) return; // the rim of light does this job
    body.root.traverse((o) => { if (side && (o.name === 'paint' || o.name === 'suit') && o.material) o.material.emissive.set(TEAM[side].paint).multiplyScalar(style.rival); });
  }
  // A look with a material of its own is slow on a weak graphics chip. If most pictures take longer than 1/45 s, give up
  // the reflections, then sharpness, a step at a time. Choosing a look starts again from the best.
  const sharp = Math.min(devicePixelRatio, 2), STEPS = [[1, sharp], [0, sharp], [0, Math.min(sharp, 1)], [0, Math.min(sharp, 1) * 0.75]];
  let ease = 0, late = 0, frames = 0, spent = 0, before = 0;
  function easeTo(n) { ease = n; late = frames = spent = 0; arena.rich.value = STEPS[n][0]; if (renderer.getPixelRatio() !== STEPS[n][1]) renderer.setPixelRatio(STEPS[n][1]); }
  function keepUp() {
    const now = performance.now(), gap = now - before;
    before = now;
    if (!style.material || ease === STEPS.length - 1 || gap > 1500) return; // a longer gap is a hidden tab or a pause
    frames++;
    spent += gap;
    if (gap > 1000 / 45) late++;
    if (spent < 3000) return;
    if (late > frames / 2) easeTo(ease + 1); // most of them, so that one hitch doesn't count
    else late = frames = spent = 0;
  }
  /** Change how the arena looks, at any time. */
  function setLook(key) {
    style = LOOKS[key];
    shell.material = arena.materials[key];
    bulb.color.set(style.lamp);
    for (const m of bulbs) m.scale.setScalar(style.bulb ?? 1);
    dirt.value = style.dirt ?? 0;
    easeTo(0);
    setBright(arena.bright.value);
    for (const [k, f] of fighters) shine(+k[0], f.body);
  }
  /** Set what shiny things under `root` reflect to the current brightness. */
  function relight(root) {
    root.traverse((o) => { const m = o.material; if (m?.envMap) m.envMapIntensity = (m.userData.shine ??= m.envMapIntensity) * soft; });
  }
  let soft = 1;
  /** Lighting: 1 is normal. Players and guns change by less than the arena, so nobody can hide in the dark. */
  function setBright(k) {
    arena.bright.value = k;
    soft = (1 + (k - 1) * 0.6) * (style.figures ?? 1);
    for (const h of hemis) h.intensity = 2.4 * soft;
    relight(scene);
    relight(handScene);
  }
  const shots = new Map(), fx = createEffects(scene), arrivals = createArrivals(scene, fx), moves = new Map(); // moves: spawns and trips to show once the player is seen there
  const deaths = createDeaths(scene, fx);
  function rocket() {
    const g = gun('rocketShot'), flame = jet(0.05, 0.75);
    flame.position.z = 0.17;
    g.add(flame);
    g.userData.flame = flame.userData.time;
    // Lit in flashes just before it splits into missiles: a red glow, brighter in the middle.
    const alarm = new THREE.Group(), glow = (color, opacity) => new THREE.Mesh(BALL, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })).translateZ(-0.1);
    alarm.add(glow('#ff1a10', 0.45), glow('#ff3020', 0.95));
    alarm.children.forEach((m, i) => m.scale.setScalar([0.42, 0.24][i]));
    alarm.visible = false;
    g.add(alarm); g.userData.alarm = alarm;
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
  let kick = 0, sway = 0, raise = 0, inHand = '', zoomed = 1, distance = 3, muzzle = [0, 0, 0];

  const steps = []; // players whose foot came down in the last frame drawn
  const burning = {}; // seconds each player's jump-jets have left to burn
  const JET = 0.34;
  const aim = (obj, right, up, back) => obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(right), V(up), V(back)));

  const LOWER = 0.11, RAISE = 0.17; // seconds; together about as long as a swap stops you firing
  /** Swap the gun a character holds: the old one goes down, then the new one comes up. */
  function swapGun(f, weapon, time, dt) {
    if (!(Math.abs(time - f.drawn) < 0.3)) { f.holds = weapon; f.dip = 0; } // just come into view
    f.drawn = time;
    if (f.holds === weapon) f.dip = Math.max(0, f.dip - dt / RAISE);
    else if ((f.dip += dt / LOWER) >= 1) { f.dip = 1; f.holds = weapon; }
    for (const k of WEAPON_KEYS) f.guns[k].visible = k === f.holds;
  }
  function drawFighter(f, p, pose, time, dt) {
    f.group.visible = f.shadow.visible = true;
    const { up, fwd } = pose, size = p.s.size, foot = add(pose.eye, up, -EYE * size);
    f.group.position.set(...foot);
    f.group.scale.setScalar(size);
    f.shadow.scale.setScalar(size);
    aim(f.group, cross(fwd, up), up, mul(fwd, -1));
    swapGun(f, p.weapon, time, dt);
    turnGun(f.guns[f.holds], p.id);
    const along = flat(p.s.vel, up), speed = len(along), way = speed > 0.01 ? [dot(along, cross(fwd, up)) / speed, -dot(along, fwd) / speed] : [0, -1];
    const stepped = poseGladiator(f.body, time, dt / Math.sqrt(size), { speed, way, grounded: p.s.mode === 'ground', pitch: pose.pitch, weapon: f.holds, dip: f.dip });
    if (stepped) steps.push(p.id);
    const left = p.s.mode === 'ground' ? 0 : burning[p.id] ?? 0;
    if (left > 0) {
      f.group.updateMatrixWorld(true);
      f.flames.forEach((m, i) => {
        f.body.bones[i ? 'footR' : 'footL'].getWorldPosition(m.position);
        m.position.addScaledVector(V(up), -0.06 * size);
        m.quaternion.setFromUnitVectors(V([0, 0, 1]), V(mul(up, -1)));
        m.scale.set(size, size, size * (0.35 + 0.65 * Math.min(1, left / (JET * 0.6))));
        m.userData.time.value += dt;
        m.visible = true;
        if (dt) for (let k = 0; k < 2; k++) fx.thrust(m.position.toArray(), mul(up, -1));
      });
    }
    const s = project(foot, 4), n = normal(s);
    f.shadow.position.set(...add(s, n, 0.03));
    f.shadow.quaternion.setFromUnitVectors(V([0, 0, 1]), V(n));
  }

  // The view from the side: outside the arena, looking north through its near wall, which can't be seen from behind.
  // Both sides of the fight stay in the picture, floor at the bottom and roof at the top.
  const SIDE_FOV = 35, SIDE_ROOM = [4, 13.5]; // metres kept clear around each player, across, and up: enough for the roof to show below the logo
  let stand = null;
  function fromSide(poses, dt) {
    const up = Math.tan((SIDE_FOV * Math.PI) / 360), across = up * camera.aspect, xs = poses.map((p) => p.eye[0]);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const z = Math.min(120, Math.max(36, ...poses.map(({ eye: e }) => e[2] + Math.max(SIDE_ROOM[1] / up, (Math.abs(e[0] - x) + SIDE_ROOM[0]) / across))));
    stand = stand ? lerp(stand, [x, 0, z], 1 - Math.exp(-dt * 1.6)) : [x, 0, z];
    return stand;
  }

  const ARRIVE = 0.2; // seconds
  /** An online opponent is drawn a moment late, so a spawn or trip is shown when they are first drawn in the new place. */
  function showMoves(w, poses, me, seen, dt) {
    for (const [id, m] of moves) {
      const p = w.players[id], to = poses[id];
      m.age += dt;
      if (p.dead || (m.from && len(add(to.eye, m.from.eye, -1)) < 3 && m.age < ARRIVE)) continue;
      moves.delete(id);
      const spot = (pose) => [add(pose.eye, pose.up, -EYE * p.s.size), pose.up, p.s.size, m.colour];
      arrivals.add(...spot(to), { inside: id === me && !seen });
      if (m.from && m.trip) arrivals.add(...spot(m.from), { leaving: true });
    }
  }

  /** poses[i] is player i blended between ticks. behind: metres from the eye to the third-person camera. Returns where the crosshair belongs, in pixels from centre. */
  function render(w, poses, time, dt, { me = 0, alpha = 1, third = false, fov = 90, zoom = false, behind = 3, aside = false, split = Infinity } = {}) {
    keepUp();
    const cw = canvas.clientWidth, ch = canvas.clientHeight, size = renderer.getSize(new THREE.Vector2());
    if (size.x !== cw || size.y !== ch) renderer.setSize(cw, ch, false);
    zoomed += ((zoom ? ZOOM : 1) - zoomed) * Math.min(1, dt * 18);
    distance = third ? distance + (behind - distance) * Math.min(1, dt * 14) : 0.6; // glides, and pulls out from your eyes
    camera.aspect = handCam.aspect = cw / ch;
    camera.fov = aside ? SIDE_FOV : (Math.atan(Math.tan((fov * Math.PI) / 360) / zoomed) * 360) / Math.PI;
    if (aside) camera.setViewOffset(cw, ch, 0, -ch * 0.07, cw, ch); // a little lower, midway between the logo and the button
    else if (camera.view) { camera.clearViewOffset(); stand = null; }
    camera.updateProjectionMatrix();
    handCam.updateProjectionMatrix();

    const mine = w.players[me], pose = poses[me], { up, fwd, pitch } = pose, right = cross(fwd, up);
    const dir = add(mul(fwd, Math.cos(pitch)), up, Math.sin(pitch)), top = add(mul(up, Math.cos(pitch)), fwd, -Math.sin(pitch));
    let cam = pose.eye;
    const outside = third || mine.dead > 0;
    if (aside) cam = fromSide(poses, dt);
    else if (outside) {
      const back = norm(add(add(mul(dir, -1), top, 0.22), right, 0.22));
      for (let d = 0; d < (third ? distance : behind) && field(add(cam, back, 0.15)) > 0.3; d += 0.15) cam = add(cam, back, 0.15);
    }
    camera.position.set(...cam);
    // While you are dead, the camera turns to watch what became of you.
    const body = mine.dead > 0 && deaths.of(me);
    if (aside) camera.quaternion.identity();
    else if (body) {
      const to = norm(lerp(dir, norm(add(body.focus, cam, -1)), 1 - Math.exp(-body.age * 5))), side = norm(cross(to, top));
      aim(camera, side, cross(side, to), mul(to, -1));
    } else aim(camera, right, top, mul(dir, -1));
    camera.updateMatrixWorld();

    clock.value = time;
    runSpins(dt);
    for (const f of fighters.values()) { f.group.visible = f.shadow.visible = false; for (const m of f.flames) m.visible = false; }
    for (const id in burning) burning[id] -= dt;
    if (drawn !== MAP) { shape(); marks.clear(); }
    if (match !== w) { match = w; marks.clear(); deaths.clear(); tidy([]); arrivals.clear(); moves.clear(); stood.length = 0; for (const p of w.players) fighter(p.id === me ? 0 : 1, p.look); }
    showMoves(w, poses, me, third || aside, dt);
    for (const p of w.players) if (!p.dead) stood[p.id] = poses[p.id];
    arrivals.update(dt);
    deaths.update(dt);
    steps.length = 0;
    for (const p of w.players) {
      if (p.dead) continue;
      const f = fighter(p.id === me ? 0 : 1, p.look);
      if (p.id !== me || third) drawFighter(f, p, poses[p.id], time + p.id, dt);
      else if (walk(f.body, dt / Math.sqrt(p.s.size), len(flat(p.s.vel, poses[me].up)), p.s.mode === 'ground')) steps.push(me); // unseen, but heard
    }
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

    tidy(w.drops);
    for (const item of w.drops) {
      let d = drops.get(item.id);
      if (!d) { d = dropMesh(item, gun); d.since = time - (DROP_STAY - item.left); relight(d.group); scene.add(d.group); drops.set(item.id, d); }
      const fallen = Math.min(1, (time - d.since) / FALL);
      d.group.visible = item.left > BLINK || Math.sin(item.left * (item.left > 2 ? 12 : 22)) > -0.3;
      d.rim.visible = fallen === 1;
      d.model.position.y = 1.3 + 0.7 * (1 - fallen ** 2) + Math.sin(time * 2.2 + item.id) * 0.07;
      d.model.rotation.y = time * 1.6 + item.id;
    }

    const flying = [...w.rockets, ...w.grenades];
    for (const [id, m] of shots) if (!flying.some((r) => r.id === id)) { scene.remove(m); shots.delete(id); }
    for (const r of flying) {
      let m = shots.get(r.id);
      const lobbed = r.fuse !== undefined;
      if (!m) { m = lobbed ? grenade() : r.ball ? plasmaBall(WEAPONS.plasma.balls[r.ball - 1].radius) : rocket(); if (!r.ball) m.scale.setScalar(isMissile(r) ? 0.6 : 1.25); m.userData.puff = 0.07; m.userData.from = r.pos; shots.set(r.id, m); scene.add(m); }
      const u = m.userData, path = add(r.pos, r.vel, (alpha - 1) * TICK);
      // Shots really start at the eye. On a character you can see, draw them leaving the gun and easing onto that path.
      if (!u.start) { const p = w.players[r.owner], seen = p && !p.dead && (p.id !== me || third); u.start = seen && !r.warps && len(add(path, eye(p.s), -1)) < 3 ? add(muzzleOf(p, me, third), path, -1) : [0, 0, 0]; u.ease = 1; }
      u.ease = r.warps ? 0 : Math.max(0, u.ease - dt / 0.3);
      const at = add(path, u.start, u.ease ** 2);
      m.position.set(...at);
      if (lobbed) { m.rotateX(dt * len(r.vel) * 0.8); m.rotateZ(dt * 2); }
      else m.lookAt(...add(at, r.vel, -1));
      if (r.ball) {
        // As it swells it thins out, so a huge one still lets you see the room behind it.
        const grown = ballRadius(r) / WEAPONS.plasma.balls[r.ball - 1].radius, [core, shell, haze] = m.children;
        m.scale.setScalar(grown * (1 + Math.sin(time * 40 + r.id) * 0.05));
        core.scale.setScalar(grown ** -0.6);
        shell.material.opacity = 0.3 + 0.4 / grown;
        haze.material.opacity = 0.1 + 0.12 / grown;
      }
      else if (lobbed) { if ((m.userData.puff -= dt) <= 0 && dt) { m.userData.puff = 0.05; fx.smoke(at, 0.6); } }
      else {
        const small = isMissile(r), tail = add(at, norm(r.vel), small ? -0.35 : -0.7), { from } = m.userData;
        m.userData.flame.value += dt;
        // A replay knows when its rockets split. In a match it follows from how far they have flown.
        const soon = r.soon ?? (split - r.flown) / len(r.vel);
        m.userData.alarm.visible = !small && soon < WARN && Math.floor((soon / WARN) * 6) % 2 === 0;
        // Start where the rocket left the gun, and don't draw a line across the map when a portal carries it.
        if (len(add(tail, from, -1)) < 4) { if (dt && dot(add(tail, from, -1), r.vel) > 0) { fx.trail(from, tail, cam, small ? 0.5 : 1); m.userData.from = tail; } }
        else m.userData.from = tail;
      }
    }
    marks.update(dt);
    fx.update(dt, camera.position);
    const glows = fx.glows([...w.players.filter((p) => burning[p.id] > 0 && !p.dead).map((p) => feet(p.s)), ...w.rockets.filter((r) => !r.ball && !isMissile(r)).map((r) => r.pos)], GLOWS);
    arena.glows.value.forEach((u, i) => (glows[i] ? u.set(...glows[i][0], glows[i][1]) : u.set(0, 0, 0, 0)));

    gates.update(w.players, me, dt);
    gates.plain(() => portals.forEach((p) => p.draw(renderer, scene, camera, portals, dt)));
    gates.draw(renderer, camera, me, fwd, portals.map((p) => p.group), dt);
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
    if (!outside) { renderer.clearDepth(); renderer.render(handScene, handCam); }

    if (!third || aside) return [0, 0];
    const hit = trace(w, pose.eye, dir, mine), v = V(add(pose.eye, dir, hit.t)).project(camera);
    return [(v.x * cw) / 2, (-v.y * ch) / 2];
  }

  /** Where shots should appear to leave from. */
  function muzzleOf(p, me, third) {
    const s = p.s, right = cross(s.fwd, s.up);
    const dir = add(mul(s.fwd, Math.cos(s.pitch)), s.up, Math.sin(s.pitch)), top = add(mul(s.up, Math.cos(s.pitch)), s.fwd, -Math.sin(s.pitch));
    const from = eye(s), k = s.size;
    if (p.id === me && !third) return add(add(add(from, right, muzzle[0]), top, muzzle[1]), dir, -muzzle[2]);
    // The end of the gun as last drawn, moved to where its holder is now.
    const f = fighter(p.id === me ? 0 : 1, p.look), g = f.guns[p.weapon];
    f.group.updateMatrixWorld(true);
    const at = f.group.worldToLocal(g.localToWorld(V([0, 0.03, -g.userData.muzzle])));
    return add(add(add(feet(s), right, at.x * k), s.up, at.y * k), s.fwd, -at.z * k);
  }

  function show(event, w, { me = 0, third = false } = {}) {
    const team = (id) => TEAM[id === me ? 0 : 1];
    if (event.type === 'shot') {
      const p = w.players[event.who], own = event.who === me && !third, m = muzzleOf(p, me, third);
      const { step } = held[event.weapon].userData, spin = (spins[event.who] ??= { angle: 0, left: 0, pace: 1 });
      if (step) Object.assign(spin, { left: spin.left + step, pace: 12 }); // on to the next chamber
      else if (event.weapon === 'machine') Object.assign(spin, { left: Math.min(spin.left + 3, 9), pace: 3.5 });
      if (event.who === me) kick = Math.max(kick, KICK[event.weapon] * (event.ball ?? 1));
      const tint = event.weapon === 'gate' ? gateColour(event.who === me, event.gate) : GUN_COLOURS[event.weapon];
      fx.flash(m, tint, own ? 0.045 : 0.16);
      const many = event.paths?.length > 1;
      for (const { to, hit, via } of event.paths ?? []) {
        for (const [a, b] of legs(m, via, to)) {
          if (event.weapon === 'sniper') fx.beam(a, b, '#cdb0ff', 0.05, 0.7);
          else if (event.weapon === 'gate') fx.beam(a, b, tint, 0.04, 0.25);
          else fx.beam(a, b, '#fff0b0', many ? 0.01 : 0.014, many ? 0.1 : 0.07);
        }
        if (via) for (const p of via) fx.sparks(p, pass(event.who, p, me), many ? 1 : 3, 3, 0.05);
        if (event.weapon === 'gate') { fx.sparks(add(to, normal(to), 0.1), tint, event.ok ? 20 : 8, 4, 0.08); if (event.ok) fx.burst(add(to, normal(to), 0.2), tint, 1.4); }
        else if (hit === null) { marks.add(event.weapon, to); fx.sparks(add(to, normal(to), 0.05), '#fff0c8', event.weapon === 'sniper' ? 12 : many ? 2 : 4); }
        else fx.sparks(to, team(hit).paint, many ? 2 : 6, 3);
      }
    }
    const missile = event.type === 'explode' && event.weapon === 'rocket' && isMissile(event);
    if (event.type === 'split') { fx.burst(event.pos, '#ffd9a0', 1.6); fx.sparks(event.pos, '#ffd23c', 16, 7, 0.06); for (let i = 0; i < 5; i++) fx.smoke(event.pos, 2.2); }
    if (event.type === 'explode') blast = event.pos;
    if (event.type === 'explode' && field(event.pos) < 0.8) marks.add(event.weapon, event.pos, event.size, missile ? 0.4 : 1);
    if (event.type === 'explode') { if (event.ball) fx.plasma(event.pos, GUN_COLOURS.plasma, Math.max(event.size, WEAPONS.plasma.balls[event.ball - 1].splash)); else if (missile) fx.pop(event.pos); else fx.explosion(event.pos, event.weapon === 'grenade' ? 2 : 1); }
    if (event.type === 'double') {
      const { s } = w.players[event.who], at = feet(s);
      burning[event.who] = JET;
      for (let i = 0; i < 10; i++) fx.thrust(add(at, cross(s.fwd, s.up), (i % 2 ? 0.15 : -0.15) * s.size), mul(s.up, -1));
      fx.sparks(at, '#ffb347', 8, 4, 0.05);
    }
    if (event.type === 'warp') for (const p of [event.from, event.pos]) fx.sparks(p, pass(event.owner, p, me), 10, 4, 0.08);
    if (event.type === 'portal') PORTALS.forEach((_, i) => { ripple(portalPoint(i)); const q = portalPoint(i); fx.sparks(add(q, normal(q), 0.6), '#a9dcff', 22, 6, 0.1); fx.burst(add(q, normal(q), 0.4), PORTAL, 2.4); });
    if (event.type === 'travel') { gates.ripple(event.who); w.players[event.who].gates.forEach((g, i) => { if (g) fx.sparks(add(g, normal(g), 0.4), gateColour(event.who === me, i), 16, 5, 0.09); }); }
    if (event.type === 'spawn' || event.type === 'portal' || event.type === 'travel') {
      const side = event.who === me ? 0 : 1, trip = event.type !== 'spawn';
      moves.set(event.who, { from: stood[event.who], trip, age: 0, colour: event.type === 'portal' ? PORTAL : trip ? gateColour(!side, 0) : side ? TEAM[1].glow : '#ffd23c' });
    }
    if (event.type === 'kill') {
      leaveBody(event, w, me);
      if (deathBy(event.weapon) !== 'lump') { fx.sparks(event.pos, team(event.who).paint, 14, 6, 0.1); fx.sparks(event.pos, team(event.who).glow, 10, 6, 0.08); }
    }
  }
  return { render, show, steps, clear() { marks.clear(); deaths.clear(); tidy([]); arrivals.clear(); moves.clear(); stood.length = 0; }, setLook, setBright };
}

/** The straight parts of a shot's path, between the portals it went through. */
function legs(from, via = [], to) {
  const ends = [from, ...via, to], out = [];
  for (let i = 0; i < ends.length; i += 2) out.push([ends[i], ends[i + 1]]);
  return out;
}

/** Blend two simulation snapshots for display. */
export function blend(a, b, t) {
  const up = norm(lerp(a.up, b.up, t));
  return { eye: lerp(a.eye, b.eye, t), up, fwd: norm(flat(lerp(a.fwd, b.fwd, t), up)), pitch: b.pitch };
}
