// Plain-array vector maths, so the simulation runs without Three.js (tests, bots, a future server).
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => mul(a, 1 / (len(a) || 1));
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** The part of `a` lying in the plane with unit normal `n`. */
export const flat = (a, n) => add(a, n, -dot(a, n));
/** Rotate `v` around unit `axis` by `ang` radians. */
export const rot = (v, axis, ang) => {
  const c = Math.cos(ang), s = Math.sin(ang);
  return add(add(mul(v, c), cross(axis, v), s), axis, dot(axis, v) * (1 - c));
};
