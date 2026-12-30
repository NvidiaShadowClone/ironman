// Procedural animation: layered joint poses with damped blending. Left-side values are mirrored for the right side.
import * as THREE from 'three';
import { V, clamp, damp, lerp, smooth, TAU } from '../util.js';

const E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), D = V(0, -1, 0);
// [x,y,z] per joint; keys ending in L mirror to R unless R is given
const POSES = {
  idle: { shoulderL: [.06, 0, .17], elbowL: [-.28, 0, 0], wristL: [0, 0, 0], fingAL: [0, 0, -.35], fingBL: [0, 0, -.5], hipL: [-.02, .10, .07], kneeL: [.06, 0, 0], ankleL: [-.03, 0, -.06], spine: [.02, 0, 0], chest: [-.03, 0, 0] },
  hover: { shoulderL: [.20, 0, .40], elbowL: [-.42, 0, .06], wristL: [.05, 0, 1.05], fingAL: [0, 0, .12], fingBL: [0, 0, -.1], hipL: [-.30, .06, .08], kneeL: [.55, 0, 0], ankleL: [.42, 0, 0], hipR: [.04, -.06, -.07], kneeR: [.26, 0, 0], ankleR: [.50, 0, 0], spine: [.05, 0, 0], chest: [-.06, 0, 0], neck: [.04, 0, 0] },
  fly: { shoulderL: [.24, 0, .34], elbowL: [-.16, 0, .05], wristL: [0, 0, .30], fingAL: [0, 0, -.1], fingBL: [0, 0, -.2], hipL: [.03, 0, .035], kneeL: [.10, 0, 0], ankleL: [.60, 0, 0], hipR: [.09, 0, -.035], kneeR: [.16, 0, 0], ankleR: [.60, 0, 0], spine: [-.05, 0, 0], chest: [-.12, 0, 0], neck: [-.42, 0, 0], head: [-.52, 0, 0] },
  boost: { shoulderL: [.10, 0, .10], elbowL: [-.04, 0, .02], wristL: [0, 0, .10], fingAL: [0, 0, -1.2], fingBL: [0, 0, -1.4], hipL: [.02, 0, .012], kneeL: [.03, 0, 0], ankleL: [.66, 0, 0], spine: [-.02, 0, 0], chest: [-.06, 0, 0], neck: [-.44, 0, 0], head: [-.60, 0, 0] },
  brake: { shoulderL: [-.95, 0, .62], elbowL: [-.45, 0, 0], wristL: [-1.05, 0, .2], fingAL: [0, 0, .2], fingBL: [0, 0, 0], hipL: [-.85, 0, .16], kneeL: [.75, 0, 0], ankleL: [-.12, 0, 0], hipR: [-.55, 0, -.16], kneeR: [.62, 0, 0], ankleR: [-.12, 0, 0], spine: [.20, 0, 0], chest: [.12, 0, 0], neck: [.10, 0, 0], head: [.05, 0, 0] },
  land: { shoulderL: [1.05, 0, .95], elbowL: [-.35, 0, 0], wristL: [0, 0, .3], shoulderR: [-1.02, 0, -.02], elbowR: [-.10, 0, 0], wristR: [0, 0, 0], fingAL: [0, 0, -.2], fingBL: [0, 0, -.3], fingAR: [0, 0, 1.4], fingBR: [0, 0, 1.6], hipL: [-1.72, .30, .22], kneeL: [1.62, 0, 0], ankleL: [-.36, 0, 0], hipR: [-.62, -.25, -.2], kneeR: [1.95, 0, 0], ankleR: [-.55, 0, 0], spine: [.42, 0, 0], chest: [.30, .12, 0], neck: [-.34, 0, 0], head: [-.40, 0, 0] },
  slam: { shoulderL: [.30, 0, 1.0], elbowL: [-.3, 0, 0], wristL: [0, 0, .4], shoulderR: [-2.35, 0, -.25], elbowR: [-.75, 0, 0], fingAR: [0, 0, 1.4], fingBR: [0, 0, 1.6], hipL: [-1.0, 0, .1], kneeL: [1.35, 0, 0], ankleL: [.2, 0, 0], hipR: [-.2, 0, -.08], kneeR: [.7, 0, 0], ankleR: [.4, 0, 0], spine: [.15, 0, 0], chest: [.12, -.3, 0], head: [-.1, 0, 0] },
  fall: { shoulderL: [-.4, 0, 1.45], elbowL: [-.6, 0, 0], hipL: [-.6, 0, .3], kneeL: [.9, 0, 0], hipR: [.2, 0, -.25], kneeR: [.6, 0, 0], ankleL: [.3, 0, 0], spine: [-.1, 0, 0], neck: [.2, 0, 0], fingAL: [0, 0, -.2], fingBL: [0, 0, -.3] },
  cannon: { shoulderL: [.62, 0, .72], elbowL: [-.62, 0, 0], wristL: [0, 0, .2], fingAL: [0, 0, -1.4], fingBL: [0, 0, -1.6], spine: [-.10, 0, 0], chest: [-.26, 0, 0] },
  rush: { shoulderR: [-3.0, 0, -.12], elbowR: [-.05, 0, 0], fingAR: [0, 0, 1.4], fingBR: [0, 0, 1.6], shoulderL: [.25, 0, .15], elbowL: [-.9, 0, 0], fingAL: [0, 0, -1.4], fingBL: [0, 0, -1.6], chest: [-.05, .28, 0] },
  carry: { shoulderL: [-.62, 0, .16], elbowL: [-1.02, 0, -.12], wristL: [0, 0, 1.2], fingAL: [0, 0, -.2], fingBL: [0, 0, -.3], chest: [-.10, 0, 0] },
  suitup: { shoulderL: [.05, 0, .62], elbowL: [-.10, 0, 0], wristL: [0, 0, 0], fingAL: [0, 0, .0], fingBL: [0, 0, -.1], hipL: [0, .05, .13], kneeL: [.03, 0, 0], ankleL: [0, 0, -.13], chest: [-.05, 0, 0], head: [-.05, 0, 0] },
};
const BODY = ['pelvis', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'fingAL', 'fingAR', 'fingBL', 'fingBR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
const ZERO = [0, 0, 0];
const get = (p, j) => { if (p[j]) return p[j]; if (j.endsWith('R')) { const l = p[j.slice(0, -1) + 'L']; if (l) return [l[0], -l[1], -l[2]]; } return null; };

export class Animator {
  constructor(rig) {
    this.rig = rig; this.t = 0; this.ph = 0; this.cur = {}; for (const j of BODY) this.cur[j] = [0, 0, 0]; this.w = {}; this.aimL = this.aimR = 0; this.pod = 0; this.flap = 0; this.recoilL = this.recoilR = 0; this.look = [0, 0]; this.punch = 0; this.pSide = 1; this.stepCb = null;
  }
  /** s: { base:{pose:weight}, run, speed, bank, aimL, aimR, aimDir(world), cannon, rush, punch, pod, g, thrust } */
  update(dt, s) {
    this.t += dt; const { rig, cur, t } = this, j = rig.j; let tot = 0; const b = s.base; for (const k in b) tot += b[k] || 0; tot = tot || 1;
    const rate = s.rate || 11, tgt = this.tgt || (this.tgt = {});
    for (const n of BODY) { let x = 0, y = 0, z = 0; for (const k in b) { const w = b[k] / tot; if (w < .001) continue; const p = get(POSES[k], n) || ZERO; x += p[0] * w; y += p[1] * w; z += p[2] * w; } tgt[n] = [x, y, z]; }
    const add = (n, x, y, z) => { const a = tgt[n]; a[0] += x; a[1] += y; a[2] += z; }, mix = (n, p, w) => { const a = tgt[n]; for (let i = 0; i < 3; i++) a[i] = lerp(a[i], p[i], w); };
    // walk / run cycle
    if (s.run > .01) {
      const r = s.run, sp = s.speed, fast = smooth(3, 11, sp); const was = this.ph; this.ph += dt * (3.2 + sp * lerp(.95, .62, fast)); const ph = this.ph, A = lerp(.42, .95, fast) * r, K = lerp(.75, 1.75, fast) * r;
      for (const [sd, o, m] of [['L', 0, 1], ['R', Math.PI, -1]]) { const q = ph + o, sn = Math.sin(q), c = Math.cos(q); add('hip' + sd, -A * sn - .12 * fast * r, 0, 0); add('knee' + sd, K * Math.max(0, c) * .9 + .12 * r, 0, 0); add('ankle' + sd, -.25 * r * sn + .35 * r * Math.max(0, -sn) * fast, 0, 0); add('shoulder' + sd, A * .85 * sn, 0, m * .02); add('elbow' + sd, -lerp(.15, 1.05, fast) * r - .25 * r * Math.max(0, -sn), 0, 0); mix('fingA' + sd, [0, 0, -m * 1.1], r * fast); }
      add('chest', .05 * fast, -Math.sin(ph) * .16 * r, 0); add('pelvis', 0, Math.sin(ph) * .10 * r, Math.cos(ph) * .03 * r); if (Math.floor(was / Math.PI) !== Math.floor(ph / Math.PI)) this.stepCb?.(fast);
      this.bob = Math.abs(Math.cos(ph)) * lerp(.02, .06, fast) * r;
    } else this.bob = 0;
    // breathing + micro motion
    const br = Math.sin(t * 1.7) * .012; add('chest', br, 0, 0); const jit = s.shiver || 0; if (jit) for (const n of ['shoulderL', 'shoulderR', 'hipL', 'hipR']) add(n, Math.sin(t * 53 + n.length * 7) * jit, 0, Math.cos(t * 47 + n.length) * jit);
    if (b.hover) { const h = b.hover / tot; add('hipL', Math.sin(t * 1.3) * .05 * h, 0, 0); add('hipR', Math.sin(t * 1.1 + 1) * .05 * h, 0, 0); add('shoulderL', 0, 0, Math.sin(t * 1.9) * .05 * h); add('shoulderR', 0, 0, -Math.sin(t * 1.7 + 2) * .05 * h); }
    // banking: outer arm spreads, torso and legs trail the turn
    const bk = s.bank || 0; if (bk) { add('spine', 0, 0, bk * .10); add('chest', 0, bk * .14, bk * .08); add('hipL', 0, 0, -bk * .12); add('hipR', 0, 0, -bk * .12); add('shoulderL', 0, 0, Math.max(0, bk) * .42); add('shoulderR', 0, 0, Math.min(0, bk) * .42); add('kneeL', Math.max(0, bk) * .25, 0, 0); add('kneeR', Math.max(0, -bk) * .25, 0, 0); }
    if (s.cannon) for (const n of BODY) { const p = get(POSES.cannon, n); if (p) mix(n, p, s.cannon * (n.startsWith('hip') || n.startsWith('knee') ? 0 : 1)); }
    if (s.carry) for (const n of BODY) { const p = POSES.carry[n] || (n !== 'chest' && !/^(hip|knee|ankle|spine|pelvis|neck|head)/.test(n) && get(POSES.carry, n)); if (p) mix(n, p, s.carry); }
    if (s.rush) for (const n of BODY) { const p = get(POSES.rush, n); if (p) mix(n, p, s.rush); }
    if (s.look) { add('head', clamp(-s.look[1], -.7, .7) * .6, clamp(s.look[0], -1.1, 1.1) * .6, 0); add('neck', clamp(-s.look[1], -.6, .6) * .3, clamp(s.look[0], -1, 1) * .3, 0); }
    if (this.punch > 0) { this.punch = Math.max(0, this.punch - dt * 3.6); const k = 1 - this.punch, st = smooth(.08, .30, k) * (1 - smooth(.5, 1, k)), pre = smooth(0, .08, k) * (1 - smooth(.08, .3, k)), m = this.pSide, S = m > 0 ? 'R' : 'L', O = m > 0 ? 'L' : 'R'; mix('shoulder' + S, [lerp(.7, -1.62, st), 0, m * .12], Math.max(st, pre)); mix('elbow' + S, [lerp(-2.1, -.04, st), 0, 0], Math.max(st, pre)); mix('fingA' + S, [0, 0, m * 1.4], 1); mix('fingB' + S, [0, 0, m * 1.6], 1); mix('shoulder' + O, [-.35, 0, -m * -.3], st); mix('elbow' + O, [-1.7, 0, 0], st); add('chest', .10 * st, m * .62 * st - m * .4 * pre, 0); add('pelvis', 0, m * .2 * st, 0); }
    for (const n of BODY) { const c = cur[n], a = tgt[n], k = 1 - Math.exp(-(n.startsWith('fing') ? 16 : this.punch > 0 && (n.startsWith('sh') || n.startsWith('el') || n === 'chest') ? 34 : rate) * dt); for (let i = 0; i < 3; i++) c[i] += (a[i] - c[i]) * k; j[n].quaternion.setFromEuler(E.set(c[0], c[1], c[2], 'YXZ')); }
    // arms aim along a world-space direction, palms open
    this.aimL = damp(this.aimL, s.aimL || 0, 16, dt); this.aimR = damp(this.aimR, s.aimR || 0, 16, dt); this.recoilL = damp(this.recoilL, 0, 13, dt); this.recoilR = damp(this.recoilR, 0, 13, dt);
    if (s.aimDir && (this.aimL > .01 || this.aimR > .01)) {
      rig.root.updateWorldMatrix(true, false); j.pelvis.updateWorldMatrix(false, false); j.spine.updateWorldMatrix(false, false); j.chest.updateWorldMatrix(false, false); const inv = Q2.setFromRotationMatrix(this._m || (this._m = new THREE.Matrix4())).copy(j.chest.getWorldQuaternion(new THREE.Quaternion())).invert(); const d = V().copy(s.aimDir).applyQuaternion(inv);
      for (const [S, k, m, rc] of [['L', this.aimL, 1, this.recoilL], ['R', this.aimR, -1, this.recoilR]]) if (k > .01) {
        const dd = V().copy(d); dd.x += m * -.03; dd.y += rc * .22; dd.normalize(); Q.setFromUnitVectors(D, dd); j['shoulder' + S].quaternion.slerp(Q, k); Q.setFromEuler(E.set(-rc * .7, 0, 0, 'YXZ')); j['elbow' + S].quaternion.slerp(Q, k);
        Q.setFromEuler(E.set(0, m * Math.PI / 2, m * 1.25, 'YXZ')); j['wrist' + S].quaternion.slerp(Q, k); Q.setFromEuler(E.set(0, 0, m * .25, 'YXZ')); j['fingA' + S].quaternion.slerp(Q, k); j['fingB' + S].quaternion.slerp(Q, k);
      }
    }
    // pauldrons follow half of the arm swing
    for (const S of ['L', 'R']) { Q.copy(j['shoulder' + S].quaternion); j['pauldron' + S].quaternion.identity().slerp(Q, .38); }
    // mechanical surfaces: ailerons, calf brakes, vanes, missile pods
    const th = s.thrust || 0, brk = s.brake || 0, sp = s.speed || 0, sup = smooth(200, 360, sp); this.pod = damp(this.pod, s.pod || 0, 9, dt);
    const set = (n, x, y, z) => { const o = j[n]; const u = o.userData.e || (o.userData.e = [0, 0, 0]); u[0] = damp(u[0], x, 14, dt); u[1] = y; u[2] = damp(u[2], z, 14, dt); o.rotation.set(u[0], u[1], u[2]); }, fl = Math.sin(t * 31) * .03 * th;
    for (const [S, m] of [['L', 1], ['R', -1]]) {
      const turn = clamp(-bk * m); const pitch = s.pitchRate || 0;
      set('flapUp' + S, .12 + brk * 1.15 + turn * .75 + Math.max(0, pitch) * .5 + fl, 0, m * .08); set('flapLo' + S, .10 + brk * .9 + turn * .5 + th * .16 - fl, m * -.5, 0); set('calfFlapO' + S, .10 + brk * 1.0 + th * .28 + turn * .4 - sup * .2 + fl, m * 1.0, 0); set('calfFlapI' + S, .10 + brk * 1.0 + th * .28 - sup * .2, m * -1.0, 0); set('foreFlap' + S, .10 + brk * .8 + (s['aim' + S] || 0) * .55, 0, 0);
      const w = j['wing' + S]; w.rotation.set(0, m * (.15 - sup * .3 + brk * .3), m * (-.05 + turn * .25 + th * .10)); const p = j['pod' + S]; p.position.y = lerp(.045, .125, this.pod); p.rotation.x = lerp(-.9, -.12, this.pod); p.scale.setScalar(lerp(.55, 1.05, this.pod));
    }
  }
}
void TAU;
