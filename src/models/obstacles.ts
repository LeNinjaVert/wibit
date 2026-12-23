import * as THREE from 'three';
import type { ModuleSpec } from '../core/types';
import { profile, rbox } from './builders';
import { BLUE, TOP, Y0, arrowTex, bar, extrudeX, frogTex, hull, lathe, logo, mark, mats, numTex, pad, pads, pipe, put, skin, slab, smooth, stdBase, sweep, type G, type P3, type Station } from './kit';

/* Obstacles bas : poutres, haies, sauts, ponts, trampolines — d'après leurs rendus officiels. */

type Make = (g: G, s: ModuleSpec) => void;
const PI = Math.PI;
const st = (p: P3, w: number, h: number): Station => ({ p, w, h });
/** Normale d'un flanc en ±z légèrement incliné. */
const side = (k: number, tilt = 0): P3 => [0, tilt, k];

/** Boudin transversal bicolore (couleur, blanc, couleur, blanc, couleur) entre z = ±w/2. */
export function stripedLog(g: G, x: number, y: number, w: number, r: number, c: THREE.Material) {
  const m = mats();
  const q = w / 5;
  const seg = (z: number, len: number, mt: THREE.Material) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14, 1, false), mt);
    o.rotation.x = PI / 2;
    put(g, o, x, y, z);
  };
  seg(0, q * 1.6, c);
  for (const k of [-1, 1]) {
    seg(k * q * 1.2, q * 0.8, m.white);
    seg(k * q * 2.05, q * 0.9, c);
  }
}
/** Plot jaune incliné à main bleue (QuickJump). */
function jumpPad(g: G, x: number, z: number, y0: number, tilt: number, ry: number, r = 0.33) {
  const m = mats();
  const p = new THREE.Group();
  put(p, lathe([[0, 0], [r * 0.94, 0], [r, 0.05], [r, 0.38], [r * 0.93, 0.46], [0, 0.47]], m.yellow, 26));
  mark(p, frogTex(BLUE), r * 1.5, r * 1.5, [0, 0.475, 0], [0, 1, 0], [-1, 0, 0]);
  p.rotation.set(tilt * Math.sin(ry), 0, tilt * Math.cos(ry));
  put(g, p, x, y0, z);
}

const balanceBar = (L: number, H: number): Make => (g) => {
  const m = mats();
  const e = L / 2;
  // corps vert pincé au milieu, arête relevée
  const xs = [-e + 0.4, -e + 0.75, -e * 0.45, 0, e * 0.45, e - 0.75, e - 0.4];
  const w = [2.0, 1.7, 1.0, 0.86, 1.0, 1.7, 2.0];
  put(g, hull(xs.map((x, i) => [x, w[i], Y0, TOP + (i > 0 && i < 6 ? 0.06 : 0)]), m.green, { n: 5 }));
  put(g, hull([[-e + 0.42, 0.95, 0, 0.2], [-e + 0.75, 0.62, 0, H - 0.2], [-e * 0.4, 0.46, 0, H - 0.08], [e * 0.4, 0.46, 0, H - 0.08], [e - 0.75, 0.62, 0, H - 0.2], [e - 0.42, 0.95, 0, 0.2]], m.green, { n: 3 }));
  // dessus jaune plat
  put(g, hull([[-e + 0.55, 0.5, H - 0.36, H - 0.22], [-e + 0.85, 0.42, H - 0.2, H - 0.05], [-e * 0.35, 0.34, H - 0.14, H], [e * 0.35, 0.34, H - 0.14, H], [e - 0.85, 0.42, H - 0.2, H - 0.05], [e - 0.55, 0.5, H - 0.36, H - 0.22]], m.yellow, { n: 5 }));
  pads(g, L);
  for (const k of [-1, 1]) mark(g, logo(), 0.7, 0.35, [0, (H - 0.05) * 0.55, k * 0.3], side(k, 0.35));
};

const bridge: Make = (g) => {
  const m = mats();
  stdBase(g, 3, 2);
  // deux arches vertes le long des flancs, reliées par un cadre jaune en H
  for (const k of [-1, 1]) {
    put(g, sweep(smooth([[-1.12, 0.1, k * 0.82], [-0.82, 0.62, k * 0.8], [-0.35, 0.98, k * 0.78], [0.35, 0.98, k * 0.78], [0.82, 0.62, k * 0.8], [1.12, 0.1, k * 0.82]].map((p) => st(p as P3, 0.32, 0.34)), 5), m.green, { side: [0, 0, 1], n: 3 }));
    mark(g, logo(), 0.6, 0.3, [0, 0.98, k * 0.95], side(k));
  }
  for (const x of [-0.36, 0.36]) put(g, pipe([[x, 0.98, -0.72], [x, 0.98, 0.72]], 0.14, m.yellow));
  put(g, pipe([[-0.36, 0.98, 0], [0.36, 0.98, 0]], 0.13, m.yellow));
  for (const x of [-0.82, 0.82]) put(g, pipe([[x, 0.6, -0.72], [x, 0.6, 0.72]], 0.12, m.yellow));
};

/** HighRoller — grand pont vert ajouré, trois barreaux jaunes au milieu. */
const highRoller: Make = (g) => {
  const m = mats();
  const top = (x: number) => 0.22 + 1.32 * Math.cos((Math.min(1, Math.abs(x) / 4) * PI) / 2) ** 1.3;
  const N = 28;
  const xs = Array.from({ length: N + 1 }, (_, i) => -4 + (8 * i) / N);
  // deux longerons arqués et un tablier plein aux extrémités
  for (const k of [-1, 1]) {
    put(g, sweep(xs.map((x) => st([x, top(x) - 0.14, k * (1.08 - 0.42 * Math.cos((x / 4) * (PI / 2)) ** 2)], 0.5, 0.34)), m.green, { side: [0, 0, 1], n: 3 }));
    put(g, sweep(xs.slice(3, N - 2).map((x) => st([x, 0.1 + 0.1 * Math.cos((x / 4) * (PI / 2)), k * (1.05 - 0.36 * Math.cos((x / 4) * (PI / 2)) ** 2)], 0.46, 0.4)), m.green, { side: [0, 0, 1], n: 3 }));
    mark(g, logo(), 0.9, 0.45, [2.6, top(2.6) - 0.13, k * 1.17], side(k, 0.1));
  }
  for (const k of [-1, 1]) put(g, sweep(xs.filter((x) => k * x >= 1.4).map((x) => st([x, top(x) - 0.12, 0], 2.1 - 0.75 * Math.cos((x / 4) * (PI / 2)) ** 2, 0.34)), m.green, { side: [0, 0, 1], n: 6 }));
  put(g, rbox(8, 0.26, 1.3, m.green, 0.1), 0, 0.0);
  put(g, sweep(xs.filter((x) => Math.abs(x) <= 1.6).map((x) => st([x, top(x) - 0.12, 0], 1.45, 0.26)), m.green, { side: [0, 0, 1], n: 5 }));
  for (const x of [-0.75, 0, 0.75]) put(g, pipe([[x, 0.1, 0], [x, top(x) - 0.2, 0]], 0.17, m.yellow));
  pads(g, 9, 2.3, 0.7);
  mark(g, logo(), 1.2, 0.6, [0, 1.52, 0], [0, 1, 0], [-1, 0, 0]);
};

const hurdle: Make = (g) => {
  const m = mats();
  // cadre : longerons verts, larges bouts bleus échancrés, quatre haies rayées
  for (const k of [-1, 1]) put(g, pipe([[-2.6, 0.03, k * 1.0], [-1.2, 0.03, k * 1.03], [1.2, 0.03, k * 1.03], [2.6, 0.03, k * 1.0]], 0.16, m.green));
  for (const k of [-1, 1]) {
    put(g, slab([[k * 2.84, -0.95], [k * 2.45, -1.18], [k * 2.1, -1.0], [k * 2.32, -0.6], [k * 2.32, 0.6], [k * 2.1, 1.0], [k * 2.45, 1.18], [k * 2.84, 0.95]], m.blue, TOP + 0.02, Y0, [], 4), 0, Y0);
    put(g, rbox(0.1, 0.17, 1.7, m.yellow, 0.05), k * 2.965, 0.01);
    for (const z of [-0.5, 0.5]) mark(g, numTex(z < 0 ? 1 : 2), 0.3, 0.3, [k * 2.6, TOP + 0.03, z], [0, 1, 0], [-1, 0, 0]);
  }
  [-1.45, -0.5, 0.5, 1.45].forEach((x, i) => stripedLog(g, x, 0.08, 1.95, 0.15, i % 2 ? m.blue : m.yellow));
};

/** PowerHurdle — deux longerons ondulés, haies rayées à hauteurs différentes. */
const powerHurdle: Make = (g) => {
  const m = mats();
  const y = (x: number) => 0.05 + 0.32 * (1 - Math.cos(((x + 2.4) / 4.8) * PI * 4)) * (Math.abs(x) < 2.4 ? 1 : 0);
  const xs = Array.from({ length: 25 }, (_, i) => -2.4 + i * 0.2);
  for (const k of [-1, 1]) put(g, sweep(xs.map((x) => st([x, y(x), k * 0.86], 0.36, 0.36)), m.green, { side: [0, 0, 1], n: 2.4, seg: 12 }));
  [-1.75, -0.85, 0, 0.85, 1.75].forEach((x, i) => stripedLog(g, x, y(x) + 0.05, 1.5, 0.16, i % 2 ? m.blue : m.yellow));
  pads(g, 6, 2.1, 0.75);
  mark(g, frogTex(BLUE), 0.3, 0.3, [0.05, 0.1, 1.05], [0, 0, 1]);
};

/** LogRoll — gros rouleau vert entre deux butées jaunes. */
const logRoll: Make = (g) => {
  const m = mats();
  for (const k of [-1, 1]) {
    const pr: [number, number][] = [[k * 2.5, Y0], [k * 2.45, 0.2], [k * 2.05, 0.75], [k * 1.6, 0.75], [k * 1.52, Y0]];
    put(g, profile(k > 0 ? pr : [...pr].reverse(), 1.85, m.yellow, 0.08));
    put(g, rbox(0.7, 0.26, 1.5, m.yellow, 0.1), k * 2.1, 0.01);
  }
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 3.2, 28), m.greenDark);
  roll.rotation.z = PI / 2;
  put(g, roll, 0, 0.3);
  pads(g, 6, 2, 0.6);
  for (const k of [-1, 1]) mark(g, logo(), 0.8, 0.4, [0, 0.42, k * 0.345], [0, 0.35, k]);
};

/** Plank — planche verte posée sur deux pyramides jaunes. */
const plank: Make = (g) => {
  const m = mats();
  for (const k of [-1, 1]) {
    const pr: [number, number][] = [[k * 2.5, Y0], [k * 2.42, 0.18], [k * 1.62, 1.0], [k * 1.08, 1.0], [k * 0.72, Y0]];
    const mesh = profile(k > 0 ? pr : [...pr].reverse(), 1.9, m.yellow, 0.07);
    // flancs resserrés vers le haut
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * (1 - 0.42 * Math.max(0, (p.getY(i) - 0.1) / 0.9)));
    mesh.geometry.computeVertexNormals();
    put(g, mesh);
    for (const [x, y] of [[2.16, 0.48], [1.86, 0.78]]) {
      const b = rbox(0.13, 0.12, 0.85, m.yellow, 0.055);
      put(g, b, k * x, y);
    }
    mark(g, logo(), 0.7, 0.35, [k * 1.45, 0.42, 0.86], [0, 0.42, 1]);
    mark(g, frogTex(BLUE), 0.4, 0.4, [k * 1.45, 0.42, -0.86], [0, 0.42, -1]);
  }
  put(g, rbox(3.9, 0.17, 0.62, m.green, 0.05), 0, 1.1);
  put(g, profile([[-1.2, 1.03], [-1.05, 0.62], [-0.75, 0.9], [0, 0.97], [0.75, 0.9], [1.05, 0.62], [1.2, 1.03]], 0.36, m.green, 0.03));
  pads(g, 6, 2, 0.6);
};

const wiggleBridge: Make = (g) => {
  const m = mats();
  for (const k of [-1, 1]) {
    const pts: [number, number][] = [[k * 2.6, -0.75], [k * 1.55, -0.38], [k * 1.42, -0.2], [k * 1.42, 0.2], [k * 1.55, 0.38], [k * 2.6, 0.75]];
    const mesh = slab(k > 0 ? pts : [...pts].reverse(), m.yellow, TOP - 0.02, Y0 + 0.04, [], 0);
    put(g, mesh, 0, Y0 + 0.04);
    for (let i = -2; i <= 2; i++) {
      const b = bar(1.05, 0.012, 0.02, m.dark);
      b.material = m.yellowDark;
      b.rotation.y = -k * i * 0.09;
      put(g, b, k * 2.05, TOP - 0.016, i * 0.17);
    }
  }
  [m.green, m.yellow, m.blue].forEach((c, i) => {
    const x = -0.94 + i * 0.94;
    put(g, lathe([[0, Y0 + 0.04], [0.4, Y0 + 0.04], [0.455, 0], [0.455, 0.1], [0.4, TOP - 0.02], [0, TOP - 0.02]], c, 32), x);
    mark(g, frogTex(i === 2 ? '#61ae2b' : BLUE), 0.66, 0.66, [x, TOP - 0.01, 0], [0, 1, 0], [-1, 0, 0]);
  });
  pads(g, 6, 1.5, 0.6);
};

const vConnect: Make = (g) => {
  const m = mats();
  for (const k of [-1, 1]) put(g, pipe([[-1.1, 0.03, k * 0.82], [1.1, 0.03, k * 0.82]], 0.15, m.green));
  for (const k of [-1, 1]) put(g, pipe([[k * 0.95, 0.03, -0.75], [0, 0.03, 0.68]], 0.14, m.green));
  for (const k of [-1, 1]) put(g, pipe([[k * 0.98, 0.03, -0.82], [k * 0.98, 0.03, 0.82]], 0.13, m.green));
  pads(g, 3, 2, 0.6);
  mark(g, frogTex(BLUE), 0.3, 0.3, [0.4, 0.03, 0.97], [0, 0, 1]);
};

/** ZigZag — piste jaune en Z sur flancs verts. */
const zigzag: Make = (g) => {
  const m = mats();
  const keys: [number, number][] = [[-2.5, 0], [-1.75, 0.3], [-1.0, 0.95], [-0.55, 0.05], [0, -1.05], [0.55, 0.05], [1.0, 0.95], [1.75, 0.3], [2.5, 0]];
  const w = [1.9, 1.6, 0.85, 0.62, 0.8, 0.62, 0.85, 1.6, 1.9];
  const up = [0.1, 0.32, 0.52, 0.55, 0.55, 0.55, 0.52, 0.32, 0.1];
  const path = (dy: number, h: (i: number) => number, dw: number) => smooth(keys.map(([x, z], i) => st([x, dy + up[i] - h(i) / 2 + 0.1, z], w[i] - dw, h(i))), 5);
  put(g, sweep(path(0, (i) => up[i] + 0.2, 0), m.green, { vertical: true, n: 5 }));
  put(g, sweep(path(0.09, () => 0.12, 0.16), m.yellow, { vertical: true, n: 5 }));
  pads(g, 6, 2, 0.6);
  for (const [x, z] of [[-1.0, 0.98], [1.0, 0.98], [0, -1.0]]) mark(g, frogTex(BLUE), 0.42, 0.42, [x, 0.72, z], [0, 1, 0], [-1, 0, 0]);
};

/** Twist — deux pistes entrelacées, la jaune passe par-dessus, plot bleu au croisement. */
const twist: Make = (g) => {
  const m = mats();
  const track = (k: number, y: (t: number) => number, c: THREE.Material) => {
    const n = 26;
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const t = -1 + (2 * i) / n;
      return st([t * 2.45, y(t), k * 0.78 * Math.sin(t * PI)], 0.42, 0.34);
    });
    put(g, sweep(pts, c, { n: 3.5 }));
  };
  track(-1, () => 0.05, m.green);
  track(1, (t) => 0.1 + 0.2 * Math.sin(Math.min(1, (1 - Math.abs(t)) * 1.6) * (PI / 2)), m.yellow);
  put(g, lathe([[0, Y0], [0.36, Y0], [0.44, 0], [0.42, 0.5], [0.34, 0.62], [0, 0.64]], m.blue, 28));
  mark(g, frogTex('#61ae2b'), 0.42, 0.42, [0, 0.645, 0], [0, 1, 0], [-1, 0, 0]);
  for (const k of [-1, 1]) {
    const pts: [number, number][] = [[k * 2.9, -1.1], [k * 2.1, -1.1], [k * 2.2, -0.55], [k * 2.5, -0.4], [k * 2.5, 0.4], [k * 2.2, 0.55], [k * 2.1, 1.1], [k * 2.9, 1.1]];
    put(g, slab(k > 0 ? pts : [...pts].reverse(), m.blue, TOP, Y0, [], 0), 0, Y0);
    put(g, rbox(0.1, 0.17, 1.8, m.yellow, 0.05), k * 2.965, 0.01);
  }
};

const quickJump = (L: number): Make => (g) => {
  const m = mats();
  const e = L / 2;
  const pos: [number, number, number][] = L < 4 ? [[-0.45, -0.55, 0.12], [0.62, -0.42, 0.1], [0, 0.55, -0.1]] : [[-1.95, 0.5, 0.1], [-1.25, -0.52, -0.1], [-0.5, 0.52, 0.1], [0.2, -0.5, -0.1], [0.95, 0.52, 0.1], [1.75, -0.5, -0.1], [2.05, 0.55, 0.1]];
  // corps vert sinueux qui passe d'un plot à l'autre
  const keys = [st([-e + 0.4, 0.03, 0], 1.95, 0.3), ...pos.map(([x, z]) => st([x * 0.98, 0.03, z * 0.38], 1.05, 0.32)), st([e - 0.4, 0.03, 0], 1.95, 0.3)].sort((a, b) => a.p[0] - b.p[0]);
  put(g, sweep(smooth(keys, 5), m.green, { vertical: true, side: [0, 0, 1], n: 5 }));
  for (const [x, z, t] of pos) {
    put(g, lathe([[0, Y0], [0.42, Y0], [0.47, 0], [0.45, 0.14], [0.38, 0.24], [0, 0.24]], m.green, 26), x, 0, z);
    jumpPad(g, x, z, 0.22, t, x, 0.33);
  }
  pads(g, L);
};

const target: Make = (g) => {
  const m = mats();
  // grande roue : jante verte à 14 pans, 10 rayons colorés, moyeu jaune
  const R = 2.5,
    n = 14;
  put(g, sweep(Array.from({ length: n }, (_, i) => {
    const a = ((i + 0.5) / n) * PI * 2;
    return st([R * Math.cos(a), 0.03, R * Math.sin(a)], 0.34, 0.32);
  }), m.green, { closed: true, n: 2.6, seg: 12 }));
  const cols = [m.yellow, m.blue, m.green, m.yellow, m.blue];
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) / 10) * PI * 2;
    const c = cols[i % 5];
    const at = (r: number): P3 => [r * Math.cos(a), 0.05, r * Math.sin(a)];
    const piece = (r0: number, r1: number, mt: THREE.Material, rad: number) => put(g, sweep([st(at(r0), rad * 2, rad * 2), st(at(r1), rad * 2, rad * 2)], mt, { n: 2, seg: 10, round: 0 }));
    piece(0.75, 1.0, m.white, 0.145);
    piece(1.0, 1.95, c, 0.15);
    piece(1.95, 2.15, m.white, 0.145);
    piece(2.15, 2.4, c, 0.15);
  }
  put(g, lathe([[0, Y0], [0.72, Y0], [0.84, 0], [0.84, 0.12], [0.74, 0.2], [0, 0.2]], m.green, 10));
  put(g, lathe([[0, 0.19], [0.64, 0.19], [0.64, 0.23], [0, 0.24]], m.yellow, 10));
  mark(g, frogTex(BLUE), 0.95, 0.95, [0, 0.245, 0], [0, 1, 0], [-1, 0, 0]);
  pads(g, 6, 2, 0.62);
};

/** TripleJump — trois rampes côte à côte, celle du milieu plus haute, qui finissent à pic au-dessus de l'eau. */
const tripleJump: Make = (g) => {
  const m = mats();
  const X0 = -1.03,
    X1 = 1.5,
    HW = 1;
  const ease = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const height = (x: number, z: number) => {
    const u = Math.min(1, (x - X0) / (X1 - 0.28 - X0)); // plat juste avant le nez
    const ridge = 1 - ease(0.27, 0.42, Math.abs(z));
    return TOP + 0.5 * Math.pow(u, 0.92) + 0.31 * ridge * ease(0.12, 0.8, u);
  };
  const zs = Array.from({ length: 41 }, (_, i) => Math.sin(((i / 40) * 2 - 1) * (PI / 2)) * 0.35 + ((i / 40) * 2 - 1) * 0.65).map((v) => v * HW);
  // arrondi des arêtes : r mètres avant le bord
  const round = (d: number, r: number) => (d >= r ? 0 : r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d))));
  const front = (z: number) => X1 - round(HW - Math.abs(z), 0.14);
  const rows: P3[][] = [];
  for (let i = 0; i <= 26; i++) {
    const x = X0 + ((X1 - 0.13 - X0) * i) / 26;
    rows.push(zs.map((z) => [Math.min(x, front(z) - 0.13), height(x, z) - round(HW - Math.abs(z), 0.09), z]));
  }
  // nez arrondi, puis paroi avant légèrement bombée jusqu'à l'eau
  for (let i = 1; i <= 7; i++) {
    const a = (i / 7) * (PI / 2);
    rows.push(zs.map((z) => [front(z) - 0.13 + 0.13 * Math.sin(a), height(X1, z) - round(HW - Math.abs(z), 0.09) - 0.13 * (1 - Math.cos(a)), z]));
  }
  for (let i = 1; i <= 6; i++) {
    const last = rows[32];
    rows.push(zs.map((z, k) => [front(z) - 0.1 * (i / 6) ** 2, last[k][1] + (Y0 - last[k][1]) * (i / 6), z]));
  }
  put(g, skin(rows, m.yellow));
  // flancs verts légèrement bombés, raccordés au nez jaune
  const X2 = front(HW),
    yTop = height(X1, HW) - 0.09;
  const nose = (y: number) => {
    const d = yTop - y; // sous l'arête
    return d < 0.13 ? X2 - 0.13 + Math.sqrt(Math.max(0, 0.13 ** 2 - (0.13 - d) ** 2)) : X2 - 0.1 * ((d - 0.13) / (yTop - 0.13 - Y0)) ** 2;
  };
  for (const k of [-1, 1]) {
    const flank: P3[][] = [];
    for (let i = 0; i <= 30; i++) {
      const x = X0 + ((X2 - X0) * i) / 30;
      const y = height(x, HW) - 0.09;
      flank.push(Array.from({ length: 16 }, (_, j) => {
        const yy = y + (Y0 - y) * (j / 15);
        return [Math.min(x, nose(yy)), yy, k * (HW + 0.03 * Math.sin((j / 15) * PI) * Math.min(1, (30 - i) / 5))] as P3;
      }));
    }
    put(g, skin(flank, m.green, () => [0, 0, k]));
  }
  pad(g, -1.22, 0, PI, 2, 0.56);
  for (const [n, z] of [[2, -0.68], [1, 0], [3, 0.68]] as const) {
    const up = (x: number): P3 => [x, height(x, z) + 0.012, z];
    const tilt = (x: number): P3 => [-(height(x + 0.1, z) - height(x - 0.1, z)) / 0.2, 1, 0];
    mark(g, numTex(n), 0.26, 0.26, up(-0.72), tilt(-0.72), [1, 0, 0]);
    mark(g, arrowTex(), 0.24, 0.6, up(-0.22), tilt(-0.22), [-1, 0, 0]);
  }
  for (const k of [-1, 1]) mark(g, logo(), 0.72, 0.36, [0.95, 0.27, k * 1.045], [0, 0, k]);
};

const targetJump: Make = (g) => {
  const m = mats();
  // plateforme d'élan côté connexion −x, puis paroi verte percée d'une cible, bras latéral en pente
  put(g, rbox(1.5, 0.3, 2, m.green, 0.1), -0.5, 0.03);
  put(g, rbox(0.9, 0.05, 1.1, m.yellow, 0.02), -0.45, TOP + 0.012, 0.3);
  pad(g, -1.25, 0, PI, 2, 0.5);
  put(g, rbox(1.0, 0.24, 0.5, m.green, 0.1), 0.6, 0.0, -0.75);
  const hole: [number, number][] = Array.from({ length: 24 }, (_, i) => [Math.cos((i / 24) * PI * 2) * 0.46, 0.92 + Math.sin((i / 24) * PI * 2) * 0.5]);
  const shape = new THREE.Shape(Array.from({ length: 48 }, (_, i) => {
    // carré aux angles très arrondis, un peu plus large que haut
    const a = (i / 48) * PI * 2;
    const p = (v: number) => Math.sign(v) * Math.abs(v) ** 0.52;
    return new THREE.Vector2(p(Math.cos(a)) * 1.05, 0.8 + p(Math.sin(a)) * 0.88);
  }));
  shape.holes.push(new THREE.Path(hole.map(([z, y]) => new THREE.Vector2(z, y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.08, bevelSegments: 3, curveSegments: 16 });
  geo.rotateY(-PI / 2);
  put(g, new THREE.Mesh(geo, m.green), 1.18);
  // bague jaune dans le trou
  put(g, sweep(hole.map(([z, y]) => st([1.02, 0.92 + (y - 0.92) * 0.88, z * 0.88], 0.5, 0.04)), m.yellow, { closed: true, side: [1, 0, 0], n: 5, seg: 10 }));
  put(g, profile([[-1.0, TOP], [0.95, TOP], [0.95, 1.5], [0.7, 1.45]], 0.26, m.green, 0.06), 0, 0, -0.95);
};

const trampoline = (four: boolean): Make => (g, s) => {
  const m = mats();
  const ex = s.L / 2 - 0.42,
    ez = s.W / 2 - (four ? 0.42 : 0.05);
  const H = 0.9;
  // caisson vert évasé, matelas jaune, toile grise au fond
  const ring = (x: number, z: number, y: number): P3[] => [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]];
  const o = ring(ex - 0.28, ez - 0.28, 0.32);
  for (let i = 0; i < 4; i++) {
    const a = o[i],
      b = o[(i + 1) % 4];
    put(g, sweep([st(a, 0.62, 0.86), st(b, 0.62, 0.86)], m.green, { n: 3.2, seg: 20, round: 0 }));
    put(g, new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), m.green), a[0], a[1], a[2]);
  }
  const outer: [number, number][] = [[-ex + 0.32, -ez + 0.32], [ex - 0.32, -ez + 0.32], [ex - 0.32, ez - 0.32], [-ex + 0.32, ez - 0.32]];
  const hx = ex - 1.15,
    hz = ez - 1.15;
  put(g, slab(outer, m.yellow, H - 0.02, H - 0.2, [[[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]], 0), 0, H - 0.2);
  put(g, bar(2 * hx + 0.3, 0.03, 2 * hz + 0.3, m.net), 0, 0.62);
  // parois intérieures vertes
  for (const k of [-1, 1]) {
    put(g, bar(2 * hx + 0.1, 0.3, 0.05, m.greenDark), 0, 0.72, k * (hz + 0.02));
    put(g, bar(0.05, 0.3, 2 * hz + 0.1, m.greenDark), k * (hx + 0.02), 0.72, 0);
  }
  // coutures du matelas
  for (const k of [-1, 1]) for (const u of [-0.5, 0.5]) {
    put(g, bar(0.02, 0.012, 0.8, m.yellowDark), u * hx, H - 0.015, k * (hz + 0.42));
    put(g, bar(0.8, 0.012, 0.02, m.yellowDark), k * (hx + 0.42), H - 0.015, u * hz);
  }
  mark(g, frogTex('#f4cc00'), 0.8, 0.8, [0, 0.64, 0], [0, 1, 0], [-1, 0, 0]);
  for (const k of [-1, 1]) {
    pad(g, k * (s.L / 2 - 0.28), 0, k > 0 ? 0 : PI, 2);
    put(g, rbox(0.7, 0.24, 1.9, m.blue, 0.1), k * (s.L / 2 - 0.75), 0.0);
    mark(g, logo(), 0.7, 0.35, [1.4, 0.4, k * (ez + 0.03)], side(k));
    mark(g, logo(), 0.7, 0.35, [k * (ex + 0.03), 0.45, 1.6], [k, 0, 0]);
    if (four) {
      pad(g, 0, k * (s.W / 2 - 0.28), (k * PI) / 2, 2);
      put(g, rbox(1.9, 0.24, 0.7, m.blue, 0.1), 0, 0.0, k * (s.W / 2 - 0.75));
    }
    for (const j of [-1, 1]) mark(g, logo(BLUE), 0.42, 0.21, [k * (hx + 0.42), H - 0.01, j * (hz + 0.42)], [0, 1, 0], [-1, 0, 0]);
  }
  // échelle de corde
  for (const z of [1.35, 1.85]) put(g, pipe([[ex - 0.2, 0.9, z], [ex + 0.14, 0.45, z], [ex + 0.16, -0.45, z]], 0.015, m.white));
  for (const y of [0.5, 0.2, -0.1, -0.4]) put(g, pipe([[ex + 0.15, y, 1.3], [ex + 0.15, y, 1.9]], 0.03, m.yellow));
};

const flip: Make = (g) => {
  const m = mats();
  // coussin basculant : dessus jaune, nez vert arrondi, dossier bleu à l'autre bout
  const xs: [number, number, number, number][] = [[-1.7, 1.75, -0.05, 0.75], [-1.2, 1.95, Y0, 0.98], [-0.4, 2, Y0, 1.06], [0.6, 2, Y0, 1.06], [1.5, 2, Y0, 1.0]];
  put(g, hull(xs, m.yellow, { n: 3, seg: 24, round: 0.2 }));
  put(g, hull([[1.42, 2.01, Y0 - 0.01, 1.01], [2.0, 1.96, Y0, 0.94], [2.45, 1.8, -0.05, 0.78], [2.72, 1.4, 0.05, 0.6], [2.86, 0.85, 0.14, 0.46], [2.9, 0.2, 0.25, 0.33]], m.green, { n: 3, seg: 24, round: 0 }));
  put(g, hull([[1.38, 2.025, Y0 - 0.02, 1.025], [1.46, 2.025, Y0 - 0.02, 1.025]], m.white, { n: 3, seg: 24, round: 0 }, 1));
  put(g, profile([[-2.9, Y0], [-1.75, Y0], [-1.72, 0.62], [-1.95, 0.9], [-2.12, 0.86], [-2.3, 0.3], [-2.9, TOP]], 1.9, m.blue, 0.07));
  put(g, rbox(0.1, 0.17, 1.6, m.yellow, 0.05), -2.88, 0.01);
  for (const k of [-1, 1]) {
    mark(g, frogTex(BLUE), 0.8, 0.8, [0.2, 0.5, k * 1.0], side(k));
    mark(g, logo(), 0.7, 0.35, [2.05, 0.45, k * 0.98], side(k));
  }
  mark(g, frogTex(BLUE), 0.9, 0.9, [2.05, 0.95, 0], [0.18, 1, 0], [-1, 0, 0]);
};

/** QuarterPipe — demi-lune : sol vert cannelé qui remonte en paroi jaune, boudin vert en haut. */
const quarterPipe: Make = (g) => {
  const m = mats();
  const n = 16;
  const len = 5.2;
  const prof = (off: number): [number, number][] => Array.from({ length: 13 }, (_, i) => {
    const a = (i / 12) * (PI / 2) * 0.96;
    return [0.75 - 1.7 * Math.sin(a) - off * Math.sin(a), 0.16 + 1.12 * (1 - Math.cos(a)) + off * Math.cos(a)];
  });
  const inner = prof(0);
  const ground: [number, number][] = [[1.28, Y0], [1.33, 0.02], [1.25, 0.15], ...inner, [-1.28, 1.24], [-1.32, 0.2], [-1.25, Y0]];
  for (let i = 0; i < n; i++) put(g, extrudeX(ground, len / n + 0.012, m.green, 0.03), -len / 2 + (len / n) * (i + 0.5));
  // panneau jaune en croissant, bordé de blanc
  const crescent = (grow: number, mt: THREE.Material, lift: number) => {
    const cols = 30,
      rows = 8;
    const pos: number[] = [],
      idx: number[] = [];
    for (let i = 0; i <= cols; i++) {
      const u = -1 + (2 * i) / cols;
      const low = 0.98 - (0.72 + grow) * Math.sqrt(Math.max(0, 1 - u * u));
      for (let j = 0; j <= rows; j++) {
        const v = low + ((0.985 - low) * j) / rows;
        const a = v * (PI / 2) * 0.96;
        pos.push(u * (len / 2 - 0.05 + grow * 0.3), 0.16 + 1.12 * (1 - Math.cos(a)) + lift * Math.cos(a), 0.75 - 1.7 * Math.sin(a) + lift * Math.sin(a) * 0.9 + lift * 0.3);
      }
    }
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const a = i * (rows + 1) + j,
        b = a + rows + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    put(g, new THREE.Mesh(geo, mt));
  };
  crescent(0.05, m.white, 0.045);
  crescent(0, m.yellow, 0.06);
  put(g, pipe([[-len / 2, 1.27, -1.08], [len / 2, 1.27, -1.08]], 0.17, m.green));
  put(g, bar(len - 0.1, 0.06, 0.06, m.blue), 0, 1.14, -0.94);
  mark(g, frogTex(BLUE), 0.6, 0.6, [0, 0.72, -0.62], [0, 0.72, 0.75]);
  pads(g, 6, 2, 0.6);
};

export const OBSTACLES: Record<string, Make> = {
  'balancebar-l': balanceBar(6, 0.7),
  'balancebar-s': balanceBar(3, 0.6),
  bridge,
  highroller: highRoller,
  hurdle,
  powerhurdle: powerHurdle,
  logroll: logRoll,
  plank,
  wigglebridge: wiggleBridge,
  'v-connect': vConnect,
  zigzag,
  twist,
  quickjump: quickJump(3),
  'quickjump-l': quickJump(6),
  target,
  targetjump: targetJump,
  triplejump: tripleJump,
  'trampoline-2': trampoline(false),
  'trampoline-4': trampoline(true),
  flip,
  quarterpipe: quarterPipe,
};
