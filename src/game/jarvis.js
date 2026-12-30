// Jarvis: calls a different plated suit to the pilot in mid-air, with one key (J, or 1-4 in the air) or, if switched on, by voice.
import { clamp, lerp } from '../util.js';
import { DESIGNS } from '../player/suit.js';
import { MODELS, loadModel } from '../player/model.js';

const HEARD = /\b(jarvis|jervis|travis|service|jar vis|charvis)\b/i;
const WORDS = { crimson7: /\b(seven|7)\b/, crimson3: /\b(three|3)\b/, gilded42: /\b(forty|42|gold|gilded)\b/, crimson7b: /\b(ordnance|heavy|artillery)\b/ };
export class Jarvis {
  constructor(g) { this.g = g; this.a = 0; this.hp = {}; this.rec = null; this.want = null; this.lit = 0; this.warm = 1; this.sel = null; }
  /** Every plated suit the pilot owns, whether or not its files have finished loading. */
  suits() { return DESIGNS.filter(d => d.iron && MODELS[d.model]?.state !== 'missing' && this.g.save.unlocked.includes(d.id)); }
  ready(d) { return MODELS[d.model]?.state === 'ready'; }
  health(id) { const h = this.hp[id]; return h ? clamp(h.f + (this.g.time - h.t) / 110) : 1; }
  park(id, f) { this.hp[id] = { f: clamp(f), t: this.g.time }; }

  update(dt, inp, ctl) {
    const g = this.g, p = g.player; this.lit = Math.max(0, this.lit - dt); this.a += ((ctl ? 1 : 0) - this.a) * (1 - Math.exp(-8 * dt)); if (!ctl) return; this._mic();
    // one press: J takes the next suit, a number in the air takes that one
    if (inp.pressed('KeyJ')) this.call(this.next());
    if (p.mode !== 'ground' && !this.g.missions.st?.ask) this.suits().forEach((d, i) => { if (inp.pressed('Digit' + (i + 1))) { inp.hit.delete('Digit' + (i + 1)); this.call(d.id); } });
    if (this.want && !p.swap && !p.asm && !p.dead) { const d = DESIGNS.find(q => q.id === this.want); if (this.ready(d)) { this.want = null; this.call(d.id, true); } else if (MODELS[d.model]?.state === 'missing') this.want = null; }
    // build the flying copies ahead of time, one at a time, so the first change does not stutter
    if ((this.warm -= dt) < 0 && !p.swap && !p.asm) { this.warm = .7; const P = p.pool || (p.pool = {}), d = this.suits().find(q => this.ready(q) && !P[q.id]?.length); if (d) { const s = p._ghost(d, g.save.cols[d.id] || d.cols); p._free(s); } }
  }
  next() { const l = this.suits(), i = l.findIndex(d => d.id === (this.want || this.g.player.swap?.to.id || this.g.save.design)); return l.length ? l[(i + 1) % l.length].id : null; }
  /** Put a suit on, whatever is worn now. A press during a change is remembered and carried out straight after it. */
  call(id, quiet) {
    const g = this.g, p = g.player, d = DESIGNS.find(q => q.id === id); if (!d || p.dead || g.state !== 'play') return false; this.lit = 4; this.sel = id;
    if (p.suit && !p.swap && !p.asm && g.save.design === id) { if (!quiet) g.say('You are already wearing it.'); return false; }
    if (p.swap || p.asm) { if (p.asm?.exit) return false; this.want = (p.swap?.to.id || g.save.design) === id ? null : id; g.sound.play('ui'); return true; }
    if (!this.ready(d)) { this.want = id; loadModel(d.model); g.hud.toast(d.name.toUpperCase() + ' INBOUND', 'Still being loaded, it will be on you in a moment'); g.sound.play('ui'); return true; }
    if (!p.suit) { g.save.design = id; g.persist(); p.applyStats(); p.summon(); return true; }
    g.sound.play('lockdone'); if (p.mode === 'ground' && g.gantry.near(p.pos) && !p.backIn) { p.gantry(d); return true; }
    if (!quiet) g.say(['On its way.', 'Right behind you.', 'Changing you over now.'][(Math.random() * 3) | 0], true); p.startSwap(d); return true;
  }

  // ------------------------------------------------------------------ voice
  _mic() {
    const want = !!this.g.settings.mic, C = window.SpeechRecognition || window.webkitSpeechRecognition; if (!want || !C) { if (this.rec) { const r = this.rec; this.rec = null; r.onend = null; try { r.stop(); } catch { /* already stopped */ } } return; }
    if (this.rec) return; const r = this.rec = new C(); r.continuous = true; r.interimResults = false; r.lang = 'en-US'; r.maxAlternatives = 3;
    r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) { const alts = [...e.results[i]].map(a => a.transcript); alts.some(t => this.hear(t)); } };
    r.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') { this.g.settings.mic = false; this.g.persist(); this.g.hud.toast('MICROPHONE UNAVAILABLE', 'Use J instead'); } };
    r.onend = () => { if (this.rec === r && this.g.settings.mic) setTimeout(() => { try { r.start(); } catch { /* restarting */ } }, 400); }; try { r.start(); } catch { /* needs a click first */ this.rec = null; }
  }
  /** Act on one recognised phrase. Returns true if it was meant for Jarvis. */
  hear(text) {
    const g = this.g, m = HEARD.exec(text); if (!m) return false; const s = text.slice(m ? m.index + m[0].length : 0).toLowerCase(); if (g.state !== 'play') return false;
    for (const id in WORDS) if (WORDS[id].test(s) && this.suits().some(d => d.id === id)) { this.call(id); return true; }
    if (/\b(suit|change|swap|switch|next|another|new)\b/.test(s)) { this.call(this.next()); return true; }
    if (/\b(attack|engage|weapons free|fire at will|cover me)\b/.test(s)) { g.wing.order('attack'); return true; } if (/\b(form up|follow|with me|regroup|hold fire)\b/.test(s)) { g.wing.order('form'); return true; }
    if (/\b(go home|stand down|dismiss|return to base)\b/.test(s)) { g.wing.leave(); return true; } if (/\b(wingman|backup|back up|rook|help)\b/.test(s)) { g.wing.join(); return true; }
    if (/\bshield/.test(s)) { g.player.setShield(!g.player.shield); return true; } if (/\bface ?(plate|mask)|helmet\b/.test(s)) { const p = g.player; if (p.rig.M && !p.backIn) p.faceT = p.faceT ? 0 : 1; return true; }
    if (/\b(status|report|damage)\b/.test(s)) { const p = g.player; g.say(`Armour at ${Math.round(p.armor / p.maxArmor * 100)} percent, power at ${Math.round(p.energy / p.maxEnergy * 100)}.`, true); return true; }
    this.g.say('Say a suit, or say change.', true); this.lit = 5; return true;
  }

  /** Suit rack along the left of the screen: number, colours, name, condition. */
  draw(h) {
    const L = this.suits(), g = this.g, p = g.player; if (this.a < .02 || L.length < 2) return; const { c, u } = h, cur = p.swap?.to.id || g.save.design, on = p.suit || p.swap, hi = clamp(this.lit) * .5 + .5, x = 28 * u + h.pad[0] * 1, rh = 25 * u, y0 = h.h - 268 * u - L.length * rh - h.pad[1]; c.save(); c.globalAlpha = this.a * lerp(.62, 1, clamp(this.lit));
    h.text('J', x, y0 - 8 * u, 14, 1, 'w', 'left', 800); h.text('next suit', x + 15 * u, y0 - 8 * u, 13, .85, 'm', 'left', 600);
    L.forEach((d, i) => { const y = y0 + i * rh, me = d.id === cur && on, q = g.save.cols[d.id] || d.cols, k = me ? 1 : hi, rd = this.ready(d); if (me) { c.fillStyle = h.col(.16, 'm'); c.fillRect(x - 6 * u, y, 168 * u, rh - 3 * u); }
      h.text(String(i + 1), x, y + 16 * u, 14, k, me ? 'w' : 'm', 'left', 800); [0, 1].forEach(n => { c.fillStyle = q[n]; c.fillRect(x + 15 * u + n * 8 * u, y + 5 * u, 8 * u, 13 * u); }); h.text(d.name, x + 37 * u, y + 16 * u, 13, k, 'w', 'left', me ? 700 : 500);
      const hp = me && !p.swap ? p.armor / p.maxArmor : this.health(d.id), w = this.want === d.id; c.fillStyle = h.col(.22 * k, 'm'); c.fillRect(x + 37 * u, y + 20 * u, 118 * u, 1.5 * u); c.fillStyle = h.col((rd ? .8 : .3) * k, hp < .4 ? 'a' : 'm'); c.fillRect(x + 37 * u, y + 20 * u, 118 * u * clamp(rd ? hp : .15), 1.5 * u); if (w) h.text('next', x + 158 * u, y + 16 * u, 11, 1, 'a', 'right', 700); }); c.restore();
  }
}
