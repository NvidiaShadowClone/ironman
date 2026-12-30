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
  uMist: { value: 0 },        // valley mist: density at river level, thinning quickly with height
  uTeal: { value: 0 },        // jungle haze tint
  uNoise: { value: null },    // tiling RGBA noise
  uWarp: { value: new THREE.Vector4(0, 0, 0, 170) },   // illusions: centre x,z, fold strength, radius that stays flat
  uWarpD: { value: new THREE.Vector4(1, 0, 0, 0) },     // fold direction x,z, block heave (m), block drop (m)
  uCSh: { value: null },      // cloud shadow map seen from above
  uCShO: { value: new THREE.Vector4(0, 0, 1 / 9000, 0) },   // centre, 1/size, strength
};

export const NOISE_FN = /* glsl */`
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 h23(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
`;

export const SKY_FN = /* glsl */`
uniform vec3 uSunDir,uKeyDir,uKeyCol,uSunCol,uZenith,uHorizon,uGlow,uGround;
uniform float uNight,uFlash,uFogA,uFogB,uCover,uWet,uRain,uTime,uMist,uTeal;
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
  if(uMist>0.){float ya=max(cam.y-40.,0.),yb=max(cam.y+d.y*dist-40.,0.),dy=yb-ya;od+=uMist*dist*(abs(dy)<.5?exp(-.0125*ya):(exp(-.0125*ya)-exp(-.0125*yb))/(.0125*dy));}
  return 1.-exp(-od);
}
vec3 applyFog(vec3 col,vec3 cam,vec3 wp){
  vec3 v=wp-cam;float dist=length(v);vec3 d=v/max(dist,1e-3);
  float f=fogAmount(cam,d,dist);
  vec3 s=normalize(vec3(d.x,max(d.y,.015),d.z));
  vec3 hz=skyColor(s);if(uTeal>0.)hz=mix(hz,(dot(hz,vec3(.3,.5,.2))*.75+dot(uKeyCol,vec3(.3,.5,.2))*.055)*vec3(.78,.90,1.62),uTeal*(1.-.55*pow(max(dot(d,uSunDir),0.),6.)));
  return mix(col,hz,f);
}
`;

// Swap three's built-in fog for the shared atmospheric model.
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
varying vec3 vFogV;uniform vec4 uWarp,uWarpD;
#define WARP_T uTimeW
uniform float uTimeW;
// Illusions bend the drawn world, never the solid one: the ground near the pilot always stays where it is.
vec3 warpW(vec3 w){vec2 q=w.xz-uWarp.xy;
 if(uWarpD.z+uWarpD.w>.01&&w.z<1010.){vec2 id=floor(w.xz/130.),m=(id+.5)*130.-uWarp.xy;float h=fract(sin(dot(id,vec2(127.1,311.7)))*43758.5453),e=smoothstep(95.,300.,length(m))*step(5.,w.y+uWarpD.w);w.y+=e*(uWarpD.z*sin(uTimeW*(.5+h*.6)+h*6.283)-uWarpD.w*(.25+.75*h));}
 if(uWarp.z>.001){float u=dot(q,uWarpD.xy),s=sign(u),a=abs(u)-uWarp.w;if(a>0.){float R=300./uWarp.z,t=min(a/R,1.85),r=a-t*R,k=R-(w.y-8.),c=cos(t),n=sin(t);float un=uWarp.w+k*n+r*c;w.y=8.+R-k*c+r*n;w.xz+=uWarpD.xy*s*(un-abs(u));}}
 return w;}
#endif`;
THREE.ShaderChunk.project_vertex = THREE.ShaderChunk.project_vertex.replace('gl_Position =', `#if defined(USE_FOG)&&!defined(NOWARP)
if(uWarp.z+uWarpD.z+uWarpD.w>.001){vec4 wq=vec4(transformed,1.);
#ifdef USE_INSTANCING
wq=instanceMatrix*wq;
#endif
mvPosition=viewMatrix*vec4(warpW((modelMatrix*wq).xyz),1.);}
#endif
gl_Position =`);
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvFogV=mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\nvarying vec3 vFogV;\n${SKY_FN}
uniform sampler2D uCSh;uniform vec4 uCShO;
float cloudShade(){if(uCShO.w<.01)return 1.;vec3 w=cameraPosition+vFogV*mat3(viewMatrix);vec2 p=(w.xz+uKeyDir.xz*max(1150.-w.y,0.)/max(uKeyDir.y,.12)-uCShO.xy)*uCShO.z;float e=max(abs(p.x),abs(p.y));return mix(1.,texture2D(uCSh,p+.5).r,uCShO.w*(1.-smoothstep(.36,.49,e))*(1.-smoothstep(900.,1300.,w.y)));}
#endif`;
// Sun light with two shadow cascades: a sharp one round the player inside a wide, rarely redrawn one. Clouds dim it from above.
{ const c = THREE.ShaderChunk.lights_fragment_begin, a = c.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), b = c.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  THREE.ShaderChunk.lights_fragment_begin = c.slice(0, a) + `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
{ getDirectionalLightInfo(directionalLights[0],directLight);
 #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
 if(receiveShadow){ vec2 q=abs(vDirectionalShadowCoord[0].xy-.5)*2.;float far=1.,near=1.,w=0.;
  #if NUM_DIR_LIGHT_SHADOWS > 1
  vec2 e=abs(vDirectionalShadowCoord[1].xy-.5)*2.;w=1.-smoothstep(.80,.97,max(e.x,e.y));
  if(w>0.)near=getShadow(directionalShadowMap[1],directionalLightShadows[1].shadowMapSize,1.,directionalLightShadows[1].shadowBias,1.,vDirectionalShadowCoord[1]);
  #endif
  if(w<1.)far=mix(getShadow(directionalShadowMap[0],directionalLightShadows[0].shadowMapSize,1.,directionalLightShadows[0].shadowBias,1.,vDirectionalShadowCoord[0]),1.,smoothstep(.86,.99,max(q.x,q.y)));
  directLight.color*=mix(far,near,w); }
 #endif
 #ifdef USE_FOG
 directLight.color*=cloudShade();
 #endif
 RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight); }
#endif
` + c.slice(b); }
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
{ vec3 wv=vFogV*mat3(viewMatrix); gl_FragColor.rgb=applyFog(gl_FragColor.rgb,cameraPosition,cameraPosition+wv); }
#endif`;

/** Attach global uniforms (and optional shader edits) to a built-in material. */
export function patch(mat, edit, key = '') {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, G); sh.uniforms.uTimeW = G.uTime;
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

