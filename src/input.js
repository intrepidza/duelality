// Keyboard, mouse and touch, reduced to a movement command plus look deltas.
const MOVE = { KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, -1], ArrowLeft: [0, -1], KeyD: [0, 1], ArrowRight: [0, 1] };

export function createInput(canvas, buttons, { active, onLook, onKey, onWheel }) {
  const keys = new Set();
  const stick = { id: null, x: 0, y: 0, forward: 0, right: 0 }, drag = { id: null, x: 0, y: 0 };
  const held = { jump: false, fire: false }, mouse = { fire: false, zoom: false };
  const captured = () => document.pointerLockElement === canvas;

  addEventListener('keydown', (e) => {
    if (e.code === 'F1') e.preventDefault(); // or the browser opens its help
    if (!active() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (MOVE[e.code] || e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    if (!e.repeat) onKey(e.code);
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  const clear = () => { keys.clear(); mouse.fire = mouse.zoom = held.jump = held.fire = false; };
  addEventListener('blur', clear);

  document.addEventListener('mousedown', (e) => {
    if (!active() || !captured()) return;
    if (e.button === 0) mouse.fire = true;
    if (e.button === 2) mouse.zoom = true;
  });
  document.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouse.fire = false;
    if (e.button === 2) mouse.zoom = false;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // A mouse wheel notch is one step. Trackpads send many small moves, which add up to one.
  let rolled = 0;
  addEventListener('wheel', (e) => {
    if (!active() || !e.deltaY) return;
    rolled = (rolled * e.deltaY < 0 ? 0 : rolled) + (e.deltaMode ? 100 * Math.sign(e.deltaY) : e.deltaY);
    if (Math.abs(rolled) >= 50) { onWheel(Math.sign(rolled)); rolled = 0; }
  }, { passive: true });

  document.addEventListener('mousemove', (e) => {
    if (active() && document.pointerLockElement === canvas) onLook(e.movementX, e.movementY);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!active() || document.pointerLockElement === canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const t = e.pointerType === 'touch' && e.clientX < innerWidth * 0.45 && stick.id === null ? stick : drag;
    Object.assign(t, { id: e.pointerId, x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId === stick.id) {
      stick.right = Math.max(-1, Math.min(1, (e.clientX - stick.x) / 50));
      stick.forward = Math.max(-1, Math.min(1, (stick.y - e.clientY) / 50));
    } else if (e.pointerId === drag.id && document.pointerLockElement !== canvas) {
      const k = e.pointerType === 'touch' ? 2.5 : 1.5;
      onLook((e.clientX - drag.x) * k, (e.clientY - drag.y) * k);
      drag.x = e.clientX; drag.y = e.clientY;
    }
  });
  const release = (e) => {
    if (e.pointerId === stick.id) Object.assign(stick, { id: null, forward: 0, right: 0 });
    if (e.pointerId === drag.id) drag.id = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  for (const [name, el] of Object.entries(buttons)) {
    el.addEventListener('pointerdown', () => (held[name] = true));
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => (held[name] = false));
  }

  return {
    clear,
    scores: () => keys.has('Tab'),
    zoom: () => mouse.zoom,
    command() {
      let forward = stick.forward, right = stick.right;
      for (const k of keys) if (MOVE[k]) { forward += MOVE[k][0]; right += MOVE[k][1]; }
      const clamp = (v) => Math.max(-1, Math.min(1, v));
      return { forward: clamp(forward), right: clamp(right), jump: keys.has('Space') || held.jump, fire: mouse.fire || held.fire };
    },
  };
}
