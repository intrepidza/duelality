// Where bots can run: a coarse graph over the whole surface, floor, walls and roof alike,
// with a one-way link for each jump pad and portal. Shortest paths over it use walls whenever they are quicker.
import { add, len } from './vec.js';
import { PADS, PAD_RADIUS, PORTALS, PORTAL_RADIUS, padPoint, portalPoint, surfacePoint, throughPortal } from './arena.js';
import { surfaceNet } from './surface.js';
import { DEFAULTS, runSpeed } from './sim.js';

export function buildNav() {
  const { pos, nor, index } = surfaceNet(1.4); // at 1.6 the lowest layer of cells falls outside the net, and parts of the floor are cut off
  const nodes = [], links = [];
  for (let i = 0; i < pos.length; i += 3) { nodes.push([pos[i], pos[i + 1], pos[i + 2]]); links.push(new Map()); }
  const gap = (a, b) => len(add(a, b, -1));
  const nearest = (p) => {
    let best = 0, d = Infinity;
    for (let i = 0; i < nodes.length; i++) { const g = gap(nodes[i], p); if (g < d) { d = g; best = i; } }
    return best;
  };
  const pads = PADS.map((p) => ({ at: padPoint(p), far: surfacePoint({ ...p, side: -p.side }), time: 0.5, reach: PAD_RADIUS }));
  // Which wall portal a place is inside, or -1. Stepping in from outside always lands you in the other one.
  const inside = nodes.map((p) => PORTALS.findIndex((_, i) => gap(portalPoint(i), p) < PORTAL_RADIUS)), beyond = new Map(), shortcuts = new Map();
  // Costs are seconds. Crossing a pad by accident is expensive, so routes go round unless they mean to use it.
  const join = (a, b) => {
    const portal = inside[b];
    if (portal >= 0 && inside[a] !== portal) {
      if (!beyond.has(b)) beyond.set(b, nearest(throughPortal(nodes[b])));
      const far = beyond.get(b), cost = gap(nodes[a], nodes[b]) / DEFAULTS.speed + 0.05;
      if (cost < (links[a].get(far) ?? Infinity)) { links[a].set(far, cost); shortcuts.set(a * nodes.length + far, portalPoint(portal)); }
      return;
    }
    const speed = runSpeed([0, (nor[a * 3 + 1] + nor[b * 3 + 1]) / 2, 0], DEFAULTS);
    links[a].set(b, gap(nodes[a], nodes[b]) / speed + (pads.some((g) => gap(g.at, nodes[b]) < g.reach + 0.6) ? 0.6 : 0));
  };
  for (let i = 0; i < index.length; i += 3)
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { join(index[i + a], index[i + b]); join(index[i + b], index[i + a]); }
  for (const g of pads) {
    const a = nearest(g.at), b = nearest(g.far);
    links[a].set(b, g.time);
    shortcuts.set(a * nodes.length + b, g.at);
  }

  /** Travel times from a point to everywhere, with path(p) giving waypoints to a destination. */
  function from(start) {
    const cost = new Float64Array(nodes.length).fill(Infinity), prev = new Int32Array(nodes.length).fill(-1);
    const root = nearest(start), heap = [[0, root]];
    cost[root] = 0;
    while (heap.length) {
      const [c, n] = pop(heap);
      if (c > cost[n]) continue;
      for (const [m, l] of links[n]) if (c + l < cost[m]) { cost[m] = c + l; prev[m] = n; push(heap, [c + l, m]); }
    }
    return {
      time: (p) => cost[nearest(p)],
      path(p) {
        const ids = [];
        for (let n = nearest(p); n >= 0; n = prev[n]) ids.push(n);
        ids.reverse();
        const way = [];
        for (let i = 1; i < ids.length; i++) {
          const gate = shortcuts.get(ids[i - 1] * nodes.length + ids[i]);
          if (gate) { way.push({ at: gate, gate: true }); break; } // replan on the other side
          way.push({ at: nodes[ids[i]], gate: false });
        }
        if (!way.at(-1)?.gate) way.push({ at: p, gate: false });
        return way;
      },
    };
  }
  return { from, size: nodes.length };
}

function push(h, v) {
  let i = h.push(v) - 1;
  while (i) { const p = (i - 1) >> 1; if (h[p][0] <= v[0]) break; h[i] = h[p]; i = p; }
  h[i] = v;
}
function pop(h) {
  const top = h[0], v = h.pop();
  if (!h.length) return top;
  let i = 0;
  for (;;) {
    let c = 2 * i + 1;
    if (c >= h.length) break;
    if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++;
    if (h[c][0] >= v[0]) break;
    h[i] = h[c]; i = c;
  }
  h[i] = v;
  return top;
}
