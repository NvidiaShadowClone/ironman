// Static world collision: axis-aligned boxes in a 2D spatial hash, plus the height field.
import { height, waterAt } from './terrain.js';
import { V, clamp } from '../util.js';

const CELL = 65;
export class Colliders {
  constructor() { this.map = new Map(); this.boxes = []; this.stamp = 0; }
  key(i, j) { return (i + 4096) * 8192 + (j + 4096); }
  /** Box from its base centre and full size. Returns the box so owners can disable it. */
  add(x, y, z, sx, sy, sz, tag = null) {
    const b = { x0: x - sx / 2, x1: x + sx / 2, y0: y, y1: y + sy, z0: z - sz / 2, z1: z + sz / 2, tag, off: false, s: 0 };
    this.boxes.push(b);
    for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++)
      for (let j = Math.floor(b.z0 / CELL); j <= Math.floor(b.z1 / CELL); j++) {
        const k = this.key(i, j); let l = this.map.get(k); if (!l) this.map.set(k, l = []); l.push(b);
      }
    return b;
  }
  /** Highest walkable surface under (x,z) at or below y+step. */
  ground(x, z, y = 1e9, step = .6) {
    let h = height(x, z);
    const l = this.map.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (l) for (const b of l) if (!b.off && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 <= y + step && b.y1 > h) h = b.y1;
    return h;
  }
  /** Push a sphere out of boxes. Returns the number of contacts; accumulates the normal in n. */
  sphere(p, r, n) {
    let hits = 0; const st = ++this.stamp;
    for (let i = Math.floor((p.x - r) / CELL); i <= Math.floor((p.x + r) / CELL); i++)
      for (let j = Math.floor((p.z - r) / CELL); j <= Math.floor((p.z + r) / CELL); j++) {
        const l = this.map.get(this.key(i, j)); if (!l) continue;
        for (const b of l) {
          if (b.off || b.s === st) continue; b.s = st;
          const cx = clamp(p.x, b.x0, b.x1), cy = clamp(p.y, b.y0, b.y1), cz = clamp(p.z, b.z0, b.z1);
          let dx = p.x - cx, dy = p.y - cy, dz = p.z - cz; const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.y += dy * k; p.z += dz * k; n.x += dx / d; n.y += dy / d; n.z += dz / d; }
          else { // centre is inside: leave through the nearest face
            const e = [p.x - b.x0, b.x1 - p.x, p.y - b.y0, b.y1 - p.y, p.z - b.z0, b.z1 - p.z]; if (b.y0 - r < height(p.x, p.z) + .1) e[2] = 1e9; let m = 0; for (let q = 1; q < 6; q++) if (e[q] < e[m]) m = q;   // never out through a floor
            if (m === 0) { p.x = b.x0 - r; n.x--; } else if (m === 1) { p.x = b.x1 + r; n.x++; } else if (m === 2) { p.y = b.y0 - r; n.y--; } else if (m === 3) { p.y = b.y1 + r; n.y++; } else if (m === 4) { p.z = b.z0 - r; n.z--; } else { p.z = b.z1 + r; n.z++; }
          }
          hits++; this.last = b;
        }
      }
    return hits;
  }
  /** Ray against boxes and (optionally) terrain. Returns {t, n, box, terrain} or null. */
  ray(o, d, max, terrain = true) {
    let best = max, bn = null, bb = null; const st = ++this.stamp;
    let i = Math.floor(o.x / CELL), j = Math.floor(o.z / CELL);
    const si = d.x > 0 ? 1 : -1, sj = d.z > 0 ? 1 : -1;
    const tdx = Math.abs(CELL / (d.x || 1e-9)), tdz = Math.abs(CELL / (d.z || 1e-9));
    let tx = ((d.x > 0 ? (i + 1) * CELL - o.x : o.x - i * CELL)) / Math.abs(d.x || 1e-9), tz = ((d.z > 0 ? (j + 1) * CELL - o.z : o.z - j * CELL)) / Math.abs(d.z || 1e-9);
    let t = 0;
    while (t < best) {
      const l = this.map.get(this.key(i, j));
      if (l) for (const b of l) {
        if (b.off || b.s === st) continue; b.s = st;
        let a = 0, c = best, ax = -1, sg = 0;
        const slab = (oo, dd, lo, hi, k) => {
          if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) a = 1e9; return; }
          let t0 = (lo - oo) / dd, t1 = (hi - oo) / dd, s = -1; if (t0 > t1) { const q = t0; t0 = t1; t1 = q; s = 1; }
          if (t0 > a) { a = t0; ax = k; sg = s; } if (t1 < c) c = t1;
        };
        slab(o.x, d.x, b.x0, b.x1, 0); slab(o.y, d.y, b.y0, b.y1, 1); slab(o.z, d.z, b.z0, b.z1, 2);
        if (a < c && a < best && ax >= 0) { best = a; bb = b; bn = V(ax === 0 ? sg : 0, ax === 1 ? sg : 0, ax === 2 ? sg : 0); }
      }
      if (tx < tz) { t = tx; tx += tdx; i += si; } else { t = tz; tz += tdz; j += sj; }
    }
    if (terrain) {
      let pt = 0, step = Math.max(3, Math.min(30, max / 40)), k = 0;
      for (let q = step; q < best + step && k++ < 90; q += step) {
        const u = Math.min(q, best), y = o.y + d.y * u, h = height(o.x + d.x * u, o.z + d.z * u);
        if (y < h) {
          let lo = pt, hi = u; for (let m = 0; m < 6; m++) { const md = (lo + hi) / 2; if (o.y + d.y * md < height(o.x + d.x * md, o.z + d.z * md)) hi = md; else lo = md; }
          return { t: hi, n: V(0, 1, 0), box: null, terrain: true };
        }
        pt = u; step *= 1.06;
      }
    }
    return bn ? { t: best, n: bn, box: bb, terrain: false } : null;
  }
  water(x, z) { return waterAt(x, z); }
}
