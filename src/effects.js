// Short-lived visuals: tracers, beams, sparks, smoke and explosions.
import * as THREE from 'three';
import { add, len } from './vec.js';

const BALL = new THREE.SphereGeometry(1, 14, 10), CUBE = new THREE.BoxGeometry(1, 1, 1), ROD = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2);
const jitter = (k) => [0, 0, 0].map(() => (Math.random() - 0.5) * 2 * k);

export function createEffects(scene) {
  const live = [];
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
    smoke: (at, k = 1) => spawn(BALL, '#e9d9c2', add(at, jitter(0.05)), { life: 0.5, size: [0.08 * k, 0.28 * k], opacity: [0.45, 0] }),
    burst: (at, colour, size) => spawn(BALL, colour, at, { life: 0.3, size: [0.3, size], opacity: [0.6, 0] }),
    flash: (at, colour, size) => spawn(BALL, colour, at, { life: 0.06, size: [size, size * 0.5] }),
    /** size: splash radius in metres. */
    plasma(at, colour, size) {
      spawn(BALL, '#ffffff', at, { life: 0.12, size: [size * 0.2, size * 0.5], opacity: [1, 0] });
      spawn(BALL, colour, at, { life: 0.3, size: [size * 0.3, size * 0.85], opacity: [0.65, 0] });
      this.sparks(at, colour, Math.round(6 + size * 5), 3 + size * 2, 0.05 + size * 0.02);
    },
    explosion(at) {
      spawn(BALL, '#fff6d0', at, { life: 0.16, size: [0.6, 2.0], opacity: [1, 0] });
      spawn(BALL, '#ffb02e', at, { life: 0.34, size: [0.5, 2.9], opacity: [0.75, 0] });
      for (let i = 0; i < 9; i++) spawn(BALL, i % 2 ? '#7a4a3c' : '#ff7a2c', add(at, jitter(0.5)), { life: 0.45 + Math.random() * 0.35, size: [0.45, 0.9], opacity: [0.6, 0], vel: jitter(3) });
      this.sparks(at, '#ffd23c', 14, 9, 0.09);
    },
    update(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const fx = live[i];
        fx.age += dt;
        if (fx.age >= fx.life) { scene.remove(fx.mesh); fx.mesh.material.dispose(); live.splice(i, 1); continue; }
        if (fx.vel) fx.mesh.position.add(new THREE.Vector3(...fx.vel).multiplyScalar(dt));
        place(fx);
      }
    },
  };
}
