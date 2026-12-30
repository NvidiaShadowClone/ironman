// Jarvis: calls a different plated suit to the pilot in mid-air, by key (J) or, if switched on, by voice.
import { clamp, smooth } from '../util.js';
import { DESIGNS } from '../player/suit.js';
import { MODELS, loadModel } from '../player/model.js';

const HEARD = /\b(jarvis|jervis|travis|service|jar vis|charvis)\b/i;
const WORDS = { crimson7: /\b(seven|7)\b/, crimson3: /\b(three|3)\b/, gilded42: /\b(forty|42|gold|gilded)\b/, crimson7b: /\b(ordnance|heavy|artillery)\b/ };
export class Jarvis {
  constructor(g) { this.g = g; this.open = false; this.t = 0; this.a = 0; this.hp = {}; this.rec = null; this.cool = 0; }
  /** Suits that can be flown to the pilot, and how repaired each one is. */
  suits() { return DESIGNS.filter(d => d.iron && MODELS[d.model]?.state === 'ready' && this.g.save.unlocked.includes(d.id)); }
  health(id) { const h = this.hp[id]; return h ? clamp(h.f + (this.g.time - h.t) / 110) : 1; }
  park(id, f) { this.hp[id] = { f: clamp(f), t: this.g.time }; }

  update(dt, inp, ctl) {
    this.cool = Math.max(0, this.cool - dt); this.a += ((this.open ? 1 : 0) - this.a) * (1 - Math.exp(-14 * dt)); if (!ctl) { this.open = false; return; } this._mic();
    if (inp.pressed('KeyJ')) { if (this.open) { this.open = false; this.g.sound.play('ui'); } else this.show(); }
    if (!this.open) return; if ((this.t -= dt) < 0) { this.open = false; return; }
    this.suits().forEach((d, i) => { if (inp.pressed('Digit' + (i + 1))) { inp.hit.delete('Digit' + (i + 1)); this.open = false; this.call(d.id); } });
  }
  /** Why a swap is not possible right now, or null. */
  _no(id) {
    const p = this.g.player, d = this.g.design(); if (p.dead || p.asm || p.swap || this.g.state !== 'play') return 'busy'; if (this.cool > 0) return 'cool'; if (p.suit && !(d.iron && p.rig.M)) return 'frame'; if (p.suit && id && d.id === id) return 'worn'; return null;
  }
  show() {
    const g = this.g, n = this._no(); if (n === 'busy') return; if (n === 'frame') { g.sound.play('empty'); g.hud.toast('NOT LINKED TO JARVIS', 'Mid-air changes need one of the red and gold suits'); g.say('That frame does not answer to me.', true); return; }
    for (const d of DESIGNS) if (d.iron && !MODELS[d.model]) loadModel(d.model); if (!this.suits().length) { g.sound.play('empty'); g.hud.toast('SUITS STILL LOADING', 'Try again in a moment'); return; } this.open = true; this.t = 7; g.sound.play('lockdone'); g.say('Which suit?', true);
  }
  next() { const l = this.suits(), i = l.findIndex(d => d.id === this.g.save.design); return l.length ? l[(i + 1) % l.length].id : null; }
  call(id) {
    const g = this.g, p = g.player, n = this._no(id), d = DESIGNS.find(q => q.id === id); if (!d || n === 'busy') return false;
    if (n === 'worn') { g.say('You are already wearing it.', true); return false; } if (n === 'cool') { g.hud.toast('SUIT IN TRANSIT', Math.ceil(this.cool) + ' s'); g.sound.play('empty'); return false; } if (n === 'frame') { this.show(); return false; }
    if (!p.suit) { g.save.design = id; g.persist(); p.dropSentry(); p.summon(); return true; }
    this.cool = 7; g.say(['On its way.', 'Right behind you.', 'Changing you over now.'][(Math.random() * 3) | 0], true); p.startSwap(d); return true;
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
    const g = this.g, m = HEARD.exec(text); if (!m && !this.open) return false; const s = text.slice(m ? m.index + m[0].length : 0).toLowerCase(); if (g.state !== 'play') return false;
    for (const id in WORDS) if (WORDS[id].test(s) && this.suits().some(d => d.id === id)) { this.open = false; this.call(id); return true; }
    if (/\b(suit|change|swap|switch|next|another|new)\b/.test(s)) { const n = this.next(); if (n) { this.open = false; this.call(n); } return true; }
    if (/\b(attack|engage|weapons free|fire at will|cover me)\b/.test(s)) { g.wing.order('attack'); return true; } if (/\b(form up|follow|with me|regroup|hold fire)\b/.test(s)) { g.wing.order('form'); return true; }
    if (/\b(go home|stand down|dismiss|return to base)\b/.test(s)) { g.wing.leave(); return true; } if (/\b(wingman|backup|back up|rook|help)\b/.test(s)) { g.wing.join(); return true; }
    if (/\bshield/.test(s)) { g.player.setShield(!g.player.shield); return true; } if (/\bface ?(plate|mask)|helmet\b/.test(s)) { const p = g.player; if (p.rig.M && !p.backIn) p.faceT = p.faceT ? 0 : 1; return true; }
    if (/\b(status|report|damage)\b/.test(s)) { const p = g.player; g.say(`Armour at ${Math.round(p.armor / p.maxArmor * 100)} percent, power at ${Math.round(p.energy / p.maxEnergy * 100)}.`, true); return true; }
    if (m) this.show(); return !!m;
  }

  draw(h) {
    const a = this.a; if (a < .02) return; const { c, u, w } = h, L = this.suits(), cur = this.g.save.design, W = 330 * u, x = w / 2 - W / 2, y0 = h.h * .60, rh = 34 * u; c.save(); c.globalAlpha = a; c.translate(0, (1 - a) * 14 * u);
    c.fillStyle = 'rgba(3,10,18,.62)'; c.fillRect(x - 14 * u, y0 - 30 * u, W + 28 * u, L.length * rh + 42 * u); h.text('JARVIS', x, y0 - 10 * u, 13, 1, 'm', 'left', 700); h.text('J to close', x + W, y0 - 10 * u, 12, .8, 'm', 'right', 500);
    L.forEach((d, i) => { const y = y0 + i * rh, on = d.id === cur && this.g.player.suit, hp = on ? this.g.player.armor / this.g.player.maxArmor : this.health(d.id), k = on ? .45 : 1, q = this.g.save.cols[d.id] || d.cols; h.text(String(i + 1), x, y + 21 * u, 18, k, 'w', 'left', 800); [0, 1].forEach(n => { c.fillStyle = q[n]; c.globalAlpha = a * k; c.fillRect(x + 26 * u + n * 11 * u, y + 7 * u, 10 * u, 17 * u); }); c.globalAlpha = a; h.text(d.name, x + 58 * u, y + 21 * u, 16, k, 'w', 'left', 600); h.text(on ? 'worn' : Math.round(hp * 100) + '%', x + W, y + 21 * u, 14, k, hp < .4 ? 'a' : 'm', 'right', 600); c.fillStyle = h.col(.35 * k, 'm'); c.fillRect(x, y + 30 * u, W, 1); }); c.restore(); void smooth;
  }
}
