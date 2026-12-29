// Short-lived visuals: tracers, beams, sparks, smoke and explosions.
import * as THREE from 'three';
import { add, mul, dot, len } from './vec.js';
import { normal } from './arena.js';
import { createPuffs } from './puffs.js';

const BALL = new THREE.SphereGeometry(1, 14, 10), CUBE = new THREE.BoxGeometry(1, 1, 1), ROD = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2);
const RING = new THREE.RingGeometry(0.8, 1, 48), BLAST_GLOW = 0.45; // seconds a blast lights the walls
const jitter = (k) => [0, 0, 0].map(() => (Math.random() - 0.5) * 2 * k);

export function createEffects(scene) {
  const live = [], puffs = createPuffs(scene), blasts = [];
  /** size and opacity run from their first value to their second over `life` seconds. */
  function spawn(geo, colour, pos, { life = 0.4, size = [0.1, 0.1], opacity = [1, 0], vel = null } = {}) {
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthWrite: false }));
    mesh.position.set(...pos);
    scene.add(mesh);
    const fx = { mesh, age: 0, life, size, opacity, vel, rod: 0 };
    live.push(fx);
    return fx;
  }
  const place = (fx) => {
    const t = fx.age / fx.life, s = fx.size[0] + (fx.size[1] - fx.size[0]) * t;
    fx.mesh.scale.set(s, s, fx.rod || s);
    fx.mesh.material.opacity = fx.opacity[0] + (fx.opacity[1] - fx.opacity[0]) * t;
  };
  return {
    beam(from, to, colour, width, life) {
      const l = len(add(to, from, -1));
      if (l < 0.5) return;
      const fx = spawn(ROD, colour, from.map((v, i) => (v + to[i]) / 2), { life, size: [width, width * 0.2], opacity: [0.9, 0] });
      fx.mesh.lookAt(...to);
      fx.rod = l;
    },
    sparks(at, colour, count, speed = 4, size = 0.06) {
      for (let i = 0; i < count; i++) spawn(CUBE, colour, at, { life: 0.25 + Math.random() * 0.3, size: [size, 0.01], opacity: [1, 0.6], vel: jitter(speed) });
    },
    /** A soft ring of dust where something heavy lands. */
    dust(at, up) { for (let i = 0; i < 7; i++) puffs.add(add(at, jitter(0.4)), { life: 0.5 + Math.random() * 0.3, size: [0.15, 0.5], opacity: 0.22, vel: add(jitter(1.2), up, 0.5), drag: 4, colour: '#c9ab8e' }); },
    smoke: (at, k = 1) => puffs.add(add(at, jitter(0.04)), { life: 0.7, size: [0.07 * k, 0.32 * k], opacity: 0.4, vel: jitter(0.3) }),
    /** The rocket's wake from one point to the next: flame licking off the nozzle, then a rope of smoke. Seen end-on it
        is thinner, or your own rockets would hide what you are aiming at. */
    trail(from, to, eye, k = 1) {
      const gap = add(to, from, -1), n = Math.max(1, Math.round(len(gap) / 0.26)), sight = add(to, eye, -1);
      const across = Math.sqrt(Math.max(0, 1 - (dot(gap, sight) / (len(gap) * len(sight) + 1e-6)) ** 2)), thick = 0.1 + 0.32 * Math.min(1, across * 2.5);
      for (let i = 0; i < n; i++) {
        const at = add(from, gap, (i + Math.random()) / n), back = mul(gap, -0.6 / Math.max(len(gap), 0.01));
        puffs.add(add(at, jitter(0.05 * k)), { life: 0.8 + Math.random() * 0.5, size: [0.1 * k, (0.3 + Math.random() * 0.14) * k], opacity: thick, heat: 0.75, cool: 0.13, vel: add(back, jitter(0.45)), drag: 2 });
      }
    },
    /** Jump-jet exhaust from one boot: a hot puff blown along `down`, cooling to thin smoke. */
    thrust(at, down) {
      puffs.add(add(at, jitter(0.03)), { life: 0.3 + Math.random() * 0.25, size: [0.07, 0.24 + Math.random() * 0.12], opacity: 0.55, heat: 1, cool: 0.5, vel: add(mul(down, 5 + Math.random() * 2), jitter(0.7)), drag: 5, colour: '#b8aea6' });
    },
    burst: (at, colour, size) => spawn(BALL, colour, at, { life: 0.3, size: [0.3, size], opacity: [0.6, 0] }),
    flash: (at, colour, size) => spawn(BALL, colour, at, { life: 0.06, size: [size, size * 0.5] }),
    /** size: splash radius in metres. */
    plasma(at, colour, size) {
      spawn(BALL, '#ffffff', at, { life: 0.12, size: [size * 0.2, size * 0.5], opacity: [1, 0] });
      spawn(BALL, colour, at, { life: 0.3, size: [size * 0.3, size * 0.85], opacity: [0.65, 0] });
      this.sparks(at, colour, Math.round(6 + size * 5), 3 + size * 2, 0.05 + size * 0.02);
    },
    /** A missile of a cluster going off: a small puff of fire. */
    pop(at) {
      const up = normal(at);
      spawn(BALL, '#fff6d0', at, { life: 0.07, size: [0.25, 0.75], opacity: [1, 0] });
      for (let i = 0; i < 6; i++) puffs.add(add(at, jitter(0.12)), { life: 0.4 + Math.random() * 0.3, size: [0.18, 0.5 + Math.random() * 0.25], opacity: 0.8, heat: 1.1, cool: 0.5, vel: add(jitter(2.5), up, 2), drag: 5, colour: '#5a4d47' });
      this.sparks(at, '#ffd23c', 6, 7, 0.05);
    },
    /** scale: 1 for a rocket, more for a blast that reaches further. */
    explosion(at, scale = 1) {
      const up = normal(at), out = (k, lift) => { const v = jitter(k * scale), down = Math.min(0, dot(v, up)); return add(v, up, lift * scale * (0.3 + Math.random()) - 2 * down); }; // never into the surface
      spawn(BALL, '#fff6d0', at, { life: 0.09, size: [0.5 * scale, 1.7 * scale], opacity: [1, 0] });
      // A ring racing out over the surface
      const ring = spawn(RING, '#ffd9a0', add(at, up, -0.08), { life: 0.32, size: [0.5 * scale, 3.8 * scale], opacity: [0.7, 0] });
      ring.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...up));
      // The fireball rolls outward and cools into dark smoke, which then drifts off the surface
      for (let i = 0; i < 20 * scale; i++) puffs.add(add(at, jitter(0.35 * scale)), { life: 0.6 + Math.random() * 0.6, size: [0.4 * scale, (1.0 + Math.random() * 0.6) * scale ** 0.6], opacity: 0.85, heat: 1.1, cool: 0.55 + Math.random() * 0.25, vel: out(8, 5), drag: 5, lift: mul(up, 3), colour: i % 3 ? '#4a403c' : '#6e625a' });
      for (let i = 0; i < 8; i++) puffs.add(add(at, jitter(0.6 * scale)), { life: 1.2 + Math.random() * 0.7, size: [0.4 * scale, (1.3 + Math.random() * 0.5) * scale ** 0.6], opacity: 0.34, heat: 0.5, cool: 0.2, vel: out(3.5, 3), drag: 2.5, lift: mul(up, 1.5), colour: '#857a72' });
      // Burning scraps, each trailing smoke as it falls back
      for (let i = 0; i < 7; i++) { const e = spawn(CUBE, '#ffcf6a', at, { life: 0.5 + Math.random() * 0.4, size: [0.08, 0.02], opacity: [1, 0.8], vel: out(9, 9) }); e.fall = mul(up, -20); e.puff = 0; }
      this.sparks(at, '#ffd23c', 14, 10, 0.07);
      blasts.push({ pos: at, age: 0 });
    },
    /** Light thrown on the arena by blasts and rockets: up to `most` of [position, strength], newest blasts first. */
    glows(rockets, most) {
      return [...blasts.map((b) => [b.pos, 7 * (1 - b.age / BLAST_GLOW) ** 2]).reverse(), ...rockets.map((pos) => [pos, 0.55 + Math.random() * 0.15])].slice(0, most);
    },
    /** eye: where the camera is, a Vector3. */
    update(dt, eye) {
      for (const b of blasts) b.age += dt;
      while (blasts[0]?.age >= BLAST_GLOW) blasts.shift();
      for (let i = live.length - 1; i >= 0; i--) {
        const fx = live[i];
        fx.age += dt;
        if (fx.age >= fx.life) { scene.remove(fx.mesh); fx.mesh.material.dispose(); live.splice(i, 1); continue; }
        if (fx.fall) {
          fx.vel = add(fx.vel, fx.fall, dt);
          if ((fx.puff -= dt) <= 0 && dt) { fx.puff = 0.03; puffs.add(fx.mesh.position.toArray(), { life: 0.45, size: [0.05, 0.16], opacity: 0.4, heat: 0.9, cool: 0.35, colour: '#6e625a' }); }
        }
        if (fx.vel) fx.mesh.position.add(new THREE.Vector3(...fx.vel).multiplyScalar(dt));
        place(fx);
      }
      puffs.update(dt, eye);
    },
  };
}
