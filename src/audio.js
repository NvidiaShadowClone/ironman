// Everything you hear is synthesised at runtime with WebAudio; there are no sample files.
import { clamp, rand, smooth, lerp } from './util.js';

export class Sound {
  constructor(settings) { this.s = settings; this.ctx = null; this.cam = null; this.last = {}; this.q = []; this.speaking = 0; }
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; let c; try { c = this.ctx = new C(); } catch { return; }
    this.master = c.createGain(); const cmp = c.createDynamicsCompressor(); cmp.threshold.value = -14; cmp.ratio.value = 5; this.master.connect(cmp).connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.master); this.mus = c.createGain(); this.mus.connect(this.master);
    const N = c.sampleRate * 3, b = this.noise = c.createBuffer(1, N, c.sampleRate), d = b.getChannelData(0); let br = 0; const bb = this.brown = c.createBuffer(1, N, c.sampleRate), e = bb.getChannelData(0); for (let i = 0; i < N; i++) { d[i] = Math.random() * 2 - 1; br = (br + .02 * d[i]) / 1.02; e[i] = br * 3.5; }
    // short synthetic hall for size
    const rl = c.sampleRate * 1.9, rb = c.createBuffer(2, rl, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const x = rb.getChannelData(ch); for (let i = 0; i < rl; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / rl, 3.2); } this.rev = c.createConvolver(); this.rev.buffer = rb; const rg = c.createGain(); rg.gain.value = .32; this.rev.connect(rg).connect(this.sfx);
    const loop = (buf, type, f, q = .7) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.sfx); s.start(0, Math.random() * 2); return { s, f: fl, g }; };
    const osc = (type, f) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 400; const g = c.createGain(); g.gain.value = 0; o.connect(fl).connect(g).connect(this.sfx); o.start(); return { o, f: fl, g }; };
    // thruster rumble centred near 52 Hz, and a roar whose level flutters like burning gas
    const flut = this.flut = c.createGain(); flut.gain.value = 1; flut.connect(this.sfx); { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = .5; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 19; const g = this.flutK = c.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(flut.gain); s.start(); }
    const burn = (buf, type, f, q) => { const l = loop(buf, type, f, q); l.g.disconnect(); l.g.connect(flut); return l; }; this.gt = 0;
    this.L = { rumble: burn(this.brown, 'bandpass', 52, 2.2), burn: burn(this.noise, 'bandpass', 900, .35), air: loop(this.noise, 'highpass', 4200, .5), roar: loop(this.brown, 'lowpass', 300), hiss: loop(this.noise, 'bandpass', 1800, .6), sub: osc('sawtooth', 42), whine: osc('triangle', 380), wind: loop(this.noise, 'bandpass', 500, .5), windLo: loop(this.brown, 'lowpass', 180), amb: loop(this.brown, 'bandpass', 240, .4), sea: loop(this.noise, 'lowpass', 520), rain: loop(this.noise, 'highpass', 2600), shield: osc('sine', 174), beam: osc('sawtooth', 90), charge: osc('sawtooth', 120) };
    this.volumes(); this._music();
  }
  volumes() { if (!this.ctx) return; const s = this.s; this.master.gain.value = s.master; this.sfx.gain.value = s.sfx; this.mus.gain.value = s.music * .5; }
  suspend(on) { if (this.ctx) on ? this.ctx.suspend() : this.ctx.resume(); }
  set(p, v, t = .08) { p.setTargetAtTime(v, this.ctx.currentTime, t); }
  /** continuous layers, called every frame */
  flight({ thrust = 0, speed = 0, boost = 0, alt = 0, city = 0, sea = 0, rain = 0, shield = 0, beam = 0, charge = 0, inside = 0 }) {
    if (!this.ctx) return; { const L = this.L, fl = smooth(12, 300, speed), out = 1 - inside; this.gt += 1 / 60; const g = this.gt, gust = .62 + .38 * Math.sin(g * 1.9 + Math.sin(g * .71) * 2.3) * Math.sin(g * .83 + 1.7);   // gusts every one to four seconds
      this.set(L.rumble.g.gain, thrust * (1.5 + boost * .9) * lerp(.8, 1.1, gust)); this.set(L.burn.g.gain, thrust * (.030 + boost * .055) * gust); this.set(L.burn.f.frequency, 700 + fl * 500 + boost * 500, .2); this.set(L.air.g.gain, fl * fl * .055 * gust * out, .15); this.set(L.air.f.frequency, 3600 + 1800 * (1 - gust), .2); this.flutK.gain.value = 5 + boost * 5; this.gust = gust; }
    const L = this.L, m = clamp(speed / 420), S = (a, b, t) => this.set(a, b, t);
    S(L.roar.g.gain, thrust * (.34 + boost * .5)); S(L.roar.f.frequency, 170 + thrust * 260 + boost * 620 + m * 260); S(L.hiss.g.gain, thrust * .035 + boost * .075); S(L.hiss.f.frequency, 1300 + m * 1900 + boost * 900);
    S(L.sub.g.gain, thrust * .07 + boost * .10); S(L.sub.o.frequency, 38 + m * 30 + boost * 14); S(L.sub.f.frequency, 160 + boost * 260); S(L.whine.g.gain, thrust * .010 + boost * .012); S(L.whine.o.frequency, 320 + m * 720 + thrust * 90, .15); S(L.whine.f.frequency, 2200);
    const w = smooth(15, 380, speed); S(L.wind.g.gain, w * .24 * (.35 + .65 * (this.gust ?? 1)) * (1 - inside)); S(L.wind.f.frequency, 380 + w * 1500); S(L.windLo.g.gain, w * .5 + smooth(300, 1500, alt) * .16); S(L.amb.g.gain, city * .11); S(L.sea.g.gain, sea * .06); S(L.rain.g.gain, rain * .07);
    S(L.shield.g.gain, shield * .05); S(L.beam.g.gain, beam * .3, .03); S(L.beam.f.frequency, 1500 + rand(900)); S(L.charge.g.gain, charge ? .02 + charge * .09 : 0, .03); S(L.charge.o.frequency, 90 + charge * 620); S(L.charge.f.frequency, 500 + charge * 2400);
  }
  _out(p, rev = .3) { const c = this.ctx, g = c.createGain(); let v = 1, pan = 0, lp = 20000, delay = 0; if (p && this.cam) { const e = this.cam.matrixWorldInverse.elements, x = e[0] * p.x + e[4] * p.y + e[8] * p.z + e[12], z = e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14], d = p.distanceTo(this.cam.position); v = 1 / (1 + d * .018); pan = clamp(x / (Math.abs(z) + Math.abs(x) + 1), -1, 1) * .8; lp = 20000 / (1 + d * .012); delay = Math.min(1.2, d / 600); }
    g.gain.value = v; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; const pn = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (pn.pan) pn.pan.value = pan; f.connect(pn).connect(g); g.connect(this.sfx); if (rev) { const r = c.createGain(); r.gain.value = rev; g.connect(r).connect(this.rev); } return { n: f, v, t: c.currentTime + delay }; }
  _n(o, t, len, type, f0, f1, vol, q = .8, buf = this.noise) { const c = this.ctx, s = c.createBufferSource(); s.buffer = buf; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len); const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + .006); g.gain.exponentialRampToValueAtTime(.0001, t + len); s.connect(f).connect(g).connect(o); s.start(t, Math.random() * 2); s.stop(t + len + .02); }
  _t(o, t, len, type, f0, f1, vol, at = .004) { const c = this.ctx, s = c.createOscillator(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + len); const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + at); g.gain.exponentialRampToValueAtTime(.0001, t + len); s.connect(g).connect(o); s.start(t); s.stop(t + len + .02); }
  play(name, p = null, k = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return; const now = this.ctx.currentTime, gap = { explosion: .05, hit: .04, laser: .05, servo: .05, blast: .03 }[name] || 0; if (gap && now - (this.last[name] || 0) < gap) return; this.last[name] = now;
    const { n, v, t } = this._out(p, ['explosion', 'burst', 'boom', 'land', 'thunder', 'cannon'].includes(name) ? .7 : ['ui', 'tick', 'warn', 'lock', 'lockdone'].includes(name) ? 0 : .22); if (v < .012) return;
    switch (name) {
      case 'blast': this._t(n, t, .17, 'sawtooth', 1500 + rand(250), 130, .17); this._t(n, t, .26, 'sine', 420, 60, .34); this._n(n, t, .14, 'bandpass', 3400, 700, .20); break;
      case 'charged': this._t(n, t, .5, 'sawtooth', 900, 50, .28); this._t(n, t, .7, 'sine', 240, 32, .6); this._n(n, t, .5, 'lowpass', 5200, 200, .4); break;
      case 'laser': this._t(n, t, .15, 'square', 950, 260, .09); this._n(n, t, .08, 'highpass', 2500, 1500, .06); break;
      case 'missile': this._n(n, t, .9, 'bandpass', 500, 2600, .42); this._t(n, t, .3, 'sine', 160, 50, .4); break;
      case 'cannon': this._t(n, t, 1.4, 'sine', 130, 28, .9); this._n(n, t, 1.2, 'lowpass', 3200, 120, .6); this._t(n, t, .5, 'sawtooth', 700, 60, .3); break;
      case 'explosion': this._n(n, t, 1.1 + k * .6, 'lowpass', 1900, 60, .95 * Math.min(1.4, .6 + k * .4), .5, this.brown); this._n(n, t, .22, 'highpass', 1500, 500, .28); this._t(n, t, .8, 'sine', 95, 24, .8); break;
      case 'boom': this._t(n, t, 1.3, 'sine', 82, 17, 1.25, .002); this._n(n, t, .1, 'lowpass', 6000, 500, 1); this._n(n, t + .07, 2.6, 'lowpass', 700, 40, 1.1, .5, this.brown); this._n(n, t + .13, .1, 'lowpass', 3500, 300, .6); break;
      case 'land': this._t(n, t, .7, 'sine', 105, 22, 1.1 * k, .002); this._n(n, t, .5, 'lowpass', 2200, 90, .8 * k, .5, this.brown); this._n(n, t, .3, 'bandpass', 900, 200, .35 * k); this._t(n, t, .5, 'triangle', 310, 180, .10 * k); break;
      case 'ignite': this._n(n, t, .55, 'lowpass', 300, 3200, .5); this._t(n, t, .4, 'sine', 60, 150, .5); break;
      // fast crack, bright wash closing over a second and more, and a thump underneath
      case 'burst': this._n(n, t, .10, 'highpass', 3200, 1800, .55 * k); this._n(n, t, 1.5, 'lowpass', 11000, 420, .62 * k, .3); this._n(n, t, 2.1, 'bandpass', 1700, 420, .34 * k, .5); this._n(n, t, .9, 'lowpass', 340, 60, 1.5 * k, .6, this.brown); this._t(n, t, .5, 'sine', 92, 34, 1.0 * k, .003); this._t(n, t, .22, 'sawtooth', 240, 60, .16 * k); break;
      case 'step': this._n(n, t, .08, 'lowpass', 900, 160, .38, .6, this.brown); this._t(n, t, .06, 'triangle', 420 + rand(90), 160, .05); this._t(n, t + .03, .09, 'sine', 1300 + rand(300), 800, .010); break;
      case 'servo': { const f = 500 + rand(500); this._t(n, t, .13, 'triangle', f, f * rand(1.3, 1.9), .03 * k, .03); this._n(n, t, .09, 'bandpass', 2600, 3600, .02 * k, 4); break; }
      case 'clank': this._n(n, t, .09, 'bandpass', 2300 + rand(900), 900, .3 * k, 2); this._t(n, t, .28, 'triangle', 640 + rand(420), 510, .07 * k); this._t(n, t, .1, 'sine', 150, 60, .3 * k); break;
      case 'punch': this._n(n, t, .16, 'lowpass', 2600, 160, .8, .7, this.brown); this._t(n, t, .22, 'sine', 170, 38, .9); this._t(n, t, .3, 'triangle', 720, 300, .08); break;
      case 'whoosh': this._n(n, t, .42, 'bandpass', 420, 1900, .42 * k, .9); break;
      case 'hit': this._n(n, t, .10, 'bandpass', 2600, 700, .24); this._t(n, t, .12, 'triangle', 860, 300, .06); break;
      case 'hurt': this._n(n, t, .22, 'lowpass', 1500, 180, .6, .7, this.brown); this._t(n, t, .18, 'sawtooth', 210, 90, .12); break;
      case 'shieldOn': this._t(n, t, .5, 'sine', 180, 540, .22); this._n(n, t, .4, 'bandpass', 700, 3000, .10); break;
      case 'shieldHit': this._t(n, t, .3, 'sine', 900, 330, .2); this._n(n, t, .16, 'bandpass', 3000, 1200, .12); break;
      case 'lock': this._t(n, t, .06, 'square', 1250, 1250, .035); break;
      case 'lockdone': this._t(n, t, .07, 'square', 1700, 1700, .045); this._t(n, t + .09, .09, 'square', 2100, 2100, .045); break;
      case 'warn': this._t(n, t, .09, 'square', 980, 980, .055); break;
      case 'ui': this._t(n, t, .05, 'sine', 1500, 1900, .07); break;
      case 'tick': this._t(n, t, .03, 'sine', 2600, 2600, .03); break;
      case 'ring': this._t(n, t, .5, 'sine', 880, 880, .14); this._t(n, t + .06, .6, 'sine', 1320, 1320, .12); break;
      case 'win': [523, 659, 784, 1047].forEach((f, i) => { this._t(n, t + i * .12, .9, 'triangle', f, f, .13); }); break;
      case 'fail': [392, 330, 262].forEach((f, i) => { this._t(n, t + i * .16, .7, 'triangle', f, f * .98, .13); }); break;
      case 'boot': [220, 440, 660, 880].forEach((f, i) => this._t(n, t + i * .09, .4, 'sine', f, f * 1.01, .06)); break;
      case 'thunder': this._n(n, t, 3.6, 'lowpass', 900 * k, 40, 1.1 * k, .4, this.brown); this._n(n, t + .1, .5, 'lowpass', 2600 * k, 200, .3 * k); break;
      case 'crack': this._n(n, t, .05, 'highpass', 5200, 3000, .9 * k); this._t(n, t, .06, 'square', 2600, 240, .16 * k); this._n(n, t + .02, .35, 'bandpass', 2600, 500, .32 * k, 1.4); break;
      case 'zap': for (let i = 0; i < 4; i++) { const d = i * .045 + rand(.02); this._t(n, t + d, .05, 'sawtooth', rand(700, 2400), rand(90, 300), .10 * k); this._n(n, t + d, .05, 'bandpass', rand(2000, 5000), 900, .22 * k, 2); } break;
      case 'magic': [311, 466, 622, 932].forEach((f, i) => { this._t(n, t + i * .03, 1.0, 'sine', f * 1.5, f, .10 * k, .02); }); this._n(n, t, .9, 'bandpass', 3800, 500, .16 * k, 1.6); break;
      case 'poof': this._n(n, t, .5, 'bandpass', 900, 260, .4 * k, .7); this._t(n, t, .35, 'sine', 520, 140, .12 * k); break;
      case 'glass': for (let i = 0; i < 9; i++) this._t(n, t + rand(.35), rand(.2, .7), 'sine', rand(2200, 6500), rand(1800, 5200), .06 * k, .002); this._n(n, t, .5, 'highpass', 4200, 2600, .55 * k); this._t(n, t, .5, 'sine', 120, 40, .5 * k); break;
      case 'choir': [147, 220, 294, 441].forEach((f, i) => this._t(n, t + i * .05, 2.4, 'triangle', f, f * 1.004, .05 * k, .5)); break;
      case 'bell': [98, 233, 311, 587].forEach((f, i) => this._t(n, t, 3.4 - i * .6, 'sine', f, f * .997, .16 * k / (1 + i * .4), .004)); break;
      case 'empty': this._t(n, t, .08, 'square', 170, 120, .06); break;
    }
  }
  // ---- adaptive score: slow pad, plus a pulse and bass when the fight is on ----
  _music() {
    const c = this.ctx; this.heat = 0; let step = 0, next = c.currentTime + .2; const CH = [[45, 52, 57, 60, 64], [41, 48, 57, 60, 65], [48, 55, 60, 64, 67], [43, 50, 59, 62, 67]], f = m => 440 * Math.pow(2, (m - 69) / 12);
    const pad = (m, t, d) => { for (const de of [-5, 4]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f(m); o.detune.value = de; const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(260, t); fl.frequency.linearRampToValueAtTime(900, t + d * .5); fl.frequency.linearRampToValueAtTime(260, t + d); const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.030, t + d * .35); g.gain.linearRampToValueAtTime(0, t + d * 1.1); o.connect(fl).connect(g); g.connect(this.mus); o.start(t); o.stop(t + d * 1.15); } };
    this.musT = setInterval(() => { if (c.state !== 'running') { next = Math.max(next, c.currentTime + .1); return; } if (next < c.currentTime) next = c.currentTime + .05; const s = 60 / 116 / 4; while (next < c.currentTime + .35) { const bar = (step >> 5) % 4, ch = CH[bar], h = this.heat; if (step % 32 === 0) for (const m of ch) pad(m, next, s * 32); if (h > .25) { if (step % 2 === 0) this._mt(f(ch[0] - 12 + (step % 16 === 14 ? 12 : 0)), next, .13, 'sawtooth', .11 * h, 420 + 500 * h); if (step % 8 === 0) this._mt(110, next, .2, 'sine', .42 * h, 900, 38); if (step % 8 === 4) this._mn(next, .12, .11 * h); if (step % 2) this._mn(next, .03, .03 * h, 7000); } else if (step % 4 === 0 && (step * 7 + bar) % 5 < 2) this._mt(f(ch[(step >> 2) % 5] + 12), next, .7, 'sine', .03, 3000); step++; next += s; } }, 120);
  }
  _mt(fr, t, d, type, v, lp, f1) { const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(fr, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + d * .6); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(f).connect(g).connect(this.mus); o.start(t); o.stop(t + d + .02); }
  _mn(t, d, v, hp = 1800) { const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d); s.connect(f).connect(g).connect(this.mus); s.start(t, rand(2)); s.stop(t + d + .02); }
  music(h, dt) { this.heat = lerp(this.heat || 0, h, 1 - Math.exp(-dt * .8)); }
  /** Suit assistant. Uses the browser's speech engine when available; the subtitle always shows. */
  say(text, force, who, tone) {
    this.onSay?.(who ? who + ': ' + text : text); if (!this.s.voice || !window.speechSynthesis) return;
    try { const sy = window.speechSynthesis; if (sy.speaking || sy.pending) { if (!force) return; sy.cancel(); } const u = new SpeechSynthesisUtterance(text); this.vo = this.vo || sy.getVoices().find(v => /en[-_]GB/i.test(v.lang) && /female|sonia|libby|kate|serena|hazel|google/i.test(v.name)) || sy.getVoices().find(v => /^en/i.test(v.lang)); if (this.vo) u.voice = this.vo; u.rate = who ? 1.12 : 1.04; u.pitch = who ? .72 : .95; if (tone) { u.rate = tone.rate ?? 1; u.pitch = tone.pitch ?? 1; } if (who) { this.vo2 = this.vo2 || sy.getVoices().find(v => /en[-_]US/i.test(v.lang) && v !== this.vo) || this.vo; if (this.vo2) u.voice = this.vo2; } u.volume = clamp(this.s.master * 1.1); sy.speak(u); } catch { /* speech is optional */ }
  }
}
