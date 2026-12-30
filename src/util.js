// Math helpers, seeded RNG and fast gradient noise used across the game.
import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Frame-rate independent exponential approach. */
export const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
export const dampV = (v, target, rate, dt) => v.lerp(target, 1 - Math.exp(-rate * dt));
export const wrapPi = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const UP = V(0, 1, 0);
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const pick = a => a[(Math.random() * a.length) | 0];
export const easeOut = t => 1 - Math.pow(1 - clamp(t), 3);
export const easeInOut = t => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hash2 = (x, y) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// --- 2D gradient noise -------------------------------------------------------
const P = new Uint8Array(512), GX = new Float32Array(256), GY = new Float32Array(256);
{
  const r = rng(90210), p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  for (let i = 0; i < 256; i++) { GX[i] = Math.cos((i / 256) * TAU); GY[i] = Math.sin((i / 256) * TAU); }
}
/** Perlin noise, about -1..1 */
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const X = xi & 255, Y = yi & 255;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const a = P[P[X] + Y], b = P[P[X + 1] + Y], c = P[P[X] + Y + 1], d = P[P[X + 1] + Y + 1];
  const n00 = GX[a] * xf + GY[a] * yf, n10 = GX[b] * (xf - 1) + GY[b] * yf;
  const n01 = GX[c] * xf + GY[c] * (yf - 1), n11 = GX[d] * (xf - 1) + GY[d] * (yf - 1);
  const p = n00 + u * (n10 - n00), q = n01 + u * (n11 - n01);
  return (p + v * (q - p)) * 1.5;
}
export function fbm(x, y, oct) {
  let s = 0, a = .5;
  for (let i = 0; i < oct; i++) { s += a * noise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; a *= .5; }
  return s;
}
export function ridged(x, y, oct) {
  let s = 0, a = .5, w = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(noise(x, y)); n *= n;
    s += a * n * w; w = clamp(n * 1.6); x = x * 2.07 + 31.7; y = y * 2.07 - 13.3; a *= .5;
  }
  return s;
}

/** Index identical positions so displaced polyhedra shade smoothly. */
export function weld(g) {
  const p = g.attributes.position, m = new Map(), pos = [], idx = [];
  for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`; let j = m.get(k); if (j === undefined) { m.set(k, j = pos.length / 3); pos.push(p.getX(i), p.getY(i), p.getZ(i)); } idx.push(j); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setIndex(idx); o.computeVertexNormals(); return o;
}

/** Merge geometries that share the same attribute set. */
export function mergeGeos(list) {
  const names = Object.keys(list[0].attributes);
  const out = new THREE.BufferGeometry();
  let vc = 0, ic = 0;
  for (const g of list) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
  for (const n of names) {
    const s = list[0].attributes[n].itemSize, arr = new Float32Array(vc * s);
    let o = 0;
    for (const g of list) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, s));
  }
  const idx = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let o = 0, base = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[o++] = g.index.array[i] + base;
    else for (let i = 0; i < n; i++) idx[o++] = i + base;
    base += n;
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
