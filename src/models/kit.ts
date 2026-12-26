import * as THREE from 'three';
import type { ModuleSpec } from '../core/types';
import { flatShape, rbox, tube } from './builders';

/*
 * Boîte à outils des modules modélisés à la main : matières, volumes gonflables (balayages à section
 * arrondie), marquages, plots de jonction, marches SUS.
 *
 * Repère : x = longueur, z = largeur, y = hauteur ; ligne d'eau en y = 0, dessous de la base à −0,12 m.
 */

export type G = THREE.Group;
export const pvc = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.35 });
let M: Record<'yellow' | 'yellowDark' | 'yellowFlat' | 'green' | 'greenDark' | 'blue' | 'blueDark' | 'white' | 'red' | 'dark' | 'web' | 'mesh' | 'net' | 'ice' | 'grey', THREE.Material> | null = null;
export function mats() {
  M ??= { yellow: pvc(0xf4cc00), yellowDark: pvc(0xc9a400), yellowFlat: new THREE.MeshStandardMaterial({ color: 0xf4cc00, roughness: 0.55, flatShading: true }), green: pvc(0x61ae2b), greenDark: pvc(0x3f8f1e), blue: pvc(0x2f6fc2), white: pvc(0xf4f4f0), red: pvc(0xd6262e), dark: pvc(0x2b2f33), blueDark: pvc(0x1d4f9a), web: new THREE.MeshStandardMaterial({ color: 0xb9c0c6, roughness: 0.9, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }), mesh: new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.95 }), net: new THREE.MeshStandardMaterial({ color: 0x6d7175, roughness: 0.95 }), ice: new THREE.MeshStandardMaterial({ color: 0xf2f5f7, roughness: 0.6 }), grey: pvc(0xb4bac0) };
  return M;
}
export const Y0 = -0.12; // dessous de la base
export const TOP = 0.18; // dessus de la base (30 cm d'épaisseur)

export function put(g: G, o: THREE.Object3D, x = 0, y = 0, z = 0) {
  o.position.set(x, y, z);
  g.add(o);
  return o;
}

/** Profil (z, y) extrudé le long de x sur `len`, centré en x. */
export function extrudeX(pts: [number, number][], len: number, m: THREE.Material, bevel = 0.05): THREE.Mesh {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
  const depth = Math.max(0.01, len - 2 * bevel);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 16 });
  geo.rotateY(Math.PI / 2);
  geo.translate(-depth / 2, 0, 0);
  return new THREE.Mesh(geo, m);
}

// ---------------------------------------------------------------- marquages (logo, flèche)

const decalMats = new Map<THREE.Texture, THREE.MeshBasicMaterial>();
const texCache = new Map<string, THREE.CanvasTexture>();
/** Texture dessinée ; avec `key`, une seule par motif (partagée entre tous les modules). */
export function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, key?: string) {
  const known = key && texCache.get(key);
  if (known) return known;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (key) texCache.set(key, t);
  return t;
}
/** Main de grenouille Wibit (paume + 4 doigts à bouts ronds). */
export function frog(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, color: string) {
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(cx, cy + s * 0.25, s * 0.2, s * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const a of [-62, -22, 18, 58]) {
    const r = (a * Math.PI) / 180;
    const tx = cx + Math.sin(r) * s * 0.55,
      ty = cy + s * 0.2 - Math.cos(r) * s * 0.6;
    ctx.lineWidth = s * 0.1;
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.2);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tx, ty, s * 0.095, 0, Math.PI * 2);
    ctx.fill();
  }
}
export const logoTex = (color: string, frogColor: string) =>
  canvasTex(512, 256, (ctx) => {
    frog(ctx, 300, 70, 110, frogColor);
    ctx.fillStyle = color;
    ctx.font = '800 150px Karla, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('wibit', 256, 235);
  }, `logo-${color}-${frogColor}`);
export const frogTex = (color: string) => canvasTex(256, 256, (ctx) => frog(ctx, 128, 110, 190, color), `frog-${color}`);
export const arrowTex = () =>
  canvasTex(128, 384, (ctx) => {
    ctx.fillStyle = '#f4f4f0';
    ctx.fillRect(48, 10, 32, 260);
    ctx.beginPath();
    ctx.moveTo(10, 250);
    ctx.lineTo(118, 250);
    ctx.lineTo(64, 374);
    ctx.fill();
  }, 'arrow');
export const textTex = (text: string, color: string) =>
  canvasTex(512, 96, (ctx) => {
    ctx.fillStyle = color;
    ctx.font = '800 64px Karla, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 256, 70);
  }, `text-${text}-${color}`);

export function decalMesh(tex: THREE.Texture, w: number, h: number) {
  let m = decalMats.get(tex);
  if (!m) decalMats.set(tex, (m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: true })));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.userData.decal = true;
  return mesh;
}
/** Marquage sur une pente qui monte vers −x (angle theta) ; se lit depuis le bas de la pente. `theta` = 0 : à plat. */
export function slopeDecal(g: G, tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, theta = 0) {
  const d = decalMesh(tex, w, h);
  d.geometry.rotateX(-Math.PI / 2);
  d.geometry.rotateY(Math.PI / 2);
  d.rotation.z = -theta;
  put(g, d, x, y, z);
}
/** Marquage sur une face verticale tournée vers +x (ry = π/2) ou +z (ry = 0). */
export function wallDecal(g: G, tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, ry = Math.PI / 2) {
  const d = decalMesh(tex, w, h);
  d.rotation.y = ry;
  put(g, d, x, y, z);
}

// ---------------------------------------------------------------- éléments communs

/** Base Wibit : centre vert, plots bleus aux deux bouts (jonctions), chants jaunes en bout. */
export function stdBase(g: G, L: number, W: number, pad = 0.55) {
  const m = mats();
  put(g, rbox(L - 2 * pad + 0.1, 0.3, W, m.green, 0.1), 0, Y0 + 0.15);
  for (const s of [-1, 1]) {
    put(g, rbox(pad, 0.3, W, m.blue, 0.12), (s * (L - pad)) / 2, Y0 + 0.15);
    put(g, rbox(0.1, 0.15, W - 0.4, m.yellow, 0.04), s * (L / 2 - 0.035), Y0 + 0.1);
  }
}


// ---------------------------------------------------------------- volumes gonflables

export type P3 = [number, number, number];
export interface Station {
  p: P3;
  /** Largeur et épaisseur de la section. */
  w: number;
  h: number;
}

/** Interpolation douce entre stations clés (Catmull-Rom). */
export function smooth(keys: Station[], sub = 6, closed = false): Station[] {
  const out: Station[] = [];
  const n = keys.length;
  const at = (i: number) => (closed ? keys[(i + n) % n] : keys[Math.max(0, Math.min(n - 1, i))]);
  const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++)
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      out.push({
        p: [0, 1, 2].map((j) => cr(a.p[j], b.p[j], c.p[j], d.p[j], t)) as P3,
        w: Math.max(0.01, cr(a.w, b.w, c.w, d.w, t)),
        h: Math.max(0.01, cr(a.h, b.h, c.h, d.h, t)),
      });
    }
  if (!closed) out.push(keys[n - 1]);
  return out;
}

export interface SweepOpts {
  closed?: boolean;
  /** Côté fixe de la section (arches dans un plan vertical) ; par défaut horizontal, perpendiculaire au tracé. */
  side?: P3;
  /** Sections toujours verticales (volumes posés sur l'eau). */
  vertical?: boolean;
  /** Carrure : 2 = ellipse, 6 = presque rectangulaire. */
  n?: number;
  seg?: number;
  /** Arrondi des bouts (m). */
  round?: number;
}

/** Volume balayé le long d'une suite de stations, à section superelliptique : l'aspect d'un boudin gonflé. */
export function sweep(st: Station[], m: THREE.Material, o: SweepOpts = {}): THREE.Mesh {
  const { closed = false, vertical = false, n = 4, seg = 18, round = 0.08 } = o;
  const N = st.length;
  const V = st.map((s) => new THREE.Vector3(...s.p));
  const up = new THREE.Vector3(0, 1, 0);
  const fixed = o.side ? new THREE.Vector3(...o.side).normalize() : null;
  const rings: { c: THREE.Vector3; S: THREE.Vector3; U: THREE.Vector3; w: number; h: number }[] = [];
  for (let i = 0; i < N; i++) {
    const a = V[closed ? (i - 1 + N) % N : Math.max(0, i - 1)],
      b = V[closed ? (i + 1) % N : Math.min(N - 1, i + 1)];
    const T = b.clone().sub(a).normalize();
    // tracé vertical : pas d'horizontale perpendiculaire définie, on prend l'axe x
    const S = fixed ? fixed.clone() : Math.abs(T.y) > 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(T, up).normalize();
    const U = vertical ? up.clone() : new THREE.Vector3().crossVectors(S, T).normalize();
    rings.push({ c: V[i], S, U, w: st[i].w, h: st[i].h });
    if (!closed && round > 0 && (i === 0 || i === N - 1)) {
      // bout arrondi : section réduite à l'extrémité, pleine un peu en retrait
      const inward = i === 0 ? 1 : -1;
      const r = Math.min(round, st[i].h / 2, st[i].w / 2);
      const end = { c: V[i].clone(), S, U, w: st[i].w - 1.6 * r, h: st[i].h - 1.6 * r };
      const mid = { c: V[i].clone().addScaledVector(T, inward * r * 0.35), S, U, w: st[i].w - 0.5 * r, h: st[i].h - 0.5 * r };
      const full = { c: V[i].clone().addScaledVector(T, inward * r), S, U, w: st[i].w, h: st[i].h };
      rings.pop();
      rings.push(...(i === 0 ? [end, mid, full] : [full, mid, end]));
    }
  }
  const pos: number[] = [];
  const idx: number[] = [];
  const e = 2 / n;
  const sg = (x: number) => Math.sign(x) * Math.abs(x) ** e;
  for (const r of rings)
    for (let k = 0; k < seg; k++) {
      const t = ((k + 0.5) / seg) * Math.PI * 2;
      const u = (sg(Math.cos(t)) * r.w) / 2,
        v = (sg(Math.sin(t)) * r.h) / 2;
      pos.push(r.c.x + r.S.x * u + r.U.x * v, r.c.y + r.S.y * u + r.U.y * v, r.c.z + r.S.z * u + r.U.z * v);
    }
  const R = rings.length;
  for (let i = 0; i < (closed ? R : R - 1); i++)
    for (let k = 0; k < seg; k++) {
      const a = i * seg + k,
        b = i * seg + ((k + 1) % seg),
        c = ((i + 1) % R) * seg + k,
        d = ((i + 1) % R) * seg + ((k + 1) % seg);
      idx.push(a, c, b, b, c, d);
    }
  if (!closed)
    for (const [i, flip] of [[0, false], [R - 1, true]] as [number, boolean][]) {
      const c0 = pos.length / 3;
      pos.push(rings[i].c.x, rings[i].c.y, rings[i].c.z);
      for (let k = 0; k < seg; k++) {
        const a = i * seg + k,
          b = i * seg + ((k + 1) % seg);
        if (flip) idx.push(c0, b, a);
        else idx.push(c0, a, b);
      }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, m);
}

/** Peau tendue sur une grille de points (rangées de même longueur) : surfaces gonflées de forme libre. `out` : direction de l'extérieur, pour un flanc. */
export function skin(rows: P3[][], m: THREE.Material, out?: (p: P3) => P3): THREE.Mesh {
  const w = rows[0].length;
  const idx: number[] = [];
  for (let i = 0; i + 1 < rows.length; i++)
    for (let j = 0; j + 1 < w; j++) {
      const a = i * w + j;
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // faces tournées vers l'extérieur : au-dessus ou loin de l'axe selon la surface
  geo.computeBoundingBox();
  const c = geo.boundingBox!.getCenter(new THREE.Vector3());
  const p = geo.getAttribute('position'),
    n = geo.getAttribute('normal');
  let s = 0;
  for (let i = 0; i < p.count; i++) {
    const o = out ? out([p.getX(i), p.getY(i), p.getZ(i)]) : [p.getX(i) - c.x, 2, p.getZ(i) - c.z];
    s += o[0] * n.getX(i) + o[1] * n.getY(i) + o[2] * n.getZ(i);
  }
  if (s < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  return new THREE.Mesh(geo, m);
}

/** Volume posé sur l'eau, par tranches verticales le long de x : [x, largeur, bas, haut, z du centre]. */
export function hull(tr: [number, number, number, number, number?][], m: THREE.Material, o: SweepOpts = {}, sub = 6): THREE.Mesh {
  return sweep(smooth(tr.map(([x, w, y0, y1, z = 0]) => ({ p: [x, (y0 + y1) / 2, z] as P3, w, h: y1 - y0 })), sub), m, { vertical: true, side: [0, 0, 1], ...o });
}

/** Boudin rond à bouts hémisphériques le long de points. */
export function pipe(points: P3[], r: number, m: THREE.Material, closed = false, sub = 6): THREE.Mesh {
  const st = smooth(points.map((p) => ({ p, w: 2 * r, h: 2 * r })), points.length > 2 ? sub : 1, closed);
  return sweep(st, m, { closed, n: 2, seg: 12, round: r * 0.6 });
}

/** Volume de révolution autour de y : [rayon, hauteur]. */
export function lathe(pts: [number, number][], m: THREE.Material, seg = 32): THREE.Mesh {
  return new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y)), seg), m);
}

/** Bosse gonflée : demi-ellipsoïde posé à `y0`, de hauteur `h`. `flat` < 1 aplatit le sommet. */
export function mound(rx: number, h: number, rz: number, m: THREE.Material, seg = 36, pow = 2): THREE.Mesh {
  const pts: [number, number][] = Array.from({ length: 13 }, (_, i) => {
    const t = (i / 12) * (Math.PI / 2);
    return [Math.cos(t) ** (2 / pow), h * Math.sin(t) ** (2 / pow)];
  });
  const o = lathe([[0, 0] as [number, number], ...pts], m, seg);
  o.scale.set(rx, 1, rz);
  return o;
}

/** Contour fermé lissé dans le plan (x, z). */
export function roundPts(pts: [number, number][], sub = 6): [number, number][] {
  return smooth(pts.map(([x, z]) => ({ p: [x, 0, z] as P3, w: 1, h: 1 })), sub, true).map((s) => [s.p[0], s.p[2]]);
}

/** Dalle plate de contour lissé, du dessous de l'eau à `top`. */
export function slab(pts: [number, number][], m: THREE.Material, top = TOP, bottom = Y0, holes: [number, number][][] = [], sub = 6): THREE.Mesh {
  const mesh = flatShape(sub ? roundPts(pts, sub) : pts, top - bottom, m, holes, Math.min(0.08, (top - bottom) / 3));
  mesh.position.y = bottom;
  return mesh;
}

// ---------------------------------------------------------------- marquages

/** Marquage posé en `at`, normale `n`, haut du motif vers `up`. */
export function mark(g: G, tex: THREE.Texture, w: number, h: number, at: P3, n: P3, up: P3 = [0, 1, 0]) {
  const d = decalMesh(tex, w, h);
  const N = new THREE.Vector3(...n).normalize();
  const X = new THREE.Vector3().crossVectors(new THREE.Vector3(...up), N).normalize();
  const Y = new THREE.Vector3().crossVectors(N, X);
  d.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, N));
  put(g, d, at[0] + N.x * 0.012, at[1] + N.y * 0.012, at[2] + N.z * 0.012);
}
export const WHITE = '#f4f4f0',
  BLUE = '#1f4fa8',
  RED = '#d6262e',
  YELLOW = '#f4cc00';
export const logo = (c = WHITE) => logoTex(c, BLUE);
/** Numéro cerclé. */
export const numTex = (n: number | string, color = WHITE) =>
  canvasTex(128, 128, (ctx) => {
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.ellipse(64, 64, 54, 54, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = '800 76px Karla, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(n), 64, 91);
  }, `num-${n}-${color}`);
/** Chevrons blancs « ▲▲ » pointant vers le haut du motif. */
export const chevTex = (k = 2) =>
  canvasTex(128, 80 * k, (ctx) => {
    ctx.fillStyle = WHITE;
    for (let i = 0; i < k; i++) {
      const y = i * 78 + 6;
      ctx.beginPath();
      ctx.moveTo(10, y + 34);
      ctx.lineTo(64, y);
      ctx.lineTo(118, y + 34);
      ctx.lineTo(118, y + 68);
      ctx.lineTo(64, y + 36);
      ctx.lineTo(10, y + 68);
      ctx.fill();
    }
  }, `chev-${k}`);

// ---------------------------------------------------------------- éléments communs

/** Plot bleu de jonction (chant jaune) : centré en (x, z), sortie vers l'angle `ry` (0 = +x). */
export function pad(g: G, x: number, z: number, ry = 0, w = 2, len = 0.55) {
  const m = mats();
  const p = new THREE.Group();
  put(p, rbox(len, 0.3, w, m.blue, 0.12), 0, 0.03);
  put(p, rbox(0.1, 0.17, w - 0.36, m.yellow, 0.05), len / 2 - 0.035, 0.01);
  // couture le long du plot
  put(p, bar(0.03, 0.012, w - 0.2, m.blueDark), -len * 0.22, TOP + 0.002);
  p.rotation.y = -ry;
  put(g, p, x, 0, z);
}
/** Plots aux deux bouts d'un module traversant. */
export function pads(g: G, L: number, w = 2, len = 0.55) {
  pad(g, (L - len) / 2, 0, 0, w, len);
  pad(g, -(L - len) / 2, 0, Math.PI, w, len);
}

/** Marche SUS : deux lobes jaunes et une échelle qui descend dans l'eau. (x, z) = attache, `ry` = vers l'extérieur. */
export function stepUp(g: G, x: number, z: number, ry: number, w = 1.7, out = 0.62) {
  const m = mats();
  const p = new THREE.Group();
  const h = w / 2;
  put(p, slab([[-0.12, -h * 0.98], [out * 0.3, -h], [out * 0.9, -h * 0.98], [out, -h * 0.7], [out * 0.9, -h * 0.42], [out * 0.45, -h * 0.34], [out * 0.22, -h * 0.2], [out * 0.22, h * 0.2], [out * 0.45, h * 0.34], [out * 0.9, h * 0.42], [out, h * 0.7], [out * 0.9, h * 0.98], [out * 0.3, h], [-0.12, h * 0.98]], m.yellow, TOP + 0.03, Y0 + 0.02, [], 3), 0, Y0 + 0.02);
  ladder(p, out * 0.62, 0, 0.42);
  p.rotation.y = -ry;
  put(g, p, x, 0, z);
}
/** Toutes les marches d'un module, telles que le catalogue les place. */
export const steps = (g: G, s: ModuleSpec) => s.steps.forEach((p) => stepUp(g, p.x, p.z, p.a, p.w, p.out));
/** Échelle souple grise, barreau bleu en bas. */
export function ladder(p: G, x: number, z: number, w = 0.42, depth = 0.62) {
  const m = mats();
  put(p, flatPanel([[-w * 0.62, 0], [w * 0.62, 0], [w * 0.42, -depth], [-w * 0.42, -depth]], m.web), x, 0.02, z);
  put(p, rbox(0.05, 0.08, w * 0.86, m.blue, 0.02), x, -depth, z);
}
/** Panneau mince dans le plan (z, y). */
export function flatPanel(pts: [number, number][], m: THREE.Material): THREE.Mesh {
  const geo = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))));
  geo.rotateY(Math.PI / 2);
  return new THREE.Mesh(geo, m);
}
/** Petite barre à arêtes vives (coutures, tirets) : 12 triangles. */
export const bar = (w: number, h: number, d: number, m: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
/** Poignée blanche, à plat sur une surface de normale `n`. */
export function grip(g: G, at: P3, n: P3 = [0, 1, 0], s = 1, m: THREE.Material = mats().white) {
  const t = new THREE.Mesh(new THREE.TorusGeometry(0.09 * s, 0.022 * s, 5, 10, Math.PI), m);
  const N = new THREE.Vector3(...n).normalize();
  const ref = Math.abs(N.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const X = new THREE.Vector3().crossVectors(ref, N).normalize();
  t.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, N, new THREE.Vector3().crossVectors(X, N)));
  put(g, t, ...at);
}
/** Coutures d'une dalle : fines lignes foncées en travers (axe z) entre x0 et x1. */
export function seams(g: G, x0: number, x1: number, w: number, n: number, y = TOP) {
  for (let i = 1; i < n; i++) put(g, bar(0.022, 0.012, w, mats().greenDark), x0 + ((x1 - x0) * i) / n, y + 0.001);
}
export { tube };
