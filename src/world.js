// Builds the city: where vaults, relays, buildings and gates sit, and the
// tracks between them. Everything lives on a lattice of nodes CELL apart.
export const CELL = 2;
export const HALF = 22;               // nodes run from -HALF to +HALF on each axis
const SIZE = HALF * 2 + 1;
const TRACK_Y = 0.09;
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export function makeRandom(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + r() * (hi - lo);
  r.int = (lo, hi) => Math.floor(r.range(lo, hi + 1));
  r.pick = (list) => list[Math.floor(r() * list.length)];
  return r;
}

const id = (i, j) => (j + HALF) * SIZE + (i + HALF);
const edgeKey = (a, b) => (a < b ? a * 5000 + b : b * 5000 + a);

class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) {
    const { k, v } = this;
    let n = k.length;
    k.push(key); v.push(val);
    while (n) {
      const p = (n - 1) >> 1;
      if (k[p] <= key) break;
      k[n] = k[p]; v[n] = v[p]; n = p;
    }
    k[n] = key; v[n] = val;
  }
  pop() {
    const { k, v } = this;
    const top = v[0], key = k.pop(), val = v.pop(), len = k.length;
    if (len) {
      let n = 0;
      for (;;) {
        let c = n * 2 + 1;
        if (c >= len) break;
        if (c + 1 < len && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[n] = k[c]; v[n] = v[c]; n = c;
      }
      k[n] = key; v[n] = val;
    }
    return top;
  }
}

// Shortest path with a cost for turning and for reusing a track, which gives
// long straight runs that spread out like traces on a circuit board.
function findPath(from, to, blocked, used, rnd) {
  const cost = new Float32Array(SIZE * SIZE * 4).fill(Infinity);
  const prev = new Int32Array(SIZE * SIZE * 4).fill(-1);
  const heap = new Heap();
  const start = id(...from), goal = id(...to);
  const salt = rnd() * 1000;
  for (let d = 0; d < 4; d++) { cost[start * 4 + d] = 0; heap.push(0, start * 4 + d); }
  while (heap.k.length) {
    const s = heap.pop(), n = s >> 2, dir = s & 3;
    if (n === goal) {
      const out = [];
      for (let c = s; c !== -1; c = prev[c]) {
        const m = c >> 2;
        out.push([(m % SIZE) - HALF, Math.floor(m / SIZE) - HALF]);
      }
      return out.reverse();
    }
    const i = (n % SIZE) - HALF, j = Math.floor(n / SIZE) - HALF;
    for (let d = 0; d < 4; d++) {
      if (d === ((dir + 2) & 3)) continue;
      const ni = i + DIRS[d][0], nj = j + DIRS[d][1];
      if (Math.abs(ni) > HALF || Math.abs(nj) > HALF) continue;
      const m = id(ni, nj);
      if (blocked.has(m)) continue;
      const noise = Math.abs(Math.sin(m * 12.9898 + salt) * 43758.5453) % 1;
      const c = cost[s] + 1 + noise * 0.9 + (d === dir ? 0 : 2.6)
        + (used.get(edgeKey(n, m)) || 0) * 1.6;
      const t = m * 4 + d;
      if (c < cost[t]) { cost[t] = c; prev[t] = s; heap.push(c, t); }
    }
  }
  return null;
}

function chamfer(nodes) {
  const pts = nodes.map(([i, j]) => [i * CELL, TRACK_Y, j * CELL]);
  const out = [pts[0]];
  for (let n = 1; n < pts.length - 1; n++) {
    const a = pts[n - 1], b = pts[n], c = pts[n + 1];
    const d1 = [b[0] - a[0], b[2] - a[2]], d2 = [c[0] - b[0], c[2] - b[2]];
    if (d1[0] * d2[1] === d1[1] * d2[0]) continue;
    const k = 0.32;
    out.push([b[0] - d1[0] * k, TRACK_Y, b[2] - d1[1] * k]);
    out.push([b[0] + d2[0] * k, TRACK_Y, b[2] + d2[1] * k]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function measure(points) {
  const at = [0];
  for (let n = 1; n < points.length; n++) {
    const a = points[n - 1], b = points[n];
    at.push(at[n - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return at;
}

export function buildWorld(rnd) {
  const vaults = [
    [0, 0, 1.35],
    [rnd.int(10, 13), rnd.int(8, 12), 1],
    [-rnd.int(10, 13), rnd.int(9, 13), 1],
    [rnd.int(9, 13), -rnd.int(9, 12), 1],
    [-rnd.int(9, 12), -rnd.int(8, 13), 1],
  ].map(([i, j, scale]) => ({ i, j, scale, x: i * CELL, z: j * CELL }));

  const blocked = new Set();
  for (const v of vaults)
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) blocked.add(id(v.i + a, v.j + b));

  const cellTaken = new Set();
  const cellKey = (i, j) => i + ',' + j;   // the cell between node i,j and i+1,j+1
  const nearVault = (i, j, r) =>
    vaults.some((v) => Math.max(Math.abs(i + 0.5 - v.i), Math.abs(j + 0.5 - v.j)) < r);

  const relays = [];
  for (let tries = 0; relays.length < 11 && tries < 500; tries++) {
    const i = rnd.int(-19, 18), j = rnd.int(-19, 18);
    if (nearVault(i, j, 4.5) || relays.some((r) => Math.hypot(r.i - i, r.j - j) < 7)) continue;
    relays.push({ i, j, x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, h: rnd.range(4, 6.5) });
    cellTaken.add(cellKey(i, j));
  }

  // The last few points climb from the street, over the platform, into the core.
  const port = (v) => { const d = rnd.pick(DIRS); return { node: [v.i + d[0] * 2, v.j + d[1] * 2], d }; };
  const climb = (v, d) => {
    const r = 2.62 * v.scale, top = 0.72 * v.scale;
    const p = (dist, y) => [v.x + d[0] * dist, y, v.z + d[1] * dist];
    return [p(r, TRACK_Y), p(r, top), p(0.45, top), p(0.45, 2.1 * v.scale)];
  };

  const used = new Map(), routes = [];
  const addRoute = (from, head, vault, origin) => {
    const end = port(vault);
    const nodes = findPath(from, end.node, blocked, used, rnd);
    if (!nodes || nodes.length < 6) return;
    const edges = [];
    for (let n = 1; n < nodes.length; n++) {
      const k = edgeKey(id(...nodes[n - 1]), id(...nodes[n]));
      used.set(k, (used.get(k) || 0) + 1);
      edges.push(k);
    }
    const street = chamfer(nodes);
    const points = [...head, ...street, ...climb(vault, end.d)];
    const at = measure(points);
    routes.push({ points, at, length: at[at.length - 1], street, nodes, edges, vault, origin, gates: [] });
  };

  for (let n = 0; n < 34; n++) {
    const along = rnd.int(-HALF + 1, HALF - 1), side = rnd.pick([-HALF, HALF]);
    addRoute(rnd() < 0.5 ? [along, side] : [side, along], [], vaults[n % 5], 'edge');
  }
  for (const r of relays) for (let n = 0; n < 2; n++) {
    addRoute([r.i + rnd.int(0, 1), r.j + rnd.int(0, 1)],
      [[r.x, r.h, r.z], [r.x, TRACK_Y, r.z]], rnd.pick(vaults), 'relay');
  }
  for (let n = 0; n < 12; n++) {
    const a = vaults[n % 5], b = vaults[(n + 1 + rnd.int(0, 3)) % 5];
    if (a === b) continue;
    const s = port(a);
    addRoute(s.node, climb(a, s.d).reverse(), b, 'vault');
  }

  // Firewall gates stand over a busy stretch of track.
  const gates = [];
  for (let tries = 0; gates.length < 13 && tries < 900; tries++) {
    const r = rnd.pick(routes), n = rnd.int(3, r.nodes.length - 3);
    const a = r.nodes[n - 1], b = r.nodes[n];
    if (!a || !b) continue;
    const x = (a[0] + b[0]) / 2, j = (a[1] + b[1]) / 2;
    if (gates.some((g) => Math.hypot(g.x / CELL - x, g.z / CELL - j) < 6)) continue;
    if (vaults.some((v) => Math.hypot(v.i - x, v.j - j) < 4)) continue;
    const alongX = a[1] === b[1];
    const lo = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
    const cells = alongX ? [lo, [lo[0], lo[1] - 1]] : [lo, [lo[0] - 1, lo[1]]];
    if (cells.some((c) => cellTaken.has(cellKey(...c)))) continue;
    cells.forEach((c) => cellTaken.add(cellKey(...c)));
    gates.push({ x: x * CELL, z: j * CELL, alongX, key: edgeKey(id(...a), id(...b)), hit: 0, tint: 0 });
  }
  for (const r of routes) for (const g of gates) {
    if (!r.edges.includes(g.key)) continue;
    for (let n = 1; n < r.points.length; n++) {
      const a = r.points[n - 1], b = r.points[n];
      const len = r.at[n] - r.at[n - 1];
      if (len < 0.01 || a[1] > 0.2 || b[1] > 0.2) continue;
      const t = ((g.x - a[0]) * (b[0] - a[0]) + (g.z - a[2]) * (b[2] - a[2])) / (len * len);
      if (t < 0 || t > 1) continue;
      if (Math.hypot(a[0] + (b[0] - a[0]) * t - g.x, a[2] + (b[2] - a[2]) * t - g.z) > 0.1) continue;
      r.gates.push({ gate: g, at: r.at[n - 1] + len * t });
      break;
    }
  }

  // Buildings fill the cells between tracks, clustered into districts.
  const boxes = [], drums = [], chips = [];
  const p1 = rnd() * 9, p2 = rnd() * 9;
  for (let i = -HALF; i < HALF; i++) for (let j = -HALF; j < HALF; j++) {
    if (cellTaken.has(cellKey(i, j)) || nearVault(i, j, 2.6)) continue;
    const dense = 0.5 + 0.5 * Math.sin(i * 0.42 + p1) * Math.cos(j * 0.37 + p2);
    if (rnd() > 0.14 + dense * 0.42) continue;
    const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, kind = rnd();
    if (kind < 0.13) drums.push({ x, y: 0, z, w: 1.25, h: rnd.range(0.9, 1.9), d: 1.25, s: rnd() });
    else if (kind < 0.36) chips.push({ x, z, w: rnd.range(1, 1.35), turn: rnd() < 0.5 });
    else {
      const h = 0.35 + Math.pow(rnd(), 2.6) * (1.2 + dense * 3.8);
      const w = rnd.range(0.95, 1.45), d = rnd.range(0.95, 1.45);
      boxes.push({ x, y: 0, z, w, h, d, s: rnd() });
      if (h > 2 && rnd() < 0.6)
        boxes.push({ x, y: h, z, w: w * 0.6, h: h * rnd.range(0.15, 0.4), d: d * 0.6, s: rnd() });
    }
  }
  // The far skyline.
  for (let n = 0; n < 420; n++) {
    const a = rnd() * Math.PI * 2, r = rnd.range(56, 125);
    const w = rnd.range(2, 6);
    boxes.push({ x: Math.round(Math.cos(a) * r / 2) * 2 + 1, y: 0, z: Math.round(Math.sin(a) * r / 2) * 2 + 1,
      w, h: 1 + Math.pow(rnd(), 2) * (r - 45) * 0.32, d: rnd.range(2, 6), s: rnd() });
  }
  return { vaults, relays, routes, gates, boxes, drums, chips };
}

export function pointAt(route, s, out) {
  const { points, at } = route;
  let lo = 0, hi = at.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m; }
  const t = Math.min(1, Math.max(0, (s - at[lo]) / (at[hi] - at[lo] || 1)));
  const a = points[lo], b = points[hi];
  return out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}
