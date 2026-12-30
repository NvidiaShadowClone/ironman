// The suit-up platform: four robot arms that fetch armour plates from trays, press them onto the pilot, and take them off again.
import * as THREE from 'three';
import { V, UP, clamp, damp, lerp, smooth, easeInOut, TAU } from '../util.js';
import { G } from '../glsl.js';

const L0 = 1.1, L1 = 2.05, L2 = 1.75, LC = .64, S = .80, R = 2.72;      // shoulder height, both links, claw, scale, distance of the arm bases from the pilot
/** Which joints get plated in which part of the job, from the boots up. */
const SEQ = ['ankle', 'ankle', 'knee', 'knee', 'hip', 'hip', 'pelvis', 'spine', 'chest', 'shoulder', 'elbow', 'wrist', 'chest', 'neck', 'head'], T = V(), Q = V();

const nearL = (j, p) => j.hipL.getWorldPosition(V()).distanceTo(p) < j.hipR.getWorldPosition(V()).distanceTo(p);
function plateGeo(w, h, r) { // curved shell with a raised rib, so it reads as armour in the claw
  const g = new THREE.CylinderGeometry(r, r * .86, h, 12, 3, true, -w / 2, w), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h, a = Math.atan2(p.getX(i), p.getZ(i)) / w * 2, k = 1 + .10 * Math.max(0, 1 - Math.abs(a) * 3) - .07 * Math.abs(a) ** 3 - .10 * Math.max(0, Math.abs(y) * 2 - .55); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  g.translate(0, 0, -r); g.computeVertexNormals(); return g;
}

export class Gantry {
  /** at: { c: centre of the platform top, y: floor the arms stand on, face: yaw the pilot faces, arms, home } */
  constructor(at, game) {
    this.g = game; this.c = at.c; this.face = at.face; this.home = !!at.home; const Y = at.y; this.mode = 'idle'; this.k = 0; this.t = 0; this.w = 0; this.n = 0; const mats = this.mats = [0, 1].map(() => new THREE.MeshStandardMaterial({ metalness: .9, roughness: .36, side: THREE.DoubleSide })), geos = [plateGeo(1.7, .30, .15), plateGeo(1.3, .24, .20), plateGeo(2.1, .22, .12)];
    this.arms = at.arms.map((a, i) => {
      const an = Math.PI / 4 + i * Math.PI / 2, x = Math.cos(an), z = Math.sin(an); a.root.position.set(this.c.x + x * R, Y + .45, this.c.z + z * R); a.root.scale.setScalar(S); const col = a.col; void col;
      const plates = geos.map((q, n) => { const m = new THREE.Mesh(q, mats[n % 2]); m.rotation.x = -Math.PI / 2; m.position.set(0, .74, 0); m.scale.setScalar(1 / S); m.castShadow = true; m.visible = false; a.j3.add(m); return m; });
      const s = { ...a, i, sx: Math.sign(x), side: null, plates, tip: V(), v: V(), dir: V(), ph: i * .25, home: V(this.c.x + x * R * .62 - z * .35, Y + 2.35, this.c.z + z * R * .62 + x * .35), tray: V(this.c.x + x * R * .74, Y + 1.10, this.c.z + z * (R + .62)), aim: V(), hit: false, on: V() };
      s.tip.copy(s.home); s.dir.set(-x, -.5, -z).normalize(); s.aim.copy(s.dir); return s;
    });
    // trays with spare plates
    this.spare = []; for (const a of this.arms) { const g = new THREE.Group(); g.position.set(a.tray.x, Y + .1, a.tray.z); const st = new THREE.MeshStandardMaterial({ color: 0x23272c, metalness: .7, roughness: .4 }); g.add(new THREE.Mesh(new THREE.BoxGeometry(.72, .06, .5).translate(0, .80, 0), st), new THREE.Mesh(new THREE.CylinderGeometry(.06, .16, .8, 14).translate(0, .4, 0), st)); [-.2, .02, .22].forEach((x, k) => { const m = new THREE.Mesh(geos[k], mats[k % 2]); m.position.set(x, .90, 0); m.rotation.set(-1.25, 0, .3 * (k - 1)); m.castShadow = true; g.add(m); this.spare.push(m); }); g.traverse(o => { o.castShadow = o.receiveShadow = true; }); game.pipe.scene.add(g); game.col.add(a.tray.x, Y, a.tray.z, .5, .9, .4, 'hangar'); }
    for (const a of this.arms) this._pose(a);
  }
  /** Is the pilot standing on the platform? */
  near(p) { return Math.hypot(p.x - this.c.x, p.z - this.c.z) < 2.0 && Math.abs(p.y - this.c.y - 1) < .8; }
  /** The tower mends whatever lands on it. */
  heal(dt, P) { if (!this.home || !P.suit || P.asm || !this.near(P.pos) || P.mode !== 'ground') { this.in = 0; return; } if (!this.in) { this.in = 1; if (P.armor < P.maxArmor * .9) this.g.say('Welcome home. Repairing.', true); } P.armor = Math.min(P.maxArmor, P.armor + P.maxArmor * .16 * dt); P.energy = Math.min(P.maxEnergy, P.energy + P.maxEnergy * .3 * dt); }
  tint(cols) { this.mats[0].color.set(cols[0]); this.mats[1].color.set(cols[1]); for (const m of this.mats) m.envMap = this.g.env.studioEnv?.() || null; }
  /** mode 'on' | 'off' | 'hold' | 'idle'. k = how much of the suit is on, 0..1. */
  drive(mode, k, rig) { if (mode !== this.mode) { this.mode = mode; if (mode === 'on' || mode === 'off') { this.arms.forEach((a, i) => { a.ph = [0, .5, .25, .75][i] * .9; a.hit = false; }); this.tint(rig.cols); this.g.sound.play('servo', this.c); } } this.k = k; this.rig = rig; }
  release() { this.mode = 'idle'; for (const a of this.arms) for (const p of a.plates) p.visible = false; }

  update(dt) {
    this.t += dt; const act = this.mode === 'on' || this.mode === 'off', near = this.g.pipe.camera.position.distanceTo(this.c) < 90; if (!near) return; for (const m of this.spare) m.visible = true;
    for (const a of this.arms) {
      const tgt = T, aim = Q; let speed = 9;
      if (act && this.rig) {
        a.ph += dt / 1.05; if (a.ph >= 1) { a.ph -= 1; a.hit = false; this.n++; a.pl = (this.n + a.i) % 3; } const u = a.ph, on = this.mode === 'on', kk = clamp(on ? this.k + .05 : this.k - .03), n = SEQ[Math.min(SEQ.length - 1, Math.floor(kk * SEQ.length))], j = this.rig.j, L = nearL(j, a.root.position);
        const J = j[n] || j[n + (L ? 'L' : 'R')]; J.getWorldPosition(a.on); const out = V(a.root.position.x, 0, a.root.position.z).sub(V(a.on.x, 0, a.on.z)).normalize(); a.on.addScaledVector(out, /hip|pelvis|spine|chest/.test(n) ? .17 : n === 'head' ? .13 : .11); if (/knee|hip|elbow|shoulder/.test(n)) a.on.y -= .16; if (n === 'head') a.on.y += .10; if (n === 'ankle') a.on.y += .02;
        const reach = on ? smooth(.12, .46, u) * (1 - smooth(.60, .92, u)) : smooth(.06, .42, u) * (1 - smooth(.56, .94, u)); tgt.lerpVectors(a.tray, a.on, reach); tgt.y += Math.sin(Math.PI * reach) * .32; aim.copy(out).negate(); aim.y -= .12 + (1 - reach) * 1.6; aim.normalize(); speed = 15;
        const held = on ? u < .53 && u > .04 : u > .50 && u < .97, w = a.pl ?? a.i % 3; a.plates.forEach((p, q) => { p.visible = held && q === w; });
        if (!a.hit && u > .5) { a.hit = true; const p = a.on, g = this.g; g.sound.play('clank', p, .8); if (a.i % 2) g.sound.play('servo', p); g.fx.sparks(p, 9, 4, on ? [4, 2.4, 1] : [1.4, 2.4, 4], out, V(), .03); g.fx.glow(p, .5, [3, 2, 1], .12); g.cam.shake(.035); }
      } else if (this.mode === 'hold' && this.rig) { const n = a.sx > 0 ? 'shoulder' : 'elbow', s = nearL(this.rig.j, a.root.position) ? 'L' : 'R'; this.rig.j[n + s].getWorldPosition(tgt); const out = V(a.root.position.x, 0, a.root.position.z).sub(V(tgt.x, 0, tgt.z)).normalize(); tgt.addScaledVector(out, .24); aim.copy(out).negate(); speed = 6; }
      else { tgt.copy(a.home); tgt.y += Math.sin(this.t * .7 + a.i) * .05; aim.set(-Math.cos(Math.PI / 4 + a.i * Math.PI / 2), -.9, -Math.sin(Math.PI / 4 + a.i * Math.PI / 2)).normalize(); speed = 3.2; }
      // spring the claw towards its goal, so every move eases in and settles
      const h = Math.min(dt, .033), w2 = speed * speed; a.v.addScaledVector(V().copy(tgt).sub(a.tip), w2 * h).multiplyScalar(Math.exp(-2 * speed * h * .92)); a.tip.addScaledVector(a.v, h); a.dir.lerp(aim, 1 - Math.exp(-speed * h)).normalize(); this._pose(a);
    }
  }
  /** Two-link reach: turn the base, then solve shoulder and elbow so the claw ends up on the point, facing `dir`. */
  _pose(a) {
    const r = a.root, b = r.position, d = a.dir, wx = a.tip.x - d.x * LC * S - b.x, wy = (a.tip.y - d.y * LC * S - b.y) / S - L0, wz = a.tip.z - d.z * LC * S - b.z; r.rotation.set(0, Math.atan2(-wz, wx), 0); const x = Math.hypot(wx, wz) / S, D = clamp(Math.hypot(x, wy), .45, L1 + L2 - .02), al = Math.atan2(x, wy), A = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1)), t1 = al - A, ex = Math.sin(t1) * L1, ey = Math.cos(t1) * L1, t2 = Math.atan2(Math.sin(al) * D - ex, Math.cos(al) * D - ey), dh = (d.x * wx + d.z * wz) / (Math.hypot(wx, wz) || 1), t3 = Math.atan2(dh, d.y);
    a.j1.rotation.z = -t1; a.j2.rotation.z = -(t2 - t1); a.j3.rotation.z = -(t3 - t2);
  }
}
void UP; void damp; void lerp; void easeInOut; void TAU; void G;
