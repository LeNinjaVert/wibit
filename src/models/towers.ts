import * as THREE from 'three';
import type { ModuleSpec } from '../core/types';
import { profile, rbox } from './builders';
import { arcPath, arcStations } from './connectors';
import { BLUE, TOP, Y0, arrowTex, bar, chevTex, extrudeX, frogTex, grip, hull, lathe, logo, mark, mats, mound, numTex, pad, pads, pipe, put, slab, smooth, sweep, type G, type P3, type Station } from './kit';

/* Grands modules : tours, arches, balançoires, toboggans, gamme MatchTrack — d'après leurs rendus officiels. */

type Make = (g: G, s: ModuleSpec) => void;
const PI = Math.PI;
const st = (p: P3, w: number, h: number): Station => ({ p, w, h });
type XY = [number, number];

/** Rampe extrudée dans une direction quelconque : profil (distance, y), largeur, orientation ry (0 = +x). */
function ramp(g: G, pts: XY[], w: number, m: THREE.Material, ry = 0, x = 0, z = 0, bevel = 0.06) {
  const p = new THREE.Group();
  put(p, profile(pts, w, m, bevel));
  p.rotation.y = -ry;
  put(g, p, x, 0, z);
  return p;
}
/** Corde à nœuds. */
function rope(g: G, a: P3, b: P3, n = 6) {
  const m = mats();
  put(g, pipe([a, b], 0.022, m.dark));
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1);
    put(g, new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), m.blue), a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  }
}
/** Arche dans le plan vertical (x, y) : demi-ellipse, z constant. */
const archX = (x0: number, x1: number, y0: number, h: number, z: number, w: number, th: number, n = 22, pow = 1): Station[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = PI - (PI * i) / n;
    const c = Math.cos(t),
      s = Math.sin(t);
    return st([(x0 + x1) / 2 + ((x1 - x0) / 2) * Math.sign(c) * Math.abs(c) ** pow, y0 + (h - th / 2 - y0) * Math.max(0, s) ** pow, z], w, th);
  });
/** Arche dans le plan (z, y), x constant. */
const archZ = (z0: number, z1: number, y0: number, h: number, x: number, w: number, th: number, n = 22, pow = 1): Station[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = PI - (PI * i) / n;
    const c = Math.cos(t),
      s = Math.sin(t);
    return st([x, y0 + (h - th / 2 - y0) * Math.max(0, s) ** pow, (z0 + z1) / 2 + ((z1 - z0) / 2) * Math.sign(c) * Math.abs(c) ** pow], w, th);
  });
const SX: P3 = [1, 0, 0],
  SZ: P3 = [0, 0, 1];

// ---------------------------------------------------------------- tours et arches

/** ActionTower XXL — tour en croix : trois rampes, une aile en surplomb, plateforme verte. */
const towerXXL: Make = (g) => {
  const m = mats();
  const H = 3;
  const c = 1.25;
  put(g, rbox(2 * c, H - Y0, 2 * c, m.green, 0.1), 0, (H + Y0) / 2);
  const run = 2.75; // longueur de rampe au sol
  const th = Math.atan2(H - TOP, run);
  for (const [ry, k] of [[0, 1], [PI, 2]] as XY[]) {
    ramp(g, [[c - 0.1, Y0], [c - 0.1, H], [c + 0.05, H], [c + run, TOP], [c + run, Y0]], 2.1, m.yellow, ry);
    const d = ry ? -1 : 1;
    pad(g, d * 4.25, 0, ry, 2.1, 0.62);
    // deux cordes à nœuds, numéros, prises
    for (const z of [-0.55, 0.55]) rope(g, [d * (c + 0.02), H + 0.05, z], [d * (c + run - 0.15), TOP + 0.2, z], 7);
    for (let i = 0; i < 6; i++) {
      const t = 0.14 + i * 0.13;
      grip(g, [d * (c + run * t), H - (H - TOP) * t + 0.05, i % 2 ? 0.2 : -0.2], [d * Math.sin(th), Math.cos(th), 0], 1.1);
    }
    mark(g, numTex(k), 0.55, 0.55, [d * (c + run * 0.86), H - (H - TOP) * 0.86 + 0.05, 0], [d * Math.sin(th), Math.cos(th), 0]);
    for (const z of [-1, 1]) mark(g, logo(), 1.1, 0.55, [d * (c + 0.75), 0.75, z * 1.06], [0, 0, z]);
  }
  // rampe latérale vers la connexion c (−z)
  ramp(g, [[c - 0.1, Y0], [c - 0.1, H], [c + 0.05, H], [3.3, TOP], [3.3, Y0]], 2.1, m.yellow, -PI / 2);
  pad(g, 0, -3.5, -PI / 2, 2.1, 0.62);
  for (let i = 0; i < 5; i++) {
    const t = 0.14 + i * 0.17;
    const b = rbox(1.5, 0.12, 0.16, m.yellow, 0.05);
    put(g, b, 0, H - (H - TOP) * t + 0.03, -(c + 0.05 + 2.0 * t));
  }
  // aile de saut (+z) : flanc vert évasé, surplomb jaune, prises blanches
  put(g, extrudeX([[c - 0.1, Y0], [2.3, Y0], [2.35, 0.9], [2.1, 1.7], [c - 0.1, 2.3]], 2.0, m.green, 0.07));
  put(g, extrudeX([[c - 0.1, 2.05], [2.2, 1.75], [3.3, 2.2], [3.72, 2.55], [3.72, 2.84], [3.55, 2.98], [c - 0.1, 2.98]], 2.2, m.yellow, 0.08));
  for (let i = 0; i < 6; i++) grip(g, [-0.7 + (i % 3) * 0.7, 0.45 + Math.floor(i / 3) * 0.6, 2.42 - Math.floor(i / 3) * 0.1], [0, 0, 1], 1.1);
  mark(g, frogTex(BLUE), 0.9, 0.9, [0, 3.0, 2.5], [0, 1, 0], [0, 0, -1]);
  mark(g, logo(), 1.5, 0.75, [0, 3.0, 0], [0, 1, 0], [-1, 0, 0]);
};

const highBars: Make = (g) => {
  const m = mats();
  // cadre jaune au sol, trois arches vertes de hauteurs différentes, une barre haute par couloir
  for (const x of [-1.0, 1.0]) put(g, pipe([[x, 0.05, -1.45], [x, 0.05, 1.45]], 0.19, m.yellow));
  const A: [number, number][] = [[-1.32, 1.95], [0, 2.4], [1.32, 1.4]];
  for (const [z, h] of A) {
    put(g, pipe([[-1.0, 0.04, z], [1.0, 0.04, z]], 0.17, m.yellow));
    put(g, sweep(archX(-0.85, 0.85, 0.15, h, z, 0.42, 0.42, 20, 0.75), m.green, { side: SZ, n: 2.6, seg: 14 }));
  }
  put(g, pipe([[0, 1.92, -1.32], [0, 1.98, 0]], 0.035, m.yellow));
  put(g, pipe([[0, 1.36, 0], [0, 1.36, 1.32]], 0.035, m.yellow));
  for (const [z, y] of [[-1.32, 1.9], [0, 1.98], [0, 1.36], [1.32, 1.36]]) put(g, rbox(0.14, 0.1, 0.1, m.green, 0.03), 0, y, z);
  pads(g, 3, 2, 0.5);
  mark(g, frogTex(BLUE), 0.45, 0.45, [0, 1.18, 1.54], [0, 0, 1]);
};

/** Ledge — grand cylindre vert à contourner sur une corniche jaune. */
const ledge: Make = (g) => {
  const m = mats();
  put(g, lathe([[0, 0], [1.42, 0], [1.38, 1.5], [1.36, 2.55], [1.26, 2.68], [0, 2.7]], m.green, 44));
  put(g, lathe([[1.3, Y0], [1.86, Y0], [1.95, 0], [1.93, 0.22], [1.8, 0.34], [1.3, 0.36]], m.yellow, 44));
  // corniche qui monte par paliers d'un côté
  const pts = Array.from({ length: 19 }, (_, i) => {
    const t = i / 18;
    const a = PI * (0.18 + 0.64 * t);
    const lift = Math.sin(PI * Math.min(1, Math.max(0, (t - 0.05) / 0.9))) ** 0.6;
    const yT = 0.36 + 0.55 * Math.round(lift * 3) / 3;
    return st([1.62 * Math.cos(a), (Y0 + yT) / 2, 1.62 * Math.sin(a)], 0.62, yT - Y0);
  });
  put(g, sweep(smooth(pts, 3), m.yellow, { n: 4 }));
  for (const d of [-1, 1]) put(g, rbox(0.7, 0.28, 1.9, m.green, 0.1), d * 1.5, 0.02);
  pads(g, 4.5, 2, 0.55);
  mark(g, frogTex(BLUE), 1.5, 1.5, [0, 2.7, 0], [0, 1, 0], [-1, 0, 0]);
  for (const a of [0.63, 2.5, 4.4]) mark(g, logo(), 1.05, 0.52, [Math.cos(a) * 1.4, 1.75, Math.sin(a) * 1.4], [Math.cos(a), 0, Math.sin(a)]);
};

/** LevelPass — deux arches parallèles, basse et haute, reliées par un fond jaune. */
const levelPass: Make = (g) => {
  const m = mats();
  for (const [z, h, k] of [[1.15, 1.95, 1], [-1.15, 2.4, -1]] as [number, number, number][]) {
    put(g, sweep(archX(-2.35, 2.35, 0.05, h, z, 0.78, 0.8, 26, 0.85), m.green, { side: SZ, n: 3 }));
    // face intérieure jaune avec tirets blancs
    put(g, sweep(archX(-2.3, 2.3, 0.05, h - 0.02, z - k * 0.28, 0.32, 0.72, 26, 0.85), m.yellow, { side: SZ, n: 4 }));
    for (let i = 3; i < 12; i++) {
      const t = PI - (PI * i) / 14;
      const y = 0.05 + (h - 0.42) * Math.sin(t) ** 0.85,
        x = 2.3 * Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.85;
      const d = bar(0.24, 0.05, 0.012, m.white);
      d.rotation.z = -Math.cos(t) * 0.9;
      put(g, d, x, y, z - k * 0.446);
    }
    mark(g, logo(), 1.1, 0.55, [-1.2 * k, h * 0.74, z + k * 0.4], [0, 0, k]);
  }
  for (const d of [-1, 1]) {
    ramp(g, [[1.2, Y0], [1.3, 0.55], [1.55, 0.6], [2.45, TOP], [2.45, Y0]], 1.9, m.yellow, d > 0 ? 0 : PI);
    mark(g, logo(), 0.9, 0.45, [d * 2.0, 0.44, 0], [d * 0.42, 1, 0]);
  }
  pads(g, 6, 2, 0.6);
  for (const d of [-1, 1]) grip(g, [d * 0.7, 1.95, -0.72], [0, 0, 1], 1.4);
};

/** Level R-Connect — virage avec un cadre haut à enjamber, bandeau jaune à mains bleues. */
const levelR: Make = (g, s) => {
  const m = mats();
  put(g, sweep(arcStations(s, 0.08, 0.92, 2.0, 0.32), m.green, { n: 6 }));
  put(g, sweep(arcStations(s, 0.1, 0.9, 1.3, 0.1, 0.2, 20, -0.1), m.yellow, { n: 5 }));
  // muret intérieur bombé
  put(g, sweep(Array.from({ length: 17 }, (_, i) => {
    const t = 0.1 + (0.8 * i) / 16;
    const p = arcPath(s, t, -0.85);
    const h = 0.35 + 0.55 * Math.sin((PI * i) / 16) ** 0.7;
    return st([p[0], Y0 + h / 2, p[2]], 0.42, h);
  }), m.green, { n: 3 }));
  // cadre extérieur : montants, linteau vert, bandeau jaune
  const at = (t: number, y: number, off = 0.78): P3 => {
    const p = arcPath(s, t, off);
    return [p[0], y, p[2]];
  };
  for (const t of [0.12, 0.88]) put(g, sweep([st(at(t, 0.05), 0.62, 0.46), st(at(t, 1.2), 0.56, 0.42), st(at(t, 2.3), 0.52, 0.42)], m.green, { side: SX, n: 3 }));
  put(g, sweep(Array.from({ length: 17 }, (_, i) => st(at(0.1 + (0.8 * i) / 16, 2.28), 0.42, 0.4)), m.green, { n: 3 }));
  put(g, sweep(Array.from({ length: 15 }, (_, i) => st(at(0.14 + (0.72 * i) / 14, 1.88, 0.74), 0.26, 0.5)), m.yellow, { n: 5 }));
  for (const t of [0.25, 0.42, 0.58, 0.75]) {
    const p = arcPath(s, t, 0.6),
      q = arcPath(s, t, -0.4);
    mark(g, frogTex(BLUE), 0.32, 0.32, [p[0], 1.88, p[2]], [q[0] - p[0], 0, q[2] - p[2]]);
  }
  const p = arcPath(s, 0.5, -1.13),
    q = arcPath(s, 0.5, -2.07);
  mark(g, logo(), 0.9, 0.45, [p[0], 0.42, p[2]], [q[0] - p[0], 0, q[2] - p[2]]);
  pad(g, -2.48, s.ports[0].z, PI);
  pad(g, s.ports[1].x, -s.W / 2 + 0.27, -PI / 2);
};

/** Parcour L-Connect — virage à murs verts percés de passages, poignées blanches. */
const parcourL: Make = (g, s) => {
  const m = mats();
  put(g, sweep(arcStations(s, 0.08, 0.92, 2.0, 0.3), m.green, { n: 6 }));
  put(g, sweep(arcStations(s, 0.1, 0.9, 1.72, 0.08, 0.18), m.yellow, { n: 5 }));
  const wall = (t0: number, t1: number, off: number, y0: (u: number) => number, y1: (u: number) => number) =>
    put(g, sweep(Array.from({ length: 13 }, (_, i) => {
      const u = i / 12;
      const p = arcPath(s, t0 + (t1 - t0) * u, off);
      const a = y0(u),
        b = y1(u);
      return st([p[0], (a + b) / 2, p[2]], 0.38, b - a);
    }), m.green, { n: 3.2, round: 0.12 }));
  // deux pans : le premier côté intérieur, le second côté extérieur ; un passage en arche dans chacun
  const gap = (u: number) => (Math.abs(u - 0.5) < 0.17 ? 0.75 + 0.2 * Math.cos((u - 0.5) * 9) : 0.0);
  wall(0.08, 0.52, -0.35, gap, (u) => 1.95 - 0.35 * Math.sin(PI * u) + 0.3 * Math.max(0, 1 - u * 5));
  wall(0.5, 0.92, 0.35, gap, (u) => 1.85 + 0.38 * u);
  const c0 = arcPath(s, 0.51, -0.45),
    c1 = arcPath(s, 0.51, 0.75);
  put(g, sweep([st([c0[0], 0.95, c0[2]], 0.36, 1.85), st([c1[0], 0.95, c1[2]], 0.36, 1.85)], m.green, { n: 3 }));
  for (const [t0, off, k] of [[0.08, -0.35, -1], [0.5, 0.35, -1]] as [number, number, number][])
    for (const u of [0.08, 0.2, 0.32, 0.68, 0.8, 0.92]) {
      const p = arcPath(s, t0 + 0.42 * u, off + k * 0.2),
        q = arcPath(s, t0 + 0.42 * u, off + k * 1.2);
      grip(g, [p[0], 1.3 + u * 0.2, p[2]], [q[0] - p[0], 0, q[2] - p[2]], 0.9);
      if (u === 0.32 || u === 0.68) mark(g, frogTex(BLUE), 0.42, 0.42, [p[0], 1.62, p[2]], [q[0] - p[0], 0, q[2] - p[2]]);
    }
  pad(g, -2.48, s.ports[0].z, PI);
  pad(g, s.ports[1].x, -s.W / 2 + 0.27, -PI / 2);
};

/** CornerSwing — haute potence verte dans un virage, corde pour passer d'un quai à l'autre. */
const cornerSwing: Make = (g, s) => {
  const m = mats();
  // deux quais et un bord intérieur continu
  for (const [a, b] of [[0.08, 0.3], [0.7, 0.92]]) {
    put(g, sweep(arcStations(s, a, b, 2, 0.32, 0.03, 8), m.green, { n: 6 }));
    put(g, sweep(arcStations(s, a + 0.02, b - 0.02, 1.5, 0.3, 0.16, 8), m.yellow, { n: 5 }));
  }
  put(g, sweep(arcStations(s, 0.1, 0.9, 0.7, 0.5, 0.1, 20, 0.95), m.green, { n: 3 }));
  // haute paroi courbe percée de deux fenêtres, plus étroite vers le haut, coiffée d'une casquette
  const at = (t: number, off: number, y: number): P3 => {
    const p = arcPath(s, t, off);
    return [p[0], y, p[2]];
  };
  const wall = (t0: number, t1: number, y0: number, y1: number, off: number, th = 0.62, n = 12) =>
    put(g, sweep(Array.from({ length: n + 1 }, (_, i) => st(at(t0 + ((t1 - t0) * i) / n, off, (y0 + y1) / 2), th, y1 - y0)), m.green, { n: 3.4, round: 0.14 }));
  wall(0.2, 0.8, 0.0, 1.75, 0.95, 0.72);
  wall(0.43, 0.57, 1.4, 3.2, 0.95);
  for (const k of [-1, 1]) {
    const t = 0.5 + k * 0.23;
    put(g, sweep([st(at(t, 0.95, 1.4), 0.62, 0.7), st(at(0.5 + k * 0.2, 0.95, 3.1), 0.6, 0.6)], m.green, { side: k < 0 ? [0.5, 0, 0.86] : [0.86, 0, 0.5], n: 3 }));
  }
  wall(0.27, 0.73, 2.75, 4.15, 0.95, 0.66);
  put(g, sweep(Array.from({ length: 13 }, (_, i) => {
    const u = -1 + i / 6;
    return st(at(0.5 + u * 0.24, 0.55 + 0.1 * u * u, 4.18 + 0.12 * u * u), 1.25, 0.36);
  }), m.green, { n: 3 }));
  put(g, sweep([st(at(0.5, 0.4, 4.2), 0.9, 0.34), st(at(0.5, -0.6, 4.2), 0.6, 0.3)], m.green, { n: 3 }));
  const r0 = at(0.5, -0.45, 4.0);
  rope(g, r0, [r0[0], 1.1, r0[2]], 5);
  put(g, pipe([[r0[0] - 0.2, 1.1, r0[2] - 0.2], [r0[0] + 0.2, 1.1, r0[2] + 0.2]], 0.05, m.yellow));
  for (const [t, y] of [[0.3, 0.42], [0.7, 0.42]]) {
    const p = arcPath(s, t, 0);
    put(g, rbox(0.7, 0.35, 0.7, m.yellow, 0.12), p[0], y, p[2]);
  }
  const l = arcPath(s, 0.5, 1.28);
  mark(g, logo(), 1.2, 0.6, [l[0], 3.45, l[2]], [1, 0, 1]);
  mark(g, frogTex(BLUE), 0.9, 0.9, [l[0] + 0.02, 1.0, l[2] + 0.02], [1, 0, 1]);
  pad(g, -2.48, s.ports[0].z, PI);
  pad(g, s.ports[1].x, -s.W / 2 + 0.27, -PI / 2);
};

const matchball: Make = (g) => {
  const m = mats();
  put(g, sweep(archX(-2.3, 2.3, 0.05, 3.2, 0, 0.6, 0.6, 26, 0.6), m.green, { side: SZ, n: 2.4 }));
  // deux bras courbes autour, dessus jaune
  for (const k of [-1, 1]) {
    const arm = (w: number, h: number, y: number) => Array.from({ length: 15 }, (_, i) => {
      const a = PI * (0.13 + (0.68 * i) / 14);
      return st([2.35 * Math.cos(a) * k, y, 1.7 * Math.sin(a) * k], w, h);
    });
    put(g, sweep(arm(0.62, 0.62, 0.17), m.green, { n: 3 }));
    put(g, sweep(arm(0.42, 0.1, 0.49), m.yellow, { n: 4 }));
    mark(g, logo(), 0.7, 0.35, [-0.35 * k, 0.2, k * 2.0], [0, 0, k]);
    put(g, rbox(0.75, 0.3, 1.9, m.yellow, 0.1), k * 2.15, 0.05);
  }
  put(g, sweep(smooth([st([-2, 0.05, 0], 1.2, 0.32), st([-0.6, 0.05, 0], 0.7, 0.32), st([0, 0.05, 0], 0.95, 0.32), st([0.6, 0.05, 0], 0.7, 0.32), st([2, 0.05, 0], 1.2, 0.32)], 5), m.yellow, { n: 4 }));
  mark(g, frogTex(BLUE), 0.55, 0.55, [0, 0.22, 0], [0, 1, 0], [-1, 0, 0]);
  put(g, pipe([[0, 2.65, 0], [0, 1.3, 0]], 0.02, m.dark));
  put(g, new THREE.Mesh(new THREE.SphereGeometry(0.38, 22, 16), m.yellow), 0, 1.0);
  pads(g, 6, 2, 0.6);
  for (const k of [-1, 1]) mark(g, frogTex(BLUE), 0.42, 0.42, [2.12, 1.55, k * 0.32], [0, 0, k]);
};

/** MonkeyBars — tunnel jaune ajouré, arceaux verts, poignées suspendues. */
const monkeyBars: Make = (g) => {
  const m = mats();
  const zw = 1.62;
  // voûte jaune
  const band: XY[] = [];
  const A0 = 0.86;
  for (let i = 0; i <= 18; i++) {
    const a = A0 + ((PI - 2 * A0) * i) / 18;
    band.push([Math.cos(a) * (zw + 0.12), 0.2 + 1.88 * Math.sin(a)]);
  }
  for (let i = 18; i >= 0; i--) {
    const a = A0 + ((PI - 2 * A0) * i) / 18;
    band.push([Math.cos(a) * (zw - 0.2), 0.18 + 1.6 * Math.sin(a)]);
  }
  put(g, extrudeX(band, 4.4, m.yellow, 0.05));
  for (const k of [-1, 1]) {
    put(g, sweep(archZ(-zw, zw, 0.0, 2.12, k * 1.95, 0.72, 0.5, 26, 0.75), m.yellow, { side: SX, n: 3 }));
    put(g, sweep(archZ(-zw, zw, 0.0, 2.08, k * 2.32, 0.42, 0.52, 26, 0.75), m.green, { side: SX, n: 3 }));
    put(g, pipe([[-2.1, 0.16, k * zw], [2.1, 0.16, k * zw]], 0.27, m.yellow));
    put(g, pipe([[-1.9, 1.18, k * (zw + 0.02)], [1.9, 1.18, k * (zw + 0.02)]], 0.16, m.yellow));
    put(g, rbox(1.25, 0.3, 2.7, m.green, 0.12), k * 1.95, 0.05);
    mark(g, frogTex(BLUE), 0.5, 0.5, [0, 1.5, k * 1.42], [0, 0.55, k]);
  }
  for (const x of [-1.3, -0.45, 0.45, 1.3])
    for (const z of [-0.42, 0.42]) {
      put(g, bar(0.03, 0.35, 0.03, m.dark), x, 1.62, z);
      put(g, rbox(0.12, 0.2, 0.34, m.yellow, 0.05), x, 1.42, z);
    }
  pads(g, 6, 2, 0.6);
};

/** Peak — paroi jaune en coquille, sentier vert en travers. */
const peak: Make = (g) => {
  const m = mats();
  const a = mound(1.95, 2.72, 0.95, m.yellow, 40, 2.3);
  a.rotation.x = -0.1;
  put(g, a, 0, Y0, -0.35);
  put(g, mound(2.0, 1.15, 1.2, m.yellow, 40, 2.4), 0, Y0, 0.32);
  // sentier : épouse le bord de la bosse basse
  const pts = Array.from({ length: 21 }, (_, i) => {
    const u = -1 + (2 * i) / 20;
    return st([u * 1.98, 0.2 + 0.86 * Math.sqrt(Math.max(0, 1 - u * u)) ** 0.8, 0.62 - 0.05 * (1 - u * u)], 0.16, 0.1);
  });
  put(g, sweep(pts, m.green, { n: 3, seg: 10 }));
  for (const d of [-1, 1]) put(g, hull([[d > 0 ? 1.4 : -2.5, 2, Y0, TOP], [d > 0 ? 2.5 : -1.4, 2, Y0, TOP]], m.green, { n: 6 }));
  pads(g, 6, 2, 0.6);
  mark(g, frogTex(BLUE), 0.85, 0.85, [0, 1.85, 0.5], [0, 0.42, 1]);
  mark(g, frogTex(BLUE), 0.85, 0.85, [0, 1.6, -1.18], [0, 0.35, -1]);
};

const slope: Make = (g) => {
  const m = mats();
  const n = 5,
    w = 1.94;
  const pr: XY[] = [[-1.05, Y0], [-0.98, 0.3], [-0.68, 1.02], [-0.38, 1.36], [-0.05, 1.45], [0.25, 1.26], [0.85, 0.62], [1.4, 0.0], [1.42, Y0]];
  const round = [pr[0], ...smooth(pr.slice(1, -1).map(([x, y]) => st([x, y, 0], 1, 1)), 4).map((q) => [q.p[0], q.p[1]] as XY), pr[pr.length - 1]];
  for (let i = 0; i < n; i++) put(g, profile(round, w / n + 0.015, m.yellow, 0.07), 0, 0, -w / 2 + (w / n) * (i + 0.5));
  pad(g, -1.18, 0, PI, 1.95, 0.62);
  mark(g, arrowTex(), 0.3, 0.9, [0.78, 0.82, 0], [0.74, 0.68, 0], [-1, 0, 0]);
  for (const k of [-1, 1]) mark(g, frogTex(BLUE), 0.75, 0.75, [0.05, 0.55, k * 0.98], [0, 0, k]);
  grip(g, [-0.2, 1.5, 0], [0, 1, 0]);
};

/** Spin — grosse base jaune, mât pâle et bulbe vert. */
const spin: Make = (g) => {
  const m = mats();
  put(g, lathe([[0, Y0], [1.6, Y0], [1.9, 0.0], [1.98, 0.22], [1.85, 0.48], [1.4, 0.72], [0.8, 0.88], [0.45, 1.05], [0.32, 1.35], [0.29, 2.6], [0.32, 2.86], [0, 2.86]], m.yellow, 48));
  put(g, lathe([[0, 2.84], [0.32, 2.84], [0.34, 2.9], [0, 2.92]], m.blue, 28));
  put(g, lathe([[0, 2.9], [0.32, 2.9], [0.46, 3.2], [0.52, 3.5], [0.44, 3.8], [0.25, 3.96], [0, 4.0]], m.green, 32));
  for (const d of [-1, 1]) put(g, rbox(1.0, 0.28, 1.95, m.green, 0.1), d * 2.0, 0.02);
  pads(g, 6, 2, 0.6);
  mark(g, logo(), 1.0, 0.5, [0.95, 0.62, 1.42], [0.45, 0.85, 0.7]);
  mark(g, frogTex(BLUE), 0.42, 0.42, [-0.3, 3.42, 0.43], [-0.6, 0, 1]);
};

/** SpringBoard — deux escaliers de boudins jaunes, deux plongeoirs. */
const springboard: Make = (g) => {
  const m = mats();
  const stairs = (p: G, L0: number, L1: number, H: number, w: number, n: number) => {
    put(p, profile([[L0, Y0], [L0, TOP], [L1, H - 0.25], [L1 + 1.5, H - 0.25], [L1 + 1.35, Y0]], w, m.green, 0.06));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = L0 + 0.12 + (L1 - L0) * t,
        y = TOP + (H - 0.3 - TOP) * t;
      put(p, sweep([st([x, y + 0.03, -w / 2 + 0.1], 0.5, 0.4), st([x, y + 0.03, w / 2 - 0.1], 0.5, 0.4)], m.yellow, { n: 2.4, seg: 14, round: 0.06 }));
    }
    put(p, rbox(1.5, 0.3, w + 0.06, m.green, 0.1), L1 + 0.75, H - 0.4);
    // plongeoir : nez vert à dessus jaune
    put(p, hull([[L1 + 0.75, w * 0.8, H - 0.5, H - 0.1], [L1 + 1.4, w * 0.84, H - 0.52, H - 0.06], [L1 + 2.1, w * 0.78, H - 0.42, H - 0.04]], m.green, { n: 3 }));
    put(p, hull([[L1 + 0.8, w * 0.66, H - 0.14, H - 0.04], [L1 + 1.4, w * 0.72, H - 0.12, H], [L1 + 2.02, w * 0.64, H - 0.12, H + 0.02]], m.yellow, { n: 4 }));
  };
  const a = new THREE.Group();
  stairs(a, -2.4, 0.7, 3.2, 2.2, 7);
  mark(a, numTex(1), 0.34, 0.34, [2.4, 3.22, 0], [0, 1, 0], [-1, 0, 0]);
  for (const k of [-1, 1]) mark(a, logo(), 1.1, 0.55, [1.2, 1.4, k * 1.11], [0, 0, k]);
  put(g, a, 0.1, 0, 0);
  const b = new THREE.Group();
  stairs(b, -1.3, 0.55, 2.0, 1.5, 4);
  mark(b, numTex(2), 0.32, 0.32, [2.1, 2.02, 0], [0, 1, 0], [-1, 0, 0]);
  b.rotation.y = -PI / 2;
  put(g, b, 1.35, 0, 0.6);
  pad(g, -2.7, 0, PI, 2.1, 0.6);
};

/** Swing — deux chevalets verts, poutre bleue, cordes et punching-balls jaunes. */
const swing: Make = (g) => {
  const m = mats();
  for (const k of [-1, 1]) {
    put(g, pipe([[-2.4, 0.04, k * 0.86], [2.4, 0.04, k * 0.86]], 0.15, m.green));
    for (const d of [-1, 1]) put(g, pipe([[d * 1.65, 0.05, k * 0.86], [d * 0.22, 2.95, k * 0.62]], 0.19, m.green));
    // sac jaune suspendu, bout bleu à main
    put(g, sweep([st([-0.05, 2.75, k * 0.6], 0.36, 0.3), st([-0.05, 1.5, k * 0.52], 0.34, 0.26), st([-0.05, 0.75, k * 0.48], 0.3, 0.24)], m.yellow, { side: SX, n: 3 }));
    mark(g, frogTex(BLUE), 0.32, 0.32, [-0.05, 1.7, k * 0.68], [0, 0, k]);
    pad(g, k * 2.7, 0, k > 0 ? 0 : PI, 2, 0.6);
    put(g, slab([[k * 2.45, -0.8], [k * 1.45, -0.8], [k * 1.2, -0.35], [k * 1.5, 0], [k * 1.2, 0.35], [k * 1.45, 0.8], [k * 2.45, 0.8]].map((p) => p as XY).sort(() => 0), m.yellow, TOP + 0.02, Y0 + 0.02, [], 0), 0, Y0 + 0.02);
  }
  put(g, sweep(smooth([st([0, 2.95, -0.78], 0.62, 0.3), st([0, 3.05, 0], 0.62, 0.34), st([0, 2.95, 0.78], 0.62, 0.3)], 5), m.blue, { side: SX, n: 3 }));
  for (const x of [-0.12, 0.16]) put(g, pipe([[x, 2.9, 0], [x + 0.1, 1.0, 0]], 0.018, m.dark));
  put(g, pipe([[0.1, 1.0, -0.22], [0.1, 1.0, 0.22]], 0.045, m.yellow));
  mark(g, logo(), 0.6, 0.3, [0.32, 3.05, 0], [1, 0.1, 0]);
  mark(g, logo(), 0.6, 0.3, [-0.32, 3.05, 0], [-1, 0.1, 0]);
};

// ---------------------------------------------------------------- toboggans et boucles

/** Wave — escalier jaune, plateforme, longue glissière à bosses entre deux joues vertes. */
const wave: Make = (g) => {
  const m = mats();
  const zS = -1.0,
    zG = 0.95;
  // escalier (côté −z) du plot vers la plateforme
  const stair = (t: number): P3 => [-3.9 + 3.0 * t, 0.12 + 2.05 * Math.sin((t * PI) / 2) ** 1.15, zS];
  put(g, sweep(Array.from({ length: 13 }, (_, i) => st(stair(i / 12), 1.5, 0.26)), m.yellow, { side: SZ, n: 5 }));
  for (let i = 1; i < 13; i++) {
    const p = stair(i / 13);
    const b = bar(0.05, 0.05, 1.0, m.yellowDark);
    put(g, b, p[0], p[1] + 0.14, zS);
  }
  for (const k of [-1, 1]) put(g, sweep(Array.from({ length: 13 }, (_, i) => {
    const p = stair(i / 12);
    return st([p[0], p[1] + 0.05, zS + k * 0.82], 0.3, 0.42);
  }), m.green, { side: SZ, n: 2.6 }));
  // plateforme haute commune, garde-corps
  put(g, rbox(1.5, 0.3, 3.9, m.green, 0.1), -0.55, 2.02);
  put(g, rbox(1.25, 0.05, 3.5, m.yellow, 0.02), -0.55, 2.19);
  for (const z of [-1.95, 1.95]) put(g, pipe([[-1.2, 2.32, z], [0.1, 2.32, z]], 0.15, m.green));
  put(g, pipe([[-1.22, 2.32, -0.1], [-1.22, 2.32, 1.95]], 0.15, m.green));
  // glissière à deux bosses
  const gl = (t: number): P3 => [0.0 + 4.55 * t, 2.12 - 2.0 * t ** 0.92 + 0.17 * Math.sin(t * PI * 3), zG];
  const N = 26;
  put(g, sweep(Array.from({ length: N + 1 }, (_, i) => st(gl(i / N), 1.7, 0.22)), m.yellow, { side: SZ, n: 6 }));
  for (const k of [-1, 1]) put(g, sweep(Array.from({ length: N - 1 }, (_, i) => {
    const p = gl(i / N);
    return st([p[0], p[1] + 0.08, zG + k * 0.95], 0.3, 0.44 - 0.22 * (i / N));
  }), m.green, { side: SZ, n: 2.6 }));
  mark(g, arrowTex(), 0.34, 1.0, [1.1, 1.72, zG], [0.4, 1, 0], [-1, 0, 0]);
  mark(g, logo(), 0.9, 0.45, [3.55, 0.6, zG], [0.4, 1, 0], [-1, 0, 0]);
  // arches porteuses vertes et treillis bleu
  for (const [x0, x1, h, z] of [[-3.0, 0.2, 1.95, -1.95], [-1.3, 2.6, 1.7, 2.0]] as [number, number, number, number][]) {
    put(g, sweep(archX(x0, x1, 0.05, h, z, 0.36, 0.38, 20, 0.7), m.green, { side: SZ, n: 2.4, seg: 12 }));
    put(g, pipe([[x0 + 0.2, 0.05, z * 0.94], [x1 - 0.2, 0.05, z * 0.94]], 0.13, m.blue));
    const c = (x0 + x1) / 2;
    for (const d of [-0.8, 0, 0.8]) put(g, pipe([[c + d * 1.3, 0.05, z * 0.94], [c + d * 0.55, h * 0.84, z * 0.94]], 0.08, m.blue));
  }
  for (const x of [-1.05, 0.0]) for (const z of [-1.7, 0, 1.7]) put(g, pipe([[x, 0.0, z], [x, 1.95, z]], 0.12, m.blue));
  put(g, rbox(8.2, 0.24, 0.3, m.blue, 0.1), 0, 0, 0);
  put(g, rbox(0.9, 0.28, 1.9, m.green, 0.1), -3.75, 0.02, 0);
  pad(g, -4.42, 0, PI, 2, 0.56);
};

/** ActionLoop — grand anneau incliné : escalier d'un côté, glissière de l'autre. */
const actionLoop: Make = (g) => {
  const m = mats();
  const N = 44;
  const P = (a: number): P3 => [0.75 + 2.35 * Math.cos(a), 0.12 + 1.02 * (1 + Math.cos(a)), 2.15 * Math.sin(a)];
  put(g, sweep(Array.from({ length: N }, (_, i) => {
    const a = (i / N) * PI * 2;
    const p = P(a);
    const h = 0.55 + 0.75 * (1 + Math.cos(a)) * 0.5;
    return st([p[0], p[1] - h / 2 + 0.2, p[2]], 2.05, h);
  }), m.green, { closed: true, n: 3, seg: 22, vertical: true }));
  const lane = (a0: number, a1: number, w: number, lift: number, mt: THREE.Material, n = 18) => sweep(Array.from({ length: n + 1 }, (_, i) => {
    const p = P(a0 + ((a1 - a0) * i) / n);
    return st([p[0], p[1] + lift, p[2]], w, 0.12);
  }), mt, { n: 5, round: 0.03 });
  put(g, lane(PI * 0.12, PI * 0.9, 1.35, 0.19, m.yellow));
  put(g, lane(-PI * 0.12, -PI * 0.9, 1.35, 0.19, m.yellow));
  // marches de l'escalier (−z)
  for (let i = 0; i < 9; i++) {
    const a = -PI * (0.17 + 0.075 * i);
    const p = P(a);
    const b = rbox(0.16, 0.12, 1.15, m.yellow, 0.05);
    b.rotation.y = -a;
    b.rotation.order = 'YXZ';
    b.rotation.y = PI / 2 - a;
    put(g, b, p[0], p[1] + 0.29, p[2]);
  }
  put(g, slab(Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * PI * 2;
    return [3.1 + 0.75 * Math.cos(a), 1.0 * Math.sin(a)] as XY;
  }), m.green, 2.52, 2.2, [], 3), 0, 2.2);
  mark(g, logo(), 1.1, 0.55, [3.1, 2.53, 0], [0, 1, 0], [-1, 0, 0]);
  for (const a of [0.35, 0.55]) {
    const p = P(PI * a);
    mark(g, arrowTex(), 0.3, 0.85, [p[0], p[1] + 0.27, p[2]], [-0.35 * Math.sin(PI * a), 1, 0], [Math.sin(PI * a), 0, -Math.cos(PI * a)]);
  }
  put(g, rbox(1.6, 0.3, 2.0, m.green, 0.1), -2.9, 0.03);
  pad(g, -3.8, 0, PI, 2, 0.62);
};

/** Mountain — trois plateformes étagées, murs d'escalade verts, glissières jaunes de part et d'autre. */
const mountain: Make = (g) => {
  const m = mats();
  const blocks: { x: number; z: number; l: number; w: number; h: number; slide: number }[] = [
    { x: -2.9, z: 0, l: 3.0, w: 6.4, h: 2.4, slide: 0 },
    { x: 0.2, z: 0.4, l: 3.2, w: 3.6, h: 3.2, slide: 1 },
    { x: 3.6, z: -0.3, l: 3.3, w: 3.2, h: 4.0, slide: -1 },
  ];
  for (const b of blocks) {
    put(g, rbox(b.l, b.h - Y0 - 0.1, b.w, m.green, 0.06), b.x, (b.h + Y0) / 2 - 0.05, b.z);
    put(g, rbox(b.l + 0.04, 0.14, b.w + 0.04, m.yellow, 0.05), b.x, b.h - 0.06, b.z);
    for (let i = 1; i < 4; i++) put(g, bar(0.03, 0.012, b.w, m.yellowDark), b.x - b.l / 2 + (b.l * i) / 4, b.h + 0.014, b.z);
  }
  // murs d'escalade face aux deux connexions
  for (const z of [-2.5, 2.5]) {
    ramp(g, [[1.35, Y0], [1.35, 2.4], [1.5, 2.4], [3.4, TOP], [3.4, Y0]], 2.1, m.green, PI, -2.95, z);
    const th = Math.atan2(2.4 - TOP, 1.9);
    for (let i = 0; i < 6; i++) for (const k of [-0.45, 0.45]) {
      const t = 0.1 + i * 0.15;
      const h = rbox(0.24, 0.1, 0.42, m.greenDark, 0.04);
      h.rotation.z = th;
      put(g, h, -4.45 - 1.9 * t - 0.02, 2.4 - 2.22 * t + 0.03, z + k);
    }
    pad(g, -6.55, z, PI, 2.1, 0.6);
  }
  // glissières jaunes à rails verts
  const slide = (x: number, z: number, h: number, w: number, dir: number, run: number) => {
    const ry = dir > 0 ? PI / 2 : -PI / 2;
    ramp(g, [[-0.05, Y0], [-0.05, h - 0.04], [0.1, h - 0.04], [run, 0.12], [run, Y0]], w, m.yellow, ry, x, z, 0.04);
    const n = Math.round(w / 0.8);
    for (let i = 0; i <= n; i++) put(g, pipe([[x - w / 2 + (w * i) / n, h - 0.02, z], [x - w / 2 + (w * i) / n, 0.18, z + dir * (run - 0.05)]], 0.085, m.green));
    for (const k of [-1, 1]) {
      const wall = ramp(g, [[-0.05, Y0], [-0.05, h - 0.12], [run - 0.1, 0.05], [run - 0.1, Y0]], 0.1, m.green, ry, x + (k * w) / 2, z, 0.02);
      void wall;
    }
  };
  slide(-2.9, 3.2, 2.4, 2.9, 1, 1.25);
  slide(-2.9, -3.2, 2.4, 2.9, -1, 1.25);
  slide(0.2, 2.2, 3.2, 3.1, 1, 2.2);
  slide(3.6, -1.9, 4.0, 3.2, -1, 2.55);
  // grande glissière finale vers le large
  ramp(g, [[-0.05, Y0], [-0.05, 3.96], [0.1, 3.96], [1.6, 0.6], [1.6, Y0]], 2.7, m.yellow, 0, 5.2, -0.3, 0.05);
  for (const z of [-1.62, 1.02]) put(g, pipe([[5.25, 4.02, z], [6.8, 0.65, z]], 0.1, m.green));
  for (const [x, y, z, k] of [[0.2, 1.5, -1.42, -1], [3.6, 1.8, 1.32, 1]]) mark(g, logo(), 1.8, 0.9, [x, y, z], [0, 0, k]);
  mark(g, frogTex(BLUE), 1.4, 1.4, [3.6, 4.03, -0.3], [0, 1, 0], [-1, 0, 0]);
};

// ---------------------------------------------------------------- MatchTrack : deux couloirs face à face

/** Quais jaunes à chevrons aux quatre coins, plots de jonction, dalle verte centrale. */
function matchBase(g: G, L: number, W: number, len = 1.9, both = true) {
  const m = mats();
  for (const d of both ? [-1, 1] : [-1]) {
    put(g, rbox(1.5, 0.3, 2.0, m.green, 0.1), d * (L / 2 - 1.15), 0.03);
    pad(g, d * (L / 2 - 0.3), 0, d > 0 ? 0 : PI, 2.1, 0.6);
    for (const k of [-1, 1]) {
      const pts = [st([d * (L / 2 - 0.55), 0.05, k * (W / 2 - 0.42)], 0.75, 0.32), st([d * (L / 2 - 1.2), 0.08, k * (W / 2 - 0.55)], 0.9, 0.36), st([d * (L / 2 - len), 0.16, k * (W / 2 - 0.75)], 0.95, 0.5), st([d * (L / 2 - len - 0.5), 0.3, k * (W / 2 - 0.85)], 0.7, 0.6)];
      put(g, sweep(smooth(pts, 4), m.green, { n: 3.5 }));
      put(g, sweep(smooth(pts.map((q) => st([q.p[0], q.p[1] + q.h / 2, q.p[2]], q.w * 0.8, 0.08)), 4), m.yellow, { n: 4 }));
      mark(g, chevTex(2), 0.55, 0.65, [d * (L / 2 - 1.05), 0.315, k * (W / 2 - 0.52)], [0, 1, 0], [-d, 0, 0]);
    }
  }
}
const battleLogs: Make = (g) => {
  const m = mats();
  matchBase(g, 6, 4);
  put(g, sweep(archX(-1.75, 1.75, 0.0, 2.9, 0, 1.25, 0.72, 26, 0.75), m.green, { side: SZ, n: 3.4, seg: 22 }));
  put(g, rbox(4.0, 0.26, 1.3, m.green, 0.1), 0, 0);
  for (const x of [-0.8, 0, 0.8]) {
    const y = 1.55;
    put(g, pipe([[x, y, -1.25], [x, y, 1.25]], 0.25, m.yellow));
    for (const k of [-1, 1]) {
      mark(g, frogTex(BLUE), 0.3, 0.3, [x, y, k * 1.25], [0, 0, k]);
      put(g, bar(0.07, 0.75, 0.03, m.yellow), x, 1.95, k * 0.45);
    }
  }
  for (const k of [-1, 1]) mark(g, logo(), 0.8, 0.4, [-1.42, 1.35, k * 0.63], [0, 0, k]);
};
const gapJump: Make = (g) => {
  const m = mats();
  matchBase(g, 6, 4, 2.0);
  put(g, hull([[-2.0, 1.2, Y0, 0.3], [-1.5, 1.35, Y0, 1.2], [-0.8, 1.4, Y0, 1.55], [0.8, 1.4, Y0, 1.55], [1.5, 1.35, Y0, 1.2], [2.0, 1.2, Y0, 0.3]], m.green, { n: 3, seg: 24 }));
  for (const k of [-1, 1]) mark(g, logo(), 1.1, 0.55, [0, 0.85, k * 0.71], [0, 0.2, k]);
  mark(g, logo(), 1.2, 0.6, [0, 1.56, 0], [0, 1, 0], [-1, 0, 0]);
};
const hangShake: Make = (g) => {
  const m = mats();
  matchBase(g, 6, 4);
  const arch = (z: number, w: number, mt: THREE.Material, h = 2.2, th = 0.62) => put(g, sweep(archX(-1.95, 1.95, 0.0, h, z, w, th, 26, 0.72), mt, { side: SZ, n: 3.4 }));
  arch(0, 1.1, m.green);
  for (const k of [-1, 1]) {
    arch(k * 0.52, 0.16, m.yellow, 2.18, 0.58);
    for (let i = 0; i < 9; i++) {
      const t = PI - (PI * (i + 3)) / 14;
      const c = Math.cos(t),
        s = Math.sin(t);
      grip(g, [1.95 * Math.sign(c) * Math.abs(c) ** 0.72, (2.2 - 0.31) * s ** 0.72, k * 0.62], [0, 0, k], 1.1);
    }
    mark(g, frogTex(BLUE), 0.65, 0.65, [0, 0.72, k * 0.31], [0, 0, k]);
    mark(g, logo(), 0.6, 0.3, [-1.75, 0.9, k * 0.61], [0, 0, k]);
  }
  // panneau jaune sous l'arche
  put(g, profile([[-1.25, Y0], [-1.2, 0.6], [-0.85, 1.15], [0.85, 1.15], [1.2, 0.6], [1.25, Y0]], 0.55, m.yellow, 0.08));
};
const overClimb: Make = (g) => {
  const m = mats();
  const H = 3;
  // flancs verts, deux couloirs jaunes à barreaux, escalier vert au centre
  const pr: XY[] = [[-2.45, Y0], [-2.4, TOP], [-0.75, H], [0.75, H], [2.4, TOP], [2.45, Y0]];
  put(g, profile(pr, 4.2, m.green, 0.08));
  const lane: XY[] = [[-2.5, Y0], [-2.46, TOP + 0.06], [-0.75, H + 0.05], [0.75, H + 0.05], [2.46, TOP + 0.06], [2.5, Y0]];
  const th = Math.atan2(H - TOP, 1.65);
  for (const k of [-1, 1]) {
    put(g, profile(lane, 0.85, m.yellow, 0.04), 0, 0, k * 1.35);
    for (const d of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const t = 0.16 + i * 0.17;
        const b = rbox(0.13, 0.1, 0.72, m.yellow, 0.045);
        b.rotation.z = -d * th;
        put(g, b, d * (2.44 - 1.69 * t + 0.05), TOP + (H - TOP) * t + 0.08, k * 1.35);
      }
      mark(g, chevTex(1), 0.55, 0.34, [d * (2.44 - 1.69 * 0.92), TOP + (H - TOP) * 0.92 + 0.07, k * 1.35], [d * Math.sin(th), Math.cos(th), 0]);
      // pied évasé vers l'extérieur
      put(g, sweep([st([d * 2.35, 0.08, k * 1.5], 0.9, 0.34), st([d * 2.75, 0.03, k * 2.1], 0.75, 0.28)], m.yellow, { n: 3.5, round: 0.12 }));
      put(g, profile([[-2.2, Y0], [-0.6, H - 0.2], [0.6, H - 0.2], [2.2, Y0]], 0.4, m.green, 0.1), 0, 0, k * 2.05);
    }
    mark(g, logo(), 1.1, 0.55, [0, 1.1, k * 2.27], [0, 0, k]);
  }
  for (const d of [-1, 1]) {
    ramp(g, [[0.5, Y0], [0.5, 2.35], [1.35, 2.35], [1.45, 1.6], [2.0, 1.55], [2.1, 0.85], [2.6, 0.75], [2.7, Y0]], 1.55, m.green, d > 0 ? 0 : PI, 0, 0, 0.12);
    mark(g, logo(), 0.7, 0.35, [d * 2.2, 1.18, 0], [d, 0.12, 0]);
  }
  for (const d of [-1, 1]) pad(g, d * 2.72, 0, d > 0 ? 0 : PI, 2.0, 0.56);
};
const swingAround: Make = (g, s) => {
  const m = mats();
  const c = arcPath(s, 0.5, -0.1);
  for (const [t0, t1, a] of [[0.06, 0.4, 0], [0.6, 0.94, 1]]) {
    put(g, sweep(arcStations(s, t0, t1, 3.0, 0.34, 0.05, 8), m.green, { n: 5 }));
    put(g, sweep(arcStations(s, t0 + 0.02, t1 - 0.02, 2.6, 0.2, 0.18, 8), m.yellow, { n: 5 }));
    for (const off of [-0.95, 0.95]) {
      const tt = a ? 0.86 : 0.14;
      const p = arcPath(s, tt, off),
        q = arcPath(s, a ? tt - 0.05 : tt + 0.05, off);
      mark(g, chevTex(2), 0.5, 0.6, [p[0], 0.285, p[2]], [0, 1, 0], [q[0] - p[0], 0, q[2] - p[2]]);
      const e = arcPath(s, a ? 0.95 : 0.05, off * 1.75);
      put(g, sweep([st([p[0], 0.1, p[2]], 1.0, 0.36), st([e[0], 0.05, e[2]], 0.8, 0.3)], m.yellow, { n: 3.5, round: 0.12 }));
    }
    const l = arcPath(s, a ? 0.72 : 0.28);
    mark(g, logo(), 0.9, 0.45, [l[0], 0.29, l[2]], [0, 1, 0], [-1, 0, -1]);
  }
  // tour ovale au centre du virage
  const d = lathe([[0, Y0], [0.98, Y0], [1.02, 0.1], [0.95, 1.5], [0.98, 2.8], [0.9, 2.95], [0, 3.0]], m.green, 40);
  d.scale.set(1.3, 1, 0.92);
  d.rotation.y = PI / 4;
  put(g, d, c[0], 0, c[2]);
  mark(g, frogTex(BLUE), 1.2, 1.2, [c[0], 3.0, c[2]], [0, 1, 0], [-1, 0, -1]);
  mark(g, logo(), 0.9, 0.45, [c[0] + 0.7, 1.45, c[2] + 0.7], [1, 0, 1]);
  mark(g, chevTex(2), 0.6, 0.7, [c[0] - 0.68, 2.2, c[2] - 0.68], [-1, 0, -1], [1, 0, -1]);
  pad(g, -s.L / 2 + 0.3, s.ports[0].z, PI, 2.1, 0.6);
  pad(g, s.ports[1].x, -s.W / 2 + 0.3, -PI / 2, 2.1, 0.6);
};
/** EndRise — deux couloirs qui montent et se rejoignent au sommet, buzzer à l'arrivée. */
const endRise: Make = (g) => {
  const m = mats();
  const lane = (k: number, n = 22): P3[] => Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [-3.1 + 6.0 * t, 0.16 + 1.6 * Math.max(0, (t - 0.18) / 0.82) ** 0.9, k * (1.55 - 1.05 * Math.max(0, (t - 0.45) / 0.55) ** 1.4)];
  });
  for (const k of [-1, 1]) {
    const L = lane(k);
    put(g, sweep(L.map((p) => st([p[0], (p[1] + 0.12 + Y0) / 2, p[2]], 1.3, p[1] + 0.12 - Y0)), m.green, { vertical: true, n: 4 }));
    put(g, sweep(L.map((p) => st([p[0], p[1] + 0.13, p[2]], 1.05, 0.1)), m.yellow, { vertical: true, n: 5 }));
    for (const i of [6, 10, 14]) {
      const p = L[i];
      mark(g, chevTex(1), 0.6, 0.38, [p[0], p[1] + 0.2, p[2]], [-0.32, 1, 0], [1, 0, 0]);
    }
    mark(g, numTex(k > 0 ? 1 : 2), 0.42, 0.42, [-2.55, 0.35, k * 1.55], [0, 1, 0], [1, 0, 0]);
  }
  put(g, hull([[2.4, 2.4, Y0, 1.95], [3.1, 2.2, Y0, 2.05], [3.7, 1.7, Y0, 1.9]], m.green, { n: 3.5, seg: 24 }));
  put(g, hull([[2.2, 2.1, 1.75, 2.02], [3.1, 1.9, 1.85, 2.12], [3.6, 1.4, 1.75, 1.98]], m.yellow, { n: 4 }));
  mark(g, frogTex(BLUE), 0.8, 0.8, [3.05, 2.125, 0], [0, 1, 0], [1, 0, 0]);
  mark(g, logo(), 0.8, 0.4, [2.1, 1.9, 0.75], [-0.3, 1, 0], [1, 0, 0]);
  for (const k of [-1, 1]) mark(g, logo(), 1.1, 0.55, [1.4, 0.75, k * (1.95 - 0.3)], [0, 0, k]);
  put(g, rbox(1.2, 0.3, 2.2, m.green, 0.1), -2.95, 0.03);
  pad(g, -3.5, 0, PI, 2.1, 0.6);
};
const launchGate: Make = (g) => {
  const m = mats();
  put(g, sweep(archZ(-2.05, 2.05, 0.0, 2.4, 0, 1.15, 0.62, 26, 0.5), m.green, { side: SX, n: 3.4, seg: 22 }));
  put(g, sweep(archZ(-1.78, 1.78, 0.0, 2.12, 0, 0.85, 0.12, 26, 0.5), m.yellow, { side: SX, n: 5 }));
  put(g, rbox(2.0, 0.32, 3.9, m.green, 0.12), 0, 0.03);
  for (const k of [-1, 1]) {
    put(g, rbox(1.85, 0.08, 1.05, m.yellow, 0.035), 0, 0.2, k * 1.2);
    mark(g, chevTex(2), 0.6, 0.7, [-0.25, 0.245, k * 1.2], [0, 1, 0], [1, 0, 0]);
    mark(g, numTex(k > 0 ? 1 : 2), 0.45, 0.45, [0.5, 0.245, k * 1.2], [0, 1, 0], [1, 0, 0]);
    mark(g, logo(), 0.9, 0.45, [0, 1.2, k * 2.37], [0, 0, k]);
  }
  // dossier central arrondi
  put(g, hull([[-0.75, 0.9, Y0, 0.4], [-0.3, 1.2, Y0, 0.72], [0.35, 1.25, Y0, 0.72], [0.8, 0.95, Y0, 0.35]], m.green, { n: 2.6 }));
  put(g, rbox(0.5, 0.3, 0.6, m.greenDark, 0.12), -0.72, 0.42);
  for (const d of [-1, 1]) pad(g, d * 1.24, 0, d > 0 ? 0 : PI, 2, 0.5);
};

export const TOWERS: Record<string, Make> = {
  'actiontower-xxl': towerXXL,
  highbars: highBars,
  ledge,
  levelpass: levelPass,
  'level-r-connect': levelR,
  'parcour-l-connect': parcourL,
  cornerswing: cornerSwing,
  matchball,
  monkeybars: monkeyBars,
  peak,
  slope,
  spin,
  springboard,
  swing,
  wave,
  actionloop: actionLoop,
  mountain,
  battlelogs: battleLogs,
  gapjump: gapJump,
  hangshake: hangShake,
  overclimb: overClimb,
  swingaround: swingAround,
  endrise: endRise,
  launchgate: launchGate,
};
