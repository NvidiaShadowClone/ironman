// Moving light box: a small cube map of whatever surrounds the suit, filtered for glossy reflections.
// One face is drawn every other frame, so a full refresh is spread over a dozen frames.
import * as THREE from 'three';
import { G, LAYER, fxMat } from './glsl.js';

export class LightBox {
  constructor(pipe, pmrem) {
    this.p = pipe; this.pm = pmrem; this.rt = new THREE.WebGLCubeRenderTarget(96, { type: THREE.HalfFloatType, generateMipmaps: false }); this.cam = new THREE.CubeCamera(1.6, 9000, this.rt); this.cam.coordinateSystem = pipe.r.coordinateSystem; this.cam.updateCoordinateSystem(); for (const c of this.cam.children) { c.layers.disableAll(); c.layers.enable(LAYER.OPAQUE); c.layers.enable(3); }
    // the real sea needs the finished frame, so the box sees a flat stand-in
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000).rotateX(-Math.PI / 2), fxMat({ transparent: false, depthWrite: true, vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}', fragmentShader: 'uniform vec3 uZenith,uHorizon;varying vec3 vW;void main(){vec3 v=normalize(cameraPosition-vW);gl_FragColor=vec4(mix(uZenith*.45+vec3(.004,.012,.018),uHorizon*.8,pow(1.-max(v.y,0.),4.)),1.);}' })); this.sea.layers.set(3); pipe.scene.add(this.sea);
    this.out = [null, null]; this.k = 0; this.i = -1; this.f = 0; this.at = new THREE.Vector3(1e9, 0, 0); this.t = 0; this.tex = null;
  }
  /** Call after the main image; returns the newest filtered map, or null until the first is ready. */
  update(dt, pos, hide) {
    this.t += dt; if (this.i < 0) { const d = pos.distanceTo(this.at); if (this.tex && !(d > 45 && this.t > .5) && this.t < 5) return this.tex; this.i = 0; this.at.copy(pos); this.t = 0; }
    if (++this.f & 1) return this.tex; const { r, scene } = this.p, C = this.cam, was = hide.visible;
    if (this.i === 0) { C.position.copy(pos); C.updateMatrixWorld(true); this.sea.position.set(pos.x, 0, pos.z); this.sea.updateMatrixWorld(); }
    if (this.i < 6) { hide.visible = false; r.setRenderTarget(this.rt, this.i); r.clear(); r.render(scene, C.children[this.i]); hide.visible = was; this.i++; r.setRenderTarget(null); return this.tex; }
    this.k ^= 1; const o = this.pm.fromCubemap(this.rt.texture, this.out[this.k]); this.out[this.k] = o; this.tex = o.texture; this.i = -1; r.setRenderTarget(null); return this.tex;
  }
}
void G;
