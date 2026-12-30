// The player: locomotion state machine, flight model, collision response, suit state and thruster effects.
import * as THREE from 'three';
import { easeOut, V, UP, clamp, damp, lerp, smooth, wrapPi, rand, TAU, easeInOut } from '../util.js';
import { SuitRig, DESIGNS, JOINTS } from './suit.js';
import { MODELS } from './model.js';
import { plant } from './clear.js';
import { Animator } from './anim.js';
import { EMOTES } from './clips.js';
import { Sentry } from './sentry.js';
import { FirstPerson } from './fps.js';
import { Flame } from '../fx.js';
import { height, waterAt, HANGAR, inCity } from '../world/terrain.js';
import { G, LAYER, fxMat } from '../glsl.js';

const MACH = 343, FEET = 1.012;
export class Player {
  constructor(game) {
    const { pipe, col, fx, sound, cam } = this.g = game; this.col = col; this.fx = fx; this.snd = sound; this.cam = cam;
    this.pos = V(HANGAR.x - 8, HANGAR.y + .55 + FEET, HANGAR.z); this.vel = V(); this.dir = V(1, 0, 0); this.yaw = Math.PI / 2; this.pitch = 0; this.bodyYaw = this.yaw; this.bodyPitch = 0; this.roll = 0; this.bank = 0; this.lean = 0; this.sway = 0;
    this.mode = 'ground'; this.flyW = 0; this.hoverW = 0; this.landT = 0; this.landK = 0; this.airT = 0; this.spaceT = 0; this.rollT = 0; this.rollDir = 1; this.aimT = 0; this.boosting = false; this.sonic = false; this.thrust = 0; this.brake = 0; this.rush = null; this.iframes = 0; this.lastHurt = 99; this.gforce = 0; this.minAlt = 99; this.diveV = 0;
    this.rig = new SuitRig(DESIGNS.find(d => d.id === game.save.design) || DESIGNS[0], { physical: pipe.q.physical, cols: game.suitCols() }); this.root = this.rig.root; this.root.rotation.order = 'YXZ'; pipe.scene.add(this.root); this.anim = new Animator(this.rig); this.anim.stepCb = f => { if (this.mode === 'ground') { this.snd.play(this.suit ? 'step' : 'tick', this.pos); if (this.suit && f > .7) this.fx.dust(this.feet(), .3, 1, 1, undefined, .5); } };
    this.suit = false; this.rig.setAssembly(0); this.asm = null; this.applyStats(); this.armor = this.maxArmor; this.energy = this.maxEnergy; this.shield = false; this.shieldHp = 1; this.noBoost = 0;
    const j = this.rig.j, glow = this.rig.glow, F = (n, r = [0, 0, 0], h = 1) => new Flame(j[n], [0, 0, 0], .03, r, { value: glow }, { value: this.rig.tail }, h); this.flames = { boots: ['L', 'L', 'R', 'R'].map((s, i) => F('ankle' + s, [0, 0, 0], i % 2 ? 0 : 1)), hands: [F('wristL', [0, 0, -Math.PI / 2], .8), F('wristR', [0, 0, Math.PI / 2], .8)], back: [F('chest'), F('chest')], calf: [F('kneeL', [.32, 0, 0], .5), F('kneeR', [.32, 0, 0], .5)] };
    this.rig.onChange = () => this._mount(); this._mount();
    this.tr = { e: [0, 1].map(() => fx.trail({ n: 34, width: .13, life: .34 })), c: [0, 1].map(() => fx.trail({ n: 90, width: .22, kind: 'vapor', life: 3.2, grow: 9, wobble: 1.5, alpha: .6 })), w: [0, 1].map(() => fx.trail({ n: 44, width: .03, kind: 'edge', life: .8, grow: 4, wobble: .05, alpha: .55 })) };
    this.light = new THREE.PointLight(0x7cc4ff, 0, 26, 1.9); this.light.layers.enableAll(); pipe.scene.add(this.light);
    // vapour cone
    const cg = new THREE.CylinderGeometry(.35, 3.4, 3.6, 40, 8, true); cg.translate(0, -1.2, 0); this.cone = new THREE.Mesh(cg, fxMat({ uniforms: { uA: { value: 0 } }, side: THREE.DoubleSide, vertexShader: 'varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vec3 q=position;float k=1.-uv.y;q.xz*=1.+k*k*.55;vec4 p=modelViewMatrix*vec4(q,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: 'uniform float uA,uTime;uniform vec3 uKeyCol,uZenith,uHorizon;uniform sampler2D uNoise;varying vec2 vUv;varying vec3 vN,vV;void main(){float n=texture2D(uNoise,vec2(vUv.x*3.,vUv.y*.35+uTime*3.)).r*.7+texture2D(uNoise,vec2(vUv.x*8.,vUv.y+uTime*5.)).g*.3;float e=smoothstep(0.,.35,vUv.y)*smoothstep(1.,.72,vUv.y);float r=.35+.65*pow(1.-abs(dot(vN,vV)),1.5);gl_FragColor=vec4(uKeyCol*.33+uZenith*.4+uHorizon*.5,uA*e*r*smoothstep(.22,.7,n));}' })); this.cone.layers.set(LAYER.FX); this.cone.visible = false; this.cone.renderOrder = 17; pipe.scene.add(this.cone); this.coneA = 0;
    // shield
    this.shm = fxMat({ uniforms: { uK: { value: 0 }, uHit: { value: V(0, 0, 1) }, uHitA: { value: 0 }, uC: { value: glow } }, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying vec3 vP,vN,vV;void main(){vP=position;vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: `uniform float uK,uHitA,uTime;uniform vec3 uHit,uC;varying vec3 vP,vN,vV;float hex(vec2 p){p=abs(p);return max(dot(p,vec2(.5,.8660254)),p.x);}void main(){vec3 d=normalize(vP);vec2 uv=vec2(atan(d.z,d.x)*5.,d.y*8.);vec2 r=vec2(1.,1.7320508),h=r*.5;vec2 a=mod(uv,r)-h,b=mod(uv-h,r)-h;vec2 g=dot(a,a)<dot(b,b)?a:b;float e=smoothstep(.40,.49,hex(g));float f=pow(1.-abs(dot(vN,vV)),2.6);float hd=acos(clamp(dot(d,uHit),-1.,1.));float w=smoothstep(.22,0.,abs(hd-(1.-uHitA)*2.2))*uHitA;float sc=.5+.5*sin(d.y*9.-uTime*5.);float a1=f*.7+e*(.10+.35*f+.16*sc)+w*(.6+1.6*e);gl_FragColor=vec4((uC*1.3+.12)*a1*uK,1.);}` }); this.shMesh = new THREE.Mesh(new THREE.SphereGeometry(1.55, 40, 28), this.shm); this.shMesh.layers.set(LAYER.FX); this.shMesh.visible = false; this.shMesh.renderOrder = 23; pipe.scene.add(this.shMesh); this.shK = 0;
    this._q = new THREE.Quaternion(); this.nz = 0; this.rip = 0; this.fp = new FirstPerson(this);
  }
  /** Seat the flames on the nozzles of whichever suit is worn. */
  _mount() {
    const A = this.rig.anchors, F = this.flames, set = (f, [x, y, z, r], m) => { f.mesh.position.set(x * m, y, z); f.r = r; };
    F.boots.forEach((f, i) => set(f, A.boots[i % 2], i < 2 ? 1 : -1)); [1, -1].forEach((m, i) => { set(F.hands[i], A.palm, m); set(F.back[i], A.back, m); F.back[i].mesh.rotation.set(A.backRot[0], 0, A.backRot[2] * m); set(F.calf[i], A.calf, m); });
  }
  applyStats() {
    const u = this.g.save.up, m = this.rig?.design.mod || {}; this.mod = m;
    this.vCruise = 88 * (1 + u.speed * .05); this.vBoost = 385 * (1 + u.speed * .105) * (m.speed || 1); this.maxArmor = 100 * (1 + u.armor * .22) * (m.armor || 1); this.maxEnergy = 100 * (1 + u.energy * .22) * (m.energy || 1); this.dmg = (1 + u.weapons * .22) * (m.weapon || 1); this.turnK = m.turn || 1; this.meleeK = m.melee || 1; this.stealth = m.stealth || 1;
    this.armor = Math.min(this.armor ?? 1e9, this.maxArmor); this.energy = Math.min(this.energy ?? 1e9, this.maxEnergy);
  }
  get speed() { return this.vel.length(); }
  get flying() { return this.mode === 'fly' || this.mode === 'hover' || this.mode === 'slam'; }
  feet(o = V()) { return o.copy(this.pos).addScaledVector(UP, -FEET + .03); }
  headPos() { return this.rig.j.head.getWorldPosition(V()).addScaledVector(UP, this.rig.anchors.eye); }
  corePos() { return this.rig.j.chest.localToWorld(V(...this.rig.anchors.core)); }
  handPos(s) { return this.rig.j['wrist' + s].localToWorld(V(this.rig.anchors.hand[0] * (s === 'L' ? 1 : -1), this.rig.anchors.hand[1], this.rig.anchors.hand[2])); }
  aimDir(o = V()) { const c = Math.cos(this.pitch); return o.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c); }
  alt() { return this.pos.y - FEET - Math.max(this.col.ground(this.pos.x, this.pos.z, this.pos.y), waterAt(this.pos.x, this.pos.z)); }
  teleport(p, yaw = this.yaw, mode = 'ground') { this.endSwap(); this.dropSentry(); this.openK = this.openT = this.faceK = this.faceT = 0; this.rig.setOpen(0); this.pos.copy(p); this.vel.set(0, 0, 0); this.yaw = this.bodyYaw = yaw; this.pitch = 0; this.dir.set(Math.sin(yaw), 0, Math.cos(yaw)); this.mode = mode; this.landT = 0; this.rollT = 0; this.rush = null; for (const k in this.tr) for (const t of this.tr[k]) t.clear(); this.cam.sv.set(0, 0, 0); }

  /** Finish or cancel a change at once (menus, respawns). */
  endSwap() { if (this.leaver) { this._free(this.leaver.o); this.leaver = null; } const s = this.swap; if (!s) return; this.swap = null; this.stage = null; this._free(s.in); if (s.off) { this.rig.dropBoots(); if (this.rig.mmat) this.rig.mmat.userData.u.uFrom.value.set(0, 0, 0); this.rig.setAssembly(1); this.applyStats(); } this.openK = this.openT = 0; }

  // ---------------------------------------------------------------- state
  startFly(kick = 34) {
    this.anim.play('launch', { speed: this.mode === 'ground' ? 1 : 1.3 }); this.mode = 'fly'; const a = this.aimDir(); if (a.y < .12 && this.alt() < 4) { a.y = .30; a.normalize(); } this.dir.copy(a); this.vel.addScaledVector(a, kick); this.burst(1); this.thrustPulse = 1; if (this.alt() < 6) { this.fx.dust(this.feet(), 1.5, 14, 11); this.fx.ring(this.feet(), 7, UP, [.5, .7, 1], .5); }
  }
  /** Ignition: a hard flash in the suit's own flame colour, a shove on the camera and a crack of noise. */
  burst(k = 1) {
    this.burstT = this.g.time; const c = this.rig.glow, w = c.r > c.b, core = w ? [5, 3.2, 2.2] : [2.6, 4, 5.6], halo = w ? [3.4, .55, .30] : [.35, 1.15, 3.2], b = V().copy(this.rig.j.chest.getWorldPosition(V())).addScaledVector(this.vel, .012), back = V().copy(this.vel); if (back.lengthSq() < 1) back.set(0, 1, 0); back.normalize().multiplyScalar(-1);
    const fp = this.fp.on ? .25 : 1; const mv = V().copy(this.vel); this.fx.glow(b, 1.5 * k * fp, core, .14, 1, mv); this.fx.glow(b, 5 * k * fp, halo, .40, .35, mv); this.fx.star(b, 1.7 * k * fp, core, .20, mv); this.fx.star(b, 2.9 * k * fp, halo, .32, mv); this.fx.sparks(b, 26, 30, w ? [5, 1.6, .5] : [1.6, 3, 5], back, V().copy(this.vel).multiplyScalar(.75), .045); this.fx.ring(b, 9 * k, back, w ? [2.4, .8, .5] : [.6, 1.2, 2.4], .38); this.fx.smoke(b, 5, 1.6, w ? [.55, .42, .44] : [.5, .55, .62], 1.0, V().copy(this.vel).multiplyScalar(.25), 5); this.fx.light(b, w ? [1, .35, .18] : [.4, .7, 1], 420 * k, .34, 46);
    const f = this.g.pipe.fx; f.tint.set(w ? .95 : .22, w ? .16 : .45, w ? .14 : 1); f.tintK = Math.max(f.tintK, .42 * k * (this.fp.on ? .5 : 1)); this.cam.kick = 1.25 * k; this.cam.shake(.42 * k); this.snd.play('burst', null, k);
  }
  ignite() { this.anim.play('launch', { speed: 1.25 }); this.mode = 'hover'; this.vel.y = Math.max(this.vel.y, 5.5); this.snd.play('ignite', this.pos); this.snd.play('servo', this.pos); this.cam.shake(.16); this.thrustPulse = .7; if (this.alt() < 5) this.fx.dust(this.feet(), 1, 10, 8); }
  dodge(d) { if (this.rollT > 0 || !this.suit || this.energy < 5) return; this.rollT = .62; this.rollDir = d; this.anim.play('dodge'); this.energy -= 5; this.iframes = .5; const r = V(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); this.vel.addScaledVector(r, d * (this.mode === 'ground' ? 15 : 34)); if (this.mode === 'ground') { this.vel.y = 4; this.mode = 'air'; } this.snd.play('whoosh', this.pos); this.snd.play('servo', this.pos); this.g.combat?.breakLocks(this); }
  slam() { if (this.mode === 'slam' || this.landT > 0) return; if (this.mode === 'ground') { this.vel.y = 17; this.mode = 'air'; this.slamQ = .42; return; } this.mode = 'slam'; this.slamFrom = this.pos.y; const a = this.aimDir(); let tgt = null; if (a.y < -.12) { const h = this.col.ray(this.pos, a, 420); if (h && h.n.y > .6) tgt = V().copy(this.pos).addScaledVector(a, h.t); } this.slamT = tgt; this.vel.y = Math.min(this.vel.y, -30); this.snd.play('ignite', this.pos); this.snd.play('whoosh', this.pos, 1.3); }
  impactLand(vy) {
    const k = clamp((vy - 12) / 110), f = this.feet(); this.mode = 'ground'; this.vel.set(0, 0, 0); this.landT = lerp(.55, 1.15, k); this.landK = 1; const w = f.y < waterAt(f.x, f.z) + .5;
    this.snd.play('land', f, .5 + k * .8); this.cam.shake(.35 + k * .6); this.fx.ring(f, 7 + k * 22, UP, [.45, .75, 1.3], .6 + k * .3); this.fx.sphere(f, 5 + k * 13, [.35, .6, 1], .4); if (w) this.fx.spray(f, 40, 12, 18); else { this.fx.dust(f, 2 + k * 3, 16 + k * 26, 10 + k * 14, undefined, 2.2); this.fx.debris(f, 4 + k * 18, 8 + k * 12, [.2, .19, .18], .16 + k * .22); this.fx.decal(f, 2 + k * 5, UP, .35 + k); this.fx.sparks(f, 14 + k * 30, 14 + k * 14, [3, 1.8, .8]); }
    this.fx.light(V().copy(f).addScaledVector(UP, 2.4), [.5, .75, 1], 130 * (.4 + k), .4, 40); this.g.combat?.blast(f, 9 + k * 17, (55 + k * 190) * this.dmg * this.meleeK, 'player', { push: 26 }); this.g.missions?.event('slam', k);
  }
  hurt(d, from, kind = '') {
    if (this.dead || !this.suit || this.iframes > 0 || this.g.cineOn) return false; this.lastHurt = 0;
    if (this.shield) { const c = d * .55; this.energy -= c; if (from) { this.shm.uniforms.uHit.value.copy(from).sub(this.pos).normalize(); } this.shm.uniforms.uHitA.value = 1; this.snd.play('shieldHit', this.pos); if (this.energy <= 0) { this.energy = 0; this.setShield(false); this.g.say('Shield collapsed.'); } return true; }
    const was = this.armor / this.maxArmor; this.armor -= d; this.hitFlash = 1; if (d > 3 && !this.rush && !this.anim.playing('flinch')) this.anim.play('flinch', { flip: from && V().copy(from).sub(this.pos).dot(V(Math.cos(this.bodyYaw), 0, -Math.sin(this.bodyYaw))) < 0 ? -1 : 1 }); this.cam.shake(clamp(d * .02, .08, .5)); this.snd.play('hurt', this.pos); this.fx.sparks(this.pos, 10, 12, [3, 1.8, .7], null, this.vel); if (from) this.g.hud.hitFrom(from);
    const now = this.armor / this.maxArmor; if (was > .5 && now <= .5) this.g.say('Armour integrity at fifty percent.'); if (was > .25 && now <= .25) this.g.say('Warning. Armour critical. Break off.', true); if (this.armor <= 0) this.breakSuit(); void kind; return true;
  }
  breakSuit() { this.armor = 0; this.suit = false; this.setShield(false); this.rig.setAssembly(0); this.fx.explosion(this.pos, .7, this.vel, { noDebris: true }); this.fx.debris(this.pos, 30, 14, [.45, .5, .58], .45, this.vel); this.mode = 'air'; this.vel.multiplyScalar(.5); this.g.say('Suit lost. Summon a replacement, now!', true); this.g.hud.toast('ARMOUR DESTROYED', 'Press V to summon a replacement'); this.summonCd = 0; }
  setShield(v) { if (v === this.shield) return; if (v && (this.energy < 12 || !this.suit)) { this.snd.play('empty'); return; } this.shield = v; if (v) this.snd.play('shieldOn', this.pos); }
  /** V key: call the armour to the pilot, or step out of it on the ground. */
  summon() {
    if (this.asm || this.swap) return; if (this.mode === 'ground' && !this.backIn && this.g.gantry.near(this.pos)) return this.gantry(); const ground = this.mode === 'ground', sculpted = !!this.rig.design.model && MODELS[this.g.design().model]?.state === 'ready';
    if (!this.suit) {
      if (ground && sculpted) { // the empty suit flies in, opens up, and closes round the pilot
        const d = this.g.design(); if (this.sentry && (this.sentry.design !== d || this.sentry.pos.distanceTo(this.pos) > 700)) this.dropSentry(); const ind = this.indoors;
        if (!this.sentry) { this.sentry = new Sentry(this.g, d, this.g.suitCols()); const a = this.yaw + 2.6; this.sentry.copy(this.rig, ind ? V(HANGAR.x + 70, this.pos.y + 8, HANGAR.z + 2) : V(this.pos.x + Math.sin(a) * 120, this.pos.y + 70, this.pos.z + Math.cos(a) * 120), a); this.sentry.lift = 0; }
        const s = this.sentry; if (!this.backIn) { const by = !s.fly && Math.hypot(s.pos.x - this.pos.x, s.pos.z - this.pos.z) < 6 && Math.abs(s.pos.y - this.pos.y) < .5; this.asm = { call: 1, ph: 0, t: 0, pw: 0, w: by ? 1 : 0 }; this.g.say(by ? 'Opening up.' : 'Armour inbound.', true); if (by) s.want = 1; else s.goTo(this._spotNear(), this.bodyYaw, { air: true, h: ind || s.pos.distanceTo(this.pos) < 25 ? 1.2 : undefined }); return; } this.asm = { call: 1, ph: this._reach(s) ? 1 : 0, t: 0 }; this.g.say(this.asm.ph ? 'Opening up.' : 'Armour inbound.', true); if (!this.asm.ph) s.goTo(this._spot(s), this.bodyYaw); return;
      }
      this.dropSentry(); this.asm = { t: 0, d: ground ? 2.6 : 1.35, n: 0 }; this.g.say('Armour inbound.', true); this.rig.setDesign(this.g.design(), this.g.suitCols()); this.applyStats(); return;
    }
    if (ground && (this.g.missions?.idle || this.g.missions?.cur?.id === 'first')) { this.setShield(false); this.snd.play('servo'); this.g.say('Releasing armour.'); this.anim.halt(); if (this.rig.M) { this.asm = { exit: 1, t: 0 }; this.openT = 1; return; } this.asm = { t: 1, d: 1.6, out: true, n: 99 }; this.suit = false; return; }
    if ((this.summonCd || 0) > 0) { this.g.hud.toast('RESUPPLY RECHARGING', Math.ceil(this.summonCd) + ' s'); this.snd.play('empty'); return; }
    if (this.armor > this.maxArmor * .98) { this.g.hud.toast('ARMOUR INTACT', 'Resupply not needed'); return; } this.summonCd = 75; this.armor = Math.min(this.maxArmor, this.armor + this.maxArmor * .55); this.energy = this.maxEnergy; this.plate = 1; this.snd.play('clank'); this.g.say('Replacement plates locked in.'); this.fx.sphere(this.pos, 4, [.5, .9, 1.6], .6);
  }

  /** Aim assist: the reticle drags as it crosses a target and leans along with it while a weapon is up. */
  _assist(dt, inp, ctl) {
    const cb = this.g.combat, k = { off: 0, on: .6, strong: 1 }[this.g.settings.assist] ?? 1, e = cb?.focus; this.friction = 1; if (!k || !e || e.dead || !ctl || !this.suit) { this.asE = null; return; }
    const c = e.center ? e.center(V()) : e.pos, d = V().copy(c).sub(this.g.pipe.camera.position), y = Math.atan2(d.x, d.z), p = Math.atan2(d.y, Math.hypot(d.x, d.z)), hot = inp.btn[0] || inp.btn[2] || cb.firing > 0 || cb.cannonT > 0; this.friction = 1 - .45 * k * (hot ? 1 : .5);
    if (this.asE === e && hot && this.mode !== 'fly' || this.asE === e && inp.btn[2]) { const dy = wrapPi(y - this.asY), dp = p - this.asP, lim = 2.2 * dt; this.yaw = wrapPi(this.yaw + clamp(dy * .75 * k, -lim, lim)); this.pitch = clamp(this.pitch + clamp(dp * .75 * k, -lim, lim), -1.52, 1.52); const ey = wrapPi(y - this.yaw), ep = p - this.pitch, q = 1 - Math.exp(-1.9 * k * dt); this.yaw = wrapPi(this.yaw + ey * q); this.pitch += ep * q; } this.asE = e; this.asY = y; this.asP = p;
  }
  // ---------------------------------------------------------------- frame
  update(dt, inp, ctl) {
    const { col, fx, snd } = this; if (this.dead) { this._visual(dt, inp, false); return; }
    const sens = this.g.settings.sens * .0021 * lerp(1, .55, this.aimT) * (1 - smooth(120, 520, this.speed) * .25);
    this._assist(dt, inp, ctl); if (ctl) { const fr = this.friction ?? 1; this.yaw = wrapPi(this.yaw - inp.mx * sens * fr); this.pitch = clamp(this.pitch - inp.my * sens * fr * (this.g.settings.invert ? -1 : 1), -1.52, 1.52); }
    ctl = ctl && !this.gripped; const f = ctl ? inp.axis('KeyS', 'KeyW') : 0, r = ctl ? inp.axis('KeyA', 'KeyD') : 0, sp = ctl && inp.on('Space'), down = ctl && (inp.on('ControlLeft') || inp.on('KeyT')), shift = ctl && inp.on('ShiftLeft');
    this.iframes = Math.max(0, this.iframes - dt); this.lastHurt += dt; this.summonCd = Math.max(0, (this.summonCd || 0) - dt); this.landT = Math.max(0, this.landT - dt); const locked = this.landT > .35 || !!this.g.grab?.rooted;
    this.spaceT = sp ? this.spaceT + dt : 0; if (this.slamQ > 0 && (this.slamQ -= dt) <= 0) { this.slamQ = 0; if (this.mode === 'air') this.slam(); }
    if (ctl) {
      if (inp.dbl && this.suit) { if (this.mode === 'fly') { this.mode = 'hover'; snd.play('servo', this.pos); } else if (this.mode !== 'slam') this.startFly(); }
      if (inp.pressed('KeyZ')) this.dodge(-1); if (inp.pressed('KeyX')) this.dodge(1);
      if (inp.pressed('KeyB') && this.suit && this.rig.M && !this.backIn && !this.boosting) { this.faceT = this.faceT ? 0 : 1; snd.play('servo', this.pos); } if (inp.pressed('KeyG') && this.suit) this.slam(); this._emotes(inp, f || r || sp); if (inp.pressed('KeyV')) this.summon(); if (inp.pressed('KeyR') && this.suit) this.setShield(!this.shield);
    }
    // --- energy
    this.boosting = false; const canBoost = this.noBoost <= 0; if (this.shield) { this.energy -= 6 * dt; if (this.energy <= 0) this.setShield(false); }
    const F = V(Math.sin(this.yaw), 0, Math.cos(this.yaw)), R = V(-F.z, 0, F.x), wish = V().addScaledVector(F, f).addScaledVector(R, r); if (wish.lengthSq() > 1) wish.normalize(); const v0 = this._v0 || (this._v0 = V()); v0.copy(this.vel);

    if (this.mode === 'ground') {
      const top = this.suit ? (shift ? 17 : 7.6) : (shift ? 6.5 : 3.4), k = locked ? 0 : 1; if (this.asm?.exit && this.asm.left) { wish.set(Math.sin(this.bodyYaw), 0, Math.cos(this.bodyYaw)).multiplyScalar(1.7 / top); } const tv = wish.multiplyScalar(top * k); this.vel.x = damp(this.vel.x, tv.x, tv.lengthSq() ? 9 : 12, dt); this.vel.z = damp(this.vel.z, tv.z, tv.lengthSq() ? 9 : 12, dt); this.vel.y = 0;
      const ox = this.pos.x, oy = this.pos.y, oz = this.pos.z; this.pos.addScaledVector(this.vel, dt); const n = V(); this.pos.y -= .3; col.sphere(this.pos, .5, n); this.pos.y += .3; if (n.y < -.3) { this.pos.set(ox, oy, oz); this.vel.x = this.vel.z = 0; }   // too low to stand under: stop at the edge
      { const q = V(this.pos.x, this.pos.y + .65, this.pos.z), m = V(); if (col.sphere(q, .32, m) && m.y < -.3) { this.pos.set(ox, oy, oz); this.vel.x = this.vel.z = 0; } }
      const g = col.ground(this.pos.x, this.pos.z, this.pos.y - FEET, .65), w = waterAt(this.pos.x, this.pos.z);
      if (g < this.pos.y - FEET - .9) { this.mode = 'air'; this.airT = 0; } else this.pos.y = damp(this.pos.y, g + FEET, 22, dt);
      if (g < w - .9 && this.suit) { this.pos.y = w + FEET; this.ignite(); }
      if (ctl && !locked && inp.pressed('Space')) { this.anim.play('jump'); this.vel.y = this.suit ? 9.5 : 5.2; this.mode = 'air'; this.airT = 0; snd.play(this.suit ? 'servo' : 'tick', this.pos); }
    } else if (this.mode === 'air') {
      this.airT += dt; this.vel.y -= 21 * dt; const c = this.suit ? 14 : 7; this.vel.x += wish.x * c * dt; this.vel.z += wish.z * c * dt; if (!this.suit) { this.vel.y = Math.max(this.vel.y, -62); }
      if (this.suit && this.spaceT > .2 && !this.slamQ) this.ignite(); this._move(dt);
    } else if (this.mode === 'hover') {
      const top = shift && canBoost ? 62 : 27; const tv = wish.multiplyScalar(top); tv.y = (sp ? (shift ? 44 : 22) : 0) - (down ? 24 : 0) + Math.sin(this.g.time * 1.4) * .35; const k = 1 - Math.exp(-(tv.lengthSq() > 4 ? 2.7 : 2.0) * dt); this.vel.x += (tv.x - this.vel.x) * k; this.vel.z += (tv.z - this.vel.z) * k; this.vel.y += (tv.y - this.vel.y) * (1 - Math.exp(-3.2 * dt));
      if (shift && f > 0 && canBoost) this.startFly(22); else { if (shift && (sp || r)) { this.boosting = true; } this._move(dt); }
    } else if (this.mode === 'fly') this._fly(dt, f, r, sp, down, shift && canBoost);
    else if (this.mode === 'slam') {
      if (this.slamT) { const d = V().copy(this.slamT).sub(this.pos), h = Math.max(6, -d.y); d.y = 0; const tt = h / Math.max(40, -this.vel.y); this.vel.x = damp(this.vel.x, d.x / Math.max(tt, .12), 6, dt); this.vel.z = damp(this.vel.z, d.z / Math.max(tt, .12), 6, dt); } else { this.vel.x = damp(this.vel.x, 0, 1.6, dt); this.vel.z = damp(this.vel.z, 0, 1.6, dt); }
      this.vel.y = Math.max(-170, this.vel.y - 150 * dt); this._move(dt);
    }
    if (this.boosting) { this.energy -= 3.4 * dt; if (this.energy <= 0) { this.energy = 0; this.noBoost = 2.2; this.g.say('Capacitors drained.'); } } else { this.noBoost = Math.max(0, this.noBoost - dt); if (!this.shield) this.energy = Math.min(this.maxEnergy, this.energy + (this.mode === 'ground' ? 20 : 10) * dt * (1 + this.g.save.up.energy * .08)); }
    if (this.lastHurt > 9 && this.suit) this.armor = Math.min(this.maxArmor, this.armor + this.maxArmor * .025 * dt);
    this.gforce = damp(this.gforce, V().copy(this.vel).sub(v0).divideScalar(Math.max(dt, .001)).length() / 9.8 + (this.mode === 'ground' ? 1 : .4), 5, dt);
    if (this.pos.y > 5600) this.vel.y -= (this.pos.y - 5600) * .12 * dt * 10;
    // near-ground pull-out bonus
    const a = this.altNow = this.alt(); if (this.mode === 'fly' && this.vel.y < -70) this.diveV = Math.max(this.diveV, -this.vel.y); if (this.diveV > 0 && this.vel.y > -8) { if (a < 16 && this.mode === 'fly') this.g.style('LAST-SECOND PULL-UP', Math.round(20 + this.diveV * .3)); this.diveV = 0; }
    this._assembly(dt); this._swap(dt); this._visual(dt, inp, ctl);
  }

  _fly(dt, f, r, up, down, boost) {
    const sp = this.vel.length(), a = this.aimDir(); if (r) { this.yaw = wrapPi(this.yaw - r * lerp(1.25, .62, smooth(80, 420, sp)) * dt); }
    const tgt = V().copy(a); if (up) tgt.y += .75; if (down) tgt.y -= .75; tgt.normalize();
    // steer: turn rate falls with speed, ease-in near the target keeps it smooth
    const ang = this.dir.angleTo(tgt), w = lerp(3.5, 1.35, smooth(50, 430, sp)) * this.turnK * (this.brake > .3 ? 1.35 : 1); if (ang > 1e-4) { const st = Math.min(ang, Math.min(w, ang * 5.2) * dt), ax = V().crossVectors(this.dir, tgt); if (ax.lengthSq() < 1e-8) ax.copy(UP); this.dir.applyAxisAngle(ax.normalize(), st).normalize(); }
    const err = wrapPi(Math.atan2(tgt.x, tgt.z) - Math.atan2(this.dir.x, this.dir.z)) * Math.sqrt(Math.max(0, 1 - this.dir.y * this.dir.y)); this.bank = damp(this.bank, clamp(-err * 2.5 + r * .5, -1.3, 1.3), 5, dt); this.pitchRate = damp(this.pitchRate || 0, clamp((tgt.y - this.dir.y) * 2.2, -1, 1), 5, dt);
    let v = this.vel.dot(this.dir); const slip = V().copy(this.vel).addScaledVector(this.dir, -v); const brake = f < 0;
    if (boost && !brake) { this.boosting = true; if (!this.wasBoost && this.g.time - (this.burstT ?? -9) > 1.1) this.burst(.8); v += (108 * Math.max(0, 1 - v / this.vBoost) + 10) * dt; if (v > this.vBoost) v = damp(v, this.vBoost, .5, dt); }
    else { const t = brake ? 0 : f > 0 ? this.vCruise : 46; if (brake) v -= Math.min(v, (70 + v * .55) * dt); else if (v < t) v += Math.min(t - v, 58 * dt); else v = damp(v, t, f > 0 ? .28 : .42, dt); }
    v -= this.dir.y * (this.dir.y < 0 ? 26 : 13) * dt; v = Math.max(0, v);
    // sideways momentum bleeds off, so hard turns drift before they bite
    const bleed = Math.exp(-lerp(4.2, 2.5, smooth(80, 420, sp)) * dt), s2 = slip.lengthSq(); v = Math.sqrt(v * v + s2 * (1 - bleed * bleed) * .8); slip.multiplyScalar(bleed); this.vel.copy(this.dir).multiplyScalar(v).add(slip); this.brake = damp(this.brake, brake ? 1 : 0, 7, dt);
    this.wasBoost = this.boosting;
    // Mach transition
    if (!this.sonic && v > MACH) { this.sonic = true; this._boom(); } else if (this.sonic && v < MACH * .93) this.sonic = false;
    if (v < 13 && f <= 0 && !boost) { this.mode = 'hover'; this.snd.play('servo', this.pos); return; } this._move(dt);
  }
  _boom() { this.snd.play('boom'); this.cam.shake(.75); this.cam.kick = 1.6; this.coneA = 1.35; this.g.pipe.fx.flash = .10; const n = V().copy(this.vel).normalize(); this.fx.ring(this.pos, 24, n, [.5, .6, .8], .5); this.fx.ring(this.pos, 58, n, [.22, .28, .38], 1.0); { const s = V().crossVectors(n, Math.abs(n.y) > .9 ? V(1, 0, 0) : UP).normalize(), u = V().crossVectors(s, n); for (let i = 0; i < 26; i++) { const a = i / 26 * TAU + rand(.15), d = V().addScaledVector(s, Math.cos(a)).addScaledVector(u, Math.sin(a)); this.fx.alpha.spawn(1, V().copy(this.pos).addScaledVector(d, 1.6), V().copy(d).multiplyScalar(rand(20, 32)).addScaledVector(this.vel, .12), rand(.35, .7), 1.1, rand(4, 7), .95, 1, 1.05, rand(.22, .4), 2.6); } } if (this.altNow < 30) { const f = V().copy(this.pos); f.y -= this.altNow; if (this.col.ground(f.x, f.z, f.y + 1) <= waterAt(f.x, f.z)) this.fx.spray(f, 60, 22, 26); else this.fx.dust(f, 8, 40, 22); } this.g.stat('booms'); if (!this.g.flags.boom) { this.g.flags.boom = 1; this.g.say('Mach one. Sound barrier broken.', true); } this.g.missions?.event('boom'); }

  /** Sub-stepped motion and collision for airborne modes. */
  _move(dt) {
    const px = this.pos.x, py = this.pos.y, pz = this.pos.z, want = this.vel.length() * dt; this._step(dt);
    // wedged inside overlapping structures: climb out through the roof
    if (want > .3 && Math.hypot(this.pos.x - px, this.pos.y - py, this.pos.z - pz) < want * .04) { if ((this.wedge = (this.wedge || 0) + dt) > .35) { this.wedge = 0; const top = this.col.ground(this.pos.x, this.pos.z); if (top > this.pos.y - 1.2) this.pos.y = top + FEET + .3; this.vel.multiplyScalar(.2); if (this.mode === 'fly') this.mode = 'hover'; } } else this.wedge = 0;
  }
  _step(dt) {
    const n = Math.min(12, Math.max(1, Math.ceil(this.vel.length() * dt / 1.6))), h = dt / n, rad = .8;
    for (let i = 0; i < n; i++) {
      const p = this.pos; p.addScaledVector(this.vel, h); const nn = V(); let hit = this.col.sphere(p, rad, nn), feetY = p.y - FEET; { const L = hit && this.col.last; if (L && this.mode === 'hover' && L.y1 > feetY && L.y1 - feetY < 1.7 && Math.abs(nn.y) < .5) this.vel.y = Math.max(this.vel.y, 4); }   // hover over a low ledge instead of leaning on it
      let  g = height(p.x, p.z); const w = waterAt(p.x, p.z), upright = this.mode !== 'fly';
      // building tops count as floor
      const top = this.col.ground(p.x, p.z, feetY + .7, .1); const floor = Math.max(g, top), clear = upright ? FEET : .55;
      if (p.y - clear < floor) {
        const vy = -this.vel.y; if (this.mode === 'slam') { p.y = floor + FEET; this.impactLand(Math.max(vy, 60)); return; }
        if (!this.suit) { p.y = floor + FEET; if (vy > 20) { this.g.pilotDown(); return; } this.mode = 'ground'; return; }
        if (upright) { p.y = floor + FEET; if (this.mode === 'hover' && !(this.vel.y < -1)) { this.vel.y = Math.max(0, this.vel.y); continue; } if (vy > 17) this.impactLand(vy); else { this.mode = 'ground'; if (vy > 4) this.anim.play('touchdown'); this.landT = .12; this.snd.play('land', p, .25); this.fx.dust(this.feet(), .6, 5, 3, undefined, .8); } this.vel.y = 0; return; }
        // flying into terrain: skim if shallow, crash if steep
        const e = 1.5, N = top > g ? V(0, 1, 0) : V(height(p.x - e, p.z) - height(p.x + e, p.z), 2 * e, height(p.x, p.z - e) - height(p.x, p.z + e)).normalize(); p.y = floor + clear + .02; this._bump(N, true); if (this.mode !== 'fly') return; continue;
      }
      if (hit && nn.lengthSq() > .01) { nn.normalize(); if (nn.y > .7 && this.mode === 'slam') { this.impactLand(Math.max(-this.vel.y, 60)); return; } if (nn.y > .7 && upright && this.vel.y < 0) { continue; } this._bump(nn, false); if (this.mode !== 'fly' && this.mode !== 'hover') return; }
      // sea
      if (p.y - (upright ? FEET : .3) < w && g < w) { if (!this.suit) { this.g.pilotDown(); return; } if (this.mode === 'slam') { p.y = w + FEET + .5; this.snd.play('land', p, .8); this.fx.spray(this.feet(), 70, 14, 26); this.g.water.ripple(p.x, p.z, 3); this.cam.shake(.6); this.mode = 'hover'; this.vel.set(0, 14, 0); return; } const vi = -this.vel.y; p.y = w + (upright ? FEET : .3); if (vi > 4) { this.fx.spray(p, 10 + vi * .6, 5, 6 + vi * .2); this.g.water.ripple(p.x, p.z, clamp(vi * .05, .6, 3)); } this.vel.y = Math.max(this.vel.y, vi > 25 ? vi * .22 : 1.5); this.dir.y = Math.max(this.dir.y, .02); this.dir.normalize(); if (this.mode === 'air') this.ignite(); this.vel.multiplyScalar(1 - .6 * h); }
    }
  }
  _bump(n, ground) {
    const vn = this.vel.dot(n); if (vn >= 0) return; const hit = -vn, sp = this.vel.length(); this.vel.addScaledVector(n, hit * 1.12); this.vel.multiplyScalar(1 - clamp(hit / (sp + 20)) * .55); if (this.mode === 'fly') { const d = this.dir.dot(n); if (d < 0) this.dir.addScaledVector(n, -d * 1.05).normalize(); }
    const c = V().copy(this.pos).addScaledVector(n, -.6); if (hit > 6 || sp > 40) { this.fx.sparks(c, clamp(4 + hit * .4, 4, 34), 14, [4, 2.2, .9], n, V().copy(this.vel).multiplyScalar(.5)); if ((this.bumpT || 0) < this.g.time) { this.bumpT = this.g.time + .16; this.snd.play('punch', c, .6); this.cam.shake(clamp(hit * .008, .06, .7)); if (ground) this.fx.dust(c, 1, 8, 8); } }
    if (hit > 48) { this.fx.smoke(c, 8, 2.4, [.4, .38, .36], 2); this.fx.debris(c, 14, 14, [.35, .36, .38], .4); this.fx.decal(c, 2.6, n, .5); const b = this.col.last; if (b && b.tag === 'building') this.fx.sparks(c, 26, 16, [1.2, 1.6, 2], n); this.hurt((hit - 48) * .11, null, 'crash'); if (hit > 120 && ground) { this.mode = 'hover'; this.vel.multiplyScalar(.3); } }
  }

  /** Number keys 1-6. Moving, shooting or taking a hit cuts an emote short. */
  _emotes(inp, moving) { if (this.swap) return;
    const cb = this.g.combat, busy = this.mode === 'fly' || this.mode === 'slam' || this.landT > .1 || (cb && cb.firing > 0);
    EMOTES.forEach((n, i) => { if (inp.pressed('Digit' + (i + 1)) && this.mode === 'ground' && !busy && !moving) { this.anim.play(n); this.g.hud.toast(n.toUpperCase()); this.snd.play('servo', this.pos); } }); if ((moving && this.mode === 'ground') || busy) this.anim.halt('emote');
  }

  _assembly(dt) {
    const a = this.asm; this.sentry?.update(dt); this.openK = damp(this.openK || 0, this.openT || 0, this.openT ? 3.0 : 3.6, dt); if (Math.abs(this.openK - (this.openT || 0)) < .004) this.openK = this.openT || 0; if (this.boosting || this.mode === 'slam') this.faceT = 0; this.faceK = damp(this.faceK || 0, this.faceT || 0, 7, dt); if (this.faceK < .004 && !this.faceT) this.faceK = 0;
    if (this.rig.fit && !a) { this.rig.fit = damp(this.rig.fit, 0, 7, dt); if (this.rig.fit < .01) this.rig.fit = 0; if (!this.suit) this.rig.setAssembly(0); } if (a && this.backIn && this.g.gantry.near(this.pos)) this.g.gantry.drive('hold', 1, this.sentry?.rig || this.rig); else if (!a && this.g.gantry.mode === 'hold') this.g.gantry.release();
    if (!a) return; if (a.gan) return this._gan(a, dt); if (a.exit) return this._exit(a, dt); if (a.call) return this._call(a, dt); if (a.out) { a.t -= dt / a.d; this.rig.setAssembly(Math.max(0, a.t), 1.6); if (a.t <= 0) this.asm = null; return; }
    a.t += dt / a.d; const shell = this.backIn && this.rig.M; if (shell) { if (!a.fl) { a.fl = 1; this.openK = 1; this.fx.light(this.pos, [1, .6, .25], 500, .35, 24); this.fx.ring(this.pos, 5, UP, [2, 1.1, .4], .5); this.snd.play('servo', this.pos); } this.openK = this.openT = a.t >= 1 ? 0 : 1 - smooth(.35, .95, a.t); }
    const n = this.rig.setAssembly(shell ? 1 : Math.min(1, a.t), a.d > 2 ? 9 : 14); if (n > a.n) { a.n = n; this.snd.play('clank', this.pos); this.fx.sparks(this.pos, 3, 4, [1, 2, 4]); this.cam.shake(.05); }
    if (a.t >= 1) { this.asm = null; this.suit = true; this.armor = Math.max(this.armor, this.maxArmor * (this.mode === 'ground' ? 1 : .6)); this.energy = this.maxEnergy; this.snd.play('boot'); this.g.say('Armour online.', true); this.fx.light(this.pos, [.4, .7, 1], 700, .5, 30); this.fx.sphere(this.pos, 5, [.5, .9, 1.6], .5); if (this.mode === 'air') { this.mode = 'hover'; this.vel.multiplyScalar(.35); this.thrustPulse = 1.4; this.snd.play('ignite', this.pos); } this.g.missions?.event('summon'); }
  }

  // ---------------------------------------------------------------- mid-air change
  /** Ghost suits are pooled per design, so a change never builds a rig in flight. */
  _ghost(d, cols) { const P = this.pool || (this.pool = {}), l = P[d.id] || (P[d.id] = []); let s = l.find(q => !q.busy); if (!s) l.push(s = new Sentry(this.g, d, cols)); s.busy = true; s.rig.setCols(cols); if (s.rig.M) s.rig.mat.userData.u.uPart.value = 0; s.rig.setEnv(this.rig.env); return s; }
  _free(s) { s.busy = false; s.root.visible = false; }
  /** The worn suit opens and flies off by itself; the boots keep burning until the new pair locks over them. */
  startSwap(d) {
    this.setShield(false); this.faceT = this.faceK = 0; this.rush = null; this.anim.halt(); const s = this.swap = { t: 0, to: d, from: this.g.design(), n: 0, bare: false, ind: this.indoors, in: this._ghost(d, this.g.save.cols[d.id] || d.cols) }; s.in.root.visible = false; for (const n of JOINTS) s.in.rig.j[n].quaternion.identity(); s.v0 = this.armor / this.maxArmor; this.snd.play('servo', this.pos); if (this.mode === 'slam') this.mode = 'hover';
  }
  _swap(dt) {
    const s = this.swap, g = this.g; if (this.leaver) this._leave(dt); if (!s) return; s.t += dt; const t = s.t, fp = this.fp.on, F = V(Math.sin(this.yaw), 0, Math.cos(this.yaw)), R = V(-F.z, 0, F.x), D = this.mode === 'fly' ? this.dir : F; if (this.mode === 'ground') this.stage = { a: .62, r: 4.6, h: .6, ly: 0 }; else this.stage = null; this.iframes = Math.max(this.iframes, .15); this.noBoost = Math.max(this.noBoost, .12);
    // 1. the new suit closes in while the old one unlocks
    if (!s.burst) { const k = easeOut(t / .86), low = this.mode === 'ground', a = low ? V().addScaledVector(R, 6).addScaledVector(UP, s.ind ? 3 : 14).addScaledVector(D, s.ind ? -4 : -26) : fp ? V().addScaledVector(R, 16).addScaledVector(UP, 5).addScaledVector(D, 46) : V().addScaledVector(R, 15).addScaledVector(UP, 10).addScaledVector(D, -62), b = low ? V().addScaledVector(R, .9).addScaledVector(UP, .35).addScaledVector(D, -2.4) : fp ? V().addScaledVector(R, .75).addScaledVector(UP, .25).addScaledVector(D, 2.7) : V().addScaledVector(R, 2.1).addScaledVector(UP, 1.0).addScaledVector(D, -.4); s.at = V().copy(this.pos).add(a.lerp(b, k)); s.in.glide(dt, s.at, this.root.quaternion, (1.1 - k * .4) * (low ? .6 : 1), 0); if (Math.random() < .8) this.fx.add.spawn(0, V().copy(s.at).addScaledVector(D, -.6), V().copy(this.vel).multiplyScalar(.6), .25, .7, .1, .5, 1.3, 3, .6); }
    if (!s.off) { this.openK = this.openT = smooth(.06, .40, t); this._clank(this.openK); if (t > .42) { // 2. it leaves
      s.off = 1; const o = this._ghost(s.from, this.rig.cols); o.copy(this.rig, this.pos, this.bodyYaw); if (o.rig.M) o.rig.mat.userData.u.uPart.value = this.mode === 'ground' ? 0 : 2; this.leaver = { o, t: 0, v: V().copy(this.vel), p: V().copy(this.root.position), q: this.root.quaternion.clone(), F: F.clone(), R: R.clone(), ind: s.ind }; g.jarvis.park(s.from.id, s.v0);
      this.rig.holdBoots(); g.save.design = s.to.id; this.rig.asm = 0; this.rig.setDesign(s.to, g.suitCols()); this.openK = this.openT = 0; s.bare = true; this.snd.play('clank', this.pos, 1.2); this.snd.play('whoosh', this.pos, 1.2); this.fx.sparks(this.pos, 18, 9, [1.4, 2.4, 4], null, this.vel); this.fx.sphere(this.pos, 3, [.5, .9, 1.6], .3); this.cam.shake(.16); } }
    // 3. it bursts into plates that stream across and lock from the boots up
    if (s.off && t > .86) { if (!s.burst) { s.burst = 1; this._free(s.in); const d = V().copy(s.at).sub(this.pos).normalize().applyQuaternion(this._q.copy(this.root.quaternion).invert()); this.rig.mmat.userData.u.uFrom.value.copy(d); this.fx.star(s.at, .9, [1.2, 2.2, 4], .22, V().copy(this.vel)); this.fx.sparks(s.at, 26, 12, [1.4, 2.6, 5], null, this.vel); this.snd.play('servo', this.pos); this.snd.play('whoosh', this.pos); }
      const k = Math.min(1, (t - .86) / 1.02), n = this.rig.setAssembly(k, 3.4); if (n > s.n) { if (n - s.n > 1 || n % 2) { this.snd.play('clank', this.pos, .7); this.fx.sparks(V().copy(this.pos).addScaledVector(UP, lerp(-.9, .7, k)), 3, 4, [1, 2, 4], null, this.vel); this.cam.shake(.035); } s.n = n; } if (k > .26 && this.rig.old) { this.rig.dropBoots(); this.thrustPulse = .5; } if (k > .84) s.bare = false;
      if (k >= 1) { this.rig.dropBoots(); this.rig.mmat.userData.u.uFrom.value.set(0, 0, 0); this.applyStats(); this.armor = this.maxArmor * Math.max(.35, g.jarvis.health(s.to.id)); this.swap = null; this.stage = null; this.faceK = this.rig.M ? 1 : 0; this.faceT = 0; this.snd.play('boot'); this.snd.play('clank', this.pos, 1.3); const lo = this.mode === 'ground'; this.fx.light(this.pos, [.4, .7, 1], lo ? 30 : 160, .4, lo ? 14 : 24); if (lo) this.fx.dust(this.feet(), .5, 8, 4, undefined, .7); else this.fx.ring(this.pos, 7, this.mode === 'fly' ? V().copy(this.dir) : UP, [.4, .8, 1.6], .4); this.thrustPulse = 1; this.cam.kick = .5; g.pipe.fx.tint.set(.3, .6, 1); g.pipe.fx.tintK = .16; g.say(s.to.name + ' online.', true); g.persist(); g.wing?.on && Math.random() < .5 && g.later(1.8, () => g.wing.talk('swap', 30)); g.missions?.event('swap'); } }
  }
  /** The empty suit closes its plates, lights its back jets and peels away for home. */
  _leave(dt) {
    const L = this.leaver, o = L.o; L.t += dt; const t = L.t, up = smooth(.25, .8, t); if (L.p.distanceTo(this.pos) > 320 || t > 4.5) { this._free(o); this.leaver = null; return; }
    const ac = L.ind && L.p.x < HANGAR.x + 24 ? V((HANGAR.x + 40 - L.p.x) * .2 + 26, 9 - L.v.y * 3 + (HANGAR.y + 7 - L.p.y) * 2, (HANGAR.z - L.p.z) * 1.2 - L.v.z) : V().addScaledVector(L.R, -26 - 60 * up).addScaledVector(UP, 16 + 70 * up).addScaledVector(L.F, -34 + 20 * up); L.v.addScaledVector(ac, dt); L.v.multiplyScalar(1 - .25 * dt); L.p.addScaledVector(L.v, dt); const gy = height(L.p.x, L.p.z) + 2; if (L.p.y < gy) { L.p.y = gy; L.v.y = Math.abs(L.v.y); }
    const d = V().copy(L.v).normalize(), yaw = Math.atan2(d.x, d.z), q = this._q.setFromEuler((this._e || (this._e = new THREE.Euler())).set(-Math.asin(clamp(d.y, -1, 1)) + 1.0, yaw, -.7 * smooth(.3, .9, t) * (1 - smooth(1.4, 2.2, t)), 'YXZ')); L.q.slerp(q, 1 - Math.exp(-3.4 * smooth(.1, .7, t) * dt)); o.glide(dt, L.p, L.q, smooth(.28, .5, t) * 1.15, 1 - smooth(.10, .62, t)); if (t > .3 && !L.lit) { L.lit = 1; this.snd.play('ignite', L.p); this.fx.glow(L.p, 2.2, [.6, 1.4, 3], .2, .8, L.v); }
  }
  /** Leave an empty copy of the worn suit where the player stands. */
  parkSentry() { this.dropSentry(); const s = this.sentry = new Sentry(this.g, this.rig.design, this.rig.cols); s.copy(this.rig, this.pos, this.bodyYaw); s.update(0); return s; }
  dropSentry() { this.sentry?.dispose(); this.sentry = null; }
  get gripped() { return !!this.asm && (this.asm.exit || this.asm.gan || (this.asm.call && (this.asm.ph > 0 || this.asm.w))); }
  /** Rigid suits with a hatch in the back are entered from behind; plate suits are entered from the front. */
  get backIn() { return this.g.design().entry === 'back'; }
  _spot(s) { const y = this.bodyYaw, d = this.backIn ? 1.25 : -1.5; void s; return V(this.pos.x + Math.sin(y) * d, this.pos.y, this.pos.z + Math.cos(y) * d); }
  /** Where the called suit waits before it closes in: behind the pilot if there is room, otherwise the clearest side. */
  _spotNear() { const y = this.bodyYaw, o = V(this.pos.x, this.pos.y + .2, this.pos.z); for (const a of [Math.PI, 2.4, -2.4, 1.6, -1.6, .7, -.7, 0]) { const d = V(Math.sin(y + a), 0, Math.cos(y + a)); if (!this.col.ray(o, d, 3.6, true)) return V().copy(this.pos).addScaledVector(d, 2.7); } return V().copy(this.pos).addScaledVector(V(Math.sin(y), 0, Math.cos(y)), -1.2); }
  get indoors() { const p = this.pos; return Math.abs(p.x - HANGAR.x + 5) < 27 && Math.abs(p.z - HANGAR.z) < 19 && p.y < HANGAR.y + 13 && p.y > HANGAR.y - 1; }
  /** Walk to a point without the player steering. True once there. */
  _walkTo(x, z, dt, v = 1.9) { const bx = x - this.pos.x, bz = z - this.pos.z, d = Math.hypot(bx, bz); if (d < .07) { this.vel.x = this.vel.z = 0; return true; } const s = Math.min(v, d * 4 + .2); this.vel.x = bx / d * s; this.vel.z = bz / d * s; void dt; return false; }
  _turnTo(y, dt, k = 7) { this.asmFace = 1; this.yaw = wrapPi(this.yaw + wrapPi(y - this.yaw) * (1 - Math.exp(-k * dt))); return Math.abs(wrapPi(y - this.bodyYaw)) < .06; }
  /** Platform job. `next`: a different suit to put on once this one is off. */
  gantry(next = null) { const on = this.suit; this.setShield(false); this.anim.halt(); this.dropSentry(); this.openT = this.faceT = 0; if (!on && next && next !== this.rig.design) this.rig.setDesign(next, this.g.suitCols()); else if (!on) this.rig.setDesign(this.g.design(), this.g.suitCols()); this.asm = { gan: 1, ph: 0, t: 0, n: 0, off: on, next, pw: 0, q: !!next && on }; this.g.say(on ? (next ? 'Taking you out. New suit on the arms.' : 'Hold still. Taking it off.') : 'Hold still. Suiting you up.', true); this.snd.play('servo', this.pos); }
  _gan(a, dt) {
    const G1 = this.g.gantry, c = G1.c; if (a.ph === 0) { a.wt = (a.wt || 0) + dt; const at = this._walkTo(c.x, c.z, dt), tn = at && this._turnTo(G1.face, dt); if (!at) this.asmFace = 0; if (tn || a.wt > 4) { a.ph = 1; a.t = 0; a.n = a.off ? 99 : 0; } return; }
    this.vel.set(0, 0, 0); this._turnTo(G1.face, dt); this.pos.x = damp(this.pos.x, c.x, 8, dt); this.pos.z = damp(this.pos.z, c.z, 8, dt); a.t += dt; const d = a.off ? (a.q ? 2.7 : 3.6) : a.q ? 3.4 : 4.8, k = clamp((a.t - .55) / d), v = a.off ? 1 - k : k; this.stage = { a: -.10 + a.t * .05, r: 4.7, h: .55, ly: -.05 };
    G1.drive(a.off ? 'off' : 'on', v, this.rig); if (a.off && this.suit && k > 0) this.suit = false; const n = this.rig.setAssembly(Math.min(v, .9999), 1.9); if (Math.abs(n - a.n) > 0 && a.n !== 99) { this.fx.sparks(V().copy(this.pos).addScaledVector(UP, lerp(-.9, .75, v)), 2, 3, [2.4, 2, 1.4]); } a.n = n;
    if (k < 1) return;
    if (a.off) { this.rig.setAssembly(0); if (a.next) { this.g.jarvis.park(this.rig.design.id, this.armor / this.maxArmor); this.g.save.design = a.next.id; this.rig.setDesign(a.next, this.g.suitCols()); this.rig.setAssembly(0); this.g.persist(); a.off = false; a.t = .2; a.n = 0; a.next = null; return; } this._ganEnd(); this.g.say('You are out.', true); return; }
    this.rig.setAssembly(1); this.applyStats(); this.suit = true; this.armor = this.maxArmor; this.energy = this.maxEnergy; this.faceK = this.rig.M ? 1 : 0; this.faceT = 0; this.snd.play('boot'); this.g.say(this.rig.design.name + ' online.', true); this.fx.light(this.pos, [.4, .7, 1], 60, .4, 14); this.fx.ring(this.feet(), 4, UP, [.5, 1, 2], .6); this._ganEnd(); this.g.missions?.event('summon');
  }
  _ganEnd() { this.asm = null; this.asmFace = 0; this.stage = null; this.g.gantry.release(); this.pitch = 0; }
  _reach(s) { const dx = this.pos.x - s.pos.x, dz = this.pos.z - s.pos.z, d = Math.hypot(dx, dz); return d < 3.3 && (!this.backIn || (dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw) < -.55 && Math.abs(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw)) < 1.6)); }
  _clank(k) { const n = Math.floor(k * 7); if (n !== this.clk) { this.clk = n; this.snd.play(n % 2 ? 'servo' : 'clank', this.pos); this.fx.sparks(V().copy(this.pos).addScaledVector(UP, rand(-.6, .6)), 2, 3, [1, 1.6, 2.6]); } }
  /** Plates swing open, the pilot walks out of the front, the suit stays behind and closes. */
  _exit(a, dt) {
    a.t += dt; if (!a.left) { this._clank(this.openK); if (this.openK > .97) { a.left = 1; a.t = 0; this.dropSentry(); const s = this.sentry = new Sentry(this.g, this.rig.design, this.rig.cols); s.copy(this.rig, this.pos, this.bodyYaw); s.open = s.want = 1; s.update(0); this.suit = false; this.openT = this.openK = 0; this.rig.fit = 1; this.rig.setAssembly(0); } }
    else if (this.sentry.design.entry === 'back') { // climb out backwards, then let the hatch close
      if (!a.from) { a.from = this.pos.clone(); this.anim.play('climbOut'); } const k = smooth(.26, 1.0, a.t) * 1.02, y = this.pos.y; this.pos.set(a.from.x - Math.sin(this.bodyYaw) * k, y, a.from.z - Math.cos(this.bodyYaw) * k); this.vel.set(0, 0, 0);
      if (a.t > 1.35) this.sentry.want = 0; if (a.t > 1.55) this.asm = null;
    } else { const f = V(Math.sin(this.bodyYaw), 0, Math.cos(this.bodyYaw)); this.vel.x = f.x * 1.7; this.vel.z = f.z * 1.7; if (a.t > .95) this.sentry.want = 0; if (a.t > 1.15) { this.asm = null; this.vel.set(0, 0, 0); } }
  }
  /** The plated suits come to the pilot: fly in open, or, if one is parked close by, wait for the pilot to step in front of it. Either way the suit makes the last move. */
  _callPlate(a, dt) {
    const s = this.sentry; if (a.ph < 3 && (!s || this.mode !== 'ground')) { this.asm = null; this.stage = null; this.asmFace = 0; this.rig.fit = 0; this.openK = this.faceK = this.faceT = 0; if (!this.suit) this.rig.setAssembly(0); return; }
    const S1 = this.stage; if (a.ph > 0 || a.w) this.stage = { a: S1?.a ?? .72, r: 4.4, h: .55, ly: 0 };
    if (a.ph === 0) {
      if (!a.w) { a.b = a.b || this.pos.clone(); if (s.fly && a.b.distanceTo(this.pos) > .6) { a.b.copy(this.pos); s.fly.b.copy(this._spotNear()); s.fly.b.y += .22; s.fly.yaw = this.bodyYaw; } if (!s.fly || s.fly.t > .82) { a.ph = 1; a.y = this.yaw; } return; }
      a.wt = (a.wt || 0) + dt; const f = V(Math.sin(s.yaw), 0, Math.cos(s.yaw)), r = V(f.z, 0, -f.x), d = V().copy(this.pos).sub(s.pos), z = d.dot(f), x = d.dot(r), sd = a.sd || (a.sd = x < 0 ? -1 : 1), g = V().copy(s.pos), away = z < .55 && Math.abs(x) < 1.25; if (z < .55 && !(a.side && Math.abs(x) > 1.1 && z > .1)) { a.side = 1; g.addScaledVector(r, sd * 1.5).addScaledVector(f, away && Math.abs(x) < 1.1 ? z : .9); } else g.addScaledVector(f, 1.35); this._clank(s.open);
      if (this._walkTo(g.x, g.z, dt) && !(z < .55)) { if (this._turnTo(s.yaw, dt)) { a.ph = 1; a.y = s.yaw; } } else this.asmFace = 0; if (a.wt > 6) { a.ph = 1; a.y = this.yaw; }
    } else if (a.ph === 1) { this.vel.set(0, 0, 0); s.want = 1; this._clank(s.open); this._turnTo(a.y, dt); a.pw = Math.min(1, a.pw + dt * 2.6); if (!s.fly && s.open > .92) { a.ph = 2; a.t = 0; this.snd.play('servo', this.pos); } }
    else if (a.ph === 2) { this.vel.set(0, 0, 0); this._turnTo(a.y, dt); a.pw = 1; a.t = Math.min(1, a.t + dt / (a.w ? 1.05 : .85)); this.rig.fit = smooth(.55, 1, a.t); this.rig.setAssembly(0); s.embrace(this.rig, this.pos, this.bodyYaw, a.t, !!a.w); if (a.w && !a.st && a.t > .45) { a.st = 1; this.snd.play('step', this.pos); } if (a.t >= 1) { a.ph = 3; if (this.rig.design !== this.g.design()) this.rig.setDesign(this.g.design(), this.g.suitCols()); this.applyStats(); this.dropSentry(); this.rig.fit = 0; this.rig.setAssembly(1); this.openK = 1; this.openT = 0; this.faceT = this.faceK = 1; this.snd.play('clank', this.pos, 1.2); } }
    else { this.vel.set(0, 0, 0); this._clank(this.openK); a.pw = smooth(0, .5, this.openK); if (this.openK < .04) this.faceT = 0; if (this.openK <= 0 && this.faceK < .2) { this.asm = null; this.asmFace = 0; this.stage = null; this.suit = true; this.armor = this.maxArmor; this.energy = this.maxEnergy; this.snd.play('boot'); this.g.say('Armour online.', true); this.fx.light(this.pos, [.4, .7, 1], 40, .4, 14); this.g.missions?.event('summon'); } }
  }
  _call(a, dt) { if (!this.backIn) return this._callPlate(a, dt);
    const s = this.sentry; if (a.ph < 3 && (!s || this.mode !== 'ground')) { this.asm = null; this.openK = this.faceK = this.faceT = 0; if (!this.suit) this.rig.setAssembly(0); return; }
    if (a.ph === 0) { if (!s.fly) { if (!this._reach(s)) s.goTo(this._spot(s), this.bodyYaw); else a.ph = 1; } }
    else if (a.ph === 1) { s.want = 1; this._clank(s.open); this.bodyYaw = this.yaw = wrapPi(this.yaw + wrapPi(s.yaw - this.yaw) * (1 - Math.exp(-6 * dt))); let near = true;
      if (this.backIn) { // walk up to the hatch
        const bx = s.pos.x - Math.sin(s.yaw) * .98 - this.pos.x, bz = s.pos.z - Math.cos(s.yaw) * .98 - this.pos.z, d = Math.hypot(bx, bz); near = d < .05; const v = near ? 0 : Math.min(1.7, d * 5 + .15); this.vel.x = bx / (d || 1) * v; this.vel.z = bz / (d || 1) * v; if (near) this.vel.set(0, 0, 0);
      }
      if (s.open > .95 && near) { a.ph = 2; a.from = this.pos.clone(); a.t = 0; if (this.backIn) { this.anim.play('climbIn'); this.snd.play('servo', this.pos); } } }
    else if (a.ph === 2) { const bk = this.backIn; a.t = Math.min(1, a.t + dt / (bk ? 1.42 : .55)); const y = this.pos.y; this.pos.lerpVectors(a.from, s.pos, bk ? smooth(.34, .84, a.t) : easeInOut(a.t)); this.pos.y = y; this.vel.set(0, 0, 0); if (a.t >= 1) { a.ph = 3; this.bodyYaw = this.yaw = s.yaw; this.rig.setDesign(this.g.design(), this.g.suitCols()); this.applyStats(); this.dropSentry(); this.rig.setAssembly(1); this.openK = 1; this.openT = 0; this.faceT = this.faceK = bk ? 0 : 1; if (bk) this.anim.halt(); } }
    else { this._clank(this.openK); if (this.openK < .04) this.faceT = 0; if (this.openK <= 0 && this.faceK < .2) { this.asm = null; this.suit = true; this.armor = this.maxArmor; this.energy = this.maxEnergy; this.snd.play('boot'); this.g.say('Armour online.', true); this.fx.light(this.pos, [.4, .7, 1], 40, .4, 14); this.g.missions?.event('summon'); } }
  }

  _visual(dt, inp, ctl) {
    const { mode, rig, fx } = this, S = this.vel.length(), j = rig.j, cb = this.g.combat, t = this.g.time; const fly = mode === 'fly', hov = mode === 'hover', gr = mode === 'ground';
    this.flyW = damp(this.flyW, fly ? 1 : 0, fly ? 5.5 : 4, dt); this.hoverW = damp(this.hoverW, hov ? 1 : 0, 7, dt); if (!fly) { this.bank = damp(this.bank, 0, 5, dt); this.brake = damp(this.brake, 0, 5, dt); this.pitchRate = 0; }
    // heading
    const aiming = this.aimT > .3 || (cb && cb.firing > 0) || this.asmFace, mv = Math.hypot(this.vel.x, this.vel.z); let want = this.bodyYaw; if (fly) want = Math.atan2(this.dir.x, this.dir.z); else if (hov || aiming) want = this.yaw; else if (mv > .6 && mode !== 'slam') want = Math.atan2(this.vel.x, this.vel.z); if (this.faceTo !== undefined) want = this.faceTo; this.bodyYaw = wrapPi(this.bodyYaw + wrapPi(want - this.bodyYaw) * (1 - Math.exp(-(fly ? 16 : 10) * dt))); this.bodyPitch = damp(this.bodyPitch, fly ? Math.asin(clamp(this.dir.y, -1, 1)) : 0, fly ? 14 : 5, dt);
    const loc = V().copy(this.vel).applyAxisAngle(UP, -this.bodyYaw); let lean = 0, sway = 0;
    if (fly) lean = lerp(.80, 1.24, smooth(60, 340, S)) - this.brake * 1.30; else if (hov) { lean = clamp(loc.z * .016, -.45, .85); sway = clamp(-loc.x * .014, -.5, .5); } else if (gr) { lean = clamp(mv * .016, 0, .24); } else if (mode === 'slam') lean = .25;
    this.lean = damp(this.lean, lean, 6.5, dt); this.sway = damp(this.sway, sway, 5, dt); let roll = this.bank * 1.12 * this.flyW + this.sway; if (this.rollT > 0) { this.rollT = Math.max(0, this.rollT - dt); roll += this.rollDir * TAU * easeInOut(1 - this.rollT / .62); }
    const q = this._q, e = this._e || (this._e = new THREE.Euler()); this.root.quaternion.setFromEuler(e.set(-this.bodyPitch, this.bodyYaw, 0, 'YXZ')); this.root.quaternion.multiply(q.setFromEuler(e.set(0, 0, roll))); this.root.quaternion.multiply(q.setFromEuler(e.set(this.lean, 0, 0)));
    this.landK = damp(this.landK, this.landT > .3 ? 1 : 0, this.landT > .3 ? 30 : 5, dt); this.root.position.copy(this.pos); this.root.position.y += (this.anim.bob || 0) * (gr ? 1 : 0) - this.landK * .50 * 0;
    // pose layers
    const boostW = this.boosting ? smooth(110, 260, S) : 0, land = this.landK; const base = { idle: gr ? 1 - land : 0, land: gr ? land : 0, hover: hov ? 1 : mode === 'air' && this.suit ? .55 : 0, idle2: 0, fly: fly ? (1 - boostW) * (1 - this.brake) : 0, boost: fly ? boostW * (1 - this.brake) : 0, brake: fly ? this.brake : hov ? clamp(-loc.z * .02) : 0, slam: mode === 'slam' ? 1 : 0, fall: mode === 'air' ? (this.suit ? .45 : 1) : 0 }; delete base.idle2; if (this.swap) { const w = smooth(0, .15, this.swap.t) * (1 - smooth(1.75, 2, this.swap.t)); for (const k in base) base[k] *= 1 - w * .8; base.suitup = w; } if (this.asm?.pw || this.asm?.gan && this.asm.ph) { const A = this.asm; if (A.gan) A.pw = Math.min(1, A.pw + dt * 2.4); for (const k in base) base[k] *= 1 - A.pw * .88; base.suitup = A.pw; } if (this.posing) { for (const k in base) base[k] = 0; base[this.posing] = 1; }
    { const ac = V().copy(this.vel).sub(this._pv || (this._pv = V())).divideScalar(Math.max(dt, .001)); this._pv.copy(this.vel); if (ac.length() > 160) ac.setLength(160); ac.applyQuaternion(this._q.copy(this.root.quaternion).invert()); const T = this.trail || (this.trail = V()), D = this.trailV || (this.trailV = V()), h = Math.min(dt, .033); D.x += ((ac.x * .016 - T.x) * 60 - D.x * 7.5) * h; D.z += ((ac.z * .010 - T.z) * 60 - D.z * 7.5) * h; T.x = clamp(T.x + D.x * h, -1.2, 1.2); T.z = clamp(T.z + D.z * h, -1.2, 1.2); }
    const a = this.aimDir(), look = [wrapPi(this.yaw - this.bodyYaw), fly ? 0 : this.pitch]; if (this.lookLock) look[0] = look[1] = 0;
    this.anim.update(dt, { base, run: gr ? smooth(.4, 2, mv) * (1 - land) : 0, speed: gr ? mv : S, bank: this.bank, trail: this.trail, fly: this.flyW, aimL: this.suit && cb ? cb.armL : 0, aimR: this.suit && cb ? cb.armR : 0, aimDir: cb?.aimPoint ? V().copy(cb.aimPoint).sub(this.pos).addScaledVector(UP, -.4).normalize() : a, cannon: cb ? cb.cannonPose : 0, rush: this.rush ? 1 : 0, carry: this.g.grab?.carry || 0, haul: this.g.grab?.haul || 0, pod: cb ? cb.pod : 0, thrust: this.thrust, brake: this.brake, pitchRate: this.pitchRate, look, grounded: gr, fidget: !!this.posing && this.g.state === 'title', shiver: this.boosting ? .012 + boostW * .010 : 0, rate: land > .5 || mode === 'slam' ? 20 : 10 });
    this.root.position.y += this.anim.root[0]; this.root.updateWorldMatrix(true, true);
    // plant the lower foot on the ground, whatever the pose
    if (gr || (this.plantK || 0) > .01) { this.plantK = damp(this.plantK || 0, gr ? 1 : 0, gr ? 45 : 12, dt); const fy = this.pos.y - FEET + .006; let off; if ((this.suit && !(this.asm?.t !== undefined && this.asm.out)) || this.asm?.ph === 3 || (this.asm?.gan && this.rig.asm > .25)) off = plant(rig, fy, this.landK > .05 || this.anim.playing('kneel') || this.anim.playing('touchdown')) + Math.max(0, this.anim.root[0]) - this.anim.root[0]; else { let lo = 1e9; for (const s of ['L', 'R']) for (const b of [[0, -.098, -.05], [0, -.098, .07]]) lo = Math.min(lo, V(b[0], b[1], b[2]).applyMatrix4(j['ankle' + s].matrixWorld).y); off = fy + .006 - lo; } const lift = (this.anim.bob || 0) * .6; this.root.position.y += clamp(off + lift + this.anim.root[0], -1, .5) * this.plantK - (this.anim.bob || 0) * this.plantK; }
    this.root.updateWorldMatrix(true, true); const fp = this.cam.w > .5 && !this.cam.cine; this.fp.update(dt, fp);
    // --- thrusters
    this.thrustPulse = damp(this.thrustPulse || 0, 0, 3, dt); let th = 0; if (this.suit) th = fly ? lerp(.55, 1.05, boostW) + (this.boosting ? .35 : 0) + (inp?.on('KeyW') ? .1 : 0) : hov ? .42 + clamp(this.vel.y * .012, -.2, .35) + mv * .004 : mode === 'slam' ? .9 : 0; if (this.thrustPulse > .05 && this.suit) th += this.thrustPulse * .6; if (this.brake > .2) th *= .6; this.thrust = damp(this.thrust, th, 9, dt); const T = this.thrust, L = this.flames, bl = fly ? .42 + boostW * .55 + (this.boosting ? .18 : 0) : .5;
    L.boots.forEach((fl, i) => { fl.mesh.rotation.x = -this.anim.cur[i < 2 ? 'ankleL' : 'ankleR'][0] * this.flyW; fl.set(T * (i % 2 ? .85 : 1), (T * bl + .05) * (i % 2 ? .75 : 1)); }); const hk = hov || this.brake > .3 ? T * 1.1 : fly ? T * (1 - boostW * .25) : 0, al = cb ? cb.armL : 0, ar = cb ? cb.armR : 0; const bare = this.swap?.off && this.swap.t < 1.75; if (bare) L.hands[0].set(0, .1), L.hands[1].set(0, .1); else { L.hands[0].set(hk * (1 - al) + this.brake * .5 * (1 - al), .10 + T * .42); L.hands[1].set(hk * (1 - ar) + this.brake * .5 * (1 - ar), .10 + T * .42); } const bk = rig.anchors.backRot[0]; for (const x of L.back) { x.mesh.rotation.x = lerp(bk, .12, this.flyW); x.set(bare ? 0 : fly ? T : hov ? T * .6 : mode === 'slam' ? T : 0, .10 + T * (.36 + boostW * .5)); } for (const x of L.calf) x.set(fly && !bare ? T * (.4 + boostW * .5) : 0, .08 + T * .26 * (1 + boostW));
    const lp = this.light; lp.position.copy(this.pos).addScaledVector(UP, fly ? -1.2 : -2.3); lp.intensity = (T * 17 + (this.suit ? .5 : 0)) * (1 + Math.sin(t * 60) * .05); lp.color.copy(rig.glow); const mu = rig.mat.userData.u; mu.uGlowI.value = (this.suit || this.asm ? 1 : 0) * (.9 + T * .25 + (cb ? cb.cannonGlow * 3 : 0)); if (mu.uJet) mu.uJet.value.w = (fly ? 1 : hov ? .5 : 0) * T * 2.6; mu.uDmg.value = damp(mu.uDmg.value, this.suit ? 1 - this.armor / this.maxArmor : 0, 3, dt); mu.uHeat.value = clamp(1 - this.lastHurt / 4); mu.uFill.value = lerp(.05, .16, G.uNight.value); if (rig.M) { rig.pmat.userData.u.uFill.value = mu.uFill.value; rig.showPods(this.anim.pod); }
    { const hz = this.g.pipe.fx.haze || (this.g.pipe.fx.haze = { p: V(), r: 1, k: 0 }), d = V().copy(this.vel); if (S > 20) d.divideScalar(S); else d.set(0, 1, 0); hz.p.copy(j.ankleL.getWorldPosition(V())).add(j.ankleR.getWorldPosition(V())).multiplyScalar(.5).addScaledVector(d, -.75); hz.r = .95 + boostW * .45; hz.k = this.suit && !this.fp.on ? clamp(T) * .8 : 0; }
    // --- trails
    const bL = j.ankleL.localToWorld(V(0, -.1, 0)), bR = j.ankleR.localToWorld(V(0, -.1, 0)), wL = j.wristL.localToWorld(V(0, -.1, 0)), wR = j.wristR.localToWorld(V(0, -.1, 0)); const cT = fly && this.suit ? smooth(45, 240, S) * (this.boosting ? .95 : .5) : 0, ct = fly ? Math.max(smooth(900, 1700, this.pos.y) * smooth(60, 140, S), smooth(300, 350, S) * .9, this.boosting ? .5 : 0) : 0, hard = fly ? clamp(Math.abs(this.bank) - .35) * smooth(90, 220, S) + smooth(.5, 1, Math.abs(this.pitchRate || 0)) * smooth(120, 260, S) : 0;
    [bL, bR].forEach((p, i) => { this.tr.e[i].push(p, cT, dt); this.tr.c[i].push(p, ct, dt); }); [wL, wR].forEach((p, i) => this.tr.w[i].push(p, clamp(hard) * .7, dt)); for (const x of this.tr.e) x.tint(rig.glow, rig.tail);
    // --- vapour cone around Mach 1
    const near = fly ? smooth(292, 335, S) * (1 - smooth(352, 395, S)) * (this.boosting ? 1 : .4) : 0; this.coneA = Math.max(damp(this.coneA, 0, 1.6, dt), near * .75); this.cone.visible = this.coneA > .02; if (this.cone.visible) { this.cone.position.copy(this.pos); this.cone.quaternion.setFromUnitVectors(UP, V().copy(this.vel).normalize()); this.cone.scale.setScalar(.75 + this.coneA * .55); this.cone.material.uniforms.uA.value = this.coneA; }
    // --- shield
    this.shK = damp(this.shK, this.shield ? 1 : 0, 9, dt); this.shMesh.visible = this.shK > .02; this.shMesh.position.copy(this.pos); this.shMesh.quaternion.copy(this.root.quaternion); this.shm.uniforms.uK.value = this.shK * (this.fp.on ? .38 : 1); this.shMesh.scale.setScalar(.7 + this.shK * .3); this.shm.uniforms.uHitA.value = Math.max(0, this.shm.uniforms.uHitA.value - dt * 1.7);
    this._surface(dt, S, T); this.hitFlash = Math.max(0, (this.hitFlash || 0) - dt * 2.4); rig.setOpen(this.openK || 0, this.faceK || 0, this.suit ? clamp(this.brake * 1.1 + Math.abs(this.bank) * .35 * this.flyW + (this.boosting ? .30 + Math.sin(t * 37) * .04 : 0) + (hov ? .16 + Math.sin(t * 2.1) * .06 : 0) + (mode === 'slam' ? .5 : 0), 0, .6) : 0); rig.setView(fp, fp && (fly || this.fp.w > .5)); void ctl;
  }
  /** Ground and water interaction while low. */
  _surface(dt, S, T) {
    const a = this.altNow ?? 99, p = this.pos, w = waterAt(p.x, p.z), g = this.col.ground(p.x, p.z, p.y), wet = w > g, fx = this.fx; this.nz += dt; const low = 1 - smooth(3, 17, a), air = this.mode !== 'ground' && this.suit; let wk = 0;
    if (air && low > .02 && T > .1) {
      if (wet) { wk = low * clamp(S / 45) * (S > 14 ? 1 : 0); if (this.nz > (S > 30 ? .02 : .06)) { this.nz = 0; const s = V(p.x, w + .15, p.z), n = V(-this.vel.x, 0, -this.vel.z).multiplyScalar(-.25); fx.spray(s, S > 30 ? 3 + low * 4 : 2, 3 + S * .035, 2.5 + low * 3 + S * .035, n); } this.rip -= dt; if (this.rip <= 0) { this.rip = S > 20 ? .24 : .5; this.g.water.ripple(p.x, p.z, low * (.6 + clamp(S / 140))); } }
      else if (this.nz > (S > 30 ? .025 : .07)) { this.nz = 0; const s = V(p.x, g + .2, p.z), c = inCity(p.x, p.z) ? [.40, .39, .38] : p.x > 2900 ? [.55, .36, .22] : G.uWet.value > .5 ? [.4, .42, .45] : [.36, .32, .25]; fx.dust(s, 1 + S * .012, 1 + (low * 3 | 0), 6 + low * 7 + S * .04, c, 1.2 + low * .8); if (a < 2 && S > 40) fx.sparks(s, 2, 10, [3, 1.8, .8], UP, V().copy(this.vel).multiplyScalar(.6)); }
    }
    this.g.water.wake(V(p.x, w, p.z), S > 1 ? V(this.vel.x, 0, this.vel.z).normalize() : null, wk);
  }
}
void rand; void DESIGNS;
