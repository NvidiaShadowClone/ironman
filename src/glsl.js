// Global uniforms + shared GLSL: one sky model drives the dome, fog, clouds, water and reflections,
// so every surface agrees on the light at any time of day.
import * as THREE from 'three';

export const G = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },   // direction to the sun
  uKeyDir: { value: new THREE.Vector3(0, 1, 0) },   // sun by day, moon by night
  uKeyCol: { value: new THREE.Color() },
  uSunCol: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  uGround: { value: new THREE.Color() },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uRain: { value: 0 },
  uCover: { value: .45 },
  uFlash: { value: 0 },
  uFogA: { value: .00006 },   // density at sea level
  uFogB: { value: .0011 },    // height falloff
  uNoise: { value: null },    // tiling RGBA noise
};

export const NOISE_FN = /* glsl */`
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 h23(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
`;

export const SKY_FN = /* glsl */`
uniform vec3 uSunDir,uKeyDir,uKeyCol,uSunCol,uZenith,uHorizon,uGlow,uGround;
uniform float uNight,uFlash,uFogA,uFogB,uCover,uWet,uRain,uTime;
vec3 skyColor(vec3 d){
  float y=max(d.y,0.);
  float sd=max(dot(d,uSunDir),0.);
  vec3 c=mix(uHorizon,uZenith,1.-exp(-y*4.2));
  c+=uGlow*(pow(sd,5.)*.75+.25*(sd*.5+.25))*exp(-y*5.);
  c+=uSunCol*(pow(sd,48.)*.10+pow(sd,8.)*.035);
  return c+vec3(.55,.62,.8)*uFlash*(.4+.6*exp(-y*3.));
}
// Height-integrated exponential fog with sun in-scatter (aerial perspective).
float fogAmount(vec3 cam,vec3 d,float dist){
  float k=uFogB*d.y;
  float od=uFogA*exp(-uFogB*max(cam.y,0.))*dist*(abs(k*dist)<1e-4?1.:(1.-exp(-k*dist))/(k*dist));
  return 1.-exp(-od);
}
vec3 applyFog(vec3 col,vec3 cam,vec3 wp){
  vec3 v=wp-cam;float dist=length(v);vec3 d=v/max(dist,1e-3);
  float f=fogAmount(cam,d,dist);
  vec3 s=normalize(vec3(d.x,max(d.y,.015),d.z));
  return mix(col,skyColor(s),f);
}
`;

// Swap three's built-in fog for the shared atmospheric model.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogV;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvFogV=mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\nvarying vec3 vFogV;\n${SKY_FN}\n#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
{ vec3 wv=vFogV*mat3(viewMatrix); gl_FragColor.rgb=applyFog(gl_FragColor.rgb,cameraPosition,cameraPosition+wv); }
#endif`;

/** Attach global uniforms (and optional shader edits) to a built-in material. */
export function patch(mat, edit, key = '') {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, G);
    if (edit) edit(sh);
  };
  mat.customProgramCacheKey = () => 'arc' + key;
  return mat;
}
export const LAYER = { OPAQUE: 0, WATER: 1, FX: 2 };

export function fxMat(o) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, ...o, uniforms: { ...G, ...(o.uniforms || {}) } });
}

/** Leaf detail for low-poly crowns: ragged silhouettes, dappled colour and broken-up normals on any green fragment. */
export const LEAF_PARS = 'varying vec3 vLp;uniform sampler2D uNoise;vec3 leafN=vec3(0.);';
export const LEAF_COLOR = `{ vec3 c0=diffuseColor.rgb;float ld=length(vViewPosition);
if(c0.g>c0.r*1.3&&c0.g>c0.b*1.3&&ld<420.){ float nr=1.-smoothstep(90.,420.,ld);vec3 w=abs(normalize(cross(dFdx(vLp),dFdy(vLp))));w/=w.x+w.y+w.z;
  vec4 t=texture2D(uNoise,vLp.zy*.17)*w.x+texture2D(uNoise,vLp.xz*.17)*w.y+texture2D(uNoise,vLp.xy*.17)*w.z;
  vec4 t2=texture2D(uNoise,vLp.zy*.047+.3)*w.x+texture2D(uNoise,vLp.xz*.047+.3)*w.y+texture2D(uNoise,vLp.xy*.047+.3)*w.z;
  float l=smoothstep(.28,.74,t.b*.75+t2.b*.25),nd=abs(dot(normalize(vNormal),normalize(vViewPosition)));
  if(l<(.74-nd*1.7)*nr)discard;
  diffuseColor.rgb*=mix(1.,(.30+1.35*l)*(.7+.6*t2.r),nr);leafN=(vec3(t.b,t.g,t2.b)-.5)*2.4*nr; } }`;
