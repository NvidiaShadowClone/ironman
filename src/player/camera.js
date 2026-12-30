// Third-person chase camera with inertia, speed-driven FOV, collision and a helmet view.
import * as THREE from 'three';
import { V, clamp, damp, lerp, smooth, noise, UP } from '../util.js';

export class CameraRig {
  constructor(cam, col) { this.c = cam; this.col = col; this.mode = 0; this.trauma = 0; this.dist = 4; this.h = 1; this.side = .5; this.fov = 65; this.roll = 0; this.lag = V(); this.sv = V(); this.t = 0; this.kick = 0; this.cine = null; this.pull = 0; this.w = 0; }
  shake(k) { this.trauma = Math.min(1, this.trauma + k); }
  shakeAt(p, k) { const d = p.distanceTo(this.c.position); this.shake(clamp(k * 26 / (d + 18), 0, .75)); }
  update(dt, P) {
    this.t += dt; this.trauma = Math.max(0, this.trauma - dt * 1.25); const c = this.c;
    if (this.cine) { const s = this.cine; c.position.copy(s.pos); c.up.set(0, 1, 0); c.lookAt(s.look); this.fov = s.fov || 45; if (Math.abs(c.fov - this.fov) > .01) { c.fov = this.fov; c.updateProjectionMatrix(); } this._shake(.4); this.w = 0; c.near = .1; this.lag.set(0, 0, 0); this.sv.copy(P.vel); return; }
    const sp = P.vel.length(), fly = P.flyW, aim = P.aimT, sup = smooth(250, 420, sp), F = V(Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), Math.cos(P.yaw) * Math.cos(P.pitch)), R = V(-Math.cos(P.yaw), 0, Math.sin(P.yaw)), U = V().crossVectors(R, F);
    // inertia: the camera follows a smoothed velocity, so acceleration stretches the shot
    this.sv.lerp(P.vel, 1 - Math.exp(-3.4 * dt)); const lag = V().copy(this.sv).sub(P.vel).multiplyScalar(.030); if (lag.length() > 3.2) lag.setLength(3.2); this.lag.lerp(lag, 1 - Math.exp(-9 * dt)); this.kick = damp(this.kick, 0, 3.2, dt);
    const base = P.mode === 'ground' || P.mode === 'air' ? 3.7 : 4.5; let D = lerp(lerp(base, 4.7 + sp * .0028, fly), 2.5, aim * (1 - fly * .5)) + sup * 2.4 + this.kick * 1.2;
    this.dist = damp(this.dist, D, 5, dt); this.h = damp(this.h, lerp(lerp(.92, 1.15 + sup * .5, fly), .72, aim), 5, dt); this.side = damp(this.side, lerp(lerp(.62, 0, fly), .85, aim * (1 - fly * .6)) - P.bank * fly * .9, 4, dt); this.roll = damp(this.roll, P.bank * fly * .24, 4.5, dt);
    let f = lerp(61, 70, smooth(20, 100, sp)) + smooth(100, 520, sp) * 19 + this.kick * 7; f = lerp(f, 44 + fly * 10, aim); this.fov = damp(this.fov, f, 5, dt); this.w = damp(this.w, this.mode, 14, dt);
    const tp = V().copy(P.pos).addScaledVector(U, this.h).addScaledVector(R, this.side); const hd = V().copy(P.pos).addScaledVector(UP, .5);
    // slide the pivot, then the boom, out of geometry
    let hit = this.col.ray(hd, V().copy(tp).sub(hd).normalize(), tp.distanceTo(hd) + .3, false); if (hit) tp.copy(hd);
    const back = V().copy(F).multiplyScalar(-1).addScaledVector(this.lag, 1 / Math.max(2, this.dist)).normalize(); let d = this.dist; hit = this.col.ray(tp, back, d + .45, true); if (hit) d = Math.max(.6, hit.t - .4); this.bd = d < (this.bd ?? d) ? d : damp(this.bd ?? d, d, 7, dt);
    const pos = V().copy(tp).addScaledVector(back, this.bd); const g = this.col.ground(pos.x, pos.z, pos.y + .5) + .35; if (pos.y < g) pos.y = g;
    if (this.w > .5) { pos.copy(P.headPos()).addScaledVector(F, .16).addScaledVector(U, .02); }
    c.position.copy(pos); c.up.set(0, 1, 0); c.lookAt(V().copy(pos).add(F)); c.rotateZ(this.roll * (this.w > .5 ? 1.6 : 1)); const buzz = P.boosting ? .13 + sup * .05 : 0; this._shake(1, buzz);
    const near = this.w > .5 ? .12 : P.pos.y > 1200 ? .6 : .25; if (Math.abs(c.fov - this.fov) > .01 || c.near !== near) { c.fov = this.fov; c.near = near; c.updateProjectionMatrix(); }
  }
  _shake(k = 1, buzz = 0) { const s = (this.trauma * this.trauma + buzz * buzz) * k * (this.scale ?? 1); if (s < .0002) return; const t = this.t * 24, c = this.c; c.rotateX(noise(t, 1.5) * s * .075); c.rotateY(noise(t, 7.5) * s * .075); c.rotateZ(noise(t, 13.5) * s * .09); c.position.x += noise(t, 21.1) * s * .28; c.position.y += noise(t, 31.1) * s * .28; }
}
void THREE;
