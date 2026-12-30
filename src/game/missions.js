// Mission scripts, world beacons, checkpoint rings, outposts and ambient encounters.
import * as THREE from 'three';
import { V, UP, rand, clamp, pick, TAU, smooth } from '../util.js';
import { height, waterAt, gorgePath, PADS, HANGAR, PITCH, CITY, BRIDGE } from '../world/terrain.js';
import { LAYER, fxMat } from '../glsl.js';
import { Kit, kitMaterial } from '../kit.js';
import { LANDMARKS } from '../world/city.js';
import { STORY, addStory } from './story.js';

const pad = id => PADS.find(p => p.id === id), P3 = (id, y = 0) => { const p = pad(id); return V(p.x, p.h + y, p.z); };
export const MISSIONS = [
  { id: 'first', name: 'First flight', kind: 'Training', desc: 'Leave the hangar, learn the thrusters and break the sound barrier.', at: () => V(HANGAR.x + 74, HANGAR.y + 2, HANGAR.z), pay: 400, need: 0 },
  { id: 'slalom', name: 'Downtown slalom', kind: 'Time trial', desc: 'Thread the checkpoint rings between the towers. Gold under 62 s.', at: () => V(-6 * PITCH, 60, 3 * PITCH), pay: 500, need: 0, medals: [62, 80, 110] },
  { id: 'invasion', name: 'Swarm over downtown', kind: 'Defence', desc: 'Drone waves are descending on the financial district. Clear every wave.', at: () => V(0, 150, 0), pay: 800, need: 0 },
  { id: 'rescue', name: 'High-rise rescue', kind: 'Rescue', desc: 'People are trapped on burning rooftops. Carry them to the park.', at: () => V(-260, 90, 455), pay: 800, need: 0 },
  { id: 'intercept', name: 'Terminal defence', kind: 'Intercept', desc: 'Cruise missiles are inbound for the city. Do not let three through.', at: () => V(500, 160, 1050), pay: 900, need: 1 },
  { id: 'canyon', name: 'Canyon run', kind: 'Time trial', desc: 'Stay below the rim. The gorge narrows as it goes. Gold under 64 s.', at: () => V(3300, 220, 250), pay: 700, need: 1, medals: [64, 84, 115] },
  { id: 'base', name: 'Break the canyon base', kind: 'Assault', desc: 'Destroy the three shield generators and the launchers guarding them.', at: () => P3('canyon', 120).add(V(-520, 60, 300)), pay: 1300, need: 2 },
  { id: 'chase', name: 'Talon hunt', kind: 'Pursuit', desc: 'Four enemy fighters are running for the border. Run them down.', at: () => V(-900, 420, -2300), pay: 1200, need: 2 },
  { id: 'peak', name: 'Silence the summit', kind: 'Assault', desc: 'Take the mountain radar site apart above the cloud line.', at: () => P3('peak', 90).add(V(-560, 0, 420)), pay: 1400, need: 3 },
  { id: 'goliath', name: 'Goliath', kind: 'Boss', desc: 'A 28-metre war machine has come ashore at the island airbase.', at: () => P3('island', 130).add(V(-650, 0, -260)), pay: 3000, need: 4 },
  { id: 'leviathan', name: 'Leviathan', kind: 'Boss', desc: 'A flying carrier is circling the city. Kill its engines, then its reactor.', at: () => V(0, 420, -950), pay: 4000, need: 5 },
  ...STORY,
];

/** A rescued office worker, built from tapered limbs between joints. `held` lies across the carrier's forearms, otherwise waving. */
function civilian(held) {
  const k = new Kit(), Y = V(0, 1, 0), q = new THREE.Quaternion(), SK = [.52, .33, .23], SH = [.80, .27, .07], TR = [.045, .06, .11], BL = [.02, .02, .022];
  const limb = (a, b, r0, r1, c) => { const A = V(...a), B = V(...b), d = V().copy(B).sub(A), L = d.length(); q.setFromUnitVectors(Y, d.divideScalar(L)); k.add(new THREE.CylinderGeometry(r1, r0, L, 12).applyQuaternion(q), A.clone().lerp(B, .5).toArray(), c, { m: 0, r: .85 }); k.sph(r0, a, c, { m: 0, r: .85 }); k.sph(r1, b, c, { m: 0, r: .85 }); };
  const at = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const J = held ? { hip: [-.24, .02, .02], neck: [.27, .20, .02], head: [.42, .30, .03], side: [0, 0, 1], L: { k: [-.62, .20, .10], f: [-.80, -.20, .12], e: [.10, .22, .24], h: [-.10, .16, .16] }, R: { k: [-.60, .15, -.08], f: [-.84, -.22, -.04], e: [.34, .28, -.22], h: [.16, .40, -.34] } }
    : { hip: [0, .92, 0], neck: [0, 1.44, 0], head: [0, 1.64, .02], side: [1, 0, 0], L: { k: [.11, .50, .04], f: [.12, .08, -.02], e: [.36, 1.52, .06], h: [.26, 1.80, .10] }, R: { k: [-.11, .50, .02], f: [-.13, .08, -.02], e: [-.34, 1.50, .06], h: [-.30, 1.78, .12] } };
  const S = J.side, off = (p, w) => p.map((v, i) => v + S[i] * w), chest = at(J.hip, J.neck, .72);
  limb(J.hip, at(J.hip, J.neck, .35), .135, .125, SH); limb(at(J.hip, J.neck, .35), chest, .125, .15, SH); limb(off(chest, .11), off(chest, -.11), .085, .085, SH); limb(chest, J.neck, .11, .055, SH); limb(J.neck, at(J.neck, J.head, .5), .052, .05, SK);
  k.sph(.105, J.head, SK, { m: 0, r: .7 }); const up = at(J.neck, J.head, 1.32); k.sph(.106, at(J.head, up, .35).map((v, i) => v - (held ? 0 : i === 2 ? .025 : 0)), [.05, .03, .02], { m: 0, r: .9 });
  for (const [m, l] of [[1, J.L], [-1, J.R]]) { limb(off(J.hip, .075 * m), l.k, .088, .062, TR); limb(l.k, l.f, .060, .042, TR); const toe = held ? l.f.map((v, i) => v + [-.10, -.08, 0][i]) : l.f.map((v, i) => v + [0, -.03, .15][i]); limb(l.f, toe, .046, .038, BL); limb(off(chest, .165 * m), l.e, .056, .045, SH); limb(l.e, l.h, .042, .032, SK); k.sph(.043, l.h.map((v, i) => v + (held ? 0 : i === 1 ? .04 : 0)), SK, { m: 0, r: .7 }); }
  return k.geo();
}

export class Missions {
  constructor(g) {
    this.g = g; this.cur = null; this.st = {}; this.marks = []; this.obj = []; this.time = 0; this.amb = 60; this.posts = {}; const s = g.pipe.scene;
    const rm = c => fxMat({ uniforms: { uC: { value: V(...c) }, uA: { value: 1 } }, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: 'uniform vec3 uC;uniform float uA,uTime;varying vec2 vUv;varying vec3 vN,vV;void main(){float f=.5+.5*abs(dot(vN,vV));float s=.55+.45*step(.35,fract(vUv.x*24.-uTime*.8));gl_FragColor=vec4(uC*f*s*uA,1.);}' });
    this.rings = Array.from({ length: 4 }, (_, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(15, .55, 10, 72), rm(i ? [.12, .4, .9] : [1.0, 2.6, 5.2])); const h = new THREE.Mesh(new THREE.TorusGeometry(12.6, .12, 6, 60), m.material); m.add(h); m.layers.set(LAYER.FX); h.layers.set(LAYER.FX); m.visible = false; m.renderOrder = 12; s.add(m); return m; });
    const bg = new THREE.CylinderGeometry(5, 5, 420, 24, 1, true).translate(0, 210, 0); this.beam = c => { const m = new THREE.Mesh(bg, fxMat({ uniforms: { uC: { value: V(...c) } }, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying vec2 vUv;varying float vD;void main(){vUv=uv;vec4 p=modelViewMatrix*vec4(position,1.);vD=length(p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: 'uniform vec3 uC;uniform float uTime;varying vec2 vUv;varying float vD;void main(){float a=pow(1.-vUv.y,1.6)*(.5+.5*sin(vUv.y*90.-uTime*4.)*.5)*smoothstep(8.,60.,vD);gl_FragColor=vec4(uC*a*.55,1.);}' })); m.layers.set(LAYER.FX); m.frustumCulled = false; m.renderOrder = 11; m.visible = false; s.add(m); return m; };
    this.beacons = MISSIONS.map(m => { const b = this.beam(m.after ? [1.9, 1.15, .3] : [.25, .8, 1.8]), p = m.at(); b.position.set(p.x, Math.max(height(p.x, p.z), waterAt(p.x, p.z)), p.z); return { m, b, p }; }); this.goal = this.beam([.3, 2, .9]);
    // civilians
this.civG = civilian(false); this.civC = civilian(true); this.civM = kitMaterial(); this.civs = [];
  }
  get idle() { return !this.cur; }
  get done() { return Object.keys(this.g.save.done).filter(k => !k.startsWith('st')).length; }
  unlocked(m) { return m.after ? !!this.g.save.done[m.after] : this.done >= m.need; }
  def(id) { return MISSIONS.find(m => m.id === id); }

  start(id) {
    if (this.cur) this.stop(); const m = this.def(id), g = this.g; this.cur = m; this.st = { t: 0, step: 0 }; this.time = 0; this.obj = []; this.marks = []; this.timer = null; this.count = null; g.combat.clear('amb'); g.hud.banner(m.name, m.kind); g.sound.play('boot'); g.setWaypoint(null); this['s_' + ({ slalom: 'rings', canyon: 'rings', base: 'assault', peak: 'assault' }[id] || id)](m); g.ui.refresh?.();
  }
  stop() { const g = this.g; if (this.hush !== undefined) { g.env.auto = this.hush; this.hush = undefined; } this.close(); g.combat.clear('mission'); g.combat.ms = g.combat.ms.filter(m => m.team === 'player'); for (const c of this.civs) g.pipe.scene.remove(c.mesh); this.civs = []; for (const r of this.rings) r.visible = false; this.goal.visible = false; this.fires = null; this.cur = null; this.obj = []; this.marks = []; this.timer = null; this.count = null; }
  win(sub = '') { const m = this.cur, g = this.g; if (!m) return; const first = !g.save.done[m.id]; const pay = Math.round(m.pay * (first ? 1 : .4)); g.save.done[m.id] = 1; if (m.medals) { const b = g.save.best[m.id]; if (!b || this.st.t < b) g.save.best[m.id] = +this.st.t.toFixed(1); } g.reward(pay, null); g.hud.banner('Mission complete', `${sub ? sub + '  /  ' : ''}+${pay} credits`); g.sound.play('win'); g.say(pick(['Mission complete. Clean work.', 'Objective secured.', 'That is a win.'])); this.stop(); const n = MISSIONS.filter(q => q.after ? q.after === m.id : q.need === this.done); if (first && n.length) g.later(4.5, () => g.hud.toast('NEW MISSION AVAILABLE', n.map(q => q.name).join(', '))); g.persist(); }
  fail(why) { if (!this.cur) return; const id = this.cur.id; this.g.hud.banner('Mission failed', why); this.g.sound.play('fail'); this.g.say('Mission failed. ' + why); this.stop(); this.g.setWaypoint(this.beacons.find(b => b.m.id === id).p, 'Retry'); }
  event(n, a) { if (this.cur) this['e_' + n]?.(a); if (n === 'kill' && a.tag?.startsWith?.('post:')) { const p = this.posts[a.tag.slice(5)]; if (p) { p.left--; if (p.left <= 0 && !p.clear) { p.clear = true; this.g.reward(250, 'OUTPOST CLEARED'); } } } }
  say(t) { this.g.say(t, true); }

  // --- training
  s_first() { const y = HANGAR.y; this.path = [V(-2350, y + 40, 1160), V(-2050, 150, 1000), V(-1720, 130, 760), V(-1430, 120, 540), V(-1170, 110, 390), V(-910, 105, 390)]; this.say('Hold Space to light the boot thrusters and lift off.'); }
  u_first(dt) {
    const s = this.st, P = this.g.player; if (s.step === 0) { this.obj = ['Hold SPACE to ignite thrusters and rise']; if (P.mode === 'hover' && P.altNow > 5) { s.step = 1; this.say('Good. Double-tap Space to launch into forward flight. Steer with the mouse.'); } if (P.mode === 'fly') s.step = 1; }
    if (s.step === 1) { this.obj = ['Double-tap SPACE to launch', 'W for thrust, mouse to steer']; if (P.mode === 'fly') { s.step = 2; s.i = 0; this.say('Follow the rings into the city.'); } }
    if (s.step === 2) { this.obj = [`Fly through the rings  ${s.i}/${this.path.length}`]; this._ringRun(() => { s.step = 3; this.say('Now hold Left Shift. Give it everything.'); }); }
    if (s.step === 3) { this.obj = ['Hold LEFT SHIFT and break Mach 1', `Speed ${(P.speed / 343).toFixed(2)} Mach`]; if (P.sonic) s.step = 4; } if (s.step === 4) { s.w = (s.w || 0) + dt; this.obj = ['Aim at the ground and press G to land hard']; if (s.w > 2.5 && !s.said) { s.said = 1; this.say('Pick a spot below you and press G. Make an entrance.'); } if (s.slam) this.win('Suit certified for flight'); }
  }
  e_slam() { this.st.slam = this.st.step === 4; }
  // --- rings
  _ringRun(done) { const s = this.st, P = this.g.player, L = this.path; s.i = s.i || 0; const t = L[s.i]; this.rings.forEach((r, k) => { const q = L[s.i + k]; r.visible = !!q; if (q) { r.position.copy(q); const nx = L[s.i + k + 1] || q, pv = L[s.i + k - 1] || P.pos; const d = V().copy(nx).sub(pv).normalize(); r.quaternion.setFromUnitVectors(V(0, 0, 1), d); r.scale.setScalar(1); } }); this.marks = [{ p: t, label: 'RING ' + (s.i + 1), ring: true }]; const pv = s.pp || V().copy(P.pos), sg = V().copy(P.pos).sub(pv), l = sg.length() || 1, u = clamp(V().copy(t).sub(pv).dot(sg) / (l * l)), c = V().copy(pv).addScaledVector(sg, u); if (c.distanceTo(t) < 17) { s.i++; this.g.sound.play('ring'); this.g.fx.ring(t, 24, V().copy(P.vel).normalize(), [.8, 1.8, 3.4], .4); P.energy = Math.min(P.maxEnergy, P.energy + 9); if (s.i >= L.length) { for (const r of this.rings) r.visible = false; done(); } } s.pp = V().copy(P.pos); }
  s_rings(m) {
    if (m.id === 'slalom') { const B = (i, j, y) => V(i * PITCH, y, j * PITCH); this.path = [B(-6, 2.5, 62), B(-6, .5, 55), B(-5.2, -1, 48), B(-4, -1, 45), B(-2.8, -1, 52), B(-2, -1.8, 70), B(-2, -3.5, 95), B(-1.2, -5, 110), B(.2, -5, 90), B(1.2, -5, 60), B(2, -4, 45), B(2, -2, 40), B(2.8, -1, 60), B(4.2, -1, 90), B(5, -.1, 80), B(5, 1.6, 50), B(4.2, 3, 42), B(3, 3, 60), B(2, 3.9, 80), B(2, 5.6, 55), B(2, 7.6, 40), B(2, 9.2, 62)]; }
    else { this.path = gorgePath(26).slice(1, 25).map((p, i) => V(p.x, height(p.x, p.z) + 42 - i * .5 + Math.sin(i * 1.7) * 12, p.z));
    } this.say('The clock starts at the first ring.'); }
  u_slalom(dt) { const s = this.st; if (!(s.i > 0)) s.t = 0; this.timer = s.t; const m = this.cur; this.obj = [`Checkpoints  ${s.i || 0}/${this.path.length}`, `Gold ${m.medals[0]} s   Silver ${m.medals[1]} s   Bronze ${m.medals[2]} s`]; const b = this.g.save.best[m.id]; if (b) this.obj.push('Personal best ' + b + ' s'); this._ringRun(() => { const t = s.t, k = t < m.medals[0] ? 'Gold' : t < m.medals[1] ? 'Silver' : t < m.medals[2] ? 'Bronze' : 'Finished'; this.g.reward({ Gold: 600, Silver: 300, Bronze: 120, Finished: 0 }[k], null); this.win(`${k}  ${t.toFixed(1)} s`); }); void dt; }
  u_canyon(dt) { this.u_slalom(dt); }
  // --- waves
  _alive() { return this.g.combat.enemies.filter(e => e.tag === 'mission' && !e.dead); }
  s_invasion() { this.st.wave = 0; this.say('Hostile drones entering city airspace.'); }
  u_invasion(dt) { const s = this.st, g = this.g, W = [[['drone', 5]], [['drone', 6], ['striker', 2]], [['drone', 5], ['striker', 3], ['heli', 1]], [['drone', 6], ['striker', 4], ['heli', 2], ['jet', 1]]]; const n = this._alive().length; if (!n) { s.gap = (s.gap ?? 1.5) - dt; if (s.gap < 0) { if (s.wave >= W.length) return this.win(); s.gap = 3; const a0 = rand(TAU); let k = 0; for (const [t, c] of W[s.wave]) for (let i = 0; i < c; i++) { const a = a0 + k++ * .3, r = 520 + rand(160); g.combat.spawn(t, V(Math.cos(a) * r, 260 + rand(90), Math.sin(a) * r - 150), { tag: 'mission', set: { home: V(0, 210, -150) } }); } s.wave++; g.hud.toast('WAVE ' + s.wave + ' OF ' + W.length, 'Contacts inbound'); if (s.wave > 1) g.say('Another wave inbound.'); } } this.obj = [`Wave ${Math.max(1, s.wave)} of ${W.length}`, `Hostiles remaining  ${n}`]; this._leash(V(0, 180, -100), 3200); }
  _leash(c, r) { const d = this.g.player.pos.distanceTo(c), s = this.st; if (d > r) { s.away = (s.away || 0) + this.dt; this.obj.push(`Return to the area  ${Math.ceil(25 - s.away)} s`); this.marks = [{ p: c, label: 'MISSION AREA' }]; if (s.away > 25) this.fail('You left the area.'); } else { s.away = 0; if (this.marks[0]?.label === 'MISSION AREA') this.marks = []; } }
  // --- cruise missiles
  s_intercept() { this.st.wave = 0; this.st.leaks = 0; this.say('Early warning has cruise missiles in the air. Get above the harbour.'); }
  u_intercept(dt) { const s = this.st, g = this.g, W = [2, 3, 4, 4], L = this._alive(); if (!L.length && !s.pend) { if (s.wave >= W.length) return this.win(`${s.leaks} leaked`); s.pend = 2.5; } if (s.pend && (s.pend -= dt) <= 0) { s.pend = 0; const a0 = [1.4, .3, 2.6, 4.4][s.wave], n = W[s.wave]; for (let i = 0; i < n; i++) { const a = a0 + (i - n / 2) * .22, r = 3700 + i * 260, x = Math.cos(a) * r, z = Math.sin(a) * r; const e = g.combat.spawn('icbm', V(x, 620 + rand(200), z), { tag: 'mission', dir: V(-x, 0, -z).normalize(), set: { target: V(rand(-250, 250), 60, rand(-500, 150)), vmax: 120 + s.wave * 12 } }); void e; } s.wave++; g.hud.toast('SALVO ' + s.wave + ' OF ' + W.length, n + ' missiles tracked'); g.say('Missiles inbound. Intercept.'); } this.obj = [`Salvo ${Math.max(1, s.wave)} of ${W.length}`, `Missiles in flight  ${L.length}`, `Impacts  ${s.leaks}/3`]; this.marks = L.map(e => ({ p: e.pos, label: 'MISSILE', hot: true })); }
  e_leak() { if (this.cur.id !== 'intercept') return; this.st.leaks++; this.g.cam.shake(.7); if (this.st.leaks >= 3) this.fail('The city took too many hits.'); else this.g.say('Impact in the city.', true); }
  // --- base assault
  s_assault(m) { const id = m.id === 'base' ? 'canyon' : 'peak'; this.st.site = id; this.revive(id); this._garrison(id, 'mission', true); this.say(id === 'canyon' ? 'Three generators power the base shield. Take them all.' : 'Radar site ahead. Destroy both generators and every launcher.'); }
  revive(id) { const s = this.g.structs.spawns[id]; for (const o of this.g.structs.destructibles) if (o.pos.distanceTo(s.c) < 420) { o.dead = false; o.hp = o.max; o.col.off = false; o.mesh.visible = true; } }
  _garrison(id, tag, big) { const g = this.g, s = g.structs.spawns[id]; let n = 0; const add = (t, p, o) => { n++; g.combat.spawn(t, p, { tag, ...o }); }; for (const p of s.sams) add('sam', p); const R = id === 'canyon' ? 90 : 48; add('mech', V(s.c.x + R * .4, 0, s.c.z + R)); if (big) add('mech', V(s.c.x - R, 0, s.c.z + R * .5)); for (let i = 0; i < (big ? 5 : 3); i++) add(i === 4 ? 'striker' : 'drone', V(s.c.x + rand(-90, 90), s.c.y + 50 + rand(30), s.c.z + rand(-90, 90))); if (big) add('heli', V(s.c.x, s.c.y + 90, s.c.z - 160)); return n; }
  u_base() { const s = this.st, S = this.g.structs.spawns[s.site], gl = S.gens.filter(o => !o.dead), sams = this._alive().filter(e => e.type === 'sam'); this.obj = [`Shield generators  ${S.gens.length - gl.length}/${S.gens.length}`, `Launchers remaining  ${sams.length}`]; this.marks = [...gl.map(o => ({ p: o.pos, label: 'GENERATOR' })), ...sams.map(e => ({ p: e.pos, label: 'LAUNCHER' }))]; if (!gl.length && !sams.length) this.win('Site neutralised'); }
  u_peak() { this.u_base(); }
  // --- jets
  s_chase() { const P = this.g.player; for (let i = 0; i < 4; i++) { const a = i * TAU / 4; this.g.combat.spawn('jet', V().copy(P.pos).add(V(Math.cos(a) * 260 - 200, 60 + i * 25, -650 + Math.sin(a) * 180)), { tag: 'mission', dir: V(0, 0, -1), set: { runner: i > 0, seed: i * 1.3, wc: V(-300, 0, -1800) } }); } this.st.lim = 210; this.say('Four Talons, burning hard. Stay on their tails.'); }
  u_chase() { const s = this.st, L = this._alive(); this.timer = Math.max(0, s.lim - s.t); this.obj = [`Fighters destroyed  ${4 - L.length}/4`]; this.marks = L.map(e => ({ p: e.pos, label: 'TALON', hot: true })); if (!L.length) this.win(); else if (s.t > s.lim) this.fail('The fighters reached the border.'); }
  // --- rescue
  s_rescue() {
    const g = this.g, R = g.city.roofs.filter(p => p.distanceTo(V(-195, p.y, 455)) < 1050 && p.y > 55); const out = []; let guard = 0; while (out.length < 5 && guard++ < 400) { const p = pick(R); if (out.every(q => q.distanceTo(p) > 170)) out.push(p); } this.fires = out.map(p => { const f = V().copy(p); f.spots = []; for (let i = 0; i < 90 && f.spots.length < 5; i++) { const x = p.x + rand(-13, 13), z = p.z + rand(-13, 13); if (Math.hypot(x - p.x - 2.5, z - p.z) > 4.5 && Math.abs(g.col.ground(x, z, p.y + 1.5, 1.5) - p.y) < 1.5) f.spots.push(V(x, p.y, z)); } if (!f.spots.length) f.spots.push(f); return f; }); this.safe = V(-1.5 * PITCH + 130 * -.5 + 65, CITY.y, 3.95 * PITCH); this.safe.set(-195, CITY.y, 520);
    this.civs = out.map(p => { const m = new THREE.Mesh(this.civG, this.civM); m.castShadow = true; m.position.copy(p).add(V(2.5, 0, 0)); m.position.y = g.col.ground(m.position.x, m.position.z, p.y + 1.5, 1.5); g.pipe.scene.add(m); return { mesh: m, st: 'wait', p: V().copy(m.position) }; }); this.st.lim = 270; this.say('Five people trapped above the fire line. Hover beside them and I will secure the lift.'); }
  u_rescue(dt) {
    const s = this.st, g = this.g, P = g.player, C = this.civs; this.timer = Math.max(0, s.lim - s.t); const held = C.find(c => c.st === 'held'), saved = C.filter(c => c.st === 'safe').length; this.goal.visible = true; this.goal.position.copy(this.safe);
    if ((s.ft = (s.ft || 0) - dt) < 0) { s.ft = .06; for (let i = 0; i < this.fires.length; i++) { const f = this.fires[i]; if (f.distanceTo(P.pos) > 1600) continue; const p = V().copy(pick(f.spots)).add(V(rand(-1, 1), .2, rand(-1, 1))); for (let q = 0; q < 3; q++) g.fx.add.spawn(1, p, V(rand(-1, 1), rand(3, 8), rand(-1, 1)), rand(.35, .85), 1.7, .6, 3.2, 1.35, .28, .55, .5, 3); if (Math.random() < .4) g.fx.alpha.spawn(1, p, V(rand(1, 4), rand(7, 12), rand(-1, 1)), 5, 2.4, 9, .07, .065, .06, .6, .3, .5); } }
    for (const c of C) { if (c.st === 'wait') { c.mesh.position.y = c.p.y + Math.abs(Math.sin(g.time * 5 + c.p.x)) * .12; c.mesh.rotation.y = Math.atan2(P.pos.x - c.p.x, P.pos.z - c.p.z); if (!held && P.suit && P.pos.distanceTo(c.p) < 5.5 && P.speed < 16) { c.st = 'held'; g.sound.play('ring'); g.say(pick(['I have got you. Hold on.', 'Passenger secured. Fly gently.', 'Secured. To the park.'])); } } else if (c.st === 'held') { const m = c.mesh; m.geometry = this.civC; m.position.copy(P.rig.j.chest.localToWorld(V(0, -.13, .42))); P.rig.j.chest.getWorldQuaternion(m.quaternion); if (P.pos.distanceTo(this.safe) < 26 && P.speed < 40) { c.st = 'safe'; m.geometry = this.civG; m.rotation.set(0, rand(TAU), 0); m.position.set(this.safe.x + rand(-9, 9), 0, this.safe.z + rand(-9, 9)); m.position.y = height(m.position.x, m.position.z); g.reward(120, 'CIVILIAN SAFE'); g.sound.play('ring'); } } }
    this.obj = [held ? 'Carry the survivor to the park' : 'Reach a survivor and hover beside them', `Rescued  ${saved}/${C.length}`]; this.marks = held ? [{ p: this.safe, label: 'SAFE ZONE', good: true }] : C.filter(c => c.st === 'wait').map(c => ({ p: c.p, label: 'SURVIVOR', good: true })); if (saved === C.length) this.win('Everyone home'); else if (s.t > s.lim) this.fail('The fire reached the rooftops.'); }
  // --- bosses
  s_goliath() { const p = pad('island'); this.boss = this.g.combat.spawn('goliath', V(p.x + 60, 0, p.z + 60), { tag: 'mission' }); this.say('Contact. That thing is twenty-eight metres tall.'); }
  u_goliath() { const b = this.boss; this.obj = ['Destroy Goliath']; this.marks = b.dead ? [] : [{ p: b.center(), label: 'GOLIATH', hot: true }]; this.bossBar = { n: 'GOLIATH', k: b.hp / b.max }; this._leash(P3('island', 60), 2600); }
  s_leviathan() { this.boss = this.g.combat.spawnLeviathan(V(-950, 480, -300), 'mission'); this.say('Carrier on scope. Its hull is shrugging off everything. Go for the engines.'); }
  u_leviathan() { const b = this.boss, E = b.parts.filter(p => !p.dead), c = b.core; this.obj = E.length ? ['Destroy the lift engines', `Engines  ${4 - E.length}/4`] : ['Reactor exposed. Hit it from below']; this.marks = E.length ? E.map(e => ({ p: e.pos, label: 'ENGINE', hot: true })) : c.dead ? [] : [{ p: c.pos, label: 'REACTOR', hot: true }]; const T = 620 * 4, h = E.reduce((a, e) => a + e.hp / e.max * 620, 0); this.bossBar = { n: 'LEVIATHAN', k: (h + (c.dead ? 0 : c.hp / c.max) * 2400) / (T + 2400) }; this._leash(V(0, 400, 0), 4200); }
  e_kill(e) { if (e.type === 'goliath' || e.type === 'leviathan') { this.g.combat.clear('mission'); this.g.later(2.6, () => this.win('Threat eliminated')); } }

  update(dt) {
    this.dt = dt; const g = this.g, P = g.player; this.bossBar = null; this._lines(dt); if (this.cur) { this.st.t += dt; this['u_' + this.cur.id]?.(dt); }
    this.near = null; for (const b of this.beacons) { const v = !this.cur && this.unlocked(b.m); b.b.visible = v && P.pos.distanceTo(b.p) > 30; if (v && P.pos.distanceTo(b.p) < 90) this.near = b.m; }
    if (this.cur) return;
    // outposts wake up as you approach and reset when you leave
    for (const id of ['canyon', 'peak', 'forest']) { const c = g.structs.spawns[id].c, d = P.pos.distanceTo(c); let o = this.posts[id]; if (!o && d < 1500 && P.suit) { this.revive(id); o = this.posts[id] = {}; o.left = this._garrison(id, 'post:' + id, false); if (g.flags['p' + id] !== 1) { g.flags['p' + id] = 1; g.say('Hostile outpost ahead.'); } } else if (o && d > 3200) { g.combat.clear('post:' + id); if (!o.clear) delete this.posts[id]; } }
    // occasional patrols keep free roam alive
    if (P.suit && P.flying && g.settings.patrols && (this.amb -= dt) < 0) { this.amb = rand(110, 190); if (g.combat.enemies.length < 3 && P.pos.y < 1500) { const n = 2 + (Math.random() * 3 | 0), a = rand(TAU); for (let i = 0; i < n; i++) g.combat.spawn(i > 2 ? 'striker' : 'drone', V().copy(P.pos).add(V(Math.cos(a) * 560 + i * 14, 70, Math.sin(a) * 560)), { tag: 'amb' }); g.say('Hostile patrol closing on you.'); } }
    for (const e of g.combat.enemies) if (e.tag === 'amb' && e.pos.distanceTo(P.pos) > 2600) e.remove();
  }
}
void LANDMARKS; void BRIDGE; void smooth; void UP;
addStory(Missions);
