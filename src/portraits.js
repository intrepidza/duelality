// Pictures of the characters for the menu, taken once from the real models, so they never go out of date.
import * as THREE from 'three';
import { gladiator, pose, arenaReflections } from './gladiators.js';
import { industrialReflections } from './finish.js';
import { gunsmith } from './guns.js';

/** One picture per character as a data URL, width by height in CSS pixels. colours: { paint, suit, glow }. */
export function portraits(keys, colours, width, height) {
  const canvas = document.createElement('canvas'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(2);
  renderer.setSize(width, height, false);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(18, width / height, 0.1, 20), reflections = arenaReflections(renderer), room = industrialReflections(renderer), gun = gunsmith(reflections);
  scene.add(new THREE.HemisphereLight('#fff4e0', '#8a6a60', 2.4));
  camera.position.set(0.9, 1.25, -6.1); // in front, a little to one side
  camera.lookAt(0.06, 0.95, 0);
  const pictures = keys.map((key) => {
    const body = gladiator(key, colours, room);
    body.hands.add(gun('machine'));
    for (let i = 0; i < 3; i++) pose(body, 0, 1, {});
    scene.add(body.root);
    renderer.render(scene, camera);
    scene.remove(body.root);
    return canvas.toDataURL();
  });
  reflections.dispose(); room.dispose();
  renderer.dispose();
  renderer.forceContextLoss(); // browsers allow only a few at once
  return pictures;
}
