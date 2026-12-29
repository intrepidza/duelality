// What happens to a body when its player dies. Looks only: nothing here touches the game's rules. A bullet makes it fall
// over, a rocket or grenade blows it to bits, and plasma or a sniper round melts it into a lump of purple.
import * as THREE from 'three';
import { add, mul, dot, len, norm, cross, flat, lerp } from './vec.js';
import { field, normal } from './arena.js';
import { limp } from './gladiators.js';

const GRAVITY = 20, STAY = 4.5, GO = 0.5; // seconds a body lies there, and takes to sink away
const PURPLE = '#8b2ff0', V = (a) => new THREE.Vector3(...a);
const THICK = { gridiron: 0.17, pugil: 0.16, cannonball: 0.23, slipstream: 0.14, centurion: 0.17 }; // half a body lying down
export const deathBy = (weapon) => ({ rocket: 'bits', grenade: 'bits', plasma: 'lump', sniper: 'lump' })[weapon] ?? 'fall';

const spray = (k) => [0, 0, 0].map(() => (Math.random() - 0.5) * 2 * k);
const aim = (up, fwd) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(norm(cross(fwd, up))), V(up), V(mul(fwd, -1))));

/** Move a loose thing { p, v, r } for a moment. It falls against `up`, and bounces and slides on floor, walls and roof. */
function drop(b, up, dt, bounce, grip) {
  b.v = add(b.v, up, -GRAVITY * dt);
  b.p = add(b.p, b.v, dt);
  const gap = field(b.p) - b.r;
  if (gap > 0) return 0;
  const n = normal(b.p), into = -dot(b.v, n);
  b.p = add(b.p, n, -gap);
  b.v = add(mul(flat(b.v, n), Math.exp(-grip * dt) * (into > 2 ? 0.75 : 1)), n, into > 1.5 ? into * bounce : 0);
  return Math.max(into, 0.01);
}

/** A faceted blob, flat underneath. */
function blob() {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + 0.09 * Math.sin(x * 3.1 + 1) * Math.cos(z * 3.7) + 0.08 * Math.sin(y * 4 + z * 2.6) + 0.06 * Math.cos(x * 5.3 - y * 3);
    const foot = y < 0 ? 1.45 / Math.max(0.5, Math.hypot(x, z)) : 1 + 0.45 * (1 - y) ** 4; // oozes out over the ground
    p.setXYZ(i, x * k * foot, y < 0 ? -0.1 : y * k, z * k * foot);
  }
  g.computeVertexNormals();
  return tinted(g);
}
/** Faces turned sideways or down are painted darker, as on the characters, so the edges read. */
function tinted(g) {
  const n = g.attributes.normal, c = [];
  for (let i = 0; i < n.count; i++) { const t = 0.8 + 0.3 * n.getY(i) + 0.16 * n.getZ(i) - 0.1 * n.getX(i); c.push(t, t, t); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

export function createDeaths(scene, fx) {
  const live = [], BLOB = blob(), CHIP = tinted(new THREE.TetrahedronGeometry(1)), SHADOW = new THREE.CircleGeometry(1, 20);
  const matter = (list) => list.forEach((o) => o.traverse((m) => m.material?.dispose()));
  const end = (d) => { scene.remove(...d.things); matter(d.owned); };
  const shade = (d, r) => { d.shadow = new THREE.Mesh(SHADOW, new THREE.MeshBasicMaterial({ color: '#1a0f0d', transparent: true, opacity: 0.3, depthWrite: false })); d.shadow.scale.setScalar(r); scene.add(d.shadow); d.things.push(d.shadow); d.owned.push(d.shadow); };
  function putShadow(d, at) {
    const n = normal(at), gap = field(at);
    d.shadow.position.set(...add(at, n, 0.025 - gap));
    d.shadow.quaternion.setFromUnitVectors(V([0, 0, 1]), V(n));
    d.shadow.visible = gap < 3;
  }
  /** Take a posed object out of its body and let it fly by itself, turning about its middle. */
  function loose(d, o, meshes, v, spin) {
    const box = new THREE.Box3(), piece = new THREE.Group();
    for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrix)); }
    const mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const at = o.localToWorld(mid.clone());
    o.getWorldQuaternion(piece.quaternion); o.getWorldScale(piece.scale);
    for (const m of meshes) { m.position.sub(mid); piece.add(m); }
    piece.position.copy(at);
    scene.add(piece); d.things.push(piece);
    d.pieces.push({ o: piece, p: at.toArray(), v, r: Math.min(size.x, size.y, size.z) * 0.45 * piece.scale.x, spin, scale: piece.scale.x });
  }

  const start = {
    fall(d) {
      // Fall the way the shot pushed, onto the back or the front, whichever is nearer.
      const face = new THREE.Vector3(0, 0, -1).applyQuaternion(d.body.bones.spine.quaternion).applyQuaternion(d.group.quaternion).toArray();
      const back = dot(face, d.push) < 0, look = V(mul(d.push, back ? -1 : 1)).applyQuaternion(d.group.quaternion.clone().invert());
      d.limp = limp(d.body, back, Math.atan2(-look.x, -look.z));
      Object.assign(d, { tilt: 0, turn: 1.6, thick: THICK[d.look] * d.size, v: add(mul(d.vel, 0.45), d.push, 1.6) });
      const g = d.gun; g.updateWorldMatrix(true, false);
      if (!d.kept) loose(d, g, meshesOf(g), add(add(mul(d.vel, 0.4), d.push, 0.6), spray(0.8), 1), spray(5));
      shade(d, 0.62 * d.size);
    },
    bits(d) {
      const from = d.blast ?? add(d.p, d.up, 0.3);
      const out = (at, k) => add(add(mul(norm(add(add(at, from, -1), spray(0.35))), k * (0.6 + Math.random() * 0.7)), d.up, 2 + Math.random() * 3.5), d.vel, 0.4);
      for (const b of Object.values(d.body.bones)) loose(d, b, b.children.filter((o) => o.isMesh), out(b.getWorldPosition(new THREE.Vector3()).toArray(), 8), spray(16));
      if (!d.kept) loose(d, d.gun, meshesOf(d.gun), out(d.mid, 7), spray(12));
      scene.remove(d.group);
      const { paint, steel, dark } = d.body.mats, chips = [paint, steel, paint, dark];
      for (let i = 0; i < 18; i++) {
        const chip = new THREE.Mesh(CHIP, chips[i % 4]), k = (0.03 + Math.random() * 0.045) * d.size, at = add(d.mid, spray(0.25));
        chip.scale.setScalar(k); chip.position.set(...at);
        scene.add(chip); d.things.push(chip);
        d.pieces.push({ o: chip, p: at, v: out(at, 11), r: k * 0.5, spin: spray(20), scale: k });
      }
      d.pieces.slice(0, 7).forEach((q) => (q.smoke = 0.7)); // some trail smoke
    },
    lump(d) {
      d.v = mul(d.vel, 0.5);
      d.lump = new THREE.Mesh(BLOB, new THREE.MeshStandardMaterial({ color: PURPLE, emissive: PURPLE, emissiveIntensity: 0.1, roughness: 0.6, metalness: 0, vertexColors: true }));
      d.lump.rotation.y = Math.random() * 6;
      d.goo = new THREE.Group(); d.goo.add(d.lump); scene.add(d.goo);
      for (let i = 0; i < 6; i++) { // splats around it
        const a = i * 1.05 + Math.random() * 0.7, far = 1.5 + Math.random() * 0.9, k = 0.12 + Math.random() * 0.16, m = new THREE.Mesh(BLOB, d.lump.material);
        m.position.set(Math.cos(a) * far, 0.02, Math.sin(a) * far); m.scale.set(k, k * 0.7, k); m.rotation.y = a; d.goo.add(m);
      }
      d.things.push(d.goo); d.owned.push(d.goo);
      d.tint = Object.values(d.body.mats).map((m) => [m, m.color.clone()]);
      if (!d.kept) loose(d, d.gun, meshesOf(d.gun), add(mul(d.up, 1.5), spray(1.2)), spray(6));
      shade(d, 0.7 * d.size);
      fx.sparks(d.mid, '#c89bff', 30, 5, 0.09);
    },
  };
  function meshesOf(gun) { // a gun's parts, its spinning one included, all in the gun's own space
    const list = [];
    for (const o of [...gun.children]) { if (o.isMesh) list.push(o); else for (const m of [...o.children]) { o.updateMatrix(); m.applyMatrix4(o.matrix); list.push(m); } }
    for (const m of list) m.updateMatrix();
    return list;
  }

  const run = {
    fall(d, dt) {
      drop(d, d.up, dt, 0, 5);
      d.up = norm(lerp(d.up, normal(d.p), 1 - Math.exp(-dt * 10)));
      d.push = norm(flat(d.push, d.up)); d.fwd = norm(flat(d.fwd, d.up));
      const base = (a) => add(d.p, d.up, d.thick * Math.sin(a)), along = (a) => add(mul(d.up, Math.cos(a)), d.push, Math.sin(a));
      const clear = (a) => [0.95, 1.65].every((h) => field(add(base(a), along(a), h * d.size)) > d.thick * 0.98);
      // It tips like a felled tree until head or chest meets something, then bounces a little.
      d.turn += (15 * Math.sin(d.tilt) + 3) * dt;
      const next = d.tilt + d.turn * dt;
      if (next < Math.PI / 2 && (next < 0.5 || clear(next))) d.tilt = next;
      else { if (d.turn > 2) fx.dust(add(d.p, d.push, d.size), d.up); d.turn = d.turn > 2 ? -d.turn * 0.16 : 0; }
      d.group.position.set(...base(d.tilt));
      d.group.quaternion.copy(aim(d.up, d.fwd)).premultiply(new THREE.Quaternion().setFromAxisAngle(V(norm(cross(d.up, d.push))), d.tilt));
      const k = 1 - Math.exp(-dt * (3 + d.age * 14));
      for (const [bone, q] of d.limp) bone.quaternion.slerp(q, k);
      d.focus = add(d.p, along(d.tilt), 0.8 * d.size);
      putShadow(d, add(d.focus, d.up, 0.1));
    },
    bits() {},
    lump(d, dt) {
      drop(d, d.up, dt, 0, 7);
      d.up = norm(lerp(d.up, normal(d.p), 1 - Math.exp(-dt * 10)));
      d.fwd = norm(flat(d.fwd, d.up));
      const q = aim(d.up, d.fwd), t = Math.min(1, d.age / 0.55), melt = t * t * (3 - 2 * t), wobble = Math.exp(-d.age * 2.2) * Math.sin(d.age * 17) * 0.22;
      d.group.position.set(...d.p); d.group.quaternion.copy(q);
      d.group.scale.set(1 + melt * 0.15, 1 - melt * 0.9, 1 + melt * 0.15).multiplyScalar(d.size);
      d.group.visible = t < 0.95;
      for (const [m, was] of d.tint) m.color.copy(was).lerp(new THREE.Color(PURPLE), Math.min(1, d.age / 0.14));
      const grow = d.size * (0.12 + 0.4 * melt);
      d.goo.position.set(...add(d.p, d.up, 0.06 * grow)); d.goo.quaternion.copy(q);
      d.goo.scale.set(grow * (1 - wobble * 0.6), grow * (1.05 + (1 - melt) * 1.6 + wobble), grow * (1 - wobble * 0.6));
      d.focus = add(d.p, d.up, 0.4);
      putShadow(d, add(d.p, d.up, 0.1));
    },
  };

  return {
    /** body: { group, body, gun } posed as it was at death. who: whose it is. push: away from the shot. blast: where it blew up.
     * kept: the gun is left for somebody to pick up, and drawn elsewhere, so it is not thrown here. */
    add(kind, who, { group, body, gun }, { look, size, up, fwd, vel, push, blast, kept }) {
      gun.visible = !kept;
      scene.add(group);
      group.updateMatrixWorld(true);
      const p = group.position.toArray();
      const d = { kind, who, group, body, gun, look, size, up, fwd, vel, push, blast, kept, p, v: vel, r: 0, mid: add(p, up, 0.95 * size), age: 0, pieces: [], things: [group], owned: [group, gun] };
      d.owned = [{ traverse: (f) => Object.values(body.mats).forEach((material) => f({ material })) }]; // the gun's materials are shared by all guns
      start[kind](d);
      d.focus = d.mid;
      live.push(d);
      run[kind](d, 0);
    },
    /** Where to look to see what became of a player who is dead. */
    of: (who) => live.findLast((d) => d.who === who),
    update(dt) {
      dt = Math.min(dt, 0.05);
      for (let i = live.length - 1; i >= 0; i--) {
        const d = live[i];
        d.age += dt;
        if (d.age > STAY + GO) { end(d); live.splice(i, 1); continue; }
        const left = Math.min(1, (STAY + GO - d.age) / GO);
        if (left === 1) run[d.kind](d, dt);
        for (const q of d.pieces) {
          const hit = drop(q, d.up, dt, 0.35, 6);
          if (hit) { q.spin = mul(q.spin, Math.exp(-(hit > 1.5 ? 25 : 9) * dt)); }
          const rate = len(q.spin);
          if (rate > 0.05) q.o.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V(mul(q.spin, 1 / rate)), rate * dt));
          q.o.position.set(...q.p);
          if (q.smoke > 0 && dt) { q.smoke -= dt; fx.smoke(q.p, 1.4); }
          if (left < 1) q.o.scale.setScalar(q.scale * Math.max(left, 0.001));
        }
        if (left < 1) { // sink into the surface
          if (d.kind === 'fall') d.group.position.addScaledVector(V(d.up), (-dt / GO) * 0.5 * d.size);
          if (d.goo) d.goo.position.addScaledVector(V(d.up), (-dt / GO) * 0.7 * d.size);
          if (d.shadow) d.shadow.material.opacity = 0.3 * left;
        }
      }
    },
    clear() { live.forEach(end); live.length = 0; },
  };
}
