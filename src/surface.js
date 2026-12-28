// Turns the arena's distance field into a triangle surface (surface nets: one vertex per crossed cell).
// Fine for drawing, coarse for the bots' navigation graph.
import { field, normal, project, BOUNDS } from './arena.js';

export function surfaceNet(cell) {
  const { min, max } = BOUNDS;
  const N = min.map((v, i) => Math.ceil((max[i] - v) / cell) + 1);
  const at = (i, j, k) => [min[0] + i * cell, min[1] + j * cell, min[2] + k * cell];
  const id = (i, j, k) => i + N[0] * (j + N[1] * k);
  const d = new Float32Array(N[0] * N[1] * N[2]);
  for (let k = 0; k < N[2]; k++) for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++) d[id(i, j, k)] = field(at(i, j, k));

  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2]);
  const vert = new Int32Array(d.length).fill(-1);
  const pos = [], nor = [], ao = [], index = [];
  for (let k = 0; k < N[2] - 1; k++) for (let j = 0; j < N[1] - 1; j++) for (let i = 0; i < N[0] - 1; i++) {
    const v = corners.map(([a, b, c]) => d[id(i + a, j + b, k + c)]);
    if (v.every((x) => x > 0) || v.every((x) => x <= 0)) continue;
    let sum = [0, 0, 0], n = 0;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      const b = a | bit;
      if (a === b || v[a] > 0 === v[b] > 0) continue;
      const t = v[a] / (v[a] - v[b]);
      sum = sum.map((s, x) => s + corners[a][x] + (corners[b][x] - corners[a][x]) * t);
      n++;
    }
    const p = project(at(i + sum[0] / n, j + sum[1] / n, k + sum[2] / n));
    const g = normal(p);
    // Open space ahead of the surface, 0..1: darkens the insides of curves.
    const open = field(p.map((x, a) => x + g[a] * 4)) / 4;
    vert[id(i, j, k)] = pos.length / 3;
    pos.push(...p); nor.push(...g); ao.push(open);
  }

  const step = [1, N[0], N[0] * N[1]];
  for (let k = 1; k < N[2] - 1; k++) for (let j = 1; j < N[1] - 1; j++) for (let i = 1; i < N[0] - 1; i++) {
    const c = id(i, j, k);
    for (let a = 0; a < 3; a++) {
      const inside = d[c] > 0;
      if (inside === d[c + step[a]] > 0) continue;
      const u = step[(a + 1) % 3], w = step[(a + 2) % 3];
      const q = [vert[c - u - w], vert[c - w], vert[c], vert[c - u]];
      if (inside) q.reverse(); // face the open side
      index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
  return { pos, nor, open: ao, index };
}
