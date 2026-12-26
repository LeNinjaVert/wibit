import * as THREE from 'three';
import type { Site } from '../../core/types';
import * as G from './shaders';

/*
 * Rendu « caméra » de la visite (jamais utilisé en conception, où l'affichage reste sobre et net).
 *
 * scène sans l'eau → occlusion → eau, reflets, brume → gouttes → objectif → éclat → étalonnage → lissage.
 * La qualité baisse d'elle-même si la machine ne suit pas ; au niveau 0 on retombe sur le rendu simple.
 */

export interface Ripple {
  x: number;
  z: number;
  r: number;
  age: number;
  life: number;
  amp: number;
  foam: number;
}
export interface Drop {
  x: number;
  y: number;
  z: number;
  size: number;
  vx: number;
  vy: number;
  vz: number;
  alpha: number;
}

const QUALITY = [
  { pr: 1, msaa: 0, refl: 0, ao: false, dof: false, bloom: false },
  { pr: 0.75, msaa: 0, refl: 0, ao: false, dof: false, bloom: true },
  { pr: 1, msaa: 0, refl: 0.33, ao: true, dof: false, bloom: true },
  { pr: 1, msaa: 4, refl: 0.5, ao: true, dof: true, bloom: true },
  { pr: 1.5, msaa: 4, refl: 0.5, ao: true, dof: true, bloom: true },
];
const MAX_RIP = 420;
const MAX_DROPS = 3600;

/** Carte de pentes d'eau, répétable, avec plusieurs échelles de vaguelettes. */
function slopeTexture(): THREE.DataTexture {
  const n = 256;
  let s = 77;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const waves = Array.from({ length: 46 }, () => {
    const f = 1 + Math.pow(rnd(), 1.4) * 21;
    const a = (rnd() - 0.5) * 2.5 + 0.6;
    return { x: Math.round(Math.cos(a) * f), y: Math.round(Math.sin(a) * f), p: rnd() * 6.283, f };
  }).filter((w) => w.x || w.y);
  const gx = new Float32Array(n * n),
    gy = new Float32Array(n * n);
  let max = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let a = 0,
        b = 0;
      for (const w of waves) {
        const t = ((w.x * x + w.y * y) / n) * 6.28318 + w.p;
        // crêtes plus pincées que les creux
        const c = (Math.cos(t) * (1 + 0.7 * Math.sin(t))) / Math.pow(w.f, 0.55);
        a += (w.x / w.f) * c;
        b += (w.y / w.f) * c;
      }
      gx[y * n + x] = a;
      gy[y * n + x] = b;
      max = Math.max(max, Math.abs(a), Math.abs(b));
    }
  const d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    d[i * 4] = (gx[i] / max) * 127 + 128;
    d[i * 4 + 1] = (gy[i] / max) * 127 + 128;
    d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export class Film {
  /** Soleil d'après-midi : direction, réglée par la visite. */
  readonly sun = new THREE.Vector3();
  readonly sunCol = new THREE.Color(1, 0.86, 0.66).multiplyScalar(3.6);
  readonly env: THREE.Texture;
  /** Distance de netteté (m) et ouverture (0 = tout net). */
  focus = 20;
  aperture = 0;
  fade = 1;
  exposure = 1.22;
  /** Centre de la carte des remous. */
  readonly ripCenter = new THREE.Vector3();
  ripples: Ripple[] = [];
  drops: Drop[] = [];
  /** Objets à masquer dans la scène (l'eau et le ciel sont recalculés ici). */
  hidden: THREE.Object3D[] = [];
  /** Objets absents des reflets (petits détails). */
  noReflect: THREE.Object3D[] = [];
  level = 3;
  lock = false;
  onLevel?: (l: number) => void;

  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mats: Record<string, THREE.RawShaderMaterial> = {};
  private rt: Record<string, THREE.WebGLRenderTarget> = {};
  private bloom: THREE.WebGLRenderTarget[] = [];
  private bloomUp: THREE.WebGLRenderTarget[] = [];
  private envRT: THREE.WebGLRenderTarget;
  private skyTex: THREE.WebGLRenderTarget;
  private slope = slopeTexture();
  private ripMesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  private ripScene = new THREE.Scene();
  private dropMesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  private dropScene = new THREE.Scene();
  private mirror = new THREE.PerspectiveCamera();
  private vp = new THREE.Matrix4();
  private prevVP = new THREE.Matrix4();
  private invVP = new THREE.Matrix4();
  private reflVP = new THREE.Matrix4();
  private size = new THREE.Vector2();
  private time = 0;
  private clock = performance.now();
  private strikes = 0;
  private top = QUALITY.length - 1;
  private cut = true;
  private acc = { t: 0, n: 0, skip: 8 };
  private wave = { h: 0.028, chop: 0.16, pool: 0 };
  private water = { abs: new THREE.Vector3(), scat: new THREE.Vector3() };

  constructor(
    private r: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    site: Site,
    sunDir: THREE.Vector3,
  ) {
    this.sun.copy(sunDir).normalize();
    const pool = site.kind === 'pool';
    if (pool) {
      this.wave = { h: 0.007, chop: 0.085, pool: 1 };
      this.water.abs.set(0.24, 0.045, 0.03);
      this.water.scat.set(0.02, 0.21, 0.27);
    } else {
      this.water.abs.set(0.62, 0.2, 0.23);
      this.water.scat.set(0.018, 0.092, 0.098);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mk = (frag: string, uniforms: Record<string, unknown>) =>
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: G.FULL_VERT,
        fragmentShader: frag,
        uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])),
        depthTest: false,
        depthWrite: false,
      });
    const v2 = () => new THREE.Vector2(),
      v3 = () => new THREE.Vector3(),
      v4 = () => new THREE.Vector4(),
      m4 = () => new THREE.Matrix4();
    const base = () => ({ tDepth: null, uInvVP: m4(), uCam: v3() });
    this.mats = {
      sky: mk(G.SKY_BAKE, { uSun: this.sun, uMode: 0 }),
      ao: mk(G.AO, { ...base(), uPx: v2(), uScale: 1, uFrame: 0 }),
      aoBlur: mk(G.AO_BLUR, { tAO: null, tDepth: null, uPx: v2(), uNear: 0.3 }),
      compose: mk(G.COMPOSE, {
        ...base(), tColor: null, tRefl: null, tSky: null, tNorm: this.slope, tRip: null, tAO: null, uVP: m4(), uReflVP: m4(), uSun: this.sun,
        uSunCol: v3(), uAbs: this.water.abs, uScat: this.water.scat, uHaze: new THREE.Vector3(0.62, 0.7, 0.76), uRip: v3(), uTime: 0, uWave: this.wave.h, uChop: this.wave.chop, uPool: this.wave.pool, uReflOn: 1, uAoOn: 1,
      }),
      dofPre: mk(G.DOF_PRE, { tMain: null, uLens: v4() }),
      dofBlur: mk(G.DOF_BLUR, { tHalf: null, uAsp: v2() }),
      lens: mk(G.LENS, { tMain: null, tBlur: null, uLens: v4(), uDof: 0, uShutter: 0, uInvVP: m4(), uPrevVP: m4(), uCam: v3() }),
      down: mk(G.DOWN, { tSrc: null, uPx: v2(), uFirst: 0 }),
      up: mk(G.UP, { tSrc: null, tAdd: null, uPx: v2() }),
      grade: mk(G.GRADE, { tMain: null, tBloom: null, uExp: 1, uBloom: 0.09, uFade: 1 }),
      finish: mk(G.FINISH, { tSrc: null, uPx: v2(), uSeed: 0, uGrain: 0.03 }),
    };
    this.quad = new THREE.Mesh(g, this.mats.sky);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    // ciel, calculé une fois
    const half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.skyTex = new THREE.WebGLRenderTarget(3072, 768, { ...half, wrapS: THREE.RepeatWrapping });
    this.pass('sky', this.skyTex);
    const eq = new THREE.WebGLRenderTarget(512, 256, half);
    this.mats.sky.uniforms.uMode.value = 1;
    this.pass('sky', eq);
    eq.texture.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(r);
    this.envRT = pm.fromEquirectangular(eq.texture);
    this.env = this.envRT.texture;
    pm.dispose();
    eq.dispose();
    this.mats.compose.uniforms.tSky.value = this.skyTex.texture;

    // remous et gouttes
    const inst = (n: number, a: string, b: string) => {
      const q = new THREE.InstancedBufferGeometry();
      q.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
      q.setIndex([0, 1, 2, 0, 2, 3]);
      for (const k of [a, b]) q.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
      q.instanceCount = 0;
      return q;
    };
    this.ripMesh = new THREE.Mesh(
      inst(MAX_RIP, 'aP', 'aQ'),
      new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: G.RIP_VERT, fragmentShader: G.RIP_FRAG, uniforms: { uRip: { value: v3() } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide }),
    );
    this.ripMesh.frustumCulled = false;
    this.ripScene.add(this.ripMesh);
    this.rt.rip = new THREE.WebGLRenderTarget(1024, 1024, half);
    this.dropMesh = new THREE.Mesh(
      inst(MAX_DROPS, 'aP', 'aV'),
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: G.SPRAY_VERT, fragmentShader: G.SPRAY_FRAG,
        uniforms: { uVP: { value: m4() }, uCam: { value: v3() }, uAsp: { value: v2() }, tDepth: { value: null }, uNear: { value: 0.3 }, uSunCol: { value: v3() } },
        depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      }),
    );
    this.dropMesh.frustumCulled = false;
    this.dropScene.add(this.dropMesh);
  }

  private pass(m: string, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = this.mats[m];
    this.r.setRenderTarget(target);
    this.r.render(this.quadScene, this.quadCam);
  }

  /** Hauteur de la houle au point donné (même formule que l'eau) : sert à faire vivre modules et nageurs. */
  waveAt(x: number, z: number): number {
    const t = this.time;
    const W = (dx: number, dz: number, L: number, A: number, p: number) => {
      const k = 6.2831853 / L;
      return A * Math.sin(k * (dx * x + dz * z) - Math.sqrt(9.8 * k) * t * 0.8 + p);
    };
    return (W(0.83, 0.56, 11.3, 1, 0.3) + W(0.98, -0.17, 7.1, 0.62, 1.9) + W(0.45, 0.89, 4.7, 0.4, 4.1)) * this.wave.h;
  }

  /** Changement de plan : pas de flou de bougé entre deux points de vue. */
  jump() {
    this.cut = true;
  }

  private setup() {
    const q = QUALITY[this.level];
    const dpr = Math.min(this.r.getPixelRatio(), q.pr);
    const cv = this.r.domElement;
    const full = this.r.getPixelRatio();
    const w = Math.max(2, Math.round((cv.width / full) * dpr)),
      h = Math.max(2, Math.round((cv.height / full) * dpr));
    if (this.size.x === w && this.size.y === h && this.rt.scene) return;
    this.size.set(w, h);
    this.freeTargets();
    const half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.rt.scene = new THREE.WebGLRenderTarget(w, h, { ...half, samples: q.msaa, depthTexture: depth });
    const T = (k: string, x: number, y: number, o: THREE.RenderTargetOptions = {}) => (this.rt[k] = new THREE.WebGLRenderTarget(Math.max(1, Math.round(x)), Math.max(1, Math.round(y)), { ...half, depthBuffer: false, ...o }));
    T('main', w, h);
    T('lens', w, h);
    T('ldr', w, h, { type: THREE.UnsignedByteType });
    if (q.ao) {
      T('ao', w / 2, h / 2, { type: THREE.UnsignedByteType });
      T('aoB', w / 2, h / 2, { type: THREE.UnsignedByteType });
    }
    if (q.refl) T('refl', w * q.refl, h * q.refl, { depthBuffer: true });
    if (q.dof) {
      T('dofA', w / 2, h / 2);
      T('dofB', w / 2, h / 2);
    }
    if (q.bloom)
      for (let i = 0, x = w / 2, y = h / 2; i < 5 && y > 8; i++, x /= 2, y /= 2) {
        this.bloom.push(new THREE.WebGLRenderTarget(Math.round(x), Math.round(y), { ...half, depthBuffer: false }));
        this.bloomUp.push(new THREE.WebGLRenderTarget(Math.round(x), Math.round(y), { ...half, depthBuffer: false }));
      }
  }
  private freeTargets() {
    for (const [k, t] of Object.entries(this.rt)) {
      if (k === 'rip') continue;
      t.depthTexture?.dispose();
      t.dispose();
      delete this.rt[k];
    }
    for (const t of [...this.bloom, ...this.bloomUp]) t.dispose();
    this.bloom = [];
    this.bloomUp = [];
  }

  /** Ajuste la qualité à la vitesse réelle de la machine. */
  private adapt() {
    const now = performance.now();
    const dt = (now - this.clock) / 1000;
    this.clock = now;
    if (this.lock) return;
    // très long : onglet en arrière-plan (une fois) ou machine dépassée (répété)
    if (dt > 0.6) {
      if (dt < 20 && ++this.strikes >= 3) this.setLevel(Math.max(0, this.level - 2));
      return;
    }
    const a = this.acc;
    if (a.skip > 0) {
      a.skip--;
      return;
    }
    a.t += dt;
    a.n++;
    if (a.t < 1.6 && a.n < 45) return;
    const ms = (a.t / a.n) * 1000;
    a.t = a.n = 0;
    let l = this.level;
    if (ms > 120) l -= 2;
    else if (ms > 38) l -= 1;
    else if (ms < 12 && this.r.getPixelRatio() > 1 && this.level === 3) l += 1;
    l = Math.max(0, Math.min(this.top, l));
    this.setLevel(l);
  }
  private setLevel(l: number) {
    if (l === this.level) return;
    if (l < this.level) this.top = Math.min(this.top, this.level - 1); // une montée ratée ne se répète pas
    this.level = l;
    this.strikes = 0;
    this.size.set(0, 0);
    this.acc = { t: 0, n: 0, skip: 10 };
    this.onLevel?.(l);
  }

  render(dt: number) {
    this.adapt();
    const r = this.r,
      cam = this.camera;
    this.time += Math.min(dt, 0.1);
    if (this.level === 0) {
      this.freeTargets();
      this.size.set(0, 0);
      r.setRenderTarget(null);
      r.render(this.scene, cam);
      return;
    }
    this.setup();
    const q = QUALITY[this.level];
    const tone = r.toneMapping;
    const alpha = r.getClearAlpha();
    const col = r.getClearColor(new THREE.Color());
    r.toneMapping = THREE.NoToneMapping;
    const vis = this.hidden.map((o) => o.visible);
    for (const o of this.hidden) o.visible = false;
    const bg = this.scene.background;
    this.scene.background = null;
    cam.updateMatrixWorld();
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.invVP.copy(this.vp).invert();
    if (this.cut) this.prevVP.copy(this.vp);
    const px = (k: string, t: THREE.WebGLRenderTarget) => (this.mats[k].uniforms.uPx.value as THREE.Vector2).set(1 / t.width, 1 / t.height);
    const W = this.size.x,
      H = this.size.y;

    // 1. scène sans l'eau
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.rt.scene);
    r.clear();
    r.render(this.scene, cam);
    // 2. reflets : même scène vue depuis l'image de la caméra sous l'eau
    if (q.refl && cam.position.y > 0.05) {
      const m = this.mirror;
      m.copy(cam, false);
      const d = new THREE.Vector3();
      cam.getWorldDirection(d);
      m.position.set(cam.position.x, -cam.position.y, cam.position.z);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
      m.up.set(up.x, -up.y, up.z);
      m.lookAt(m.position.x + d.x, m.position.y - d.y, m.position.z + d.z);
      m.updateMatrixWorld();
      m.projectionMatrix.copy(cam.projectionMatrix);
      // plan de coupe avant posé sur l'eau (rien de ce qui est immergé ne se reflète)
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.0).applyMatrix4(m.matrixWorldInverse);
      const c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const e = m.projectionMatrix.elements;
      const k = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
      c.multiplyScalar(2 / c.dot(k));
      e[2] = c.x;
      e[6] = c.y;
      e[10] = c.z + 1;
      e[14] = c.w;
      this.reflVP.multiplyMatrices(m.projectionMatrix, m.matrixWorldInverse);
      const v = this.noReflect.map((o) => o.visible);
      for (const o of this.noReflect) o.visible = false;
      const sm = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      r.setRenderTarget(this.rt.refl);
      r.clear();
      r.render(this.scene, m);
      r.shadowMap.autoUpdate = sm;
      this.noReflect.forEach((o, i) => (o.visible = v[i]));
    }
    this.hidden.forEach((o, i) => (o.visible = vis[i]));
    this.scene.background = bg;

    // 3. remous
    {
      const g = this.ripMesh.geometry;
      const P = g.attributes.aP as THREE.InstancedBufferAttribute,
        Q = g.attributes.aQ as THREE.InstancedBufferAttribute;
      const n = Math.min(MAX_RIP, this.ripples.length);
      for (let i = 0; i < n; i++) {
        const s = this.ripples[this.ripples.length - 1 - i];
        P.setXYZW(i, s.x, s.z, s.r, s.age);
        Q.setXYZW(i, s.amp, s.foam, s.life, 0);
      }
      P.needsUpdate = Q.needsUpdate = true;
      g.instanceCount = n;
      const R = 42;
      const tx = (R * 2) / 1024;
      const u = this.ripMesh.material.uniforms.uRip.value as THREE.Vector3;
      u.set(Math.round(this.ripCenter.x / tx) * tx, Math.round(this.ripCenter.z / tx) * tx, R);
      (this.mats.compose.uniforms.uRip.value as THREE.Vector3).copy(u);
      r.setRenderTarget(this.rt.rip);
      r.clear();
      r.render(this.ripScene, this.quadCam);
    }
    const depth = this.rt.scene.depthTexture!;
    const uni = (k: string) => this.mats[k].uniforms;
    // 4. occlusion ambiante
    if (q.ao) {
      const a = uni('ao');
      a.tDepth.value = depth;
      a.uInvVP.value.copy(this.invVP);
      a.uCam.value.copy(cam.position);
      a.uScale.value = cam.projectionMatrix.elements[5] * 0.5;
      px('ao', this.rt.ao);
      this.pass('ao', this.rt.ao);
      const b = uni('aoBlur');
      b.tAO.value = this.rt.ao.texture;
      b.tDepth.value = depth;
      b.uNear.value = cam.near;
      px('aoBlur', this.rt.ao);
      this.pass('aoBlur', this.rt.aoB);
    }
    // 5. eau et brume
    {
      const c = uni('compose');
      c.tDepth.value = depth;
      c.tColor.value = this.rt.scene.texture;
      c.tRefl.value = q.refl ? this.rt.refl.texture : null;
      c.uReflOn.value = q.refl ? 1 : 0;
      c.tAO.value = q.ao ? this.rt.aoB.texture : null;
      c.uAoOn.value = q.ao ? 1 : 0;
      c.tRip.value = this.rt.rip.texture;
      c.uInvVP.value.copy(this.invVP);
      c.uVP.value.copy(this.vp);
      c.uReflVP.value.copy(this.reflVP);
      c.uCam.value.copy(cam.position);
      c.uTime.value = this.time;
      c.uSunCol.value.set(this.sunCol.r, this.sunCol.g, this.sunCol.b);
      this.pass('compose', this.rt.main);
    }
    // 6. gouttes et embruns
    if (this.drops.length) {
      const g = this.dropMesh.geometry;
      const P = g.attributes.aP as THREE.InstancedBufferAttribute,
        V = g.attributes.aV as THREE.InstancedBufferAttribute;
      const n = Math.min(MAX_DROPS, this.drops.length);
      for (let i = 0; i < n; i++) {
        const s = this.drops[i];
        P.setXYZW(i, s.x, s.y, s.z, s.size);
        V.setXYZW(i, s.vx, s.vy, s.vz, s.alpha);
      }
      P.needsUpdate = V.needsUpdate = true;
      g.instanceCount = n;
      const u = this.dropMesh.material.uniforms;
      u.uVP.value.copy(this.vp);
      u.uAsp.value.set(W / H, 1);
      u.tDepth.value = depth;
      u.uNear.value = cam.near;
      u.uSunCol.value.set(this.sunCol.r, this.sunCol.g, this.sunCol.b);
      const ac = r.autoClear;
      r.autoClear = false;
      r.setRenderTarget(this.rt.main);
      r.render(this.dropScene, this.quadCam);
      r.autoClear = ac;
    }
    // 7. objectif
    const lens = new THREE.Vector4(this.focus, this.aperture, 0.014, 0);
    const dof = q.dof && this.aperture > 0.0004;
    if (dof) {
      const a = uni('dofPre');
      a.tMain.value = this.rt.main.texture;
      a.uLens.value.copy(lens);
      this.pass('dofPre', this.rt.dofA);
      const b = uni('dofBlur');
      b.tHalf.value = this.rt.dofA.texture;
      b.uAsp.value.set(H / W, 1);
      this.pass('dofBlur', this.rt.dofB);
    }
    {
      const l = uni('lens');
      l.tMain.value = this.rt.main.texture;
      l.tBlur.value = dof ? this.rt.dofB.texture : null;
      l.uLens.value.copy(lens);
      l.uDof.value = dof ? 1 : 0;
      l.uShutter.value = 0.5;
      l.uInvVP.value.copy(this.invVP);
      l.uPrevVP.value.copy(this.prevVP);
      l.uCam.value.copy(cam.position);
      this.pass('lens', this.rt.lens);
    }
    // 8. éclat des hautes lumières
    if (this.bloom.length) {
      const d = uni('down');
      this.bloom.forEach((t, i) => {
        const src = i ? this.bloom[i - 1] : this.rt.lens;
        d.tSrc.value = src.texture;
        d.uFirst.value = i ? 0 : 1;
        px('down', src);
        this.pass('down', t);
      });
      const u = uni('up');
      for (let i = this.bloom.length - 2; i >= 0; i--) {
        const src = i === this.bloom.length - 2 ? this.bloom[i + 1] : this.bloomUp[i + 1];
        u.tSrc.value = src.texture;
        u.tAdd.value = this.bloom[i].texture;
        px('up', src);
        this.pass('up', this.bloomUp[i]);
      }
    }
    // 9. étalonnage, lissage, grain
    const g = uni('grade');
    g.tMain.value = this.rt.lens.texture;
    g.tBloom.value = this.bloom.length ? this.bloomUp[0].texture : null;
    g.uBloom.value = this.bloom.length ? 0.085 : 0;
    g.uExp.value = this.exposure;
    g.uFade.value = this.fade;
    this.pass('grade', this.rt.ldr);
    const f = uni('finish');
    f.tSrc.value = this.rt.ldr.texture;
    px('finish', this.rt.ldr);
    f.uSeed.value = Math.floor(this.time * 24) % 97;
    f.uGrain.value = 0.026;
    this.pass('finish', null);
    this.prevVP.copy(this.vp);
    this.cut = false;
    r.toneMapping = tone;
    r.setClearColor(col, alpha);
  }

  dispose() {
    this.freeTargets();
    this.rt.rip.dispose();
    this.skyTex.dispose();
    this.envRT.dispose();
    this.slope.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.quad.geometry.dispose();
    this.ripMesh.geometry.dispose();
    this.ripMesh.material.dispose();
    this.dropMesh.geometry.dispose();
    this.dropMesh.material.dispose();
    this.r.setRenderTarget(null);
  }
}

/** Le rendu demande des textures flottantes accessibles en écriture (toutes les cartes récentes). */
export const filmSupported = (r: THREE.WebGLRenderer) => r.capabilities.isWebGL2 && !!r.extensions.get('EXT_color_buffer_float');
