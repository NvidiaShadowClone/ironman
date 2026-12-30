// Keyboard + pointer-lock mouse with edge detection and double-tap handling.
export class Input {
  constructor(el) {
    this.el = el; this.k = new Set(); this.hit = new Set(); this.up = new Set(); this.mx = this.my = 0; this.wheel = 0; this.btn = [false, false, false]; this.bhit = [false, false, false]; this.bup = [false, false, false];
    this.enabled = false; this.locked = false; this.free = false; this.lockAt = 0; this.ever = false; this.lastSpace = -9; this.dbl = false; this.onUnlock = null; this.t = 0; this.holdT = {};
    const stop = e => { if (this.enabled && !e.metaKey && e.code !== 'F11' && e.code !== 'F12') e.preventDefault(); };
    addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; stop(e); if (e.repeat) return; const c = e.code === 'ControlRight' ? 'ControlLeft' : e.code === 'ShiftRight' ? 'ShiftLeft' : e.code; this.k.add(c); this.hit.add(c); if (c === 'Space') { const n = performance.now() / 1000; if (n - this.lastSpace < .32) { this.dbl = true; this.lastSpace = -9; } else this.lastSpace = n; } this.onKey?.(c, e); });
    addEventListener('keyup', e => { const c = e.code === 'ControlRight' ? 'ControlLeft' : e.code === 'ShiftRight' ? 'ShiftLeft' : e.code; this.k.delete(c); this.up.add(c); });
    addEventListener('blur', () => this.reset());
    addEventListener('mousemove', e => { this.cx = e.clientX; this.cy = e.clientY; if (!this.enabled || !(this.locked || this.free)) return; if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return; this.mx += e.movementX; this.my += e.movementY; });
    addEventListener('mousedown', e => { if (!this.enabled) return; if (e.target !== el) return; if (!this.locked && !this.free) { this.lock(); return; } this.btn[e.button] = true; this.bhit[e.button] = true; });
    addEventListener('mouseup', e => { if (this.btn[e.button]) { this.btn[e.button] = false; this.bup[e.button] = true; } });
    addEventListener('wheel', e => { if (this.enabled) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === el; if (this.locked) { this.ever = true; this.free = false; } if (was && !this.locked && this.enabled && performance.now() - this.lockAt > 300) this.onUnlock?.(); });
    document.addEventListener('pointerlockerror', () => this._noLock());
    // Ctrl+W would otherwise close the tab mid-dive
    addEventListener('beforeunload', e => { if (this.enabled && this.k.has('ControlLeft')) { e.preventDefault(); e.returnValue = ''; } });
  }
  lock() { this.lockAt = performance.now(); try { const p = this.el.requestPointerLock?.(); p?.catch?.(() => this._noLock()); if (!this.el.requestPointerLock) this._noLock(); } catch { this._noLock(); } }
  // Pointer lock refused. If it has worked before (Chrome refuses for a second after Escape) the click-to-capture prompt covers it; otherwise steer with the bare cursor.
  _noLock() { if (!this.ever) this.free = true; }
  /** Without pointer lock the cursor runs out of screen, so pushing against an edge keeps turning. */
  poll(dt) { if (!this.free || this.locked || !this.enabled || this.cx === undefined) return; const f = (p, n) => { const u = p / n * 2 - 1, a = Math.abs(u); return a > .7 ? Math.sign(u) * (a - .7) / .3 : 0; }; this.mx += f(this.cx, innerWidth) * 1100 * dt; this.my += f(this.cy, innerHeight) * 600 * dt; }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  on(c) { return this.k.has(c); }
  pressed(c) { return this.hit.has(c); }
  released(c) { return this.up.has(c); }
  axis(n, p) { return (this.k.has(p) ? 1 : 0) - (this.k.has(n) ? 1 : 0); }
  end() { this.hit.clear(); this.up.clear(); this.mx = this.my = 0; this.wheel = 0; this.dbl = false; this.bhit.fill(false); this.bup.fill(false); }
  reset() { this.k.clear(); this.btn.fill(false); this.end(); }
}
