import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import * as S from './shaders.js';
import { buildWorld, makeRandom, pointAt } from './world.js';
import { Sound } from './sound.js';

const params = new URLSearchParams(location.search);
const seed = params.has('seed') ? Number(params.get('seed')) || 1 : (Math.random() * 1e9) | 0;
const traffic = Math.min(3, Math.max(0.2, Number(params.get('traffic')) || 1));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = makeRandom(seed);
const $ = (id) => document.getElementById(id);

const BLAST_DELAY = 0.38;   // seconds between the click and the blast
const BLAST_RADIUS = 3.3;
const MAX_PACKETS = 40, MAX_SEGMENTS = 1800, MAX_SPARKS = 2600;
const KINDS = {
  blue: { color: new THREE.Color(0.08, 0.36, 1.35), ripple: 2, speed: [7, 11], tail: [12, 19] },
  yellow: { color: new THREE.Color(1.25, 0.72, 0.06), ripple: 3, speed: [6, 10], tail: [11, 17] },
  red: { color: new THREE.Color(1.5, 0.07, 0.05), ripple: 1, speed: [9, 14], tail: [14, 23] },
};
const ICE = new THREE.Color(0.75, 0.95, 1.4);

// ---------------------------------------------------------------- renderer
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('view'), powerPreference: 'high-performance' });
} catch (e) {
  $('fail').hidden = false;
  throw e;
}
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // the finish pass encodes to sRGB
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
const composer = new EffectComposer(renderer,
  new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.62, 0.55, 0.32);
const finish = new ShaderPass(S.finish);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(bloom);
composer.addPass(finish);

const U = {
  uTime: { value: 0 },
  uScale: { value: 500 },
  uLight: { value: Array.from({ length: S.LIGHTS }, () => new THREE.Vector4(0, -99, 0, 0)) },
  uLightColor: { value: Array.from({ length: S.LIGHTS }, () => new THREE.Color(0, 0, 0)) },
  uRipple: { value: Array.from({ length: S.RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0)) },
  uPointer: { value: new THREE.Vector3(0, 0, 0) },
};
const material = (src, extra = {}, uniforms = {}) => new THREE.ShaderMaterial({
  vertexShader: src.vertex, fragmentShader: src.fragment, uniforms: { ...U, ...uniforms }, ...extra,
});
const GLOW = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

let quality = Math.min(devicePixelRatio || 1, 1.75);
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(quality);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(quality);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = w < h ? 66 : 48;
  camera.updateProjectionMatrix();
  U.uScale.value = (h * quality) / (2 * Math.tan((camera.fov * Math.PI) / 360));
}

// ---------------------------------------------------------------- the city
const world = buildWorld(rnd);
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3();
const add = (geo, mat, order = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false; m.renderOrder = order; scene.add(m); return m;
};

add(new THREE.SphereGeometry(200, 24, 12), material(S.sky, { side: THREE.BackSide, depthWrite: false }), -5);
add(new THREE.PlaneGeometry(420, 420).rotateX(-Math.PI / 2), material(S.floor), 0);

{ // Tracks: flat ribbons etched into the floor.
  const pos = [], seen = new Set();
  for (const r of world.routes) for (let n = 1; n < r.street.length; n++) {
    const a = r.street[n - 1], b = r.street[n], key = [...a, ...b].map((x) => x.toFixed(2)).join();
    if (seen.has(key)) continue;
    seen.add(key);
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * 0.055, nz = (dx / l) * 0.055, y = 0.02;
    const p = [[a[0] + nx, y, a[2] + nz], [b[0] + nx, y, b[2] + nz], [b[0] - nx, y, b[2] - nz], [a[0] - nx, y, a[2] - nz]];
    for (const k of [0, 1, 2, 0, 2, 3]) pos.push(...p[k]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const flat = { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  add(g, material(S.track, flat), 1);
  const pads = [];
  for (const r of world.routes) for (const [i, j] of [r.nodes[0], r.nodes.at(-1)]) pads.push([i * 2, j * 2]);
  for (let n = 0; n < 160; n++) { const p = rnd.pick(rnd.pick(world.routes).nodes); pads.push([p[0] * 2, p[1] * 2]); }
  const ring = new THREE.InstancedMesh(new THREE.RingGeometry(0.11, 0.2, 20).rotateX(-Math.PI / 2), material(S.track, flat), pads.length);
  pads.forEach(([x, z], n) => ring.setMatrixAt(n, M.makeTranslation(x, 0.025, z)));
  ring.frustumCulled = false; ring.renderOrder = 1; scene.add(ring);
}

function blocks(geo, list, defines) {
  const mesh = new THREE.InstancedMesh(geo, material(S.block, { defines }), list.length);
  const seeds = new Float32Array(list.length);
  list.forEach((b, n) => {
    mesh.setMatrixAt(n, M.compose(V1.set(b.x, b.y, b.z), Q.setFromAxisAngle(UP, b.turn || 0), V2.set(b.w, b.h, b.d)));
    seeds[n] = b.s ?? rnd();
  });
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  mesh.frustumCulled = false;
  scene.add(mesh);
}
const box = () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const chipParts = [];
for (const c of world.chips) {
  chipParts.push({ x: c.x, y: 0.05, z: c.z, w: c.w, h: 0.2, d: c.w });
  for (let k = -2; k <= 2; k++) {
    const o = k * c.w * 0.19;
    chipParts.push(c.turn ? { x: c.x, y: 0.02, z: c.z + o, w: c.w + 0.34, h: 0.06, d: 0.07 }
      : { x: c.x + o, y: 0.02, z: c.z, w: 0.07, h: 0.06, d: c.w + 0.34 });
  }
}
for (const r of world.relays) {
  chipParts.push({ x: r.x, y: 0, z: r.z, w: 0.9, h: 0.22, d: 0.9 }, { x: r.x, y: 0, z: r.z, w: 0.1, h: r.h, d: 0.1 },
    { x: r.x, y: r.h * 0.62, z: r.z, w: 0.8, h: 0.05, d: 0.05 }, { x: r.x, y: r.h * 0.8, z: r.z, w: 0.05, h: 0.05, d: 0.6 });
}
for (const g of world.gates) for (const side of [-0.84, 0.84]) {
  chipParts.push({ x: g.x + (g.alongX ? 0 : side), y: 0, z: g.z + (g.alongX ? side : 0), w: 0.14, h: 2.25, d: 0.14 });
}
blocks(box(), world.boxes, {});
blocks(box(), chipParts, {});
blocks(new THREE.CylinderGeometry(0.5, 0.5, 1, 28).translate(0, 0.5, 0), world.drums, { DRUM: 1 });

{ // Relay dishes.
  const profile = [];
  for (let n = 0; n <= 8; n++) profile.push(new THREE.Vector2(n * 0.07, n * n * 0.0052));
  const geo = new THREE.LatheGeometry(profile, 20).rotateX(0.95).translate(0, 0, 0.05);
  const mat = material(S.hologram, { ...GLOW, side: THREE.DoubleSide }, { uAlert: { value: 0 }, uHit: { value: 0 }, uHitColor: { value: ICE } });
  for (const r of world.relays) { const m = add(geo, mat, 3); m.position.set(r.x, r.h, r.z); r.dish = m; r.spin = rnd.range(-0.5, 0.5); }
}

const gateGeo = new THREE.PlaneGeometry(1.6, 2.1).translate(0, 1.1, 0);
const gateHit = new THREE.InstancedBufferAttribute(new Float32Array(world.gates.length), 1);
const gateTint = new THREE.InstancedBufferAttribute(new Float32Array(world.gates.length * 3), 3);
gateGeo.setAttribute('aHit', gateHit); gateGeo.setAttribute('aTint', gateTint);
const gateMesh = new THREE.InstancedMesh(gateGeo, material(S.gate, { ...GLOW, side: THREE.DoubleSide }), world.gates.length);
world.gates.forEach((g, n) => {
  g.n = n;
  gateMesh.setMatrixAt(n, M.compose(V1.set(g.x, 0, g.z), Q.setFromAxisAngle(UP, g.alongX ? Math.PI / 2 : 0), V2.set(1, 1, 1)));
});
gateMesh.frustumCulled = false; gateMesh.renderOrder = 4; scene.add(gateMesh);

// ---------------------------------------------------------------- vaults
const lockBody = (() => {
  const s = new THREE.Shape(), w = 0.5, h = 0.4, r = 0.12;
  s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r);
  s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r);
  s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
  const k = new THREE.Path();
  k.moveTo(-0.045, 0); k.lineTo(-0.075, -0.2); k.lineTo(0.075, -0.2); k.lineTo(0.045, 0);
  k.absarc(0, 0.06, 0.1, -0.9, Math.PI + 0.9, false);
  s.holes.push(k);
  return new THREE.ExtrudeGeometry(s, { depth: 0.24, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -0.12);
})();
class Arch extends THREE.Curve {
  getPoint(t, out = new THREE.Vector3()) {
    const leg = 0.34, r = 0.31, total = leg * 2 + Math.PI * r, d = t * total;
    if (d < leg) return out.set(0, d, 0);
    if (d > total - leg) return out.set(r * 2, total - d, 0);
    const a = Math.PI - (d - leg) / r;
    return out.set(r + Math.cos(a) * r, leg + Math.sin(a) * r, 0);
  }
}
const lockShackle = new THREE.TubeGeometry(new Arch(), 36, 0.065, 8);
for (const v of world.vaults) {
  const k = v.scale, own = { uAlert: { value: 0 }, uHit: { value: 0 }, uHitColor: { value: new THREE.Color() } };
  v.u = own; v.breach = 0;
  blocks(new THREE.CylinderGeometry(0.5, 0.52, 1, 6).translate(0, 0.5, 0), [
    { x: v.x, y: 0, z: v.z, w: 5.2 * k, h: 0.34 * k, d: 5.2 * k }, { x: v.x, y: 0.34 * k, z: v.z, w: 4 * k, h: 0.3 * k, d: 4 * k },
  ], { DRUM: 1 });
  const g = new THREE.Group();
  g.position.set(v.x, 0, v.z); g.scale.setScalar(k); scene.add(g);
  const glow = (geo) => { const m = new THREE.Mesh(geo, material(S.hologram, GLOW, own)); m.renderOrder = 5; return m; };
  const shell = new THREE.Mesh(new THREE.SphereGeometry(2.75, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2),
    material(S.dome, { ...GLOW, side: THREE.DoubleSide }, own));
  shell.renderOrder = 6;
  v.core = glow(new THREE.OctahedronGeometry(0.34)); v.core.position.y = 1.55;
  v.rings = [0.62, 0.8].map((r) => { const m = glow(new THREE.TorusGeometry(r, 0.018, 6, 48)); m.position.y = 1.55; return m; });
  v.lock = new THREE.Group(); v.lock.position.y = 3.9; v.lock.scale.setScalar(1.25);
  v.shackle = glow(lockShackle); v.shackle.position.set(-0.31, 0.4, 0);
  v.lock.add(glow(lockBody), v.shackle);
  g.add(shell, v.core, ...v.rings, v.lock);
}

{ // Hex digits drifting up out of the board.
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#fff'; x.font = '600 48px ui-monospace, Menlo, Consolas, monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
  [...'0123456789ABCDEF'].forEach((ch, n) => x.fillText(ch, (n % 4) * 64 + 32, Math.floor(n / 4) * 64 + 34));
  const count = 520, p = [], s = [];
  for (let n = 0; n < count; n++) {
    const node = rnd.pick(rnd.pick(world.routes).nodes);
    p.push(node[0] * 2 + rnd.range(-0.5, 0.5), 0, node[1] * 2 + rnd.range(-0.5, 0.5));
    s.push(rnd(), rnd.range(0.02, 0.07), rnd());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(s, 3));
  const pts = new THREE.Points(g, material(S.glyphs, GLOW, { uMap: { value: new THREE.CanvasTexture(c) } }));
  pts.frustumCulled = false; pts.renderOrder = 7; scene.add(pts);
}

// ---------------------------------------------------------------- moving parts
const instanced = (size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
const seg = { aFrom: instanced(3), aTo: instanced(3), aBack: instanced(2), aColor: instanced(3), aLook: instanced(3) };
let segCount = 0;
const trailGeo = (base) => {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index; g.setAttribute('position', base.attributes.position);
  for (const k in seg) g.setAttribute(k, seg[k]);
  return g;
};
const coreGeo = trailGeo(new THREE.BoxGeometry(1, 1, 1));
const haloGeo = trailGeo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
add(coreGeo, material(S.trailCore, GLOW, { uGain: { value: 1 } }), 8);
// Faintly visible through buildings, so no light is ever lost from sight.
add(coreGeo, material(S.trailCore, { ...GLOW, depthTest: false }, { uGain: { value: 0.13 } }), 8);
add(haloGeo, material(S.trailHalo, { ...GLOW, side: THREE.DoubleSide }), 7);
function segment(ax, ay, az, bx, by, bz, backA, backB, color, gain, tail, decay, width) {
  if (segCount >= MAX_SEGMENTS) return;
  const n = segCount++;
  seg.aFrom.setXYZ(n, ax, ay, az); seg.aTo.setXYZ(n, bx, by, bz); seg.aBack.setXY(n, backA, backB);
  seg.aColor.setXYZ(n, color.r * gain, color.g * gain, color.b * gain); seg.aLook.setXYZ(n, tail, decay, width);
}

const headGeo = new THREE.BufferGeometry();
const headPos = new THREE.BufferAttribute(new Float32Array(MAX_PACKETS * 6), 3), headCol = new THREE.BufferAttribute(new Float32Array(MAX_PACKETS * 6), 3);
headGeo.setAttribute('position', headPos); headGeo.setAttribute('aColor', headCol);
const headPoints = new THREE.Points(headGeo, material(S.heads, GLOW));
headPoints.frustumCulled = false; headPoints.renderOrder = 9; scene.add(headPoints);

const sparkGeo = new THREE.BufferGeometry();
const sp = { position: 3, aVel: 3, aColor: 3, aLife: 2 };
for (const k in sp) { sp[k] = new THREE.BufferAttribute(new Float32Array(MAX_SPARKS * sp[k]).fill(k === 'aLife' ? -99 : 0), sp[k]); sparkGeo.setAttribute(k, sp[k]); }
const sparkPoints = new THREE.Points(sparkGeo, material(S.sparks, GLOW));
sparkPoints.frustumCulled = false; sparkPoints.renderOrder = 9; scene.add(sparkPoints);
let sparkNext = 0;
function burst(p, color, count, speed, life = 0.9) {
  for (let n = 0; n < count; n++) {
    const i = sparkNext; sparkNext = (sparkNext + 1) % MAX_SPARKS;
    const a = Math.random() * 6.283, y = Math.random(), r = Math.sqrt(1 - y * y), s = speed * (0.3 + Math.random());
    sp.position.setXYZ(i, p.x, p.y, p.z);
    sp.aVel.setXYZ(i, Math.cos(a) * r * s, y * s * 1.1, Math.sin(a) * r * s);
    sp.aColor.setXYZ(i, color.r, color.g, color.b);
    sp.aLife.setXY(i, time, life * (0.4 + Math.random() * 0.8));
  }
  for (const k in sp) sp[k].needsUpdate = true;
}
let rippleNext = 0;
function ripple(x, z, kind) { U.uRipple.value[rippleNext].set(x, z, time, kind); rippleNext = (rippleNext + 1) % S.RIPPLES; }

const blasts = Array.from({ length: 6 }, () => {
  const u = { uAge: { value: 1 } };
  const ball = add(new THREE.SphereGeometry(1, 32, 20), material(S.blast, GLOW, u), 10);
  const ring = add(new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.95, 1.5), side: THREE.DoubleSide, ...GLOW }), 10);
  ball.visible = ring.visible = false;
  return { ball, ring, u, at: new THREE.Vector3(), start: -99, state: 0, kills: 0 };
});
const cursor = add(new THREE.RingGeometry(0.42, 0.47, 4, 1).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, ...GLOW }), 10);

// ---------------------------------------------------------------- packets
let time = 0, nextSpawn = 0.2, campaign = null, nextCampaign = 24;
let stopped = 0, breaches = 0;
const packets = [];
const sound = new Sound();

function spawn(kindName, vault) {
  if (packets.length >= MAX_PACKETS) return;
  const x = Math.random();
  const name = kindName || (x < 0.45 ? 'blue' : x < 0.73 ? 'yellow' : 'red');
  const kind = KINDS[name];
  const options = vault ? world.routes.filter((r) => r.vault === vault) : world.routes;
  const route = options[Math.floor(Math.random() * options.length)];
  const mix = (r) => r[0] + Math.random() * (r[1] - r[0]);
  packets.push({ name, kind, route, s: 0, speed: mix(kind.speed), tail: mix(kind.tail), state: 'run', t: 0, gate: 0, pos: pointAt(route, 0, new THREE.Vector3()), marked: false });
}

function kill(p, color = ICE) {
  if (p.state !== 'run') return false;
  p.state = 'broken'; p.t = 0;
  burst(p.pos, p.kind.color, 46, 7);
  burst(p.pos, color, 18, 5, 0.6);
  for (let d = 1; d < p.tail * 0.7 && d < p.s; d += 1.1) burst(pointAt(p.route, p.s - d, V3), p.kind.color, 4, 2.4, 0.8);
  return true;
}

function arrive(p) {
  p.state = 'done'; p.t = 0;
  const v = p.route.vault;
  v.u.uHit.value = 1; v.u.uHitColor.value.copy(p.kind.color);
  ripple(v.x, v.z, p.kind.ripple);
  burst(p.pos, p.kind.color, 26, 4);
  if (p.name === 'red') { v.breach = 4.5; breaches++; showScore(); sound.breach(); } else sound.arrive();
}

function movePackets(dt) {
  const ptr = U.uPointer.value;
  for (let n = packets.length - 1; n >= 0; n--) {
    const p = packets[n];
    p.t += dt;
    if (p.state === 'run') {
      // The pointer drags on lights that pass close to it.
      const near = ptr.z * Math.exp(-((p.pos.x - ptr.x) ** 2 + (p.pos.z - ptr.y) ** 2) * 0.09);
      p.s += p.speed * (1 - 0.45 * near) * dt;
      const g = p.route.gates.length > p.gate ? p.route.gates[p.gate] : null;
      if (g && p.s >= g.at) {
        p.gate++;
        g.gate.hit = 1; g.gate.color = p.kind.color;
        if (p.name === 'red' && Math.random() < 0.3) { p.s = g.at; pointAt(p.route, p.s, p.pos); kill(p, KINDS.yellow.color); continue; }
      }
      pointAt(p.route, p.s, p.pos);
      if (p.s >= p.route.length) { p.s = p.route.length; arrive(p); }
    } else {
      if (p.state === 'done') p.s += p.speed * dt;      // the tail drains into the core
      if (p.t > (p.state === 'done' ? p.tail / p.speed : 0.75)) packets.splice(n, 1);
    }
  }
  for (const r of world.routes) if (r.gates.length > 1 && !r.sorted) { r.gates.sort((a, b) => a.at - b.at); r.sorted = true; }
}

function drawPackets() {
  segCount = 0;
  let heads = 0, light = 0;
  for (const p of packets) {
    const { points, at, length } = p.route, tailEnd = Math.max(0, p.s - p.tail);
    const decay = p.state === 'broken' ? Math.min(1, p.t / 0.75) : 0;
    const head = Math.min(p.s, length);
    for (let n = 1; n < points.length; n++) {
      const lo = Math.max(at[n - 1], tailEnd), hi = Math.min(at[n], head);
      if (hi - lo < 0.001) continue;
      const a = points[n - 1], b = points[n], l = at[n] - at[n - 1], t0 = (lo - at[n - 1]) / l, t1 = (hi - at[n - 1]) / l;
      segment(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[2] + (b[2] - a[2]) * t0,
        a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, a[2] + (b[2] - a[2]) * t1,
        p.s - lo, p.s - hi, p.kind.color, 1, p.tail, decay, 0.15);
    }
    if (p.state === 'run') { headPos.setXYZ(heads, p.pos.x, p.pos.y, p.pos.z); headCol.setXYZ(heads++, p.kind.color.r, p.kind.color.g, p.kind.color.b); }
  }
  for (const d of drones) { headPos.setXYZ(heads, d.pos.x, d.pos.y - 0.12, d.pos.z); headCol.setXYZ(heads++, 0.25, 0.4, 0.5); }
  // The lights nearest the camera's focus are the ones that light their surroundings.
  const lit = packets.filter((p) => p.state !== 'done').sort((a, b) => a.pos.distanceToSquared(view.look) - b.pos.distanceToSquared(view.look));
  for (const b of blasts) if (b.state === 2 && light < 3) {
    const k = Math.max(0, 1 - (time - b.start) / 0.5);
    U.uLight.value[light].set(b.at.x, b.at.y + 0.8, b.at.z, 3.2 * k * k); U.uLightColor.value[light++].copy(ICE);
  }
  for (const p of lit) {
    if (light >= S.LIGHTS) break;
    U.uLight.value[light].set(p.pos.x, p.pos.y + 0.35, p.pos.z, p.state === 'run' ? 1.5 : 1.5 * Math.max(0, 1 - p.t * 2));
    U.uLightColor.value[light++].copy(p.kind.color);
  }
  while (light < S.LIGHTS) U.uLight.value[light++].w = 0;
  headGeo.setDrawRange(0, heads); headPos.needsUpdate = headCol.needsUpdate = true;
}

// ---------------------------------------------------------------- sentry drones
const drones = [0, 1, 2].map((n) => {
  const g = new THREE.Group();
  const hull = { uAlert: { value: 0 }, uHit: { value: 0 }, uHitColor: { value: ICE } };
  const mk = (geo) => { const m = new THREE.Mesh(geo, material(S.hologram, GLOW, hull)); m.renderOrder = 6; return m; };
  const body = mk(new THREE.OctahedronGeometry(0.26).scale(1, 0.55, 1.6)), rotor = mk(new THREE.TorusGeometry(0.46, 0.022, 6, 32).rotateX(Math.PI / 2));
  g.add(body, rotor); scene.add(g);
  return { g, rotor, pos: new THREE.Vector3(0, 6, 0), vel: new THREE.Vector3(), phase: n * 2.1, target: null, cool: 5 + n * 4, beam: 0, beamTo: new THREE.Vector3() };
});
function moveDrones(dt) {
  for (const d of drones) {
    d.cool -= dt; d.beam -= dt;
    if (d.target && d.target.state !== 'run') d.target = null;
    if (!d.target && d.cool < 0) {
      d.target = packets.find((p) => p.name === 'red' && p.state === 'run' && !p.marked && p.route.length - p.s > 16 && p.pos.distanceTo(d.pos) < 24) || null;
      if (d.target) d.target.marked = true; else d.cool = 0.6;
    }
    const t = d.phase + time * 0.11;
    V1.set(Math.sin(t * 1.3) * 25, 5 + Math.sin(t * 3) * 0.8, Math.cos(t + d.phase) * 25);
    if (d.target) { V1.copy(d.target.pos); V1.y = 3.6; }
    V1.sub(d.pos); const far = V1.length();
    d.vel.lerp(V1.multiplyScalar(Math.min(d.target ? 17 : 5, far * 2.2) / (far || 1)), 1 - Math.exp(-dt * 2.5));
    d.pos.addScaledVector(d.vel, dt);
    if (d.target && d.pos.distanceTo(d.target.pos) < 5.2) {
      d.beamTo.copy(d.target.pos); d.beam = 0.22; kill(d.target); d.target = null; d.cool = 9 + Math.random() * 9; sound.zap();
    }
    d.g.position.copy(d.pos);
    if (d.vel.lengthSq() > 0.05) d.g.rotation.y = Math.atan2(d.vel.x, d.vel.z);
    d.g.rotation.x = Math.min(d.vel.length() * 0.02, 0.35);
    d.rotor.rotation.y = time * 9;
  }
}
const drawBeams = () => { for (const d of drones) if (d.beam > 0) segment(d.pos.x, d.pos.y, d.pos.z, d.beamTo.x, d.beamTo.y, d.beamTo.z, 0, 0.01, ICE, d.beam * 5, 1, 0, 0.05); };

// ---------------------------------------------------------------- blasts
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ground = new THREE.Plane(UP, -0.09), aimed = new THREE.Vector3();
// Where a screen position lands. Lights climbing a mast or a vault count too.
function aim(x, y, out) {
  ndc.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
  ray.setFromCamera(ndc, camera);
  let best = 1.1, hit = null;
  for (const p of packets) if (p.state === 'run' && p.pos.y > 0.5) { const d = ray.ray.distanceToPoint(p.pos); if (d < best) { best = d; hit = p.pos; } }
  if (hit) return out.copy(hit);
  return ray.ray.intersectPlane(ground, out) && Math.hypot(out.x, out.z) < 130 ? out : null;
}
function fire(x, y) {
  if (!aim(x, y, V2)) return;
  const b = blasts.reduce((a, c) => (c.start < a.start ? c : a));
  b.at.copy(V2); b.start = time; b.state = 1; b.kills = 0;
  sound.charge();
}
function moveBlasts() {
  let kick = 0;
  for (const b of blasts) {
    const age = time - b.start;
    if (b.state === 1) {                                 // charging: the ring closes in
      const k = Math.min(1, age / BLAST_DELAY);
      b.ring.visible = true; b.ball.visible = false; b.ring.position.copy(b.at);
      b.ring.scale.setScalar(BLAST_RADIUS * (1 - k * k * 0.94)); b.ring.material.opacity = 0.25 + k * 0.75;
      if (k >= 1) { b.state = 2; b.start = time; ripple(b.at.x, b.at.z, 0); burst(b.at, ICE, 70, 8, 0.7); sound.blast(); }
    } else if (b.state === 2) {
      const k = age / 0.75, grow = 1 - Math.pow(1 - Math.min(1, k), 4);
      b.ball.visible = b.ring.visible = true; b.u.uAge.value = k;
      b.ball.position.copy(b.at); b.ball.scale.setScalar(0.15 + grow * BLAST_RADIUS * 0.8);
      b.ring.scale.setScalar(0.2 + grow * BLAST_RADIUS * 1.15); b.ring.material.opacity = Math.max(0, 1 - k) ** 2;
      kick = Math.max(kick, Math.exp(-age * 7));
      if (age < 0.22) for (const p of packets) if (p.state === 'run' && touches(p, b.at) && kill(p)) { stopped++; showScore(); }
      if (k >= 1) { b.state = 0; b.ball.visible = b.ring.visible = false; }
    }
  }
  finish.uniforms.uKick.value = calm ? 0 : kick;
}
// A blast stops a light if it catches the head or the bright front half of the tail.
function touches(p, at) {
  for (let d = 0; d <= p.tail * 0.5 && d <= p.s; d += 0.8) if (pointAt(p.route, p.s - d, V3).distanceTo(at) < BLAST_RADIUS) return true;
  return false;
}

// ---------------------------------------------------------------- camera
const view = { mode: 0, spin: Math.random() * 6.28, tilt: 0, zoom: 1, px: 0, py: 0, look: new THREE.Vector3(), pos: new THREE.Vector3(), ready: false };
const MODES = ['Drift', 'Street level', 'Overhead'];
function moveCamera(dt) {
  view.spin += dt * (calm ? 0.004 : 0.018);
  const t = time * 0.03, a = view.spin;
  let r = 25 + Math.sin(t * 1.7) * 7, h = 13.5 + Math.sin(t * 2.3 + 1) * 4.5;
  if (view.mode === 1) { r = 22 + Math.sin(t) * 3; h = 4.6 + Math.sin(t * 2) * 0.8; }
  if (view.mode === 2) { r = 8; h = 40; }
  r *= view.zoom; h = Math.max(2.2, h * view.zoom * (1 + view.tilt));
  const drift = view.mode === 2 ? 2 : 6;
  V1.set(Math.sin(t * 1.1) * drift, 0.8, Math.cos(t * 0.9) * drift);
  V2.set(V1.x + Math.cos(a) * r, h - view.py * 1.2, V1.z + Math.sin(a) * r);
  V2.x += -Math.sin(a) * view.px * 1.6; V2.z += Math.cos(a) * view.px * 1.6;
  const k = view.ready ? 1 - Math.exp(-dt * 1.8) : 1;
  view.ready = true;
  view.look.lerp(V1, k); view.pos.lerp(V2, k);
  camera.position.copy(view.pos);
  camera.lookAt(view.look);
  camera.updateMatrixWorld();
}

// ---------------------------------------------------------------- frame
const pointer = { x: 0, y: 0, last: -99, inside: false };
function step(dt) {
  time += dt; U.uTime.value = time; finish.uniforms.uTime.value = time;
  moveCamera(dt);

  nextSpawn -= dt;
  if (nextSpawn <= 0) { spawn(); nextSpawn = (-Math.log(1 - Math.random()) * 0.4 + 0.04) / traffic; }
  nextCampaign -= dt;
  if (nextCampaign <= 0) { campaign = { left: 9, t: 0, vault: rnd.pick(world.vaults) }; nextCampaign = 40 + Math.random() * 35; }
  if (campaign && (campaign.t -= dt) <= 0) { spawn('red', campaign.vault); campaign.t = 0.28; if (--campaign.left <= 0) campaign = null; }

  const ptr = U.uPointer.value, active = pointer.inside && time - pointer.last < 6;
  if (active && aim(pointer.x, pointer.y, aimed)) {
    if (ptr.z < 0.02) { ptr.x = aimed.x; ptr.y = aimed.z; }
    const k = 1 - Math.exp(-dt * 14);
    ptr.x += (aimed.x - ptr.x) * k; ptr.y += (aimed.z - ptr.y) * k;
  }
  ptr.z += ((active ? 1 : 0) - ptr.z) * (1 - Math.exp(-dt * 5));
  cursor.position.set(ptr.x, 0.12, ptr.y); cursor.rotation.y = time * 0.8; cursor.material.opacity = ptr.z * 0.8; cursor.scale.setScalar(1.6 + Math.sin(time * 4) * 0.08);

  movePackets(dt); moveDrones(dt); moveBlasts(); drawPackets(); drawBeams();
  coreGeo.instanceCount = haloGeo.instanceCount = segCount;
  for (const k in seg) seg[k].needsUpdate = true;

  for (const g of world.gates) { g.hit = Math.max(0, g.hit - dt * 1.3); gateHit.setX(g.n, g.hit); if (g.color) gateTint.setXYZ(g.n, g.color.r, g.color.g, g.color.b); }
  gateHit.needsUpdate = gateTint.needsUpdate = true;
  for (const r of world.relays) r.dish.rotation.y = time * r.spin;
  for (const v of world.vaults) {
    v.breach = Math.max(0, v.breach - dt);
    const bad = v.breach > 0 ? 1 : 0, u = v.u;
    u.uAlert.value += (bad - u.uAlert.value) * (1 - Math.exp(-dt * (bad ? 9 : 2)));
    u.uHit.value *= Math.exp(-dt * 2.6);
    v.lock.rotation.y = time * 0.5 + v.i; v.lock.position.y = 3.9 + Math.sin(time * 0.9 + v.i) * 0.12;
    v.shackle.rotation.y = -u.uAlert.value * 1.9; v.shackle.position.y = 0.4 + u.uAlert.value * 0.2;
    v.core.rotation.y = time * 0.9; v.core.scale.setScalar(1 + u.uHit.value * 0.5);
    v.rings[0].rotation.set(time * 0.7, time * 0.4, 0); v.rings[1].rotation.set(1.2 - time * 0.4, 0, time * 0.6);
  }
}

// Lower the resolution if this machine can't keep up.
let slow = 0, frames = 0;
function watchSpeed(ms) {
  if (ms > 200) return;
  slow += ms;
  if (++frames < 80) return;
  if (slow / frames > 25 && quality > 0.6) { quality = Math.max(0.6, quality * 0.8); resize(); }
  slow = frames = 0;
}

let lastFrame = 0, paused = false;
function loop(now) {
  requestAnimationFrame(loop);
  const ms = now - lastFrame; lastFrame = now;
  if (paused) return;
  watchSpeed(ms);
  step(Math.min(ms / 1000, 0.05));
  composer.render();
}

// ---------------------------------------------------------------- controls
const hud = $('hud');
let idle, hudOff = params.has('clean');
function wake() {
  document.body.classList.toggle('awake', !hudOff);
  document.body.classList.remove('hide-cursor');
  clearTimeout(idle);
  idle = setTimeout(() => { if (hud.contains(document.activeElement) && document.activeElement.matches(':focus-visible')) return; document.body.classList.remove('awake'); document.body.classList.add('hide-cursor'); }, 4500);
}
function showScore() { $('stopped').textContent = stopped; $('breaches').textContent = breaches; }
function say(text) { $('say').textContent = text; $('say').classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => $('say').classList.remove('on'), 1600); }

const canvas = renderer.domElement;
let press = null;
const track = (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.last = time; pointer.inside = true; view.px = (e.clientX / innerWidth) * 2 - 1; view.py = (e.clientY / innerHeight) * 2 - 1; };
addEventListener('pointermove', (e) => {
  wake(); track(e);
  if (!press) return;
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (Math.hypot(dx, dy) > 9) press.drag = true;
  if (press.drag) { view.spin -= (e.clientX - press.lx) * 0.005; view.tilt = Math.min(1.2, Math.max(-0.7, view.tilt + (e.clientY - press.ly) * 0.004)); }
  press.lx = e.clientX; press.ly = e.clientY;
});
canvas.addEventListener('pointerdown', (e) => { if (e.button) return; wake(); track(e); press = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY }; });
addEventListener('pointerup', (e) => { if (press && !press.drag && !paused) fire(press.x, press.y); press = null; if (e.pointerType === 'touch') pointer.inside = false; });
addEventListener('pointercancel', () => { press = null; });
document.documentElement.addEventListener('pointerleave', () => { pointer.inside = false; view.px = view.py = 0; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom = Math.min(1.7, Math.max(0.55, view.zoom * Math.exp(e.deltaY * 0.0008))); }, { passive: false });

const root = document.documentElement;
const askFull = root.requestFullscreen || root.webkitRequestFullscreen;
async function keepAwake() { try { await navigator.wakeLock?.request('screen'); } catch { /* not allowed here */ } }
async function fullScreen() {
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else { await askFull.call(root); keepAwake(); }
  } catch { say('Full screen is not available here'); }
}
function toggleSound() { const on = sound.toggle(); $('sound').textContent = on ? 'Turn sound off' : 'Turn sound on'; }
function nextView() { view.mode = (view.mode + 1) % MODES.length; view.tilt = 0; say(MODES[view.mode]); }
if (!askFull) $('full').hidden = true;
$('full').onclick = fullScreen; $('sound').onclick = toggleSound; $('camera').onclick = nextView;
document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });
document.addEventListener('visibilitychange', () => { if (!document.hidden && document.fullscreenElement) keepAwake(); });
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'f') fullScreen();
  else if (k === 'm') toggleSound();
  else if (k === 'c') nextView();
  else if (k === 'h') { hudOff = !hudOff; wake(); }
  else if (k === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); paused = !paused; say(paused ? 'Paused' : 'Playing'); }
});
addEventListener('resize', resize);

resize(); showScore();
for (let n = 0; n < 200; n++) step(0.04);   // open on a city that is already busy
wake();
window.cyberGrid = { seed, step, packets, world, camera, view, fire, render: () => composer.render(), score: () => ({ stopped, breaches }) };
if (!params.has('still')) requestAnimationFrame((t) => { lastFrame = t; loop(t); });
