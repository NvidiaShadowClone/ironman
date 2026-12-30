// Pooled visual effects. Particles are stateless: spawn data goes to the GPU once and the vertex shader integrates motion.
import * as THREE from 'three';
import { V, TAU, rand, clamp, pick } from './util.js';
import { G, SKY_FN, NOISE_FN, LAYER, fxMat, patch } from './glsl.js';

const UP = V(0, 1, 0), T0 = V(), T1 = V(), T2 = V();
const DEPTHF = 'uniform sampler2D uDepth;uniform float uNear,uFar;uniform vec2 uRes;float linD(float z){return uNear*uFar/(uFar-z*(uFar-uNear));}float soft(float r){return clamp((linD(texture2D(uDepth,gl_FragCoord.xy/uRes).r)-linD(gl_FragCoord.z))/r,0.,1.);}';

class Particles {
  constructor(scene, pipe, n, additive) {
    this.n = n; this.i = 0; this.from = 0; this.dirty = 0;
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); g.instanceCount = n;
    this.a = ['aP', 'aV', 'aC', 'aS', 'aT'].map(k => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(k === 'aP' ? -999 : 0), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; });
    const m = fxMat({
      uniforms: { ...pipe.u }, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec4 aP,aV,aC,aS,aT;uniform float uTime;varying vec2 vQ;varying vec4 vC;varying vec3 vT;varying vec3 vW;
void main(){float t=uTime-aP.w;float L=aV.w;if(t<0.||t>L||L<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 float k=t/L,dr=aS.z;float e=dr>0.001?(1.-exp(-dr*t))/dr:t;vec3 p=aP.xyz+aV.xyz*e;p.y+=.5*aS.w*t*t;vec3 v=aV.xyz*exp(-dr*t);v.y+=aS.w*t;
 float s=mix(aS.x,aS.y,1.-pow(1.-k,2.));vec3 c=p-cameraPosition;vec3 R,U;
 if(aT.x>1.5&&aT.x<2.5){float l=length(v);U=l>.01?v/l:vec3(0.,1.,0.);R=normalize(cross(U,c));p+=U*position.y*(s*1.+l*.022)+R*position.x*s*.35;}
 else{float a=aT.z+aT.w*t;R=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);U=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy;p+=(R*q.x+U*q.y)*s;}
 vQ=position.xy;vC=aC;vT=vec3(aT.x,k,aT.y);vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: `${SKY_FN}${DEPTHF}uniform sampler2D uNoise;varying vec2 vQ;varying vec4 vC;varying vec3 vT;varying vec3 vW;
void main(){float r=length(vQ);float k=vT.y,a;vec3 c=vC.rgb;
 if(vT.x<.5){a=pow(max(1.-r,0.),2.2);a*=1.-k;}
 else if(vT.x<1.5){vec4 n=texture2D(uNoise,vQ*.17+vT.z*7.+k*.05);float d=1.-r+(n.r-.5)*.9+(n.b-.5)*.35;a=smoothstep(.05,.62,d)*smoothstep(1.,.72,r)*smoothstep(0.,.08,k)*pow(1.-k,1.3);${additive ? 'c=mix(c,c*vec3(1.,.35,.12),smoothstep(.0,.7,k+.35-d*.4));a*=smoothstep(.0,.5,d);' : 'float sh=.45+.55*smoothstep(-.8,.8,vQ.y+(n.g-.5));c*=uKeyCol*.30*sh+uZenith*.45+uHorizon*.42+uFlash*.4;'}}
 else if(vT.x<2.5){a=(1.-abs(vQ.x))*(1.-abs(vQ.y));a=pow(a,1.4)*(1.-k*k);}
 else if(vT.x>3.5){float an=atan(vQ.y,vQ.x),n1=texture2D(uNoise,vec2(an*.4777+vT.z*9.,vT.z)).b,n2=texture2D(uNoise,vec2(an*.1592+vT.z*5.,.3)).g;float R=mix(.22,1.,smoothstep(.42,.75,n1*.7+n2*.35));a=pow(max(1.-r/R,0.),1.35)*1.1*(1.-k)*(1.-k)+pow(max(1.-r*1.6,0.),3.)*2.*(1.-k);}
 else{float w=.13*(1.-k)+.02;a=smoothstep(w,0.,abs(r-.82))*(1.-k);}
 a*=vC.a;if(vT.x<1.5)a*=soft(vT.x<.5?.6:2.2);if(a<.003)discard;
 ${additive ? 'gl_FragColor=vec4(c*a,1.);' : 'gl_FragColor=vec4(applyFog(c,cameraPosition,vW),a);'}}`,
    });
    if (additive) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; }
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.layers.set(LAYER.FX); this.mesh.renderOrder = additive ? 20 : 10; scene.add(this.mesh);
  }
  spawn(type, p, v, life, s0, s1, r, g, b, a, drag = 0, grav = 0, rot = rand(TAU), spin = 0, delay = 0) {
    const i = this.i * 4, [P, W, C, S, T] = this.a; this.i = (this.i + 1) % this.n; if (this.dirty < this.n) this.dirty++;
    P.array[i] = p.x; P.array[i + 1] = p.y; P.array[i + 2] = p.z; P.array[i + 3] = G.uTime.value + delay; W.array[i] = v.x; W.array[i + 1] = v.y; W.array[i + 2] = v.z; W.array[i + 3] = life;
    C.array[i] = r; C.array[i + 1] = g; C.array[i + 2] = b; C.array[i + 3] = a; S.array[i] = s0; S.array[i + 1] = s1; S.array[i + 2] = drag; S.array[i + 3] = grav; T.array[i] = type; T.array[i + 1] = Math.random(); T.array[i + 2] = rot; T.array[i + 3] = spin;
  }
  flush() {
    if (!this.dirty) return; const s = (this.i - this.dirty + this.n) % this.n, n = this.dirty;
    for (const a of this.a) { if (s + n <= this.n) a.addUpdateRange(s * 4, n * 4); else { a.addUpdateRange(s * 4, (this.n - s) * 4); a.addUpdateRange(0, (s + n - this.n) * 4); } a.needsUpdate = true; }
    this.dirty = 0;
  }
}

/** Ribbon left in the air. `kind`: 'jet' a hot light filament, 'vapor' condensation that spreads and tears, 'edge' thin wing-tip vortex. */
const TRAIL_V = `attribute vec3 aD;attribute vec4 aA;uniform float uW,uGrow,uWob,uSeed;varying vec4 vA;varying vec3 vP;varying float vF;
void main(){float t=aA.y,s0=aA.w*.055+uSeed;vec3 p=position;
 if(uWob>0.){vec3 w=vec3(sin(s0*1.9)+.6*sin(s0*4.7+1.),sin(s0*2.3+2.)+.6*sin(s0*5.9),sin(s0*1.6+4.)+.6*sin(s0*4.1+3.));p+=w*uWob*t*(.35+t);}
 vec3 c=p-cameraPosition;float d=length(c);vec3 s=cross(aD,c);float l=length(s);s=l>1e-5?s/l:vec3(0.);
 float taper=uGrow>0.?1.+t*uGrow:(.45+.55*smoothstep(0.,.10,t))*(1.-.8*t);float w=uW*taper,px=d*.0021/projectionMatrix[1][1];
 vF=min(1.,w/px);w=max(w,px);p+=s*aA.x*w;vA=aA;vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
const TRAIL_F = {
  jet: `uniform vec3 uC,uT;uniform float uSeed;uniform sampler2D uNoise;varying vec4 vA;varying vec3 vP;varying float vF;
void main(){float x=abs(vA.x),t=vA.y;float core=exp(-x*x*46.),halo=exp(-x*x*7.)*(1.-x);
 float n=textureLod(uNoise,vec2(vA.w*.045+uSeed,vA.x*.06),1.5).r,n2=textureLod(uNoise,vec2(vA.w*.13-uSeed,vA.x*.11),1.5).g;
 float tear=smoothstep(t*2.1-.34,t*2.1+.16,n*.75+n2*.35);float a=pow(1.-t,3.4)*vA.z*vF*tear*smoothstep(2.6,8.5,distance(vP,cameraPosition));
 vec3 c=mix(vec3(1.1,1.2,1.3),uC,smoothstep(.0,.09,t+x*.5))*core*1.15+mix(uC,uT,smoothstep(.02,.28,t))*halo*.34;gl_FragColor=vec4(c*a,1.);}`,
  vapor: `uniform vec3 uKeyCol,uZenith,uHorizon,uKeyDir;uniform float uSeed,uA;uniform sampler2D uNoise;varying vec4 vA;varying vec3 vP;varying float vF;
void main(){float x=abs(vA.x),t=vA.y;float n=textureLod(uNoise,vec2(vA.w*.017+uSeed,vA.x*.10+t*.12),1.5).r,n2=textureLod(uNoise,vec2(vA.w*.06+uSeed,vA.x*.23-t*.2),1.5).b;
 float body=1.-x*x;float d=body*(.55+.45*(1.-t))+(n-.5)*(1.2+2.2*t)+(n2-.5)*(.6+1.4*t);float a=smoothstep(.12+t*.40,.72+t*.25,d);
 vec3 v=normalize(vP-cameraPosition);a*=vA.z*uA*vF*smoothstep(0.,.07,t)*pow(1.-t,1.5)*smoothstep(3.5,16.,distance(vP,cameraPosition));if(a<.003)discard;
 float ph=pow(max(dot(v,uKeyDir),0.),8.);gl_FragColor=vec4(uKeyCol*(.24+.10*vA.x+.5*ph)+uZenith*.42+uHorizon*.45,a);}`,
};
TRAIL_F.edge = TRAIL_F.vapor;
export class Trail {
  constructor(scene, { n = 40, width = .3, color = [1, 1, 1], kind = 'jet', life = .8, grow = 0, wobble = 0, alpha = .5 } = {}) {
    this.n = n; this.life = life; this.pts = []; this.len = 0; const g = this.g = new THREE.BufferGeometry(); this.P = new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3); this.D = new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3); this.A = new THREE.BufferAttribute(new Float32Array(n * 2 * 4), 4);
    for (const a of [this.P, this.D, this.A]) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.P); g.setAttribute('aD', this.D); g.setAttribute('aA', this.A); const ix = []; for (let i = 0; i < n - 1; i++) { const o = i * 2; ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } g.setIndex(ix);
    this.m = fxMat({ uniforms: { uW: { value: width }, uC: { value: V(...color) }, uT: { value: V(...color).multiplyScalar(.5) }, uGrow: { value: grow }, uWob: { value: wobble }, uSeed: { value: rand(20) }, uA: { value: alpha } }, side: THREE.DoubleSide, blending: kind === 'jet' ? THREE.AdditiveBlending : THREE.NormalBlending, vertexShader: TRAIL_V, fragmentShader: TRAIL_F[kind] });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.layers.set(LAYER.FX); this.mesh.renderOrder = kind === 'jet' ? 16 : 14; this.mesh.visible = false; scene.add(this.mesh);
  }
  /** Colour of the filament: hot near the nozzle, `tail` once it cools. */
  tint(c, tail) { this.m.uniforms.uC.value.set(c.r * c.r * 1.9 + .06, c.g * c.g * 1.9 + .06, c.b * c.b * 1.9 + .06); this.m.uniforms.uT.value.set(tail.r * tail.r * 1.1, tail.g * tail.g * 1.1, tail.b * tail.b * 1.1); }
  push(p, k, dt, vel) {
    for (const q of this.pts) { q.t += dt; if (vel) { q.x += vel.x * dt; q.y += vel.y * dt; q.z += vel.z * dt; } } while (this.pts.length && this.pts[this.pts.length - 1].t > this.life) this.pts.pop();
    if (this.pts.length > 1) { const a = this.pts[1], d = Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z); if (this.pts[1].t < this.life / this.n && d < 30) this.pts.shift(); }
    if (k > .001 || this.pts.length) { const a = this.pts[0]; this.len = a ? a.l + Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z) : this.len; this.pts.unshift({ x: p.x, y: p.y, z: p.z, t: 0, k, l: this.len }); } if (this.pts.length > this.n) this.pts.length = this.n;
    let live = false; for (const q of this.pts) if (q.k > .001) { live = true; break; } if (!live) this.pts.length = 0;
    const n = this.pts.length; this.mesh.visible = n > 1; if (n < 2) return;
    for (let i = 0; i < this.n; i++) { const q = this.pts[Math.min(i, n - 1)], a = this.pts[Math.max(0, Math.min(i, n - 1) - 1)], b = this.pts[Math.min(n - 1, i + 1)]; for (const s of [0, 1]) { const o = i * 2 + s; this.P.setXYZ(o, q.x, q.y, q.z); this.D.setXYZ(o, a.x - b.x, a.y - b.y, a.z - b.z); this.A.setXYZW(o, s ? 1 : -1, clamp(q.t / this.life), i >= n - 1 ? 0 : q.k, q.l); } }
    this.P.needsUpdate = this.D.needsUpdate = this.A.needsUpdate = true;
  }
  clear() { this.pts.length = 0; this.mesh.visible = false; }
}

const flameGeo = (() => { const p = []; for (let i = 0; i <= 18; i++) { const t = i / 18; p.push(new THREE.Vector2((.62 + .55 * Math.sin(Math.min(1, t * 2.6) * Math.PI * .72)) * Math.pow(1 - t, .62) + .002, -t)); } return new THREE.LatheGeometry(p, 16); })();
const haloGeo = new THREE.PlaneGeometry(2, 2), E0 = new THREE.Euler();
/** Thruster exhaust: a white-hot needle inside a torn, cooling plume, with a lens glow sitting on the nozzle. */
export class Flame {
  constructor(parent, pos, r, dir = [0, 0, 0], col, tail = col, halo = 1) {
    this.r = r; this.hs = halo; const seed = { value: rand(9) }, uK = { value: 0 }; this.m = fxMat({ uniforms: { uK, uSeed: seed, uC: col, uT: tail }, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `uniform float uTime,uSeed;varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;float t=-position.y;vec3 q=position;q.x+=sin(t*7.-uTime*41.+uSeed*9.)*t*t*.42;q.z+=cos(t*6.-uTime*37.+uSeed*5.)*t*t*.42;vec4 p=modelViewMatrix*vec4(q,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`,
      fragmentShader: `uniform float uK,uSeed,uTime;uniform vec3 uC,uT;uniform sampler2D uNoise;varying vec2 vUv;varying vec3 vN,vV;void main(){float t=vUv.y;
float n=texture2D(uNoise,vec2(vUv.x*2.+uSeed,t*.22-uTime*3.1)).r,n2=texture2D(uNoise,vec2(vUv.x*4.-uSeed,t*.55-uTime*5.3)).g;float f=abs(dot(vN,vV));
float tear=smoothstep(t*1.05-.22,t*1.05+.22,n*.8+n2*.35);float body=pow(f,1.5)*pow(1.-t,1.25)*tear;float core=pow(f,4.)*pow(max(1.-t*1.35,0.),2.);
float dia=pow(.5+.5*cos(t*34.-uTime*3.),3.)*smoothstep(.75,1.25,uK)*smoothstep(.0,.06,t)*(1.-t);
vec3 c=mix(uC*uC*1.5+.05,uT*uT*1.3,smoothstep(.04,.45,t+(n2-.5)*.25))*body*1.7+mix(vec3(1.),uC,.3)*core*(1.8+dia*2.6);gl_FragColor=vec4(c*min(uK*1.5,1.6),1.);}` });
    this.mesh = new THREE.Mesh(flameGeo, this.m); this.mesh.position.set(...pos); this.mesh.rotation.set(...dir); this.mesh.layers.set(LAYER.FX); this.mesh.renderOrder = 22; parent.add(this.mesh); this.k = 0; this.halo = null;
    if (halo > 0) { this.hm = fxMat({ uniforms: { uK, uSeed: seed, uC: col, uS: { value: .3 }, uAx: { value: V(0, -1, 0) } }, blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uS;uniform vec3 uAx;varying vec2 vQ;varying float vF;void main(){vQ=position.xy;vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.);float d=length(p.xyz);vec3 ax=normalize(mat3(modelViewMatrix)*uAx),e=-p.xyz/max(d,1e-3);vF=(.22+.78*smoothstep(-.35,.45,dot(ax,e)))*smoothstep(.5,1.6,d);float s=max(uS,d*.0135);vF*=.55+.45*uS/s;p.xyz+=e*min(.13,d*.3)+ax*.03;p.xy+=position.xy*s;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `uniform float uK,uSeed,uTime;uniform vec3 uC;varying vec2 vQ;varying float vF;void main(){float r=length(vQ);if(r>1.)discard;float fl=.88+.12*sin(uTime*83.+uSeed*20.)*sin(uTime*47.+uSeed*7.);
float core=exp(-r*r*120.)*3.4,g=exp(-r*r*20.)*.40+pow(1.-r,3.)*.08,st=exp(-abs(vQ.y)*52.)*pow(1.-abs(vQ.x),2.5)*.20;gl_FragColor=vec4((mix(vec3(1.),uC,.25)*core+uC*uC*1.7*(g+st))*fl*vF*min(uK,1.1),1.);}` });
      this.halo = new THREE.Mesh(haloGeo, this.hm); this.halo.frustumCulled = false; this.halo.layers.set(LAYER.FX); this.halo.renderOrder = 23; this.halo.visible = false; parent.add(this.halo); }
  }
  set(k, len) {
    this.k = k; this.mesh.visible = k > .02; const j = 1 + Math.sin(G.uTime.value * 71 + this.r * 999) * .06 + Math.sin(G.uTime.value * 43 + this.r * 333) * .05, w = this.r * (.85 + k * .35); this.mesh.scale.set(w, len * j, w); this.m.uniforms.uK.value = k;
    const h = this.halo; if (h) { h.visible = k > .06; if (h.visible) { h.position.copy(this.mesh.position); this.hm.uniforms.uAx.value.set(0, -1, 0).applyEuler(E0.copy(this.mesh.rotation)); this.hm.uniforms.uS.value = this.r * this.hs * (6.2 + 2.2 * Math.min(k, 1.4)); } }
  }
}

/** A glowing line through any number of points, always facing the camera: whips, lightning, chains, warning circles. */
export class Cord {
  constructor(scene, n = 32) {
    this.n = n; this.on = false; const g = this.g = new THREE.BufferGeometry(), at = (k, s) => { const a = new THREE.BufferAttribute(new Float32Array(n * 2 * s), s); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; }; this.P = at('position', 3); this.D = at('aD', 3); this.A = at('aA', 3); const ix = []; for (let i = 0; i < n - 1; i++) { const o = i * 2; ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } g.setIndex(ix);
    this.m = fxMat({ uniforms: { uW: { value: .1 }, uC: { value: V(1, 1, 1) }, uK: { value: 1 }, uZap: { value: 0 }, uTap: { value: 0 } }, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute vec3 aD,aA;uniform float uW,uTap;varying vec3 vA;varying float vS;void main(){vA=aA;vec3 v=normalize(cameraPosition-position),s=normalize(cross(aD,v)+1e-5);float d=distance(cameraPosition,position),w=uW*mix(1.,1.-aA.y*.75,uTap);vS=max(1.,d*.0011/w);gl_Position=projectionMatrix*viewMatrix*vec4(position+s*aA.x*w*5.*vS,1.);}',
      fragmentShader: 'uniform vec3 uC;uniform float uK,uZap,uTime;uniform sampler2D uNoise;varying vec3 vA;varying float vS;void main(){float n=texture2D(uNoise,vec2(vA.z*.16-uTime*2.6,uTime*1.9)).r-.5,n2=texture2D(uNoise,vec2(vA.z*.5+uTime*4.1,uTime*3.3)).g;float x=abs(vA.x+n*.75*uZap),y=abs(vA.x);float core=smoothstep(.20,.05,y),arc=smoothstep(.10,.0,x-.02)*uZap*step(.35,n2),gl=pow(max(1.-y,0.),2.6);gl_FragColor=vec4((mix(uC,vec3(1.)+uC,.55)*core*1.05+(uC+.3)*arc*.7+uC*gl*.16*(.7+.6*n2*uZap))*uK/sqrt(vS),1.);}' });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.layers.set(LAYER.FX); this.mesh.renderOrder = 20; this.mesh.visible = false; scene.add(this.mesh);
  }
  set(pts, w, col, k = 1, zap = 0, tap = 0) {
    const n = pts.length, U = this.m.uniforms; this.mesh.visible = k > .01 && n > 1; if (!this.mesh.visible) return this; U.uW.value = w; U.uC.value.set(...col); U.uK.value = k; U.uZap.value = zap; U.uTap.value = tap; let L = 0;
    for (let i = 0; i < this.n; i++) { const j = Math.min(i, n - 1), p = pts[j], a = pts[Math.max(0, j - 1)], b = pts[Math.min(n - 1, j + 1)]; if (i && i < n) L += Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z); for (const s of [0, 1]) { const o = i * 2 + s; this.P.setXYZ(o, p.x, p.y, p.z); this.D.setXYZ(o, b.x - a.x, b.y - a.y, b.z - a.z); this.A.setXYZ(o, s ? 1 : -1, j / (n - 1), L); } }
    this.P.needsUpdate = this.D.needsUpdate = this.A.needsUpdate = true; return this;
  }
  hide() { this.mesh.visible = false; }
}

export class FX {
  constructor(pipe) {
    this.pipe = pipe; const s = this.scene = pipe.scene; this.add = new Particles(s, pipe, 7000, true); this.alpha = new Particles(s, pipe, 5000, false); this.onShake = null; this.sound = null;
    this.trails = [];
    // ground / air shock rings
    const ringMat = () => fxMat({ uniforms: { uK: { value: 1 }, uC: { value: V(1, 1, 1) }, ...pipe.u }, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying vec2 vUv;void main(){vUv=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uK;uniform vec3 uC;uniform sampler2D uNoise;varying vec2 vUv;void main(){float r=length(vUv);float an=atan(vUv.y,vUv.x);float n=texture2D(uNoise,vec2(an*.32,r*.2)).r;float a=pow(smoothstep(.58-n*.3,.97,r),2.6)*smoothstep(1.,.965,r)*(.35+1.1*n);gl_FragColor=vec4(uC*a*(1.-uK)*(1.-uK)*2.2,1.);}' });
    this.rings = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ringMat()); m.visible = false; m.layers.set(LAYER.FX); m.renderOrder = 18; s.add(m); return { m, t: 1, d: 1, r: 1 }; }); this.ri = 0;
    const sphMat = () => fxMat({ uniforms: { uK: { value: 1 }, uC: { value: V(1, 1, 1) } }, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying vec3 vN,vV;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: 'uniform float uK;uniform vec3 uC;varying vec3 vN,vV;void main(){float f=pow(1.-abs(dot(vN,vV)),4.);gl_FragColor=vec4(uC*f*(1.-uK)*(1.-uK)*1.2,1.);}' });
    const sg = new THREE.SphereGeometry(1, 32, 18); this.sph = Array.from({ length: 8 }, () => { const m = new THREE.Mesh(sg, sphMat()); m.visible = false; m.layers.set(LAYER.FX); m.renderOrder = 19; s.add(m); return { m, t: 1, d: 1, r: 1 }; }); this.si = 0;
    // scorch decals
    const dm = () => fxMat({ uniforms: { uA: { value: 0 }, uHot: { value: 0 }, uS: { value: 0 }, ...pipe.u }, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexShader: 'varying vec2 vUv;void main(){vUv=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uA,uHot,uS;uniform sampler2D uNoise;varying vec2 vUv;void main(){float r=length(vUv),an=atan(vUv.y,vUv.x);float n=texture2D(uNoise,vec2(an*.7+uS,.3)).r,n2=texture2D(uNoise,vUv*.3+uS).b;vec4 w=texture2D(uNoise,vUv*.55+uS),w2=texture2D(uNoise,vUv*2.3+uS*3.);float a2=an+(w.r-.5)*2.6*r+(w2.g-.5)*.8*r;float q1=abs(fract(a2*1.114+uS)-.5)*r,q2=abs(fract(a2*2.55+uS*5.+w.b*1.4)-.5)*r+smoothstep(.15,.0,r)+.012;float cr=max(smoothstep(.016,.004,q1),smoothstep(.018,.006,q2)*.7)*smoothstep(1.,.35,r+w2.r*.4);float d=smoothstep(.95,.1,r+n*.55-.2);float a=max(d*.85,cr*.9);vec3 c=mix(vec3(.012),vec3(1.7,.42,.06),(cr*smoothstep(.75,.1,r)*.8+smoothstep(.3,.0,r)*n2*.6)*uHot);gl_FragColor=vec4(c,a*uA);}' });
    this.decals = Array.from({ length: 22 }, () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), dm()); m.visible = false; m.layers.set(LAYER.FX); m.renderOrder = 1; s.add(m); return { m, t: 99 }; }); this.di = 0;
    // debris
    const dg = new THREE.TetrahedronGeometry(.5, 1), dp = dg.attributes.position; for (let i = 0; i < dp.count; i++) dp.setXYZ(i, dp.getX(i) * 1.5, dp.getY(i) * .5, dp.getZ(i)); dg.computeVertexNormals();
    this.deb = new THREE.InstancedMesh(dg, patch(new THREE.MeshStandardMaterial({ roughness: .6, metalness: .5 })), 190); this.deb.frustumCulled = false; this.deb.castShadow = true; s.add(this.deb); this.debs = Array.from({ length: 190 }, (_, i) => { this.deb.setColorAt(i, new THREE.Color(.1, .1, .1)); this.deb.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); return { t: 0, p: V(), v: V(), q: new THREE.Quaternion(), w: V(), s: 1 }; }); this.dbi = 0;
    // light pool (constant count, so shaders never recompile)
    this.lights = Array.from({ length: 2 }, () => { const l = new THREE.PointLight(0xffffff, 0, 60, 1.8); l.layers.enableAll(); s.add(l); return { l, t: 0, d: 1, i: 0 }; }); this.li = 0;
    // beam
    this.beams = Array.from({ length: 3 }, () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 18, 1, true).translate(0, .5, 0), fxMat({ uniforms: { uK: { value: 0 }, uC: { value: V(.3, .7, 1) }, uLen: { value: 1 } }, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: 'varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vec4 p=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: 'uniform float uK,uTime,uLen;uniform vec3 uC;uniform sampler2D uNoise;varying vec2 vUv;varying vec3 vN,vV;void main(){float f=abs(dot(vN,vV));float n=texture2D(uNoise,vec2(vUv.x*2.,vUv.y*uLen*.02-uTime*4.)).r;vec3 c=uC*pow(f,1.3)*(.6+1.8*n)*2.4+vec3(1.)*pow(f,5.)*5.;gl_FragColor=vec4(c*uK*smoothstep(0.,.01,vUv.y),1.);}' })); m.visible = false; m.frustumCulled = false; m.layers.set(LAYER.FX); m.renderOrder = 21; s.add(m); return m; });
  }
  /** Borrow a cord; give it back with free(). */
  cord(n = 32) { this.cords = this.cords || []; let c = this.cords.find(q => !q.on && q.n === n); if (!c) this.cords.push(c = new Cord(this.scene, n)); c.on = true; return c; }
  free(c) { if (c) { c.on = false; c.hide(); } }
  /** Jagged bolt from a to b that lives for a moment. */
  bolt(a, b, col = [.5, 1.6, .7], w = .12, life = .16, jag = .09) { const c = this.cord(24); c.life = c.t = life; c.pts = Array.from({ length: 24 }, (_, i) => { const u = i / 23, L = a.distanceTo(b) * jag * Math.sin(Math.PI * u); return new THREE.Vector3().lerpVectors(a, b, u).add(new THREE.Vector3(rand(-L, L), rand(-L, L), rand(-L, L))); }); c.set(c.pts, w, col, 1.3, 1); c.bw = w; c.bc = col; (this.bolts = this.bolts || []).push(c); return c; }
  trail(o) { const t = new Trail(this.scene, o); this.trails.push(t); return t; }
  light(p, col, i, d = .3, dist = 60) { const o = this.lights[this.li]; this.li = (this.li + 1) % this.lights.length; o.l.position.copy(p); o.l.color.setRGB(...col); o.l.distance = dist; o.i = i; o.t = o.d = d; }
  ring(p, r, n = UP, col = [.6, .8, 1], d = .7) { const o = this.rings[this.ri]; this.ri = (this.ri + 1) % this.rings.length; o.m.visible = true; o.m.position.copy(p).addScaledVector(n, .15); o.m.quaternion.setFromUnitVectors(V(0, 0, 1), n); o.m.material.uniforms.uC.value.set(...col); o.t = 0; o.d = d; o.r = r; }
  sphere(p, r, col = [.6, .8, 1], d = .5) { const o = this.sph[this.si]; this.si = (this.si + 1) % this.sph.length; o.m.visible = true; o.m.position.copy(p); o.m.material.uniforms.uC.value.set(...col); o.t = 0; o.d = d; o.r = r; }
  decal(p, r, n = UP, hot = 1) { const o = this.decals[this.di]; this.di = (this.di + 1) % this.decals.length; o.m.visible = true; o.m.position.copy(p).addScaledVector(n, .07); o.m.quaternion.setFromUnitVectors(V(0, 0, 1), n); o.m.scale.setScalar(r); o.t = 0; o.hot = hot; o.m.material.uniforms.uS.value = Math.random(); }
  beam(i, a, b, w, k, col) { const m = this.beams[i]; m.visible = k > .01; if (!m.visible) return; T0.copy(b).sub(a); const L = T0.length(); m.position.copy(a); m.quaternion.setFromUnitVectors(UP, T0.divideScalar(L || 1)); m.scale.set(w, L, w); m.material.uniforms.uK.value = k; m.material.uniforms.uLen.value = L; if (col) m.material.uniforms.uC.value.set(...col); }
  debris(p, n, sp, col = [.12, .12, .13], s = 1, base = V()) { for (let i = 0; i < n; i++) { const o = this.debs[this.dbi]; const sh = rand(.6, 1.4); this.deb.setColorAt(this.dbi, new THREE.Color(col[0] * sh, col[1] * sh, col[2] * sh)); this.dbi = (this.dbi + 1) % this.debs.length; o.t = rand(2.5, 5); o.p.copy(p); o.v.set(rand(-1, 1), rand(.1, 1.3), rand(-1, 1)).normalize().multiplyScalar(sp * rand(.4, 1)).add(base); o.w.set(rand(-9, 9), rand(-9, 9), rand(-9, 9)); o.s = s * rand(.25, 1); o.q.set(rand(), rand(), rand(), 1).normalize(); } this.deb.instanceColor.needsUpdate = true; }
  sparks(p, n, sp, col = [3, 1.6, .5], dir = null, base = V(), sz = .05) { for (let i = 0; i < n; i++) { T0.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)); if (dir) T0.multiplyScalar(.75).add(dir); T0.normalize().multiplyScalar(sp * rand(.25, 1)).add(base); this.add.spawn(2, p, T0, rand(.25, .8), sz, sz * .4, col[0], col[1], col[2], 1.4, 1.5, -14); } }
  smoke(p, n, s, col = [.35, .34, .33], life = 2.5, v = V(0, 2, 0), sp = 2) { for (let i = 0; i < n; i++) { T0.set(rand(-1, 1), rand(-.4, 1), rand(-1, 1)).multiplyScalar(sp).add(v); this.alpha.spawn(1, p, T0, life * rand(.6, 1.2), s * .5, s * rand(1.4, 2.4), col[0], col[1], col[2], rand(.35, .7), 1.2, .5, rand(6), rand(-.5, .5)); } }
  glow(p, s, col, life = .2, a = 1, v = V()) { this.add.spawn(0, p, v, life, s, s * .6, col[0], col[1], col[2], a); }
  /** Spiky flash, used when the thrusters light. */
  star(p, s, col, life = .2, v = V()) { for (let i = 0; i < 3; i++) this.add.spawn(4, p, v, life * rand(.7, 1.1), s * rand(.8, 1.1), s * rand(1.2, 1.5), col[0], col[1], col[2], .9, 0, 0, rand(6), rand(-1, 1)); }
  explosion(p, k = 1, base = V(), o = {}) {
    const e = [2.8, 1.25, .38];
    this.glow(p, 6 * k, [3, 1.8, .9], .2, 1.1); this.glow(p, 13 * k, [.8, .32, .1], .36, .7);
    for (let i = 0; i < 12 + 6 * k; i++) { T0.set(rand(-1, 1), rand(-.6, 1), rand(-1, 1)).normalize().multiplyScalar(rand(2, 11) * k).add(base); this.add.spawn(1, p, T0, rand(.4, 1.0) * (.8 + k * .3), 1.1 * k, rand(2.2, 4.4) * k, ...e, rand(.5, 1), 2.4, 2, rand(6), rand(-1, 1)); }
    for (let i = 0; i < 10 + 5 * k; i++) { T0.set(rand(-1, 1), rand(-.3, 1.2), rand(-1, 1)).normalize().multiplyScalar(rand(1, 9) * k).addScaledVector(base, .6); this.alpha.spawn(1, p, T0, rand(1.6, 3.8), 1.6 * k, rand(4, 7.5) * k, .10, .095, .09, rand(.5, .85), 1.6, 1.4, rand(6), rand(-.4, .4), rand(.05, .2)); }
    this.sparks(p, 26 + 14 * k, 34 * Math.sqrt(k), [4, 2, .6], null, base, .07 * Math.sqrt(k)); if (!o.noDebris) this.debris(p, 7 + 6 * k, 20 * Math.sqrt(k), [.12, .12, .13], .5 * Math.sqrt(k), base);
    this.sphere(p, 13 * k, [1, .75, .5], .42); this.light(V(p.x, p.y + 1.5, p.z), [1, .55, .22], 1100 * k * k, .5, 90 * k); this.sound?.('explosion', p, k); this.onShake?.(p, k);
  }
  impact(p, n, col = [.5, 1.3, 3]) { this.glow(p, 1.7, col, .16, 1.2); this.sparks(p, 8, 14, col, n, V(), .035); this.smoke(p, 2, .7, [.3, .3, .3], .8, V(0, 1, 0), 1); }
  dust(p, r, n, sp, col = [.42, .38, .32], life = 1.6) { for (let i = 0; i < n; i++) { const a = rand(TAU); T1.set(Math.cos(a), 0, Math.sin(a)); T2.copy(p).addScaledVector(T1, r * rand(.3, 1)); T2.y += .3; T1.multiplyScalar(sp * rand(.5, 1.2)); T1.y = rand(.3, 2); this.alpha.spawn(1, T2, T1, life * rand(.6, 1.3), rand(.5, 1.1), rand(2, 4.2), col[0], col[1], col[2], rand(.15, .4), 1.5, .3, rand(6), rand(-.6, .6)); } }
  spray(p, n, sp, h = 5, base = V()) { for (let i = 0; i < n; i++) { T0.set(rand(-1, 1) * sp, rand(.3, 1) * h, rand(-1, 1) * sp).add(base); this.alpha.spawn(1, p, T0, rand(.5, 1.3), rand(.2, .5), rand(.9, 2.4), 1.5, 1.6, 1.7, rand(.2, .5), 1.2, -8, rand(6)); } }
  update(dt, col) {
    if (this.bolts?.length) this.bolts = this.bolts.filter(c => { c.t -= dt; if (c.t <= 0) { this.free(c); return false; } c.m.uniforms.uK.value = 1.3 * (c.t / c.life) * (.6 + .4 * Math.random()); return true; });
    for (const o of this.rings) if (o.t < o.d) { o.t += dt; const k = clamp(o.t / o.d); o.m.scale.setScalar(o.r * (1 - Math.pow(1 - k, 3)) + .01); o.m.material.uniforms.uK.value = k; if (k >= 1) o.m.visible = false; }
    for (const o of this.sph) if (o.t < o.d) { o.t += dt; const k = clamp(o.t / o.d); o.m.scale.setScalar(o.r * (1 - Math.pow(1 - k, 3)) + .01); o.m.material.uniforms.uK.value = k; if (k >= 1) o.m.visible = false; }
    for (const o of this.decals) if (o.m.visible) { o.t += dt; o.m.material.uniforms.uA.value = 1 - clamp((o.t - 22) / 8); o.m.material.uniforms.uHot.value = o.hot * Math.exp(-o.t * .9); if (o.t > 30) o.m.visible = false; }
    for (const o of this.lights) { o.t = Math.max(0, o.t - dt); o.l.intensity = o.i * Math.pow(o.t / o.d, 2); }
    const m = this._m || (this._m = new THREE.Matrix4()), S = V(), Q = new THREE.Quaternion(); let any = false;
    this.debs.forEach((o, i) => { if (o.t <= 0) return; any = true; o.t -= dt; o.v.y -= 22 * dt; o.p.addScaledVector(o.v, dt); const g = col ? col.ground(o.p.x, o.p.z, o.p.y + 1) : 0; if (o.p.y < g + .1) { o.p.y = g + .1; o.v.y *= -.35; o.v.x *= .6; o.v.z *= .6; o.w.multiplyScalar(.5); } o.q.multiply(Q.set(o.w.x * dt * .5, o.w.y * dt * .5, o.w.z * dt * .5, 1)).normalize(); this.deb.setMatrixAt(i, m.compose(o.p, o.q, S.setScalar(o.t <= 0 ? 0 : o.s * clamp(o.t * 2)))); }); if (any) this.deb.instanceMatrix.needsUpdate = true;
    this.add.flush(); this.alpha.flush();
  }
}
void pick; void NOISE_FN;
