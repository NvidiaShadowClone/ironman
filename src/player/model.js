// Sculpted suits: loads the quantised meshes in assets/suits, skins them to the rig's joints and
// shades them with the full PBR set (base colour, normal, occlusion/roughness/metalness, emissive).
import * as THREE from 'three';
import { patch, NOISE_FN } from '../glsl.js';
import { clamp } from '../util.js';

const TYPES = { i8: Int8Array, u8: Uint8Array, i16: Int16Array, u16: Uint16Array, u32: Uint32Array };
export const MODELS = {};          // id -> { state, promise, H, geo, tex }
const url = f => globalThis.ARC_ASSETS?.[f] || new URL(`../../assets/suits/${f}`, import.meta.url).href;

/** Largest texture edge for suits; main.js halves it on the lighter presets. */
export const TEX = { max: 4096 };
export const available = d => !d.model || MODELS[d.model]?.state !== 'missing';
function image(f, srgb, aniso) {
  return new Promise((ok, no) => new THREE.TextureLoader().load(url(f), t => { const w = t.image.width; if (w > TEX.max) { const c = document.createElement('canvas'); c.width = TEX.max; c.height = t.image.height * TEX.max / w; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(t.image, 0, 0, c.width, c.height); t.image = c; } t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; ok(t); }, undefined, () => no(new Error('missing ' + f))));
}
/** Some source files pin finger pieces to the forearm; hang them on the hand so they follow a bent wrist. */
function reseat(H, g) {
  const P = g.attributes.position.array, I = g.attributes.skinIndex.array, W = g.attributes.skinWeight.array, B = n => H.bones.indexOf(n), J = H.joints; for (const s of ['L', 'R']) {
    const el = B('elbow' + s), w = J['wrist' + s], a = J['fingA' + s], b = J['fingB' + s], hit = []; if (!w || !a || !b) continue; let deep = 0;
    for (let i = 0; i < H.v; i++) { let e = 0; for (let k = 0; k < 4; k++) if (I[i * 4 + k] === el) e += W[i * 4 + k]; if (e > 90 && P[i * 3 + 1] < w[1] - .012) { hit.push(i); if (P[i * 3 + 1] < a[1] - .02) deep++; } } if (deep < 200) continue;
    for (const i of hit) { const y = P[i * 3 + 1], t = (lo, hi) => clamp((hi - y) / (hi - lo)), set = (p, q, k) => { I[i * 4] = p; I[i * 4 + 1] = q; W[i * 4] = Math.round(255 * (1 - k)); W[i * 4 + 1] = 255 - W[i * 4]; W[i * 4 + 2] = W[i * 4 + 3] = 0; }; if (y > a[1] + .012) set(el, B('wrist' + s), t(w[1] - .035, w[1] - .010)); else if (y > b[1] + .012) set(B('wrist' + s), B('fingA' + s), t(a[1] - .010, a[1] + .012)); else set(B('fingA' + s), B('fingB' + s), t(b[1] - .010, b[1] + .012)); }
  }
}
function parse(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x53435241) throw new Error('bad suit file');
  const hl = dv.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))), at = 8 + hl;
  const arr = k => { const [o, n, t] = H.arrays[k]; return new TYPES[t](buf, at + o, n); }, g = new THREE.BufferGeometry(), k = H.scale / 32767;
  const xyz = (a, w) => { const m = w ? 4 : 3, o = new Float32Array(H.v * m); for (let i = 0, j = 0; i < a.length; i += 4) { o[j++] = a[i] * k; o[j++] = a[i + 1] * k; o[j++] = a[i + 2] * k; if (w) o[j++] = a[i + 3] * w; } return new THREE.BufferAttribute(o, m); };
  g.setAttribute('position', xyz(arr('position'))); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(arr('normal'), 4), 3, 0, true));
  if (H.arrays.aC) { g.setAttribute('aC', xyz(arr('aC'), 1 / 8000)); g.setAttribute('aP', xyz(arr('aP'), Math.PI / 32767)); for (const n of ['aX', 'aS']) g.setAttribute(n, new THREE.BufferAttribute(arr(n), 4, true)); g.setAttribute('aO', new THREE.BufferAttribute(arr('aO'), 4, true)); }
  g.setAttribute('uv', new THREE.BufferAttribute(arr('uv'), 2, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(arr('skinIndex'), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(arr('skinWeight'), 4, true));
  g.setIndex(new THREE.BufferAttribute(arr('index'), 1)); reseat(H, g);
  // height below which every plate has locked at assembly time t: whatever the pilot has under it need not be drawn
  const N = 64, y0 = -1.05, y1 = 1.1, mx = new Float32Array(N); if (H.arrays.aC) { const C = g.attributes.aC.array, O = g.attributes.aO.array; for (let i = 0; i < H.v; i++) { if (C[i * 4 + 3] > .5 && C[i * 4 + 3] < 1.5) continue; const b = clamp(Math.floor((C[i * 4 + 1] - y0) / (y1 - y0) * N), 0, N - 1), o = O[i * 4] / 255; if (o > mx[b]) mx[b] = o; } for (let i = 1; i < N; i++) mx[i] = Math.max(mx[i], mx[i - 1]); }
  const cover = t => { let i = 0; while (i < N && mx[i] + .23 <= t) i++; return i ? y0 + (i - 2) / N * (y1 - y0) : -9; };
  return { H, geo: g, cover };
}
/** Fetch one suit (cached). Resolves to null when its files are not available. */
export function loadModel(id) {
  if (MODELS[id]) return MODELS[id].promise; const M = MODELS[id] = { state: 'loading' };
  M.promise = (async () => {
    try {
      const get = fetch(url(id + '.bin')).then(r => { if (!r.ok) throw new Error('missing ' + id); return r.arrayBuffer(); });
      const [b, c, n, m, x] = await Promise.all([get, image(id + '_c.jpg', true, 8), image(id + '_n.jpg', false, 8), image(id + '_m.jpg', false, 4), image(id + '_x.jpg', false, 4)]);
      Object.assign(M, parse(b), { tex: { c, n, m, x }, state: 'ready' }); return M;
    } catch (e) { M.state = 'missing'; console.info(`ARC: suit "${id}" is not bundled here, using the built-in frame.`); void e; return null; }
  })(); return M.promise;
}

// Every plate carries its own hinge: aP = pivot + angle, aX = axis + air-brake flag, aS = the slide that frees it first,
// aC = centre + kind (0 plate, 1 piston, 2 faceplate, 3 helmet), aO = order + three random bytes.
// The same code runs in the colour and the shadow pass, so an open suit casts an open suit's shadow.
const VERT_PARS = `varying float vHd,vMech,vLift;varying vec3 vOb;uniform vec2 uHide,uThumb;uniform vec3 uHd,uWr,uFrom;uniform float uPart,uCut,uMaskY,uMaskZ,uThin;varying float vFly;
#ifdef PLATES
attribute vec4 aC,aO,aP,aX,aS;uniform float uAsm,uSpread,uOpen,uFace,uVent,uPad;uniform vec3 uHead;varying vec3 vFz;
vec3 rod(vec3 v,vec3 a,float t){float c=cos(t),s=sin(t);return v*c+cross(a,v)*s+a*dot(a,v)*(1.-c);}
vec3 plateK(){ float o=aC.w>1.5&&aC.w<2.5?max(uFace,smoothstep(0.,.35,uOpen)):clamp(uOpen*1.7-(1.-aO.x)*.7,0.,1.);
  float v=aX.w>.5?uVent*(.55+.45*aO.y):0.;float h=smoothstep(.18,1.,o);h+=sin(h*3.14159)*.06;return vec3(max(smoothstep(0.,.4,o),v*.35),h+v*.27,h); }
vec3 plateN(vec3 n){ vec3 k=plateK();if(k.y<=0.)return n;vec3 a=normalize(aX.xyz+1e-5);if(aC.w<.5)n=rod(n,normalize(aS.zxy+a*.3+1e-4),(aO.z-.5)*.16*k.z);return rod(n,a,aP.w*k.y); }
vec3 plateP(vec3 p){ vec3 k=plateK();if(k.x>0.){ vec3 a=normalize(aX.xyz+1e-5);if(aC.w<.5)p=aC.xyz+rod(p-aC.xyz,normalize(aS.zxy+a*.3+1e-4),(aO.z-.5)*.16*k.z);p+=aS.xyz*.15*k.x;p=aP.xyz+rod(p-aP.xyz,a,aP.w*k.y); } return p; }
#endif`;
const VERT_NORMAL = `#ifdef PLATES
objectNormal=plateN(objectNormal);
#endif`;
const VERT_BODY = `vOb=position;vHd=position.y<uMaskY||position.z<uMaskZ?1.:0.;vFly=0.;
#ifdef USE_SKINNING
if(uThin>0.&&skinIndex.x!=4.&&(skinIndex.x<11.||skinIndex.x>16.))transformed-=normal*uThin*(skinIndex.x==3.?.0:1.-smoothstep(.26,.38,position.y));
#endif
vMech=0.;vLift=0.;
#ifdef USE_SKINNING
if(uThumb.x+uThumb.y>.01&&skinIndex.x>10.5&&skinIndex.x<12.5){ float s=skinIndex.x<11.5?1.:-1.,z0=uWr.z+.034,k=smoothstep(.0,.026,transformed.z-z0)*(s>0.?uThumb.x:uThumb.y),a=-s*1.25*k,b=.75*k;vec3 o=vec3(uWr.x*s,uWr.y-.045,z0),q=transformed-o;float c=cos(a),n=sin(a);q.xz=mat2(c,-n,n,c)*q.xz;c=cos(b);n=sin(b);q.yz=mat2(c,-n,n,c)*q.yz;transformed=o+q; }
{ float si=skinIndex.x;if(uHide.x>.5&&(si==3.||si==4.))vHd=1.;if(uHide.y>.5&&((si>.5&&si<2.5)||(si>4.5&&si<6.5)))vHd=1.;transformed+=uHd*dot(vec4(equal(skinIndex,vec4(4.))),skinWeight); }
#endif
#ifdef PLATES
if(uPart>.5){float b=step(aC.y,uCut);if(uPart<1.5?b<.5:b>.5)vHd=1.;}
vMech=aC.w>.5&&aC.w<1.5?1.:0.;vLift=max(smoothstep(.05,.45,plateK().x),uPad*smoothstep(.1,.6,uOpen));vFz=vec3(9.);
#ifdef USE_SKINNING
if(skinIndex.x==4.&&(aC.w<.5||aC.w>2.5))vFz=position-uHead;
#endif
transformed=plateP(transformed);if(vMech>.5)transformed=mix(aC.xyz,transformed,smoothstep(.0,.22,clamp(uOpen*1.7-(1.-aO.x)*.7,0.,1.)));
if(uAsm<1.){ float k=clamp((uAsm-aO.x)/.22,0.,1.),e=pow(1.-k,3.);vec3 C=plateP(aC.xyz),d=normalize(vec3(aO.y-.5,aO.z*.7-.15,aO.w-.5)+uFrom*1.15+1e-4);vFly=step(.001,k)*(1.-smoothstep(.86,1.,k));if(dot(uFrom,uFrom)>.01){float w=e*(2.2+aO.y*1.6);d=rod(d,normalize(uFrom),w);}
  vec3 a=vec3(aO.z*8.-4.,aO.w*8.-4.,0.)*e,p=transformed-C;float c=cos(a.x),s=sin(a.x);p.yz=mat2(c,s,-s,c)*p.yz;c=cos(a.y);s=sin(a.y);p.xz=mat2(c,-s,s,c)*p.xz;
  p*=k<=0.?0.:.3+.7*min(1.,k*3.);transformed=C+p+d*e*uSpread*(1.-.3*smoothstep(0.,.75,k))+normalize(vec3(C.x,0.,C.z+1e-3))*.12*(1.-smoothstep(.85,1.,k)); }
#endif`;

const lin = h => new THREE.Color(h);
export function modelMaterial(M, design, cols, physical) {
  const { c, n, m, x } = M.tex, T = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const mat = new T({ map: c, normalMap: n, aoMap: m, roughnessMap: m, metalnessMap: m, emissiveMap: x, emissive: 0xffffff, roughness: 1, metalness: 1, aoMapIntensity: 1, side: THREE.DoubleSide, shadowSide: THREE.FrontSide });
  const plates = !!M.H.arrays.aC; if (plates) mat.defines = { ...mat.defines, PLATES: 1 }; if (physical && design.coat) { mat.clearcoat = design.coat; mat.clearcoatRoughness = .34; }
  const u = mat.userData.u = { uC: { value: Array.from({ length: 5 }, () => new THREE.Color()) }, uGlowI: { value: 1 }, uDmg: { value: 0 }, uHeat: { value: 0 }, uFill: { value: .06 }, uJet: { value: new THREE.Vector4(...(M.H.anchors?.back || [0, 9, 0]).slice(0, 3), 0) }, uAsm: { value: 1 }, uSpread: { value: 5 }, uOpen: { value: 0 }, uFace: { value: 0 }, uVent: { value: 0 }, uPad: { value: design.entry === 'back' ? .55 : 0 }, uHead: { value: new THREE.Vector3(...M.H.joints.head) }, uHd: { value: new THREE.Vector3() }, uHide: { value: new THREE.Vector2() }, uFrom: { value: new THREE.Vector3() }, uPart: { value: 0 }, uCut: { value: M.H.joints.kneeL[1] - .03 }, uMaskY: { value: -9 }, uMaskZ: { value: -9 }, uThin: { value: 0 }, uThumb: { value: new THREE.Vector2() }, uWr: { value: new THREE.Vector3(...M.H.joints.wristL) }, uTint: { value: new THREE.Vector2() }, uHue: { value: new THREE.Vector4(-9, 1, -9, 1) } };
  mat.userData.setCols = q => {
    const k = u.uC.value, D = design.cols; [0, 1, 2].forEach(i => k[i].set(q[i])); k[4].set(q[3]); u.uTint.value.set(q[0] !== D[0] ? 1 : 0, q[1] !== D[1] ? 1 : 0);
    const h = design.hue || []; u.uHue.value.set(h[0] ?? -9, h[1] ?? 1, h[2] ?? -9, h[3] ?? 1);
  };
  mat.userData.setCols(cols); void lin;
  const vs = sh => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + VERT_NORMAL).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY); };
  patch(mat, sh => {
    Object.assign(sh.uniforms, u); vs(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vHd,vMech,vLift,vFly;varying vec3 vOb;uniform vec3 uC[5];uniform vec4 uHue;uniform vec2 uTint;uniform float uGlowI,uDmg,uHeat,uFill,uPad;uniform vec4 uJet;
#ifdef PLATES
uniform float uFace,uOpen;varying vec3 vFz;
#endif
uniform sampler2D uNoise;${NOISE_FN}float scorch,inner;`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(vHd>.01)discard;\n#ifdef PLATES\nif(max(uFace,uOpen)>.12&&vFz.z>.035&&vFz.z<1.&&length((vFz.xy-vec2(0.,.072))/vec2(.072,.098))<1.)discard;\n#endif')
      .replace('#include <color_fragment>', `{ vec3 b=diffuseColor.rgb;float mx=max(b.r,max(b.g,b.b)),mn=min(b.r,min(b.g,b.b)),st=(mx-mn)/(mx+1e-4),h=b.g/(b.r+1e-4);
if(uTint.x>.5)diffuseColor.rgb=mix(diffuseColor.rgb,uC[0]*(mx/uHue.y),smoothstep(.15,.08,abs(h-uHue.x))*smoothstep(.45,.7,st));
if(uTint.y>.5)diffuseColor.rgb=mix(diffuseColor.rgb,uC[1]*(mx/uHue.w),smoothstep(.24,.14,abs(h-uHue.z))*smoothstep(.35,.6,st)); }
vec4 n1=texture2D(uNoise,vOb.xy*1.7+vOb.z),n2=texture2D(uNoise,vOb.zy*5.3+vOb.x*3.);scorch=smoothstep(.72-uDmg*.38,.80-uDmg*.3,n1.r*.6+n2.g*.5)*step(.02,uDmg);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018),scorch*.85);
#ifdef PLATES
// the back of every plate shows its machinery: ribs, bolts, wiring and status lights
inner=max(vMech,gl_FrontFacing?0.:1.);if(inner>.5){ vec3 q=vOb*vec3(34.,46.,34.);float rb=smoothstep(.36,.46,abs(fract(q.y)-.5)),cl=step(.86,h21(floor(q.yx*vec2(1.,.5))+floor(q.z*.4)));
  vec3 st=mix(vec3(.055,.058,.064),vec3(.20,.205,.215),rb)*(.6+.8*n2.r);st=mix(st,vec3(.16,.07,.03),step(.92,n1.g*.6+n2.b*.5));diffuseColor.rgb=vMech>.5?vec3(.42,.43,.45)*(.7+.5*n2.r):st*(1.-.5*cl);if(uPad>0.){vec2 qa=abs(fract(vec2(vOb.x+vOb.y,vOb.x-vOb.y)*9.)-.5);float se=smoothstep(.40,.48,max(qa.x,qa.y));st=mix(vec3(.050,.049,.052),vec3(.012),se)*(.8+.4*n2.r);cl=0.;diffuseColor.rgb=st*1.4;}diffuseColor.rgb*=.25+.75*vLift;inner=1.+vLift*cl*step(.45,abs(fract(q.y*2.)-.5)*2.)*step(vMech,.5); }
#endif`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+scorch*.4-uWet*.10,.05,1.);\n#ifdef PLATES\nif(inner>.5)roughnessFactor=uPad>0.?.82:mix(.95,vMech>.5?.24:.42+.3*n2.g,vLift);\n#endif')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor*=1.-scorch*.6;\n#ifdef PLATES\nif(inner>.5)metalnessFactor=uPad>0.?0.:.92*vLift;\n#endif')
      .replace('#include <emissivemap_fragment>', `{ float g=texture2D(emissiveMap,vEmissiveMapUv).r;g*=g;totalEmissiveRadiance=mix(uC[4],vec3(1.),.22)*g*3.1*uGlowI+vec3(1.,.25,.05)*scorch*uHeat*2.*step(.55,n2.b)+diffuseColor.rgb*uFill;
 // light wrapping round the silhouette, and the glare of the back jets on the plates beside them
 vec3 vd=normalize(vViewPosition);float fr=pow(1.-saturate(dot(normal,vd)),3.2),bk=saturate(-dot((viewMatrix*vec4(uKeyDir,0.)).xyz,vd)*.8+.35);totalEmissiveRadiance+=(uKeyCol*.20*bk*cloudShade()+uZenith*.55+uHorizon*.10)*fr*(.25+diffuseColor.rgb*1.6)*saturate(dot(normal,(viewMatrix*vec4(uKeyDir,0.)).xyz)*.5+.62);
 totalEmissiveRadiance+=mix(uC[4],vec3(1.),.3)*vFly*(.03+.75*pow(1.-saturate(dot(normal,vd)),2.));   // plates in flight ride on their own small thrusters
 vec3 jd=vec3(abs(vOb.x),vOb.yz)-uJet.xyz;totalEmissiveRadiance+=(diffuseColor.rgb*1.2+.06)*uC[4]*uJet.w*exp(-dot(jd,jd)*22.); }
#ifdef PLATES
if(inner>.5)totalEmissiveRadiance=diffuseColor.rgb*(uFill+.05)+mix(uC[4],vec3(1.),.1)*max(0.,inner-1.)*step(.80,h21(floor(vOb.xy*60.)))*1.6*uGlowI;
#endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <clearcoat_normal_fragment_begin>', 'if(!(dot(normal,normal)>.25))normal=normalize(vNormal);\n#include <clearcoat_normal_fragment_begin>').replace('#include <opaque_fragment>', 'outgoingLight=min(max(outgoingLight,0.),totalEmissiveRadiance+vec3(3.2));\n#include <opaque_fragment>');
  }, 'mdl' + (plates ? 'p' : 'b') + (physical ? design.coat ? 'C' : 'P' : 'S'));
  const dm = mat.userData.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); const u2 = { ...u, uHide: { value: new THREE.Vector2() } };
  dm.onBeforeCompile = sh => { Object.assign(sh.uniforms, u2); vs(sh); }; dm.customProgramCacheKey = () => 'mdlD' + (plates ? 'p' : 'b'); if (plates) dm.defines = { ...dm.defines, PLATES: 1 };
  return mat;
}
/** Skinned mesh bound to the rig's joint groups (all rest poses are translation-only). */
export function modelMesh(M, mat, joints) {
  const H = M.H, bones = H.bones.map(b => joints[b]), inv = H.bones.map(b => new THREE.Matrix4().makeTranslation(...H.joints[b].map(v => -v)));
  const s = new THREE.SkinnedMesh(M.geo, mat); s.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4()); s.frustumCulled = false; s.castShadow = s.receiveShadow = true; s.customDepthMaterial = mat.userData.depth; return s;
}
/** Bake the current pose into plain geometry, for the display bays. */
export function bakeModel(M, joints) {
  const H = M.H, g = new THREE.BufferGeometry(), mats = H.bones.map(b => new THREE.Matrix4().copy(joints[b].matrixWorld).multiply(new THREE.Matrix4().makeTranslation(...H.joints[b].map(v => -v))));
  const P = M.geo.attributes.position, N = M.geo.attributes.normal, I = M.geo.attributes.skinIndex.array, W = M.geo.attributes.skinWeight.array, p = new Float32Array(H.v * 3), n = new Float32Array(H.v * 3);
  for (let i = 0; i < H.v; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = N.getX(i), b = N.getY(i), c = N.getZ(i); for (let k = 0; k < 4; k++) { const w = W[i * 4 + k] / 255; if (!w) continue; const e = mats[I[i * 4 + k]].elements; for (let r = 0; r < 3; r++) { p[i * 3 + r] += w * (e[r] * x + e[4 + r] * y + e[8 + r] * z + e[12 + r]); n[i * 3 + r] += w * (e[r] * a + e[4 + r] * b + e[8 + r] * c); } } }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); for (const k of ['uv', 'aC', 'aO', 'aP', 'aX', 'aS']) if (M.geo.attributes[k]) g.setAttribute(k, M.geo.attributes[k]); g.setIndex(M.geo.index); return g;
}
export const lockedPlates = (M, t) => { if (t >= 1) return 40; const o = M.H.orders; let n = 0; while (n < o.length && t >= o[n] + .22) n += 8; return Math.floor(clamp(n / o.length) * 40); };
