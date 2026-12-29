// The flash of light where somebody spawns, or leaves and arrives through a portal: a column of light with rings running
// along the body, and sparks. Arriving, the rings close in and climb; leaving, they open out and fall.
import * as THREE from 'three';
import { add, mul, cross, norm } from './vec.js';

const LIFE = 0.75, RINGS = 4, TALL = 2.1; // seconds, rings, and metres at size 1
const hoop = (thick) => new THREE.TorusGeometry(1, thick, 6, 40).rotateX(Math.PI / 2), HOOP = hoop(0.035), FINE = hoop(0.01), TUBE = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true).translate(0, 0.5, 0);
const DISC = new THREE.RingGeometry(0.55, 1, 40).rotateX(-Math.PI / 2);
// The column is bright at the feet and gone at the top.
const COLUMN = { vertexShader: 'varying float h;void main(){h=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'varying float h;uniform vec3 colour;uniform float k;void main(){gl_FragColor=vec4(colour,k*pow(1.-h,1.6));}' };

export function createArrivals(scene, fx) {
  const live = [];
  const end = (a) => { scene.remove(a.group); a.mats.forEach((m) => m.dispose()); };
  return {
    /** foot, up: where they stand. inside: you see it from within, so it is wider, fainter and has no column. */
    add(foot, up, size, colour, { leaving = false, inside = false } = {}) {
      const group = new THREE.Group(), mats = [];
      const mesh = (geo, mat) => { const m = new THREE.Mesh(geo, mat); mats.push(mat); group.add(m); return m; };
      const glow = () => new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      group.position.set(...add(foot, up, 0.05));
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...up));
      group.scale.setScalar(size);
      const hoops = Array.from({ length: RINGS }, () => mesh(inside ? FINE : HOOP, glow())), disc = mesh(DISC, glow());
      const column = inside ? null : mesh(TUBE, new THREE.ShaderMaterial({ ...COLUMN, uniforms: { colour: { value: new THREE.Color(colour) }, k: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      scene.add(group);
      live.push({ group, mats, hoops, disc, column, leaving, inside, age: 0 });
      const side = norm(cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), front = cross(side, up);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, out = add(mul(side, Math.cos(a)), front, Math.sin(a));
        fx.sparks(add(add(foot, out, 0.55 * size), up, (0.2 + Math.random() * 1.5) * size), colour, 2, leaving ? 4.5 : 2, 0.06);
      }
    },
    update(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const a = live[i], t = (a.age += dt) / LIFE;
        if (t >= 1) { end(a); live.splice(i, 1); continue; }
        a.hoops.forEach((m, k) => {
          const s = Math.max(0, Math.min(1, t * 1.7 - k * 0.2)), up = a.leaving ? 1 - s : s;
          m.position.y = up * TALL;
          const wide = (a.leaving ? 0.45 + s * 0.6 : 1.05 - s * 0.5) * (a.inside ? 2 : 1);
          m.scale.set(wide, 1, wide);
          m.material.opacity = Math.sin(Math.PI * s) * (a.inside ? 0.4 : 1);
        });
        const wide = 0.5 + t * 1.6;
        a.disc.scale.set(wide, 1, wide);
        a.disc.material.opacity = 0.8 * (1 - t) ** 2;
        if (a.column) {
          const thin = a.leaving ? 1 - t * 0.85 : 0.55 + t * 0.2;
          a.column.scale.set(0.75 * thin, TALL * (1.2 + t * 0.8), 0.75 * thin);
          a.column.material.uniforms.k.value = 0.75 * (1 - t) ** 1.5;
        }
      }
    },
    clear() { live.forEach(end); live.length = 0; },
  };
}
