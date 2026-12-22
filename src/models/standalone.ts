import * as THREE from 'three';
import type { ModuleSpec } from '../core/types';
import { rbox } from './builders';
import { BLUE, Y0, arrowTex, canvasTex, frogTex, grip, hull, ladder, lathe, logo, mark, mats, numTex, pipe, put, slab, smooth, stepUp, sweep, type G, type P3, type Station } from './kit';

/* Modules autonomes, ancrés à côté du parc, d'après leurs rendus officiels. */

type Make = (g: G, s: ModuleSpec) => void;
const PI = Math.PI;
const st = (p: P3, w: number, h: number): Station => ({ p, w, h });

/** Filet blanc à mailles, vu des deux côtés. */
function netting(g: G, w: number, h: number, at: P3, ry: number, cell = 0.12) {
  const n = Math.round(w / cell);
  const tex = canvasTex(1024, Math.max(32, Math.round((1024 * h) / w)), (ctx, W, H) => {
    ctx.strokeStyle = 'rgba(244,244,240,0.95)';
    ctx.lineWidth = 2.4;
    const c = W / n;
    for (let x = 0; x <= W + 1; x += c) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H + 1; y += c) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  }, `net-${w.toFixed(2)}-${h.toFixed(2)}`);
  const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  o.rotation.y = ry;
  put(g, o, ...at);
}
/** Échelle de corde à barreaux jaunes, accrochée en (x, z), descendant vers l'extérieur `ry`. */
function ropeLadder(g: G, x: number, z: number, ry: number, top: number, out: number) {
  const m = mats();
  const p = new THREE.Group();
  for (const k of [-0.22, 0.22]) put(p, pipe([[-0.4, top, k], [out * 0.7, top * 0.55, k], [out, -0.5, k]], 0.016, m.white));
  for (const y of [0.55, 0.25, -0.05, -0.4]) if (y < top) put(p, pipe([[out * 0.97, y, -0.26], [out * 0.97, y, 0.26]], 0.032, m.yellow));
  p.rotation.y = -ry;
  put(g, p, x, 0, z);
}

/** Bouncer XXL — trampoline rond à douze segments. */
const bouncer: Make = (g) => {
  const m = mats();
  const R = 2.38,
    n = 12;
  for (let i = 0; i < n; i++) {
    const at = (t: number): P3 => {
      const a = ((i + t) / n) * PI * 2;
      return [R * Math.cos(a), 0.36, R * Math.sin(a)];
    };
    put(g, sweep([st(at(-0.02), 0.84, 0.94), st(at(0.5), 0.86, 0.96), st(at(1.02), 0.84, 0.94)], i % 2 ? m.yellow : m.green, { n: 2.2, seg: 18, round: 0 }));
  }
  put(g, lathe([[1.5, 0.7], [1.55, 0.74], [2.15, 0.84], [2.32, 0.82], [2.32, 0.78], [1.5, 0.66]], m.blue, n * 3));
  put(g, lathe([[0, 0.68], [1.56, 0.7]], m.mesh, 36));
  put(g, lathe([[1.56, 0.7], [0, 0.68]], m.mesh, 36));
  mark(g, frogTex('#f4cc00'), 1.1, 1.1, [0, 0.7, 0], [0, 1, 0], [-1, 0, 0]);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * PI * 2;
    if (i % 2) mark(g, logo('#f4f4f0'), 0.52, 0.26, [1.86 * Math.cos(a), 0.8, 1.86 * Math.sin(a)], [0, 1, 0], [Math.cos(a), 0, Math.sin(a)]);
  }
  ropeLadder(g, R * Math.cos(0.8), R * Math.sin(0.8), 0.8, 0.86, 0.46);
};

/** DoubleRocker — deux croissants jaunes épais, chacun ourlé d'un boudin vert, reliés par des coussins : quatre places. */
const doubleRocker: Make = (g) => {
  const m = mats();
  const y = (u: number) => 0.02 + 0.68 * Math.abs(u) ** 1.7;
  const us = Array.from({ length: 15 }, (_, i) => -1 + i / 7);
  for (const k of [-1, 1]) {
    // boudin vert dessous et sur le flanc, croissant jaune dessus
    put(g, sweep(us.map((u) => st([u * 1.4, y(u), k * 0.8], 0.42, 0.3)), m.green, { side: [0, 0, 1], n: 2.2 }));
    put(g, sweep(us.map((u) => st([u * 1.3, y(u) + 0.2, k * 0.45], 0.5, 0.42)), m.yellow, { side: [0, 0, 1], n: 2.4 }));
    for (const d of [-1, 1]) {
      put(g, pipe([[d * 1.36, 0.7, k * 0.8], [d * 1.46, 0.8, k * 0.8]], 0.17, m.blue));
      // dossiers et poignées de chaque place
      put(g, pipe([[d * 1.18, 0.98, k * 0.28], [d * 1.18, 0.98, k * 0.62]], 0.15, m.yellow));
      grip(g, [d * 0.62, 0.72, k * 0.45], [-d * 0.5, 1, 0], 1.2);
      mark(g, frogTex(BLUE), 0.26, 0.26, [d * 0.85, 0.52, k * 0.71], [0, 0, k]);
    }
  }
  for (const x of [-0.75, 0, 0.75]) put(g, pipe([[x, y(x / 1.4) + 0.08, -0.4], [x, y(x / 1.4) + 0.08, 0.4]], 0.17, x ? m.green : m.blue));
};

/** IceTower XXL — iceberg blanc : grand sommet décalé, épaule plus basse, prises sur toutes les faces. */
const iceTower: Make = (g) => {
  const m = mats();
  const nA = 48,
    nR = 30;
  // champ de hauteur : un pic, une épaule, une base évasée
  const bump = (x: number, z: number, cx: number, cz: number, rx: number, rz: number, h: number) => {
    const d = Math.sqrt(((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2);
    return h * Math.max(0, 1 - d) ** 0.62;
  };
  const Y = (x: number, z: number) => {
    const e = (Math.abs(x) / 2.9) ** 4 + (Math.abs(z) / 1.85) ** 4;
    const skirt = 1.15 * Math.max(0, 1 - e) ** 0.3;
    const a = bump(x, z, -0.35, 0, 2.3, 1.75, 4.35),
      b = bump(x, z, 1.15, 0, 1.75, 1.7, 2.9);
    return 0.12 + Math.max(skirt, Math.min(4.05, Math.log(Math.exp(a * 3) + Math.exp(b * 3)) / 3));
  };
  const at = (r: number, a: number): P3 => {
    // contour superelliptique : base presque rectangulaire, plus d'anneaux près du bord
    const c = Math.cos(a),
      s = Math.sin(a);
    const x = 2.88 * r * Math.sign(c) * Math.abs(c) ** 0.55,
      z = 1.83 * r * Math.sign(s) * Math.abs(s) ** 0.55;
    return [x, Y(x, z), z];
  };
  const pos: number[] = [],
    idx: number[] = [];
  for (let j = 0; j <= nR; j++) for (let i = 0; i < nA; i++) pos.push(...at((j / nR) ** 0.85, (i / nA) * PI * 2));
  for (let j = 0; j < nR; j++) for (let i = 0; i < nA; i++) {
    const a = j * nA + i,
      b = j * nA + ((i + 1) % nA);
    idx.push(a, b, a + nA, b, b + nA, a + nA);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  put(g, new THREE.Mesh(geo, m.ice));
  const normal = (x: number, z: number): P3 => {
    const e = 0.06;
    return [(Y(x - e, z) - Y(x + e, z)) / (2 * e), 1, (Y(x, z - e) - Y(x, z + e)) / (2 * e)];
  };
  // prises en rangées régulières
  for (const [r, n, off] of [[0.3, 6, 0], [0.45, 10, 0.3], [0.6, 14, 0], [0.75, 18, 0.2], [0.88, 22, 0]])
    for (let i = 0; i < n; i++) {
      const [x, , z] = at(r, ((i + off) / n) * PI * 2);
      const N = normal(x, z);
      const l = Math.hypot(...N);
      grip(g, [x + (N[0] / l) * 0.02, Y(x, z) + 0.01, z + (N[2] / l) * 0.02], N, 1.25, i % 3 ? m.grey : m.white);
    }
  for (const k of [-1, 1]) {
    const x = k * 0.75,
      z = k * 1.15;
    mark(g, logo('#1f4fa8'), 1.15, 0.57, [x, Y(x, z) + 0.06, z + k * 0.05], [0, 0.45, k]);
    const N = normal(k * 2.3, 0);
    mark(g, frogTex(BLUE), 0.6, 0.6, [k * 2.3, Y(k * 2.3, 0) + 0.04, 0], N);
  }
  // socle vert et boudins de flanc à bouts bleus
  put(g, sweep(Array.from({ length: 32 }, (_, i) => {
    const p = at(1, (i / 32) * PI * 2);
    return st([p[0] * 0.97, 0.05, p[2] * 0.97], 0.42, 0.34);
  }), m.green, { closed: true, n: 2.6 }));
  for (const k of [-1, 1]) for (const d of [-1, 1]) {
    put(g, pipe([[d * 0.12, 0.16, k * 2.04], [d * 2.5, 0.16, k * 2.04]], 0.26, m.green));
    for (const x of [0.1, 2.52]) put(g, pipe([[d * x, 0.16, k * 2.04], [d * (x + 0.05), 0.16, k * 2.04]], 0.265, m.blue));
    for (const x of [0.7, 1.3, 1.9]) grip(g, [d * x, 0.4, k * 2.12], [0, 1, k * 0.4], 1.1);
  }
};

/** MatchballArena — quatre jambes larges qui se rejoignent en faîtière, quatre ballons, couloirs jaunes en anneau. */
const arena: Make = (g) => {
  const m = mats();
  const rx = 3.3,
    rz = 1.85;
  const ring = (w: number, h: number, y: number) => Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * PI * 2;
    return st([rx * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.8, y, rz * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.8], w, h);
  });
  put(g, sweep(ring(1.0, 0.44, 0.1), m.green, { closed: true, n: 3 }));
  put(g, sweep(ring(0.72, 0.08, 0.34), m.yellow, { closed: true, n: 5, seg: 12 }));
  put(g, pipe([[-1.5, 2.95, 0], [1.5, 2.95, 0]], 0.29, m.green));
  for (const kx of [-1, 1]) for (const kz of [-1, 1]) {
    const keys = [st([kx * 2.75, 0.1, kz * 1.75], 1.0, 0.72), st([kx * 2.55, 1.2, kz * 1.65], 0.8, 0.62), st([kx * 2.2, 2.35, kz * 1.2], 0.62, 0.55), st([kx * 1.65, 2.9, kz * 0.45], 0.55, 0.5), st([kx * 1.35, 2.95, 0], 0.5, 0.48)];
    put(g, sweep(smooth(keys, 6), m.green, { n: 2.4, side: [0.95, 0, -0.3 * kx * kz] }));
    const b: P3 = [kx * 1.35, 0.95, kz * 0.62];
    put(g, pipe([[kx * 1.45, 2.85, kz * 0.4], [b[0], b[1] + 0.3, b[2]]], 0.018, m.dark));
    put(g, new THREE.Mesh(new THREE.SphereGeometry(0.33, 20, 14), m.yellow), ...b);
    mark(g, frogTex(BLUE), 0.3, 0.3, [b[0], b[1], b[2] + kz * 0.33], [0, 0, kz]);
    mark(g, logo(), 0.75, 0.38, [kx * 2.6, 0.85, kz * 2.03], [0, 0.12, kz]);
  }
  for (const [x, ry] of [[-3.6, PI], [3.6, 0]]) stepUp(g, x, 0, ry, 1.9, 0.6);
  for (const z of [-1, 1]) mark(g, logo(BLUE), 0.8, 0.4, [0, 0.39, z * rz], [0, 1, 0], [0, 0, -z]);
};

/** MultiClimb — pyramide : toboggan jaune, gros blocs jaunes, paroi à prises, socle festonné. */
const multiClimb: Make = (g) => {
  const m = mats();
  const base: [number, number][] = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * PI * 2;
    const k = i % 2 ? 1 : 0.86;
    return [3.55 * k * Math.cos(a), 2.85 * k * Math.sin(a)];
  });
  put(g, slab(base, m.green, 0.24, Y0, [], 3), 0, Y0);
  // tronc de pyramide
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 2.75, 2.25, 4, 1), m.green);
  cone.geometry.rotateY(PI / 4);
  cone.scale.set(1.12, 1, 0.98);
  put(g, cone, 0, 1.3);
  put(g, rbox(1.75, 0.22, 1.6, m.yellow, 0.08), 0, 2.4);
  for (const [x, z] of [[-0.8, -0.7], [0.8, -0.7], [-0.8, 0.7], [0.8, 0.7]]) put(g, new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), m.blue), x, 2.42, z);
  // toboggan (+x)
  const gl = (t: number): P3 => [0.85 + 2.35 * t, 2.42 - 2.1 * t ** 0.9, 0];
  put(g, sweep(Array.from({ length: 13 }, (_, i) => st(gl(i / 12), 1.35, 0.24)), m.yellow, { side: [0, 0, 1], n: 6 }));
  for (const k of [-1, 1]) put(g, sweep(Array.from({ length: 13 }, (_, i) => {
    const p = gl(i / 12);
    return st([p[0], p[1] + 0.1, k * 0.76], 0.26, 0.36);
  }), m.green, { side: [0, 0, 1], n: 2.4 }));
  mark(g, arrowTex(), 0.32, 0.95, [1.95, 1.47, 0], [0.75, 1, 0], [-1, 0, 0]);
  // blocs d'escalade (−x) et poignées sur les deux autres faces
  for (let i = 0; i < 4; i++) for (const k of [-1, 1]) put(g, rbox(0.75, 0.5, 0.85, m.yellow, 0.15), -2.4 + i * 0.42, 0.42 + i * 0.52, k * (0.72 - i * 0.12) * (i % 2 ? 0.8 : 1));
  for (const k of [-1, 1]) {
    for (let r = 0; r < 4; r++) for (const x of [-0.75, 0, 0.75]) grip(g, [x * (1 - r * 0.12), 0.65 + r * 0.45, k * (2.02 - r * 0.29 - 0.26)], [0, 0.55, k], 1.35);
    mark(g, logo(), 0.9, 0.45, [1.35, 0.5, k * 1.76], [0, 0.55, k]);
  }
  for (const a of [0.9, 2.2, -0.9, -2.2]) ladder(g, 3.3 * Math.cos(a), 2.7 * Math.sin(a), 0.4, 0.5);
};

/** Polo Goal — cage flottante : poteaux verts, transversale bleue, cadre jaune, filet blanc. */
const poloGoal: Make = (g) => {
  const m = mats();
  for (const k of [-1, 1]) {
    put(g, pipe([[k * 1.14, 0.02, 0.45], [k * 1.14, 0.9, 0.45]], 0.14, m.green));
    put(g, pipe([[k * 1.14, 0.02, 0.45], [k * 1.14, 0.02, -0.45]], 0.14, m.yellow));
    netting(g, 1.05, 0.85, [k * 1.12, 0.47, -0.02], PI / 2);
  }
  put(g, pipe([[-1.26, 0.96, 0.45], [1.26, 0.96, 0.45]], 0.14, m.blue));
  put(g, pipe([[-1.14, 0.02, -0.45], [1.14, 0.02, -0.45]], 0.14, m.yellow));
  put(g, pipe([[-1.1, 0.96, 0.4], [-1.12, 0.55, -0.1], [-1.14, 0.08, -0.42]], 0.02, m.white));
  put(g, pipe([[1.1, 0.96, 0.4], [1.12, 0.55, -0.1], [1.14, 0.08, -0.42]], 0.02, m.white));
  const back = new THREE.Group();
  netting(back, 2.25, 1.22, [0, 0, 0], 0);
  back.rotation.x = 0.77;
  put(g, back, 0, 0.5, -0.02);
  mark(g, logo(), 0.44, 0.22, [0, 0.96, 0.59], [0, 0, 1]);
};

/** Rodeo Splash — toupie géante : cône à six pans jaunes, couchés entre des boudins verts, jupe bleue. */
const rodeo: Make = (g) => {
  const m = mats();
  const n = 6;
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 1.82, 1.15, n, 1), m.yellowFlat);
  put(g, cone, 0, 0.72);
  put(g, lathe([[0, -0.2], [1.3, -0.2], [1.85, 0.0], [1.98, 0.14], [1.86, 0.28], [1.5, 0.34], [0, 0.34]], m.blue, 42));
  put(g, lathe([[0, 1.24], [0.66, 1.24], [0.76, 1.32], [0.7, 1.4], [0, 1.42]], m.green, 30));
  mark(g, logo(), 0.95, 0.48, [0, 1.425, 0], [0, 1, 0], [-1, 0, 0]);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2 + PI / 2;
    const c = Math.cos(a),
      s = Math.sin(a);
    // boudin sur chaque arête, liseré bleu
    put(g, sweep([st([0.72 * c, 1.17, 0.72 * s], 0.72, 0.06), st([1.8 * c, 0.27, 1.8 * s], 0.86, 0.06)], m.blue, { n: 5, seg: 10, round: 0 }));
    put(g, sweep([st([0.62 * c, 1.42, 0.62 * s], 0.5, 0.5), st([1.82 * c, 0.42, 1.82 * s], 0.52, 0.52)], m.green, { n: 2, seg: 18, round: 0.16 }));
    const b = a + PI / n;
    mark(g, frogTex(BLUE), 0.52, 0.52, [1.16 * Math.cos(b), 0.66, 1.16 * Math.sin(b)], [Math.cos(b), 0.9, Math.sin(b)]);
    grip(g, [0.95 * c, 1.38, 0.95 * s], [0.6 * c, 1, 0.6 * s], 1.2);
  }
  stepUp(g, 0, 1.75, PI / 2, 1.3, 0.45);
  stepUp(g, 0, -1.75, -PI / 2, 1.3, 0.45);
};

/** SpeedSlide — longue piste jaune d'élan, départ vert, trois marches d'accès. */
const speedSlide: Make = (g) => {
  const m = mats();
  put(g, slab([[-6.9, -1.35], [-5.6, -1.5], [-4.4, -1.35], [-4.2, 0], [-4.4, 1.35], [-5.6, 1.5], [-6.9, 1.35]], m.green, 0.26, Y0, [], 3), 0, Y0);
  put(g, hull([[-6.4, 1.5, 0.1, 0.35], [-5.9, 1.6, 0, 0.56], [-5.2, 1.6, 0, 0.58], [-4.5, 1.6, -0.05, 0.3], [-3.9, 1.6, -0.08, 0.16]], m.yellow, { n: 5 }));
  mark(g, arrowTex(), 0.36, 1.1, [-4.95, 0.56, 0], [0.32, 1, 0], [-1, 0, 0]);
  put(g, hull([[-4.3, 1.9, Y0, 0.12], [-1, 2.0, Y0, 0.09], [6.95, 2.0, Y0, 0.09]], m.green, { n: 5 }));
  put(g, hull([[-4.3, 1.66, 0, 0.17], [-1, 1.76, 0, 0.125], [6.9, 1.76, 0, 0.125]], m.yellow, { n: 5 }));
  for (const k of [-1, 1]) put(g, pipe([[-6.2, 0.34, k * 0.92], [-5.4, 0.6, k * 0.95], [-4.6, 0.36, k * 0.95], [-3.9, 0.12, k * 0.92]], 0.14, m.green));
  put(g, pipe([[-6.35, 0.36, -0.8], [-6.35, 0.36, 0.8]], 0.15, m.green));
  for (let i = 0; i < 3; i++) mark(g, numTex(i + 1), 0.6, 0.6, [-0.6 + i * 2.8, 0.13, 0], [0, 1, 0], [-1, 0, 0]);
  for (const [x, z, ry] of [[-6.75, 0, PI], [-5.6, 1.32, PI / 2], [-5.6, -1.32, -PI / 2]]) stepUp(g, x, z, ry, 1.5, 0.45);
};

/** StepSlide — marche double derrière, bosse, puis glissière jaune sur caisson vert. */
const stepSlide: Make = (g) => {
  const m = mats();
  // [x, demi-largeur, hauteur du dessus]
  const pr: [number, number, number][] = [[-1.15, 0.98, 0.26], [-0.75, 0.72, 0.36], [-0.35, 0.66, 0.72], [-0.02, 0.72, 0.98], [0.3, 0.8, 0.9], [0.9, 0.88, 0.5], [1.45, 0.94, 0.16], [1.92, 0.98, -0.02]];
  const keys = pr.map(([x, w, y]) => st([x, (y + Y0) / 2, 0], 2 * w, y - Y0));
  put(g, sweep(smooth(keys, 5), m.green, { vertical: true, side: [0, 0, 1], n: 7, round: 0.04 }));
  put(g, sweep(smooth(pr.map(([x, w, y]) => st([x, y, 0], 2 * w - 0.1, 0.05)), 5), m.yellow, { vertical: true, side: [0, 0, 1], n: 8, round: 0.02 }));
  mark(g, arrowTex(), 0.32, 0.95, [0.78, 0.64, 0], [0.66, 1, 0], [-1, 0, 0]);
  stepUp(g, -1.2, 0, PI, 1.95, 0.76);
  put(g, rbox(0.4, 0.36, 1.8, m.green, 0.1), -1.2, 0.03);
  mark(g, logo(), 0.7, 0.35, [-0.9, 0.36, 0], [-0.2, 1, 0], [1, 0, 0]);
  for (const k of [-1, 1]) {
    mark(g, logo(), 0.5, 0.25, [0.28, 0.45, k * 0.82], [0.1, 0, k]);
    grip(g, [-0.45, 0.72, k * 0.35], [-0.9, 1, 0]);
  }
};

/** Triple Score — grande vasque ouverte devant, paniers à deux étages au fond : deux à plat, un debout. */
const tripleScore: Make = (g) => {
  const m = mats();
  // vasque en fer à cheval qui monte vers le fond (+x)
  const U = Array.from({ length: 23 }, (_, i) => {
    const a = PI * (-0.74 + (1.48 * i) / 22);
    const back = (1 + Math.cos(a)) / 2;
    return { a, back, x: 0.1 + 1.12 * Math.cos(a) - (1 - back) * 0.35, z: 1.0 * Math.sin(a) };
  });
  put(g, sweep(U.map((u) => st([u.x, Y0 + (0.42 + 0.75 * u.back) / 2, u.z], 0.36, 0.42 + 0.75 * u.back)), m.green, { vertical: true, n: 3, round: 0.12 }));
  // paroi intérieure jaune inclinée
  put(g, sweep(U.map((u) => st([u.x - 0.16 * Math.cos(u.a), Y0 + 0.08 + (0.36 + 0.74 * u.back) / 2, u.z - 0.16 * Math.sin(u.a)], 0.24, 0.32 + 0.74 * u.back)), m.yellow, { vertical: true, n: 3.4, round: 0.1 }));
  put(g, slab([[-0.75, -0.55], [0.7, -0.7], [0.95, 0], [0.7, 0.7], [-0.75, 0.55]], m.green, 0.16, Y0, [], 4), 0, Y0);
  mark(g, logo(), 0.8, 0.4, [-0.35, 0.17, 0], [0, 1, 0], [1, 0, 0]);
  // tablette à deux paniers
  const oval = (cx: number, cz: number, r: number): [number, number][] => Array.from({ length: 20 }, (_, i) => [cx + r * Math.cos((i / 20) * PI * 2), cz + r * Math.sin((i / 20) * PI * 2)]);
  put(g, slab([[-0.12, -0.62], [0.35, -0.66], [0.82, -0.55], [0.82, 0.55], [0.35, 0.66], [-0.12, 0.62], [-0.05, 0]], m.green, 0.78, 0.62, [oval(0.24, -0.31, 0.21), oval(0.24, 0.31, 0.21)], 4), 0, 0.62);
  put(g, rbox(0.3, 0.62, 0.95, m.green, 0.1), 0.7, 0.4);
  for (const z of [-0.31, 0.31]) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.03, 8, 24), m.white);
    t.rotation.x = PI / 2;
    put(g, t, 0.24, 0.79, z);
  }
  // panneau arrondi à panier debout
  const shape = new THREE.Shape();
  shape.moveTo(-0.62, 0.6);
  shape.lineTo(0.62, 0.6);
  shape.absarc(0, 0.98, 0.62, -0.25, PI + 0.25, false);
  shape.holes.push(new THREE.Path().absellipse(0, 1.14, 0.21, 0.25, 0, PI * 2, true));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 24 });
  geo.rotateY(-PI / 2);
  put(g, new THREE.Mesh(geo, m.green), 0.92);
  const t = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 26), m.white);
  t.rotation.y = PI / 2;
  t.scale.set(1, 1.16, 1);
  put(g, t, 0.74, 1.14, 0);
  for (const k of [-1, 1]) mark(g, logo(), 0.9, 0.45, [0.25, 0.42, k * 1.2], [0.1, 0, k]);
  mark(g, frogTex(BLUE), 0.6, 0.6, [1.42, 0.5, 0], [1, 0, 0]);
  put(g, new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), m.yellow), -0.05, 0.29, 0.25);
};

/** Volley — terrain flottant : cadre tubulaire jaune, poteaux verts, filet à bandeau bleu. */
const volley: Make = (g) => {
  const m = mats();
  const x = 5.4,
    z = 2.4;
  for (const k of [-1, 1]) {
    put(g, pipe([[-x, 0.05, k * z], [x, 0.05, k * z]], 0.2, m.yellow));
    put(g, pipe([[k * x, 0.05, -z], [k * x, 0.05, z]], 0.2, m.yellow));
    put(g, pipe([[0, 0.05, k * z], [0, 1.5, k * z]], 0.15, m.green));
    for (const d of [-1, 1]) {
      put(g, pipe([[d * 0.95, 0.1, k * z], [d * 0.08, 0.95, k * z]], 0.1, m.green));
      put(g, new THREE.Mesh(new THREE.SphereGeometry(0.235, 16, 12), m.blue), d * x, 0.05, k * z);
      mark(g, logo('#1f4fa8'), 0.7, 0.32, [d * 2.8, 0.05, k * (z + 0.2)], [0, 0, k]);
    }
  }
  put(g, pipe([[0, 0.05, -z], [0, 0.05, z]], 0.17, m.yellow));
  put(g, rbox(0.05, 0.16, 2 * z - 0.2, m.blue, 0.02), 0, 1.38);
  netting(g, 2 * z - 0.2, 0.85, [0, 0.88, 0], PI / 2);
  for (const d of [-1, 1]) mark(g, logo(), 0.34, 0.15, [d * 0.027, 1.38, 0], [d, 0, 0]);
};

/** Hand — tapis flottant en forme de main de grenouille. */
const hand: Make = (g) => {
  const m = mats();
  const y = 0.02;
  // paume, trois grands doigts et un pouce, tous à bouts ronds ; dessus jaune, chant vert
  const fingers: [number, number, number][] = [[1.38, -0.95, 0.44], [1.5, 0.12, 0.46], [1.05, 1.15, 0.44], [-0.35, 1.42, 0.4]];
  const layer = (mt: THREE.Material, grow: number, yy: number, h: number) => {
    const f = lathe([[0, 0], [0.86 + grow, 0], [0.9 + grow, h * 0.5], [0.86 + grow, h], [0, h]], mt, 36);
    f.scale.set(1.25, 1, 1);
    put(g, f, -0.62, yy - h / 2, -0.18);
    for (const [x, z, r] of fingers) {
      put(g, sweep([st([-0.5, yy, -0.1], 0.62 + 2 * grow, h), st([x * 0.6 - 0.15, yy, z * 0.65], 0.34 + 2 * grow, h), st([x, yy, z], 0.4 + 2 * grow, h)], mt, { n: 4, seg: 10, round: 0.02 }));
      put(g, lathe([[0, 0], [r + grow - 0.03, 0], [r + grow, h * 0.5], [r + grow - 0.03, h], [0, h]], mt, 26), x, yy - h / 2, z);
    }
  };
  layer(m.green, 0, y - 0.01, 0.1);
  layer(m.yellow, -0.075, y + 0.028, 0.06);
  mark(g, logo('#1f4fa8'), 1.1, 0.55, [-0.75, 0.085, -0.18], [0, 1, 0], [1, 0, 0]);
};


export const STANDALONE: Record<string, Make> = {
  'bouncer-xxl': bouncer,
  doublerocker: doubleRocker,
  'icetower-xxl': iceTower,
  matchballarena: arena,
  multiclimb: multiClimb,
  pologoal: poloGoal,
  rodeosplash: rodeo,
  speedslide: speedSlide,
  stepslide: stepSlide,
  triplescore: tripleScore,
  volley,
  hand,
};
