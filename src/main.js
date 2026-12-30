// ARC: boot, game loop, state machine and persistence.
import * as THREE from 'three';
import { V, clamp, damp, lerp, smooth, easeInOut, rand } from './util.js';
import { G } from './glsl.js';
import { Pipeline, QUALITY, makeCloudVolume } from './renderer.js';
import { Environment, makeNoiseTexture } from './environment.js';
import { LightBox } from './probe.js';
import { Terrain, HANGAR, height, waterAt, inCity } from './world/terrain.js';
import { Colliders } from './world/colliders.js';
import { City } from './world/city.js';
import { Water } from './world/water.js';
import { Nature } from './world/nature.js';
import { loadPBR } from './world/pbr.js';
import { Karst } from './world/karst.js';
import { Structures } from './world/structures.js';
import { Traffic } from './world/traffic.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { FX } from './fx.js';
import { CameraRig } from './player/camera.js';
import { Player } from './player/player.js';
import { DESIGNS, bakeSuit } from './player/suit.js';
import { loadModel, available, TEX } from './player/model.js';
import { Combat } from './combat/combat.js';
import { Missions } from './game/missions.js';
import { Occluder } from './cull.js';
import { Jarvis } from './game/jarvis.js';
import { Gantry } from './world/gantry.js';
import { TOWER } from './world/tower.js';
import { Crowd } from './world/crowd.js';
import { People } from './world/people.js';
import { Grab } from './player/grab.js';
import { Wingman } from './player/wingman.js';
import { cutPart, coarse } from './world/house.js';
import { Illusion, Mirror } from './game/illusion.js';
import { Hud } from './game/hud.js';
import { UI } from './game/ui.js';

const KEY = 'arc.save.v1';
const DEF_SET = { quality: 'high', auto: true, scale: 1, clouds: true, blur: 1, look: 'cinematic', shake: .8, view: 'third', fov: 72, frame: true, fps: false, cycle: true, weather: 'auto', difficulty: 'normal', assist: 'strong', patrols: true, sens: 1, invert: false, wing: true, mic: false, master: .8, sfx: .9, music: .55, voice: true };
const DEF_SAVE = () => ({ started: false, credits: 0, design: 'crimson7', unlocked: ['strider', 'crimson7', 'crimson3', 'gilded42', 'crimson7b', 'vanguard'], cols: {}, up: { speed: 0, weapons: 0, armor: 0, energy: 0, missiles: 0 }, done: {}, best: {}, stats: {} });
const params = new URLSearchParams(location.search);

class Game {
  constructor() {
    let d = {}; try { d = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* storage may be blocked */ }
    this.settings = { ...DEF_SET, ...(d.settings || {}) }; const s = DEF_SAVE(); this.save = { ...s, ...(d.save || {}) }; this.save.up = { ...s.up, ...(d.save?.up || {}) }; if (!DESIGNS.some(q => q.id === this.save.design)) this.save.design = 'strider'; for (const id of s.unlocked) if (!this.save.unlocked.includes(id)) this.save.unlocked.push(id);
    if (!d.settings) this.settings.quality = this._guess(); if (params.get('q')) this.settings.quality = params.get('q');
    this.state = 'load'; this.time = 0; this.flags = {}; this.timers = []; this.tscale = 1; this.slowT = 0; this.stopT = 0; this.cineOn = false; this.way = null; this.ft = 1 / 60; this.res = 1; this.resT = 0;
    this.input = new Input(document.getElementById('view')); this.sound = new Sound(this.settings); this.ui = new UI(this, document.getElementById('ui'));
  }
  _guess() { try { const c = document.createElement('canvas').getContext('webgl2'), e = c.getExtension('WEBGL_debug_renderer_info'), r = (e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : '').toLowerCase(); if (/swiftshader|llvmpipe|software|basic render/.test(r)) return 'low'; if (/rtx|radeon rx|radeon pro|apple m\d+ (pro|max|ultra)|gtx 1[0-9]{3}|arc/.test(r)) return 'high'; if (/apple|iris|vega|gtx/.test(r)) return 'medium'; return /intel|uhd|mali|adreno/.test(r) ? 'low' : 'medium'; } catch { return 'medium'; } }
  persist() { try { localStorage.setItem(KEY, JSON.stringify({ settings: this.settings, save: this.save })); } catch { /* play on without saving */ } }
  resetSave() { this.save = DEF_SAVE(); this.persist(); this.applySuit(true); }
  /** The suit-up platform nearest to the player. */
  get gantry() { const p = this.player?.pos, L = this.gantries; return p && L[1].c.distanceToSquared(p) < L[0].c.distanceToSquared(p) ? L[1] : L[0]; }
  design() { return DESIGNS.find(d => d.id === this.save.design); }
  suitCols() { return this.save.cols[this.save.design] || this.design().cols; }

  async load() {
    const ui = this.ui, wait = () => new Promise(r => setTimeout(r, 0)); ui.loader(); const step = async (k, t, f) => { ui.progress(k, t); await wait(); await f(); };
    try { await document.fonts?.load?.('600 20px Saira'); } catch { /* falls back to system font */ }
    try { this.pipe = new Pipeline(document.getElementById('view')); } catch (e) { document.getElementById('ui').innerHTML = '<div class="err"><h1>ARC needs WebGL 2</h1><p>Turn on hardware acceleration in your browser settings, then reload.</p></div>'; throw e; }
    const P = this.pipe; P.setQuality(this.settings.quality, 1); const sc = P.scene;
    await step(.08, 'Charging capacitors', () => { G.uNoise.value = makeNoiseTexture(); this.env = new Environment(P); }); await step(.12, 'Weathering stone', () => Promise.race([loadPBR(), new Promise(r => setTimeout(r, 25000))])); await step(.18, 'Condensing clouds', () => { P.cu.uVol.value = makeCloudVolume(); });
    await step(.32, 'Raising the city', () => { this.col = new Colliders(); this.city = new City(sc, this.col); }); await step(.46, 'Filling the bay', () => { this.water = new Water(sc, P); this.terrain = new Terrain(sc); this.nature = new Nature(sc); }); await step(.55, 'Opening the workshop', () => { this.structs = new Structures(sc, this.col, this.env); this.traffic = new Traffic(sc); }); await step(.6, 'Growing the jungle', () => { this.karst = new Karst(sc, this.col, this.nature, P); });
    TEX.max = /low|medium/.test(this.settings.quality) ? 1024 : 2048;
    await step(.60, 'Machining armour plate', () => Promise.race([(async () => { await Promise.all([loadModel('pilot'), this.design().model && loadModel(this.design().model)]); if (!available(this.design()) && await loadModel('crimson7')) this.save.design = 'crimson7'; })(), new Promise(r => setTimeout(r, 25000))]));
    await step(.66, 'Forging armour', () => { this.fx = new FX(P); this.fx.sound = (...a) => this.sound.play(...a); this.cam = new CameraRig(P.camera, this.col); this.fx.onShake = (p, k) => this.cam.shakeAt(p, k); this.crowd = new Crowd(sc); this.gantries = [new Gantry({ c: this.structs.gantry, y: HANGAR.y, face: Math.PI / 2, arms: this.structs.arms }, this), new Gantry({ c: TOWER.pad.clone(), y: TOWER.pad.y - .12, face: 0, home: true, arms: this.structs.makeArms(TOWER.pad, TOWER.pad.y - .12) }, this)]; this.player = new Player(this); this.sound.cam = P.camera; this.pipe.occ = new Occluder(this.col); this.combat = new Combat(this); this.jarvis = new Jarvis(this); this.people = new People(this, this.crowd); this.grab = new Grab(this); this.props = []; this.illusion = new Illusion(this); this.wing = new Wingman(this); this.hud = new Hud(this, document.getElementById('hud')); this.missions = new Missions(this); this.sound.onSay = t => this.hud.say(t); this._bays(); });
    await step(.78, 'Mapping terrain', () => { this.terrain.lod = P.q.lod; this.terrain.prime(this.player.pos); this.nature.radius = P.q.trees; this.nature.prime(this.player.pos); });
    this.env.onThunder = d => this.later(clamp(d / 700, .1, 4), () => this.sound.play('thunder', null, clamp(1.3 - d / 3200, .3, 1))); this.input.onUnlock = () => { if (this.state === 'play' && !this.mapping) this.pause(); }; this.input.onKey = (c, e) => this._key(c, e);
    this.applySettings(true); this.env.setTime(16.9); this.env.setWeather(this.settings.weather === 'auto' ? 'clear' : this.settings.weather, true);
    await step(.9, 'Compiling shaders', () => { this.toTitle(true); this.step(1 / 60); this.render(); }); ui.progress(1, 'Ready'); ui.loaded();
    addEventListener('resize', () => { P.resize(); this.hud.resize(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play') this.pause(); }); this.ready = true; (async () => { for (const d of DESIGNS) if (d.model) await loadModel(d.model); this._bays(); if (this.ui.kind === 'armory') this.ui.open('armory'); const C = this.crowd; await C.load('extras', { cap: 28 }); await C.load('whiplash', { cap: 2 }); await C.load('mysterio', { cap: 24, cape: true }); await C.load('doom', { cap: 6, cape: true }); await C.load('sentry', { cap: 16 }); await C.load('thumper', { cap: 4 }); await C.load('astravyne', { cap: 4, cape: true, rigid: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 24, 25, 26, 33, 34, 35] }); await C.load('ultron', { cap: 3 }); await C.load('ultronx', { cap: 3, cape: true }); await Mirror.load(C); this.castReady = true; })();
  }
  /** Armour on display along the back wall. */
_bays() {
    for (const m of this.bayM || []) { this.pipe.scene.remove(m); m.geometry.dispose(); m.material.dispose(); m.customDepthMaterial?.dispose(); } const S = this.structs, D = DESIGNS.filter(available), plain = DESIGNS.filter(d => !d.model), rest = Math.max(0, S.bays.length - D.length), PAL = [['#2c3036', '#8a8f96', '#1b1d20', '#9fe0ff'], ['#6b1410', '#b98a35', '#25262a', '#bfeaff'], ['#d9d6cd', '#a51f18', '#2b2d31', '#ffe2a8'], ['#1b3a5c', '#c0c4c9', '#17191c', '#9fe0ff'], ['#33402a', '#8d7a4c', '#1a1c18', '#d8ffb0'], ['#8a8f96', '#2a3138', '#15181b', '#bfeaff']], src = {}, small = {};
    this.bayM = [...D, ...[...Array(this.settings.quality === 'low' ? 0 : rest)].map((_, i) => ({ ...plain[i % plain.length], cols: PAL[i % PAL.length], show: 1 }))].map((d, i) => { const m = bakeSuit(d, false), b = S.bays[i]; if (!m.userData.sculpted) { m.geometry.dispose(); m.geometry = small[d.id] = small[d.id] || coarse(m.geometry); } src[d.id] = src[d.id] || m; m.material.envMap = this.env.studioEnv(); m.material.envMapIntensity = 2.6; const own = d.show || this.save.unlocked.includes(d.id); if (d.show) m.material.userData.setCols?.(d.cols); if (!own) { m.material.userData.setCols(['#20262c', '#2a3138', '#1d232a', '#123']); m.material.userData.u.uGlowI.value = .1; } if (m.userData.sculpted) m.customDepthMaterial = m.material.userData.depth; m.position.copy(b.p); m.castShadow = false; m.position.y += 1.012; m.rotation.y = b.yaw; this.pipe.scene.add(m); return m; });
    const A = src.crimson7, B = src.gilded42 || A; if (A) for (const s of S.spots) { const q = s.part.endsWith('2') ? B : A, g = cutPart(q.geometry, s.part); g.computeBoundingBox(); const bb = g.boundingBox; if (bb.isEmpty()) continue; const hang = s.part === 'torso', m = new THREE.Mesh(g.translate(-(bb.min.x + bb.max.x) / 2, hang || s.part === 'chest' ? -(bb.min.y + bb.max.y) / 2 : -bb.min.y, -(bb.min.z + bb.max.z) / 2), q.material); if (s.part === 'hand') { g.rotateX(Math.PI / 2); g.computeBoundingBox(); g.translate(0, -g.boundingBox.min.y, 0); } m.position.copy(s.p); m.rotation.set(...s.rot); m.receiveShadow = true; this.pipe.scene.add(m); this.bayM.push(m); }
    this.bayKey = this.save.unlocked.length; this.bayV = undefined;
  }

  // --- settings / suit
  applySettings(gfx) {
    const s = this.settings, P = this.pipe; if (!P) return; if (gfx) { if (P.quality !== s.quality || !this.appl) this.res = 1; this.appl = 1; P.setQuality(s.quality, s.scale * (s.auto ? this.res : 1)); const q = P.q; this.env.setShadowSize(q.shadow, q.near, q.far, q.every); this.terrain.lod = q.lod; this.nature.radius = q.trees; this.nature.shadowR = { low: 150, medium: 300, high: 460 }[s.quality] || 620; this.water.setSSR(q.ssr); }
    P.cloudsOn = s.clouds; P.fx.blurScale = s.blur; this.env.look = s.look; this.cam.scale = s.shake; this.cam.mode = s.view === 'first' ? 1 : 0; this.env.auto = s.cycle; this.env.autoWeather = s.weather === 'auto'; if (s.weather !== 'auto' && this.env.weather !== s.weather) this.env.setWeather(s.weather); this.sound.volumes(); this.ui.fps.hidden = !s.fps;
  }
  applySuit(geo) { const p = this.player, d = this.design(); if (geo) p.rig.setDesign(d, this.suitCols()); else p.rig.setCols(this.suitCols()); p.applyStats(); if (this.bayKey !== this.save.unlocked.length) this._bays(); }

  // --- helpers used across systems
  say(t, force) { this.sound.say(t, force); }
  later(t, f) { this.timers.push({ t, f }); }
  slowmo(t) { this.slowT = t; }
  hitstop(t) { this.stopT = t; }
  stat(k, n = 1) { this.save.stats[k] = (this.save.stats[k] || 0) + n; }
  reward(n, label) { this.save.credits += n; if (label) this.hud.toast(label, `+${n}`); this.saveT = 3; }
  style(t, n) { this.reward(n, t); }
  setWaypoint(p, label, mission) { this.way = p ? { p: V().copy(p), label, mission } : null; }
  setWaypointXZ(x, z) { this.setWaypoint(V(x, Math.max(height(x, z), waterAt(x, z)) + 60, z)); }
  fullscreen() { const d = document.documentElement; if (document.fullscreenElement) document.exitFullscreen?.(); else d.requestFullscreen?.().then(() => navigator.keyboard?.lock?.(['KeyW', 'KeyS', 'KeyD', 'KeyA', 'KeyR', 'KeyF', 'KeyE', 'KeyT'])).catch(() => { }); }

  // --- state changes
  toTitle(first) {
    this.state = 'title'; this.mapping = false; this.input.enabled = false; this.input.unlock(); this.input.reset(); this.missions.stop(); this.grab.drop(); this.people.clear(); this.combat.clear(); this.wing.remove(); this.missions.posts = {}; this.hud.on = false; this.way = null; this.player.teleport(V(HANGAR.x - 8, HANGAR.y + .6 + 1.012, HANGAR.z), Math.PI / 2); const p = this.player; p.dead = false; p.asm = null; p.stage = null; this.gantry.release(); p.suit = true; p.rig.setAssembly(1); p.armor = p.maxArmor; p.posing = 'suitup'; this.cineOn = true; this.cineHud = false; this.tt = 0; this.ui.hint.hidden = true; this.ui.open('title'); if (!first) this.persist();
  }
  begin() { this.save.started = true; this.persist(); this.ui.close(); this.input.enabled = true; this.input.lock(); this.sound.start(); this.state = 'cine'; this.ct = 0; this.pre = 0; this.cineOn = true; const p = this.player; p.suit = false; this.backCine = p.backIn && !!p.rig.M; if (this.backCine) { p.rig.setAssembly(1); p.parkSentry(); p.pos.x -= 2.35; p.posing = null; } else p.posing = 'suitup'; p.rig.setAssembly(0); this.lockN = 0; this.beat = 0; p.anim.halt(); this.skip = document.createElement('div'); this.skip.className = 'skip'; this.skip.textContent = 'Space to skip'; this.ui.root.append(this.skip); this.said = 0; }
  _endCine() { this.skip?.remove(); this.skip = null; const p = this.player; if (this.backCine) { p.asm = null; p.dropSentry(); p.anim.halt(); p.pos.set(HANGAR.x - 8, p.pos.y, HANGAR.z); p.vel.set(0, 0, 0); } p.rig.setAssembly(1); p.suit = true; p.armor = p.maxArmor; p.energy = p.maxEnergy; p.posing = null; p.faceT = p.faceK = p.openK = p.openT = 0; p.asmFace = 0; p.lookLock = 0; this.cam.cine = null; this.cineOn = false; this.cineHud = false; this.gantry.release(); this.state = 'play'; p.yaw = Math.PI / 2; p.pitch = 0; if (!this.hud.on) this.hud.start(); this.input.end(); if (!this.save.done.first) this.later(1.2, () => { if (!this.missions.cur && this.state === 'play') this.missions.start('first'); }); else { this.say('Welcome back. The sky is yours.', true); if (this.settings.wing) this.later(9, () => { if (this.state === 'play' && !this.wing.on) this.wing.join(); }); } }
  pause() { if (this.state !== 'play') return; this.state = 'pause'; this.input.enabled = false; this.input.reset(); this.input.unlock(); this.sound.suspend(true); this.ui.open('pause'); }
  resume() { this.ui.close(); this.state = 'play'; this.mapping = false; this.input.enabled = true; this.input.reset(); this.input.lock(); this.sound.suspend(false); }
  openMap() { this.mapping = true; this.state = 'pause'; this.input.enabled = false; this.input.reset(); this.input.unlock(); this.sound.suspend(true); this.ui.open('map'); }
  async toHangar(msg) { const ui = this.ui; ui.fade.classList.add('on'); await new Promise(r => setTimeout(r, 460)); ui.close(); this.missions.stop(); this.grab.drop(); this.people.clear(); this.combat.clear(); const p = this.player; p.dead = false; p.asm = null; p.stage = null; p.asmFace = 0; p.rig.fit = 0; this.gantry.release(); p.endSwap(); p.dropSentry(); p.suit = true; p.rig.setDesign(this.design(), this.suitCols()); p.rig.setAssembly(1); p.applyStats(); p.armor = p.maxArmor; p.energy = p.maxEnergy; p.teleport(V(HANGAR.x + 2, HANGAR.y + 1.2, HANGAR.z), Math.PI / 2); this.pipe.fx.damage = 0; this.terrain.prime(p.pos); if (this.state !== 'play') this.resume(); ui.fade.classList.remove('on'); if (msg) this.say(msg, true); this.persist(); }
  pilotDown() { const p = this.player; if (p.dead) return; p.endSwap(); p.dead = true; p.vel.set(0, 0, 0); p.asm = null; this.sound.play('land', p.pos, 1); this.cam.shake(.6); this.fx.dust(p.feet(), 1, 12, 5); this.missions.cur && this.missions.fail('Pilot down.'); this.stat('downs'); this.later(1.1, () => this.toHangar('Recovery drone got to you in time. Try not to do that again.')); }
  _key(c) {
    if (this.state === 'cine' && (c === 'Space' || c === 'Enter' || c === 'Escape')) { if (this.ct + this.pre > .4) this._endCine(); return; }
    if (c === 'Escape') { if (this.state === 'play') this.pause(); else if (this.state === 'pause') { if (this.ui.kind === 'pause' || this.ui.kind === 'map') this.resume(); else this.ui.back(); } else if (this.state === 'title' && this.ui.kind !== 'title') this.ui.back(); return; }
    if (c === 'KeyM') { if (this.state === 'play') this.openMap(); else if (this.state === 'pause' && this.ui.kind === 'map') this.resume(); }
    if (this.state !== 'play') return; if (c === 'KeyC') { this.settings.view = this.cam.mode ? 'third' : 'first'; this.cam.mode ^= 1; this.sound.play('servo'); this.persist(); } if (c === 'Enter' && this.missions.near && !this.missions.cur) this.missions.start(this.missions.near.id); if (c === 'KeyP') this.fullscreen();
  }

  // --- cinematics
  _title(dt) { this.tt += dt; const t = this.tt, g = V(HANGAR.x - 8, HANGAR.y + 2.0, HANGAR.z), pr = this.ui.kind === 'armory' ? 1 : 0; this.tk = damp(this.tk || 0, pr, 3, dt); const a = .10 + Math.sin(t * .13) * .42 + this.tk * Math.sin(t * .5) * .5, r = lerp(3.5, 3.9, this.tk), F = V(Math.cos(a), 0, Math.sin(a)), R = V(-F.z, 0, F.x); this.cam.cine = { pos: V().copy(g).addScaledVector(F, r).add(V(0, .25 + Math.sin(t * .2) * .12, 0)), look: V().copy(g).addScaledVector(R, .95).add(V(0, .08, 0)), fov: 40 }; this.player.lookLock = 1; }
  _pauseCam(dt) { // armoury opened mid-flight: orbit the suit where it is
    this.tt = (this.tt || 0) + dt; const p = this.player.pos, a = this.player.bodyYaw + .5 + Math.sin(this.tt * .35) * .9, F = V(Math.sin(a), .1, Math.cos(a)), R = V(F.z, 0, -F.x); const o = V().copy(p).addScaledVector(F, 3.6); const h = this.col.ray(V().copy(p), F.clone().normalize(), 4, true); if (h) o.copy(p).addScaledVector(F, Math.max(1.4, h.t - .3)); this.cam.cine = { pos: o, look: V().copy(p).addScaledVector(R, .95).add(V(0, .15, 0)), fov: 42 }; }
  /** Opening scene for suits with a back hatch: the frame waits, opens behind, and the pilot climbs in. */
  _cineBack(dt) {
    this.ct += dt; const t = this.ct, p = this.player, g = V(HANGAR.x - 8, HANGAR.y + 2.0, HANGAR.z); const line = (i, at, s) => { if (this.said === i && t > at) { this.said++; this.say(s, true); } }; line(0, .5, 'Good evening, pilot. Your frame is ready.'); line(1, 5.4, 'Hatch sealed. Handing you the sky.');
    if (t < 6.2) this.gantry.drive('hold', 1, p.sentry?.rig || p.rig); else this.gantry.release(); if (t > 1.1 && !this.beat) { this.beat = 1; p.asm = { call: 1, ph: 1, t: 0 }; this.sound.play('servo', g); }
    if (this.beat === 1 && p.suit) { this.beat = 2; this.fx.ring(p.feet(), 4, V(0, 1, 0), [2, 1.1, .4], .7); this.cam.shake(.12); }
    const at = (a, r, h) => V(g.x + Math.cos(a) * r, g.y + h, g.z + Math.sin(a) * r); let pos, look, fov;
    if (t < 2.3) { const q = easeInOut(t / 2.3); pos = at(lerp(1.46, 1.66, q), lerp(5.6, 4.3, q), lerp(.9, .35, q)); look = V(g.x - .95, g.y + .05, g.z); fov = 40; }
    else if (t < 4.9) { const q = (t - 2.3) / 2.6; pos = at(lerp(2.86, 2.74, q), lerp(3.9, 3.1, q), lerp(.75, .95, q)); look = V(g.x - .1, g.y + .12, g.z); fov = 40; }
    else if (t < 6.4) { const q = easeInOut((t - 4.9) / 1.5); pos = at(lerp(.42, .05, q), lerp(2.2, 1.15, q), lerp(.2, .72, q)); look = V(g.x, g.y + lerp(.35, .62, q), g.z); fov = 36; }
    else { const q = easeInOut((t - 6.4) / 2.2), a = lerp(.05, -Math.PI, q), r = lerp(1.15, 3.7, q); pos = V(g.x + Math.cos(a) * r, g.y + lerp(.72, .62, q), g.z + Math.sin(a) * r - Math.sin(q * Math.PI) * 1.3); look = V(g.x + lerp(0, 4, q), g.y + lerp(.62, .4, q), g.z); fov = lerp(36, 62, q); if (!this.hud.on) this.hud.start(); this.cineHud = true; }
    this.cam.cine = { pos, look, fov }; p.lookLock = t > 4.9 ? 1 : 0; if (t > 8.7) this._endCine();
  }
  _cullBays(c) { const v = Math.hypot(c.x - HANGAR.x, c.y - HANGAR.y, c.z - HANGAR.z) < 170; if (v !== this.bayV) { this.bayV = v; for (const m of this.bayM || []) m.visible = v; } }
  /** Before the suit-up: in from the sea to the house on the cliff, then along the armour gallery. */
  _arrive(dt) {
    this.pre += dt; const t = this.pre, H = V(HANGAR.x, HANGAR.y, HANGAR.z), at = (x, y, z) => V(H.x + x, H.y + y, H.z + z), p = this.player; let c; p.lookLock = 1; if (this.said === 0 && t > 1.0 && !this.pre1) { this.pre1 = 1; this.say('Welcome home. The bay is calm and the workshop is warm.', true); }
    if (t < 4.6) { const q = smooth(0, 1, t / 4.6); c = { pos: at(lerp(150, 78, q), lerp(-46, 15, q), lerp(230, 62, q)), look: at(lerp(-10, 2, q), lerp(-4, 7, q), 0), fov: lerp(46, 40, q) }; } else { const q = easeInOut((t - 4.6) / 3.2), a = lerp(.62, -.30, q); c = { pos: at(-8 - Math.cos(a) * 12.4, lerp(7.4, 2.5, q), Math.sin(a) * 12.4), look: at(-8 - Math.cos(a - .55) * 19, lerp(6.6, 2.0, q), Math.sin(a - .55) * 19), fov: 48 }; }
    this.cam.cine = c; return t < 7.8;
  }
  _cine(dt) {
    if (this._arrive && this.pre < 7.8 && this._arrive(dt)) return;
    if (this.backCine) return this._cineBack(dt);
    this.ct += dt; const t = this.ct, p = this.player, g = V(HANGAR.x - 8, HANGAR.y + 2.0, HANGAR.z), S = this.structs; const line = (i, at, s) => { if (this.said === i && t > at) { this.said++; this.say(s, true); } }; line(0, .5, 'Good evening, pilot. Bringing the frame to you.'); line(1, 5.2, 'Plates locking. Hold still.'); line(2, 9.0, 'Seal confirmed. Handing you the sky.'); if (t > 5.0 && this.beat === 0) { this.beat = 1; p.anim.play('checkL', { speed: 1.5 }); } if (t > 7.3 && this.beat === 1) { this.beat = 2; p.anim.play('checkR', { speed: 1.6 }); }
    const k = clamp((t - 1.8) / 6.2), n = p.rig.setAssembly(k, 2.2); if (t > 1.0 && k < 1) this.gantry.drive('on', k, p.rig); else if (k >= 1) this.gantry.release(); void S; if (n > this.lockN) { this.lockN = n; this.sound.play('clank', p.pos); this.cam.shake(.03); } p.faceK = p.faceT = t < 8.7 && p.rig.M ? 1 : 0; if (t >= 8.7 && t < 8.75 + dt) this.sound.play('servo', p.pos); p.faceK = p.rig.M ? 1 - smooth(8.7, 9.15, t) : 0; if (k >= 1 && !p.suit) { p.suit = true; this.sound.play('boot'); this.fx.light(p.pos, [.4, .7, 1], 260, .6, 16); this.fx.ring(p.feet(), 4, V(0, 1, 0), [.5, 1, 2], .7); }
    let pos, look, fov; if (t < 2.6) { const q = easeInOut(t / 2.6); pos = V().copy(g).add(V(lerp(6.5, 3.6, q), lerp(1.8, -.5, q), lerp(3.6, 1.6, q))); look = V().copy(g).add(V(0, lerp(.4, .05, q), 0)); fov = 42; } else if (t < 6.4) { const a = .42 + (t - 2.6) * .52; pos = V().copy(g).add(V(Math.cos(a) * 2.9, -.55 + (t - 2.6) * .34, Math.sin(a) * 2.9)); look = V().copy(g).add(V(0, -.35 + (t - 2.6) * .17, 0)); fov = 40; } else if (t < 9.2) { const q = easeInOut((t - 6.4) / 2.8), a = lerp(-.34, -.05, q); pos = V().copy(g).add(V(Math.cos(a) * lerp(1.9, 1.05, q), .38, Math.sin(a) * lerp(1.9, 1.05, q))); look = V().copy(g).add(V(0, lerp(.1, .29, q), 0)); fov = 36; } else { const q = easeInOut((t - 9.2) / 2.2); const a = lerp(-.05, Math.PI, q); pos = V().copy(g).add(V(Math.cos(a) * lerp(1.05, 3.7, q), lerp(.38, .62, q), Math.sin(a) * lerp(1.05, 3.7, q) + Math.sin(q * Math.PI) * -1.3)); look = V().copy(g).add(V(lerp(0, 4, q), lerp(.29, .4, q), 0)); fov = lerp(36, 62, q); if (!this.hud.on) { this.hud.start(); } this.cineHud = true; }
    this.cam.cine = { pos, look, fov }; p.lookLock = 1; if (t > 11.5) this._endCine();
  }

  // --- frame
  step(real) {
    const P = this.player, inp = this.input, st = this.state; this.time += real; let dt = real; if (this.stopT > 0) { this.stopT -= real; dt *= .06; } else if (this.slowT > 0) { this.slowT -= real; dt *= .28; } G.uTime.value += st === 'pause' ? 0 : dt; inp.fx = inp.mx; inp.fy = inp.my;
    for (const t of this.timers) t.t -= st === 'pause' ? 0 : dt; const due = this.timers.filter(t => t.t <= 0); if (due.length) { this.timers = this.timers.filter(t => t.t > 0); for (const t of due) t.f(); }
    if (st === 'pause') { if (this.ui.kind === 'armory') { this._pauseCam(real); if (!P.suit) P.rig.setAssembly(P.asm ? P.asm.t : 0); this.cam.update(real, P); } else if (this.cam.cine) { this.cam.cine = null; this.cam.update(real, P); } this.env.update(0.0001, P.pos, this.pipe.camera.position, V(), P.pos.y); return; }
    if (this.cam.cine && st === 'play') this.cam.cine = null; if (st === 'title') this._title(dt); else if (st === 'cine') this._cine(dt); const ctl = st === 'play';
    this.jarvis.update(dt, inp, ctl && !P.dead); P.update(dt, inp, ctl); for (const q of this.gantries) { q.update(dt); q.heal(dt, P); } this.wing.update(dt, inp, ctl && !P.dead); this.grab.update(dt, inp, ctl && !P.dead); this.cam.update(dt, P); this.pipe.camera.updateMatrixWorld(); this.pipe.camera.matrixWorldInverse.copy(this.pipe.camera.matrixWorld).invert(); this.crowd.begin(this.pipe.camera.position); this.people.update(dt, inp, ctl && !P.dead); this.combat.update(dt, inp, ctl); this.illusion.update(dt); this.crowd.end(); if (ctl) { this.missions.update(dt); if (P.speed > (this.save.stats.top || 0)) this.save.stats.top = P.speed; }
    if (this.way && ctl && P.pos.distanceTo(this.way.p) < (this.way.mission ? 160 : 45)) { const m = this.way.mission; this.way = null; if (m) this.missions.start(m); else this.sound.play('lockdone'); }
    const cp = this.pipe.camera.position, inside = P.pos.x > HANGAR.x - 31 && P.pos.x < HANGAR.x + 21 && Math.abs(P.pos.z - HANGAR.z) < 19 && P.pos.y < HANGAR.y + 14 && P.pos.y > HANGAR.y - 2; this.inside = damp(this.inside || 0, inside ? 1 : 0, 4, dt); this.env.indoor = inside ? 1 : 0; P.rig.setEnv(inside ? this.env.studioEnv() : this.pipe.q.box ? this.boxT || null : null);
    this.env.update(dt, P.pos, cp, P.vel, P.pos.y); this.terrain.update(P.pos); this.nature.update(P.pos); this.karst.update(cp); this.city.update(cp, this.pipe.q.detail); this.water.update(cp); this.structs.update(dt, cp, this.time); this.traffic.update(dt, this.time, P.pos, 0, this.city.deckAt); this.fx.update(dt, this.col); this._mist(dt);
    // sound bed
    const alt = P.altNow ?? 50, ci = inCity(P.pos.x, P.pos.z) ? 1 - smooth(60, 500, P.pos.y) : 0, sea = P.pos.z > 1000 ? 1 - smooth(20, 220, P.pos.y) : 0; this.sound.flight({ thrust: P.thrust, speed: P.speed, boost: P.boosting ? 1 : 0, alt: P.pos.y, city: ci * (1 - this.inside), sea, rain: G.uRain.value * (1 - this.inside * .7) * (P.pos.y < 1500 ? 1 : 0), shield: P.shK, beam: this.combat.cannonT > 0 ? 1 : 0, charge: Math.max(this.combat.charge / 1.2, this.combat.cannon), inside: this.inside }); void alt;
    let near = 0; for (const e of this.combat.enemies) { const d = e.pos.distanceTo(P.pos); if (d < 900) near = Math.max(near, e.stat.boss ? 1 : .8); } this.sound.music(near || (this.missions.cur ? .4 : 0), dt); if (this.saveT > 0 && (this.saveT -= real) <= 0) this.persist();
    // screen effects
    const f = this.pipe.fx, S = P.speed, s1 = this.settings; f.speed = smooth(130, 460, S) * this.settings.blur; f.flash = Math.max(0, f.flash - dt * .6); f.tintK = Math.max(0, f.tintK - dt * (.5 + f.tintK * 4.5)); f.damage = damp(f.damage, P.suit ? Math.max(P.hitFlash * .5, smooth(.35, .08, P.armor / P.maxArmor) * (.35 + .12 * Math.sin(this.time * 5))) : 0, 10, dt); f.aberration = smooth(200, 450, S) * .008 + this.cam.trauma * .012; const F1 = P.fp; f.view = F1.on ? 1 : 0; f.helmet = damp(f.helmet, F1.on && P.suit && s1.frame && !(P.faceT > .5) && !(P.swap && P.swap.bare) ? 1 : 0, P.swap ? 13 : 8, dt); f.helmOff = F1.helmOff; f.water = cp.y < waterAt(cp.x, cp.z) - .2 ? 1 : 0; f.focus = this.cam.cine ? 40 : Math.max(3, this.cam.bd + 2.2);
    if (f.water && !this.under) this.sound.play('land', null, .3); this.under = f.water;
  }
  /** Spray where the falls hit the lake. */
  _mist(dt) { if ((this.mistT = (this.mistT || 0) - dt) > 0) return; this.mistT = .07; for (const f of this.nature.falls) { if (f.distanceTo(this.player.pos) > 1300) continue; const p = V(f.x + rand(-16, 16), f.y + 1, f.z + rand(-6, 10)); this.fx.alpha.spawn(1, p, V(rand(-2, 2), rand(3, 9), rand(1, 5)), rand(2.5, 4), 5, 17, .85, .9, .95, .20, .5, .4); } }
  render() {
    const P = this.pipe, u = P.mFinal.uniforms, c = P.camera, s = V().copy(G.uSunDir.value).multiplyScalar(1000).add(c.position), v = s.clone().project(c), on = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && G.uSunDir.value.y > 0; u.uSunUv.value.set(v.x * .5 + .5, v.y * .5 + .5); { const f = V(0, 0, -1).applyQuaternion(c.quaternion).dot(G.uSunDir.value); u.uRays.value = damp(u.uRays.value, v.z < 1 && G.uSunDir.value.y > 0 && !this.env.indoor ? smooth(.15, .8, f) * (1 - G.uRain.value) * (.45 + G.uTeal.value) : 0, 6, .016); } const vis = on && !this.env.indoor && G.uCover.value < .62 && !this.col.ray(c.position, G.uSunDir.value, 900, true) ? 1 : 0; u.uSunVis.value = damp(u.uSunVis.value, vis, 10, .016); u.uRainL.value = damp(u.uRainL.value, G.uRain.value * (this.env.indoor ? 0 : 1) * (c.position.y < 1500 ? 1 : 0) * (this.pipe.fx.view ? 1 : .5), 2, .016); u.uExposure.value = damp(u.uExposure.value, lerp(1, 1.55, G.uNight.value) * lerp(1, .92, this.inside || 0), 2, .016);
    this._cullBays(P.camera.position); P.render({ water: !(this.inside > .9 && this.cam.cine) && true });
    if (P.q.box && !this.env.indoor && this.state !== 'pause') { this.box = this.box || new LightBox(P, this.env.pmrem); this.boxT = this.box.update(1 / 60, this.player.pos, this.player.root); }
  }
  frame(now) {
    const real = Math.min(.05, Math.max(.001, (now - (this.last || now - 16)) / 1000)); const raw = now - (this.last || now - 16); this.last = now; this.input.poll(real); this.step(real); this.render(); this.hud.draw(this.state === 'pause' ? 0 : real); this.input.end(); this.ui.hint.hidden = !(this.state === 'play' && !this.input.locked && !this.input.free);
    // adaptive resolution
    this.ft = lerp(this.ft, clamp(raw / 1000, .004, .1), .05); if (this.settings.fps && (this.fpsT = (this.fpsT || 0) - real) < 0) { this.fpsT = .4; const i = this.pipe.r.info.render; this.ui.fps.textContent = `${Math.round(1 / this.ft)} fps   ${this.pipe.W}×${this.pipe.H}   ${i.calls} calls   ${(i.triangles / 1e6).toFixed(2)}M tris`; }
    if (this.settings.auto && this.state === 'play' && !document.hidden && (this.resT += real) > 2.5) { let r = this.res; if (this.ft > 1 / 50) r = Math.max(.55, r - .12); else if (this.ft < 1 / 58 && this.resUp !== false) r = Math.min(1, r + .06); if (Math.abs(r - this.res) > .01) { if (r > this.res) this.upN = (this.upN || 0) + 1; if (this.upN > 4) this.resUp = false; this.res = r; this.pipe.setScale(this.settings.scale * r); } this.resT = 0; }
  }
  run() { const loop = t => { requestAnimationFrame(loop); this.frame(t); }; requestAnimationFrame(loop); }
}

const game = new Game(); window.ARC = game;
game.load().then(() => { if (params.get('auto') !== '0') game.run(); }).catch(e => { console.error(e); });
void THREE; void QUALITY; void rand;
