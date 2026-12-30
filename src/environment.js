// Sun / moon cycle, sky dome, weather, image-based lighting, rain and lightning.
import * as THREE from 'three';
import { G, SKY_FN, NOISE_FN, LAYER, fxMat } from './glsl.js';
import { karst } from './world/terrain.js';
import { clamp, lerp, damp, smooth, V, rand, rng } from './util.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
// Palette keyed by sun elevation (sin of the angle).
const STOPS = [
  { e: -.24, zen: C(.006, .011, .026), hor: C(.030, .042, .072), glow: C(0, 0, 0), sun: C(0, 0, 0), hemi: 1.5 },
  { e: -.07, zen: C(.018, .035, .10), hor: C(.13, .10, .16), glow: C(.40, .13, .05), sun: C(0, 0, 0), hemi: .9 },
  { e: .03, zen: C(.055, .10, .25), hor: C(.44, .27, .22), glow: C(1.25, .44, .10), sun: C(2.5, .92, .30), hemi: .7 },
  { e: .18, zen: C(.052, .125, .36), hor: C(.44, .49, .66), glow: C(.62, .33, .13), sun: C(4.9, 3.25, 1.85), hemi: .66 },
  { e: .55, zen: C(.044, .135, .42), hor: C(.38, .51, .78), glow: C(.14, .11, .06), sun: C(5.4, 4.75, 3.85), hemi: .70 },
];
const MOON = C(.34, .44, .62);

export const WEATHERS = {
  clear:  { cover: .34, rain: 0, fog: .00005, grey: 0, storm: 0 },
  cloudy: { cover: .55, rain: 0, fog: .00007, grey: .2, storm: 0 },
  fog:    { cover: .5,  rain: 0, fog: .0011, grey: .5, storm: 0 },
  rain:   { cover: .74, rain: .6, fog: .0002, grey: .66, storm: 0 },
  storm:  { cover: .86, rain: 1, fog: .00026, grey: .85, storm: 1 },
};

export function makeNoiseTexture(N = 256) {
  // tiling value-noise fbm: RG = two fields, B = high frequency, A = white noise
  const d = new Uint8Array(N * N * 4), r = rng(5);
  const lay = (c) => { const p = new Float32Array(c * c); for (let i = 0; i < p.length; i++) p[i] = r(); return p; };
  const s = (p, c, x, y) => {
    x *= c; y *= c; const xi = x | 0, yi = y | 0; let u = x - xi, v = y - yi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const g = (i, j) => p[((yi + j) % c) * c + ((xi + i) % c)];
    return lerp(lerp(g(0, 0), g(1, 0), u), lerp(g(0, 1), g(1, 1), u), v);
  };
  const A = [8, 16, 32, 64, 128].map(c => [lay(c), c]), B = [8, 16, 32, 64, 128].map(c => [lay(c), c]), H = [32, 64, 128].map(c => [lay(c), c]);
  const f = (L, x, y) => { let a = .5, t = 0, w = 0; for (const [p, c] of L) { t += a * s(p, c, x, y); w += a; a *= .55; } return t / w; };
  for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N;
    d[o++] = f(A, x, y) * 255; d[o++] = f(B, x, y) * 255; d[o++] = f(H, x, y) * 255; d[o++] = r() * 255;
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/** Colour-grading looks: shadow lift, mid-tone gamma, highlight gain, vibrance, contrast. Blended by hour, weather and region. */
const L = (l, g, n, s, c) => ({ l, g, n, s, c });
const LOOKS = {
  day: L([-.002, .001, .009], [1.03, 1.03, 1.02], [1.025, 1.005, .975], 1.08, .20),
  golden: L([.0, .002, .014], [1.08, 1.03, .99], [1.07, .995, .90], 1.10, .18),
  night: L([.002, .006, .020], [.97, 1, 1.06], [.94, 1.0, 1.08], 1.04, .26),
  grey: L([.004, .008, .012], [.98, 1, 1.02], [.96, 1, 1.03], .84, .30),
  jungle: L([-.002, .004, .006], [1.05, 1.06, 1.03], [1.04, 1.0, .94], 1.04, .16),
  canyon: L([.004, .0, .010], [1.03, 1, .96], [1.07, 1.0, .91], 1.10, .26),
  alpine: L([-.004, .002, .014], [.98, 1, 1.03], [.99, 1.005, 1.03], 1.0, .26),
  studio: L([-.004, .001, .010], [1, 1, 1.01], [1.01, 1, .99], 1.02, .22),
  none: L([0, 0, 0], [1, 1, 1], [1, 1, 1], 1, .08),
};

export class Environment {
  constructor(pipe) {
    this.pipe = pipe; const scene = pipe.scene;
    this.time = 16.6; this.timeScale = 24 / (26 * 60); this.auto = true;   // one day = 26 real minutes
    this.weather = 'clear'; this.cur = { ...WEATHERS.clear }; this.weatherT = 200; this.autoWeather = true;
    this.flashT = 4; this.onThunder = null; this.indoor = 0;

    const skyFS = `${SKY_FN}${NOISE_FN}uniform sampler2D uNoise;varying vec3 vD;
void main(){vec3 d=normalize(vD);
#ifdef ENV
 if(d.y<0.){vec3 h=skyColor(normalize(vec3(d.x,.02,d.z)));gl_FragColor=vec4(mix(h*.7,uGround,smoothstep(0.,-.25,d.y)),1.);return;}
#endif
 vec3 c=skyColor(d);
 #ifndef ENV
 float day=1.-uNight;
 // sun
 float sd=dot(d,uSunDir);c+=uSunCol*(smoothstep(.99982,.99992,sd)*24.+pow(max(sd,0.),1800.)*3.)*(1.-smoothstep(.65,.8,uCover));
 // moon with crude maria
 vec3 md=normalize(vec3(-uSunDir.x,-uSunDir.y,-uSunDir.z*.4+.3));float mm=dot(d,md);
 if(mm>.9997){vec3 t=normalize(cross(md,vec3(0.,1.,0.)));vec2 q=vec2(dot(d,t),dot(d,cross(t,md)))*22.;float n=texture2D(uNoise,q*.5).r;c+=vec3(.8,.86,1.)*smoothstep(.9997,.99975,mm)*(.35+n*1.2)*uNight*1.4;}
 c+=vec3(.25,.33,.5)*pow(max(mm,0.),700.)*uNight*.35;
 // stars + milky band
 if(uNight>.02&&d.y>0.){vec3 a=abs(d);vec2 q=d.xz/(1.+d.y)*260.;vec2 id=floor(q);vec3 r=h23(id);float tw=.6+.4*sin(uTime*(1.+r.z*3.)+r.x*40.);
  float s=smoothstep(.10*r.z+.03,0.,length(fract(q)-.5-(r.xy-.5)*.6))*step(.62,r.x);
  float band=exp(-pow(dot(d,normalize(vec3(.6,.35,-.5)))*3.4,2.));float mw=texture2D(uNoise,q*.004).r*texture2D(uNoise,q*.011).g;
  c+=(vec3(.8,.88,1.)*s*tw*(1.+r.z*2.5)+vec3(.05,.06,.10)*band*mw*1.2)*uNight*smoothstep(0.,.25,d.y)*(1.-uCover*.8);}
 // high cirrus
 if(d.y>.01){vec2 p=d.xz/(d.y+.12)*.09+uTime*.0006;float n=texture2D(uNoise,p*vec2(1.,2.6)).r*.6+texture2D(uNoise,p*vec2(3.1,6.)).g*.4;
  float n2=texture2D(uNoise,p*vec2(.45,1.3)+.4).g;float ci=smoothstep(.44,.80,n*.7+n2*.42)*smoothstep(.02,.26,d.y);c=mix(c,uKeyCol*.34+uHorizon*.55,ci*.72);}
 #endif
 gl_FragColor=vec4(c,1.);}`;
    const skyVS = 'varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}';
    const mk = env => new THREE.ShaderMaterial({ vertexShader: skyVS, fragmentShader: skyFS, uniforms: G, side: THREE.BackSide, depthWrite: false, depthTest: !env, defines: env ? { ENV: 1 } : {} });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), mk(false));
    this.dome.frustumCulled = false; this.dome.renderOrder = 1000; this.dome.material.depthFunc = THREE.LessEqualDepth;
    scene.add(this.dome);

    // lights
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.castShadow = true; sun.shadow.bias = -.0004; sun.shadow.normalBias = .35;
    const sc = sun.shadow.camera; sc.near = 1; sc.far = 3000;
    // second cascade: the same sun, seen from close up; its colour is never added
    const sn = this.sunN = new THREE.DirectionalLight(0xffffff, 0); sn.castShadow = true; sn.shadow.camera.near = 1; sn.shadow.camera.far = 3000; sn.layers.enableAll(); this.farT = 0;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, .5);
    sun.layers.enableAll(); this.hemi.layers.enableAll();
    scene.add(sun, sun.target, sn, sn.target, this.hemi); sun.shadow.autoUpdate = false; sun.shadow.getFrustum().shadow = sn.shadow.getFrustum().shadow = true;

    // image-based lighting
    this.pmrem = new THREE.PMREMGenerator(pipe.r);
    this.envScene = new THREE.Scene();
    const d2 = new THREE.Mesh(this.dome.geometry, mk(true)); d2.frustumCulled = false; this.envScene.add(d2);
    this.envT = 0;

    // rain + speed streaks: instanced lines wrapped into a box around the camera
    const base = new THREE.BufferGeometry();
    base.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3)); base.setIndex([0, 1, 2, 2, 1, 3]);
    const streaks = (n, box, fs, vel, width, len) => {
      const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.attributes.position = base.attributes.position; g.instanceCount = n;
      const a = new Float32Array(n * 3); for (let i = 0; i < a.length; i++) a[i] = Math.random();
      g.setAttribute('aP', new THREE.InstancedBufferAttribute(a, 3));
      const m = fxMat({
        uniforms: { uBox: { value: box }, uV: { value: vel }, uOff: { value: V() }, uA: { value: 0 }, uW: { value: width }, uL: { value: len } },
        vertexShader: `attribute vec3 aP;uniform float uBox,uW,uL;uniform vec3 uV,uOff;varying vec2 vQ;varying float vF;
void main(){vec3 p=mod(aP*uBox+uOff-cameraPosition,uBox)-uBox*.5;float d=length(p);
 vec3 wp=cameraPosition+p;vec3 dir=uV*uL;vec3 side=normalize(cross(dir,p));wp+=dir*position.y+side*position.x*uW*(1.+d*.05);
 vQ=vec2(position.x,position.y);vF=smoothstep(uBox*.5,uBox*.3,d)*smoothstep(.8,3.,d);gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`,
        fragmentShader: fs, blending: THREE.NormalBlending, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.layers.set(LAYER.FX); mesh.renderOrder = 50; mesh.visible = false; scene.add(mesh);
      return mesh;
    };
    this.rain = streaks(5200, 46, `uniform float uA;uniform vec3 uHorizon,uKeyCol;varying vec2 vQ;varying float vF;void main(){float a=(1.-abs(vQ.x))*vF*uA*sin(vQ.y*3.14);gl_FragColor=vec4(uHorizon*.9+vec3(.05,.06,.08)+uKeyCol*.05,a*.5);}`, V(0, -1, 0), .008, 1);
    this.air = streaks(420, 90, `uniform float uA;uniform vec3 uHorizon;varying vec2 vQ;varying float vF;void main(){float a=(1.-abs(vQ.x))*vF*uA*sin(vQ.y*3.14);gl_FragColor=vec4(uHorizon*.6+.5,a*.35);}`, V(0, 0, 1), .012, 1);

    // lightning bolt
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 2 * 160), 3));
    this.bolt = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: new THREE.Color(14, 17, 26), fog: false, transparent: true }));
    this.bolt.frustumCulled = false; this.bolt.visible = false; this.bolt.layers.set(LAYER.FX); scene.add(this.bolt);
    this.setTime(this.time);
  }

  /** Neutral studio lighting for the workshop and the armour. */
  studioEnv() {
    if (this._studio) return this._studio;
    const s = new THREE.Scene(); s.background = C(.012, .016, .022);
    const add = (w, h, x, y, z, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    add(9, 2, 0, 8, 2, C(8, 9, 10)); add(9, 1.2, 0, 7, -5, C(5, 6, 8)); add(1.2, 8, -9, 1, 1, C(3, 5, 8)); add(1.2, 8, 9, 1, 3, C(6, 6, 6)); add(7, 1, 0, 1, 10, C(2.2, 2.6, 3)); add(20, 20, 0, -6, 0, C(.05, .055, .065));
    return (this._studio = this.pmrem.fromScene(s, .02).texture);
  }

  _grade(dt, p, e, night, grey) {
    const day = 1 - night, gold = day * smooth(.42, .06, e) * (1 - grey), out = smooth(2500, 3400, p.x) * smooth(3900, 2700, -p.z) * (1 - this.indoor), alp = smooth(420, 800, p.y) * smooth(3000, 4400, -p.z);
    const W = { day: 1, canyon: out * day * 2, alpine: alp * day * 2, jungle: this.kk * day * 2.2, golden: gold * 2.4, night: night * 5, grey: grey * 3, studio: this.indoor * 8 }, T = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; let sum = 0; for (const k in W) sum += W[k];
    const flat = L => [...L.l, ...L.g, ...L.n, L.s, L.c]; for (const k in W) flat(LOOKS[k]).forEach((v, i) => { T[i] += v * W[k] / sum; });
    const N = flat(LOOKS.none), k = this.look === 'natural' ? .25 : this.look === 'vivid' ? 1.35 : 1; T.forEach((v, i) => { T[i] = N[i] + (v - N[i]) * k; }); if (this.look === 'vivid') T[9] += .10;
    const c = this.gr = this.gr ? this.gr.map((v, i) => damp(v, T[i], 1.6, dt)) : T, G_ = this.pipe.grade; G_.uLift.value.set(c[0], c[1], c[2]); G_.uGam.value.set(c[3], c[4], c[5]); G_.uGain.value.set(c[6], c[7], c[8]); G_.uSat.value = c[9]; G_.uCon.value = c[10]; const kr = this.look === 'natural' ? 0 : (this.look === 'vivid' ? .5 : .88) * lerp(1, .35, night) * lerp(1, .55, grey) * lerp(1, .55, this.indoor); G_.uCrush.value = damp(G_.uCrush.value, kr, 1.6, dt);
  }
  setTime(t) { this.time = ((t % 24) + 24) % 24; }
  setWeather(w, instant) { this.weather = w; this.weatherT = rand(150, 320); if (instant) this.cur = { ...WEATHERS[w] }; }
  setShadowSize(n, near, far, every) { for (const [l, k] of [[this.sun, n], [this.sunN, near]]) { const s = l.shadow; s.mapSize.set(k, k); s.map?.dispose(); s.map = null; } this.farR = far; this.farN = every; this.farT = 0; }
  get isNight() { return G.uNight.value > .5; }

  update(dt, focus, camPos, vel, alt) {
    if (this.auto) this.setTime(this.time + dt * this.timeScale);
    if (this.autoWeather && (this.weatherT -= dt) < 0) {
      const o = ['clear', 'clear', 'cloudy', 'cloudy', 'rain', 'storm', 'fog'].filter(w => w !== this.weather);
      this.setWeather(o[(Math.random() * o.length) | 0]);
    }
    const tw = WEATHERS[this.weather], c = this.cur;
    for (const k in c) c[k] = damp(c[k], tw[k], .12, dt);
    const a = ((this.time - 6) / 12) * Math.PI, sd = G.uSunDir.value.set(Math.cos(a) * .8, Math.sin(a), .42).normalize();
    // move the palette
    let i = 0; while (i < STOPS.length - 2 && sd.y > STOPS[i + 1].e) i++;
    const A = STOPS[i], B = STOPS[i + 1], t = clamp((sd.y - A.e) / (B.e - A.e));
    const z = G.uZenith.value.lerpColors(A.zen, B.zen, t), h = G.uHorizon.value.lerpColors(A.hor, B.hor, t);
    G.uGlow.value.lerpColors(A.glow, B.glow, t).multiplyScalar(1 - c.grey * .85);
    G.uSunCol.value.lerpColors(A.sun, B.sun, t).multiplyScalar(1 - c.grey * .93);
    const hemi = lerp(A.hemi, B.hemi, t), lum = (h.r + h.g + h.b) / 3 * .62, g = c.grey;
    z.lerp(C(lum * .5, lum * .55, lum * .62), g); h.lerp(C(lum * .86, lum * .92, lum), g);
    const night = G.uNight.value = 1 - smooth(-.12, .10, sd.y);
    const moonDir = V(-sd.x, Math.max(.35, -sd.y), -sd.z * .4 + .3).normalize();
    const useSun = sd.y > -.02;
    G.uKeyDir.value.copy(useSun ? sd : moonDir); if (useSun) G.uKeyDir.value.y = Math.max(.06, sd.y); G.uKeyDir.value.normalize();
    if (useSun) G.uKeyCol.value.copy(G.uSunCol.value).multiplyScalar(smooth(-.02, .05, sd.y));
    else G.uKeyCol.value.copy(MOON).multiplyScalar(smooth(-.02, -.14, sd.y) * (1 - g * .75));
    G.uGround.value.copy(h).multiplyScalar(.16).add(C(.004, .004, .004));
    G.uGround.value.r += G.uKeyCol.value.r * .035; G.uGround.value.g += G.uKeyCol.value.g * .033; G.uGround.value.b += G.uKeyCol.value.b * .028;
    if (night > .3) { G.uGround.value.r += .018 * night; G.uGround.value.g += .013 * night; G.uGround.value.b += .009 * night; }
    G.uCover.value = c.cover; G.uFogA.value = c.fog; G.uFogB.value = lerp(.0011, .0022, clamp(c.fog / .001));
    const kk = this.indoor ? 0 : karst(camPos.x, camPos.z) * (1 - smooth(900, 2200, camPos.y)); this.kk = damp(this.kk ?? kk, kk, .8, dt); G.uTeal.value = this.kk * .85 * (1 - night) * (1 - g * .6); G.uMist.value = this.kk * lerp(.0019, .0026, g) * (1 + .5 * (1 - smooth(.05, .5, sd.y))); G.uFogA.value += this.kk * .00034 + .000035 * (1 - g); G.uRain.value = c.rain; G.uWet.value = damp(G.uWet.value, c.rain > .15 ? 1 : 0, c.rain > .15 ? .12 : .03, dt);

    // key light + texel-snapped shadow frustum that widens with altitude
    const dir = G.uKeyDir.value; this.sun.color.copy(G.uKeyCol.value); this.sun.intensity = 1.0;
    const place = (s, ext, lead) => { const sc = s.shadow.camera; if (Math.abs(sc.right - ext) > ext * .12) { sc.left = sc.bottom = -ext; sc.right = sc.top = ext; sc.updateProjectionMatrix(); }
    const tex = (sc.right * 2) / s.shadow.mapSize.x;
    const ahead = V().copy(vel).multiplyScalar(lead); if (ahead.length() > ext * .5) ahead.setLength(ext * .5);
    const f = V().copy(focus).add(ahead);
    const m = this._m || (this._m = new THREE.Matrix4()), im = this._im || (this._im = new THREE.Matrix4());
    m.lookAt(dir, V(), UPV); im.copy(m).invert(); f.applyMatrix4(im); f.x = Math.round(f.x / tex) * tex; f.y = Math.round(f.y / tex) * tex; f.applyMatrix4(m);
    s.target.position.copy(f); s.position.copy(f).addScaledVector(dir, 1500);
    s.shadow.normalBias = tex * 2.4; s.shadow.bias = -Math.max(.03, tex * .8) / 3000; s.updateMatrixWorld(); s.target.updateMatrixWorld(); };
    const hi = smooth(20, 700, alt); place(this.sunN, this.indoor ? 14 : lerp(24, 46, hi), .02);
    // the wide map barely changes between frames: redraw it every few, or at once when the light or the view jumps
    const fx = this.farP || (this.farP = V(1e9, 0, 0)), fe = this.indoor ? 60 : lerp(this.farR || 420, 1000, hi); if (--this.farT < 0 || fx.distanceTo(focus) > fe * .22 || this.farI !== this.indoor) { this.farT = this.farN || 3; fx.copy(focus); this.farI = this.indoor; place(this.sun, fe, .35); this.sun.shadow.needsUpdate = true; }
    G.uCShO.value.w = this.pipe.cloudsOn && !this.indoor ? .86 * (1 - night * .5) * (1 - smooth(.6, .8, c.cover)) : 0;
    this.hemi.color.copy(z).lerp(h, .6); { const q = this.hemi.color, l = q.r * .3 + q.g * .5 + q.b * .2; q.lerp(C(l * 1.02, l, l * .97), .38 * (1 - night)); } this.hemi.groundColor.copy(G.uGround.value); this.hemi.intensity = hemi * lerp(1.15, 1.1, night) * (1 + this.kk * (.55 + night * 1.3));
    this.hemi.intensity += G.uFlash.value * 1.5;

    this.dome.position.copy(camPos); this._grade(dt, camPos, sd.y, night, g);

    // refresh reflections as the light changes
    if ((this.envT -= dt) < 0) {
      this.envT = 7;
      const old = this.envRT; this.envRT = this.pmrem.fromScene(this.envScene, 0, .1, 100);
      this.pipe.scene.environment = this.envRT.texture; old?.dispose();
    }
    this.pipe.scene.environmentIntensity = lerp(.74, .9, night);

    // rain, air streaks
    const speed = vel.length(), R = this.rain, below = camPos.y < 1500 && !this.indoor;
    R.visible = c.rain > .03 && below;
    if (R.visible) {
      const u = R.material.uniforms, rv = V(3, -26, 1); u.uOff.value.addScaledVector(rv, dt);
      u.uV.value.copy(rv).addScaledVector(vel, -1).multiplyScalar(.035); u.uA.value = c.rain * .8;
    }
    const S = this.air; S.visible = speed > 55 && !this.indoor;
    if (S.visible) { const u = S.material.uniforms; u.uV.value.copy(vel).multiplyScalar(-.022); u.uA.value = smooth(55, 330, speed) * .5; }

    // lightning
    G.uFlash.value = Math.max(0, G.uFlash.value - dt * (G.uFlash.value > .5 ? 9 : 2.2));
    if (this.boltT > 0 && (this.boltT -= dt) <= 0) this.bolt.visible = false;
    if (c.storm > .5 && (this.flashT -= dt) < 0) { this.flashT = rand(3, 11); this.strike(camPos); }
  }

  strike(cam) {
    const a = rand(6.28), d = rand(700, 3200), x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
    const p = this.bolt.geometry.attributes.position; let o = 0;
    const seg = (x0, y0, z0, len, n, spread) => {
      for (let i = 0; i < n && o < 318; i++) {
        const x1 = x0 + rand(-spread, spread), y1 = y0 - len / n, z1 = z0 + rand(-spread, spread);
        p.setXYZ(o++, x0, y0, z0); p.setXYZ(o++, x1, y1, z1);
        if (n > 20 && Math.random() < .16) seg(x1, y1, z1, len * .25, 9, spread * 1.1);
        x0 = x1; y0 = y1; z0 = z1;
      }
    };
    seg(x, 1000, z, 1000, 40, 22); while (o < 320) p.setXYZ(o++, 0, -999, 0);
    p.needsUpdate = true; this.bolt.visible = true; this.boltT = .16; G.uFlash.value = clamp(1.6 - d / 2600, .35, 1.2);
    this.onThunder?.(d);
  }
}
const UPV = V(0, 1, 0);
