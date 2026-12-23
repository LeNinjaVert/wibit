import * as THREE from 'three';
import type { ModuleSpec } from '../core/types';
import { flatShape, rbox } from './builders';
import { bar, BLUE, RED, TOP, Y0, frogTex, hull, ladder, lathe, logo, mark, mats, numTex, pad, pads, pipe, put, seams, skin, slab, steps, sweep, textTex, type G, type P3, type Station } from './kit';

/* Connecteurs, accès et postes de surveillance, d'après leurs rendus officiels. */

type Make = (g: G, s: ModuleSpec) => void;
const PI = Math.PI;

/** Virage : arc du port a au port b (centre au coin −L/2, −W/2), plots bleus aux deux bouts. */
export function arcPath(s: ModuleSpec, t: number, off = 0): P3 {
  const [a, b] = s.ports;
  const cx = -s.L / 2,
    cz = -s.W / 2;
  const rx = b.x - cx + off,
    rz = a.z - cz + off;
  return [cx + rx * Math.sin((t * PI) / 2), 0.03, cz + rz * Math.cos((t * PI) / 2)];
}
export function arcStations(s: ModuleSpec, t0: number, t1: number, w: number, h: number, y = 0.03, n = 20, off = 0): Station[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const p = arcPath(s, t0 + ((t1 - t0) * i) / n, off);
    return { p: [p[0], y, p[2]] as P3, w, h };
  });
}
function flatTurn(g: G, s: ModuleSpec, innerPad = false) {
  const m = mats();
  put(g, sweep(arcStations(s, 0.07, 0.93, 2, 0.3), m.green, { n: 6 }));
  for (const [t0, t1] of [[0, 0.1], [0.9, 1]]) put(g, sweep(arcStations(s, t0, t1, 2, 0.31, 0.03, 4), m.blue, { n: 6 }));
  const [a, b] = s.ports;
  put(g, rbox(0.1, 0.17, 1.64, m.yellow, 0.05), a.x + 0.035, 0.01, a.z);
  put(g, rbox(1.64, 0.17, 0.1, m.yellow, 0.05), b.x, 0.01, b.z + 0.035);
  // coutures concentriques
  for (const off of [-0.6, -0.2, 0.2, 0.6]) put(g, sweep(arcStations(s, 0.12, 0.88, 0.025, 0.014, TOP + 0.003, 24, off), m.greenDark, { n: 6, seg: 6, round: 0 }));
  steps(g, s);
  if (innerPad) {
    const p = arcPath(s, 0.5, -1.05);
    pad(g, p[0], p[2], (-3 * PI) / 4, 1.6, 0.4);
  }
  const c = arcPath(s, 0.5);
  mark(g, logo(), 1.2, 0.6, [c[0], TOP + 0.01, c[2]], [0, 1, 0], [-1, 0, -1]);
}

/**
 * Curve — virage relevé : couloir 1 jaune à l'intérieur, couloir 2 vert qui monte vers l'extérieur, ligne blanche
 * entre les deux. À plat aux deux raccords, il s'incline progressivement jusqu'au milieu du virage.
 */
const curve: Make = (g, s) => {
  const m = mats();
  const h2 = s.L / 2;
  // bord intérieur et bord extérieur : bouts droits (raccords d'équerre) et angle arrondi
  const edge = (corner: number, r: number, t: number): [number, number] => {
    const k = corner - r; // début de l'arrondi
    const mir = t > 0.5;
    const u = mir ? 1 - t : t;
    let x: number, z: number;
    if (u <= 0.09) [x, z] = [-h2 + 0.42 + (u / 0.09) * 0.18, corner];
    else if (u < 0.24) [x, z] = [-h2 + 0.6 + ((u - 0.09) / 0.15) * (k + h2 - 0.6), corner];
    else {
      const a = ((u - 0.24) / 0.52) * (PI / 2);
      [x, z] = [k + r * Math.sin(a), k + r * Math.cos(a)];
    }
    return mir ? [z, x] : [x, z];
  };
  const inn = (t: number) => edge(h2 - 2, 2.0, t),
    out = (t: number) => edge(h2, 3.7, t);
  const bank = (t: number) => {
    const v = Math.min(1, Math.max(0, (Math.min(t, 1 - t) - 0.06) / 0.4));
    return v * v * (3 - 2 * v);
  };
  /** Point de la piste : t le long du virage, u de l'intérieur (0) vers l'extérieur (1). */
  const at = (t: number, u: number): P3 => {
    const [ax, az] = inn(t),
      [bx, bz] = out(t);
    const rib = 0.028 * (Math.abs(Math.sin(u * 11 * PI)) ** 0.6 - 1) * Math.min(1, 0.35 + bank(t));
    return [ax + (bx - ax) * u, TOP - 0.012 + 0.032 * Math.min(1, Math.min(t, 1 - t) / 0.07) + bank(t) * (0.1 * u + 0.72 * u * u) + rib, az + (bz - az) * u];
  };
  const T = Array.from({ length: 65 }, (_, i) => i / 64);
  const band = (u0: number, u1: number, n: number, mat: THREE.Material) => put(g, skin(T.map((t) => Array.from({ length: n + 1 }, (_, j) => at(t, 0.04 + 0.92 * (u0 + ((u1 - u0) * j) / n)))), mat));
  band(0, 0.455, 30, m.yellow);
  band(0.455, 0.48, 2, m.white);
  band(0.48, 1, 34, m.green);
  // flancs verts : bord arrondi, puis paroi bombée jusqu'à l'eau
  const wall = (u0: number, u1: number) =>
    put(
      g,
      skin(
        T.map((t) => {
          const p = at(t, u0),
            q = at(t, u1);
          const L = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1;
          const nx = (q[0] - p[0]) / L,
            nz = (q[2] - p[2]) / L;
          const bulge = u1 > 0.5 ? 0.02 + 0.05 * bank(t) : 0.03;
          return [
            ...Array.from({ length: 6 }, (_, j) => {
              const a = (j / 5) * (PI / 2);
              return [p[0] + nx * L * Math.sin(a), p[1] - 0.09 * (1 - Math.cos(a)), p[2] + nz * L * Math.sin(a)] as P3;
            }),
            ...Array.from({ length: 8 }, (_, j) => {
              const v = (j + 1) / 8;
              const y0 = p[1] - 0.09;
              const b = bulge * Math.sin(v * PI);
              return [q[0] + nx * b, y0 + (Y0 - y0) * v, q[2] + nz * b] as P3;
            }),
          ];
        }),
        m.green,
        (p) => (u1 > 0.5 ? [p[0] + h2, 0, p[2] + h2] : [-p[0] - h2, 0, -p[2] - h2]),
      ),
    );
  wall(0.96, 1);
  wall(0.04, 0);
  const [a, b] = s.ports;
  pad(g, a.x + 0.275, a.z, PI, 2);
  pad(g, b.x, b.z + 0.275, -PI / 2, 2);
  // marquages : couloirs numérotés à chaque bout, logo sur le relevé
  const lay = (tex: THREE.Texture, w: number, h: number, t: number, u: number, up: P3) => {
    const p = at(t, u),
      du = at(t, u + 0.05),
      dt = at(t + 0.01, u);
    const n = new THREE.Vector3(dt[0] - p[0], dt[1] - p[1], dt[2] - p[2]).cross(new THREE.Vector3(du[0] - p[0], du[1] - p[1], du[2] - p[2])).normalize();
    if (n.y < 0) n.negate();
    mark(g, tex, w, h, [p[0], p[1] + 0.02, p[2]], [n.x, n.y, n.z], up);
  };
  for (const [n, u] of [[1, 0.25], [2, 0.73]] as const) {
    lay(numTex(n), 0.36, 0.36, 0.15, u, [1, 0, 0]);
    lay(numTex(n), 0.36, 0.36, 0.85, u, [0, 0, 1]);
  }
  lay(logo(), 1.1, 0.55, 0.5, 0.77, [1, 0.3, 1]);
};

// ---------------------------------------------------------------- dalles

const base: Make = (g) => {
  const m = mats();
  put(g, rbox(2.1, 0.3, 2, m.green, 0.1), 0, 0.03);
  pads(g, 3);
  seams(g, -0.95, 0.95, 1.9, 7);
  mark(g, logo(), 1.2, 0.6, [0, TOP + 0.012, 0], [0, 1, 0], [-1, 0, 0]);
};
const baseSus: Make = (g, s) => {
  const m = mats();
  put(g, slab([[-0.95, -1], [-0.4, -0.94], [0, -0.9], [0.4, -0.94], [0.95, -1], [0.95, 1], [0.4, 0.94], [0, 0.9], [-0.4, 0.94], [-0.95, 1]], m.green, TOP, Y0, [], 3), 0, Y0);
  pads(g, 2.9);
  steps(g, s);
  mark(g, logo(), 1.2, 0.6, [0, TOP + 0.012, 0], [0, 1, 0], [-1, 0, 0]);
};
/** T-Connect SUS — trois plots et une marche côté +x. */
const tee: Make = (g, s) => {
  const m = mats();
  put(g, rbox(2.1, 0.3, 2.1, m.green, 0.1), 0.02, 0.03);
  pad(g, -1.22, 0, PI, 2.3);
  pad(g, 0, -1.22, -PI / 2, 2.3);
  pad(g, 0, 1.22, PI / 2, 2.3);
  steps(g, s);
  for (let i = 1; i < 6; i++) put(g, bar(0.022, 0.012, 1.85, m.greenDark), -0.95 + i * 0.32, TOP + 0.001);
  mark(g, logo(), 1.2, 0.6, [0, TOP + 0.012, 0], [0, 1, 0], [-1, 0, 0]);
};
/** Y-Connect — entrée côté −x, deux sorties à 45°. */
const yee: Make = (g) => {
  const m = mats();
  put(g, slab([[-1.2, -1], [0.42, -1.72], [1.72, -0.42], [1.72, 0.42], [0.42, 1.72], [-1.2, 1]], m.green, TOP, Y0, [], 0), 0, Y0);
  pad(g, -1.22, 0, PI, 2);
  for (const sz of [-1, 1]) pad(g, 1.2, sz * 1.2, (sz * PI) / 4, 1.75, 0.5);
  mark(g, logo(), 1.1, 0.55, [-0.1, TOP + 0.012, 0], [0, 1, 0], [-1, 0, 0]);
};
/** SideKick — angle droit plein : deux plots, dos arrondi. */
const sidekick: Make = (g) => {
  const m = mats();
  const pts: [number, number][] = [[-1.0, -1.0]];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * (PI / 2);
    pts.push([-1.0 + 2.22 * Math.cos(a), -1.0 + 2.22 * Math.sin(a)]);
  }
  put(g, flatShape(pts, 0.3, m.green, [], 0.08), 0, Y0);
  pad(g, -1.02, 0.05, PI, 2.1, 0.46);
  pad(g, 0.05, -1.02, -PI / 2, 2.1, 0.46);
  for (const r of [0.75, 1.15, 1.55]) {
    const st: Station[] = Array.from({ length: 13 }, (_, i) => {
      const a = 0.12 + (i / 12) * (PI / 2 - 0.24);
      return { p: [-0.95 + r * Math.cos(a), TOP + 0.003, -0.95 + r * Math.sin(a)], w: 0.025, h: 0.014 };
    });
    put(g, sweep(st, m.greenDark, { seg: 6, round: 0 }));
  }
  mark(g, logo(), 1.1, 0.55, [-0.05, TOP + 0.012, -0.05], [0, 1, 0], [-1, 0, -1]);
};
const takeoff: Make = (g) => {
  const m = mats();
  put(g, hull([[-0.6, 1.5, Y0, TOP], [0.1, 1.48, Y0, TOP], [0.6, 1.3, Y0 + 0.02, TOP - 0.02], [0.98, 0.8, Y0 + 0.08, TOP - 0.07]], m.green, { n: 5, round: 0.12 }));
  pad(g, -0.76, 0, PI, 1.5, 0.48);
  for (let i = 0; i < 5; i++) put(g, bar(1.25 - Math.abs(i - 2) * 0.12, 0.012, 0.022, m.greenDark), 0.08, TOP + 0.001, -0.5 + i * 0.25);
  mark(g, logo(), 0.45, 0.22, [0, 0.03, 0.75], [0, 0, 1]);
};
/** Step — marche double : plot côté parc (+x), deux cornes jaunes côté eau. */
const step: Make = (g) => {
  const m = mats();
  put(g, slab([[0.55, -0.95], [-0.2, -1.0], [-0.85, -0.85], [-0.95, -0.52], [-0.6, -0.3], [-0.1, -0.22], [-0.1, 0.22], [-0.6, 0.3], [-0.95, 0.52], [-0.85, 0.85], [-0.2, 1.0], [0.55, 0.95]], m.yellow, TOP, Y0, [], 4), 0, Y0);
  pad(g, 0.76, 0, 0, 2, 0.46);
  ladder(g, -0.3, 0, 0.42);
  mark(g, logo(), 1.0, 0.5, [0.25, TOP + 0.012, 0], [0, 1, 0], [-1, 0, 0]);
};
const step6: Make = (g) => {
  const m = mats();
  const n = 6;
  const pts: [number, number][] = [[1.0, -1.0], [0.55, -1.5], [0.1, -2.6], [-0.35, -3.1]];
  for (let i = 0; i < n; i++) {
    const z = -2.55 + i * 1.02;
    const x = -1.0 - 0.45 * Math.cos(((z / 3.15) * PI) / 2);
    pts.push([x + 0.75, z - 0.14], [x + 0.75, z + 0.14], [x + 0.08, z + 0.4], [x + 0.08, z + 0.62]);
  }
  pts.splice(-2);
  pts.push([-0.35, 3.1], [0.1, 2.6], [0.55, 1.5], [1.0, 1.0]);
  put(g, slab(pts, m.yellow, TOP, Y0, [], 4), 0, Y0);
  pad(g, 1.25, 0, 0, 2, 0.5);
  for (let i = 0; i < n; i++) {
    const z = -2.55 + i * 1.02;
    const x = -1.0 - 0.45 * Math.cos(((z / 3.15) * PI) / 2);
    ladder(g, x + 0.42, z, 0.4);
    mark(g, numTex(i + 1), 0.34, 0.34, [x + 0.95, TOP + 0.012, z], [0, 1, 0], [-1, 0, 0]);
  }
  mark(g, logo(), 1.2, 0.6, [0.55, TOP + 0.012, 0], [0, 1, 0], [-1, 0, 0]);
};
/** StartGate SUS — grand quai à cinq marches et portique « Start Gate ». */
const startGate: Make = (g, s) => {
  const m = mats();
  put(g, rbox(2.3, 0.3, 5.1, m.green, 0.1), 0.1, 0.03);
  for (const s of [-1, 1]) pad(g, 0.1, s * 2.72, (s * PI) / 2, 2.3, 0.5);
  pad(g, 1.36, 0, 0, 2, 0.48);
  steps(g, s);
  for (let i = -5; i <= 5; i++) put(g, bar(2.1, 0.012, 0.022, m.greenDark), 0.1, TOP + 0.001, i * 0.42);
  const yT = 2.95;
  for (const s of [-1, 1]) {
    put(g, pipe([[-0.95, 0.05, s * 2.55], [-0.75, 1.4, s * 2.35], [-0.45, yT, s * 1.95]], 0.17, m.blue));
    put(g, pipe([[1.0, 0.05, s * 2.35], [0.85, 1.4, s * 2.2], [0.55, yT, s * 1.95]], 0.14, m.green));
    put(g, pipe([[-0.45, yT, s * 1.95], [0.55, yT, s * 1.95]], 0.15, m.green));
  }
  put(g, pipe([[-0.45, yT, -2.0], [-0.45, yT, 2.0]], 0.16, m.green));
  put(g, pipe([[0.55, yT, -2.0], [0.55, yT, 2.0]], 0.15, m.green));
  for (const [y, w, t, c, x] of [[2.5, 3.95, 'Start Gate', BLUE, -0.56], [1.3, 4.5, 'Closed', RED, -0.74]] as [number, number, string, string, number][]) {
    put(g, rbox(0.04, 0.42, w, m.yellow, 0.015), x, y);
    mark(g, textTex(t, c), 2.0, 0.38, [x - 0.025, y, 0], [-1, 0, 0]);
    mark(g, textTex(t, c), 2.0, 0.38, [x + 0.025, y, 0], [1, 0, 0]);
  }
};
/** ComeBack SUS — traversée plate, deux larges marches latérales. */
const comeback: Make = (g, spec) => {
  const m = mats();
  put(g, rbox(2.1, 0.3, 2.4, m.green, 0.1), 0, 0.03);
  pads(g, 3, 2.2);
  for (const s of [-1, 1]) {
    // croissant jaune, bourrelet vert, puis marche
    put(g, slab([[-1.15, s * 1.0], [0, s * 1.3], [1.15, s * 1.0], [1.5, s * 1.55], [1.15, s * 1.95], [0, s * 1.8], [-1.15, s * 1.95], [-1.5, s * 1.55]], m.yellow, TOP + 0.02, Y0, [], 4), 0, Y0);
    put(g, sweep([-1.42, -0.95, -0.45, 0, 0.45, 0.95, 1.42].map((x) => ({ p: [x, 0.16, s * (1.78 + 0.14 * (x / 1.42) ** 2)] as P3, w: 0.34, h: 0.5 })), m.green, { n: 3 }));
  }
  steps(g, spec);
  mark(g, logo(), 1.4, 0.7, [0, TOP + 0.012, 0], [0, 1, 0], [-1, 0, 0]);
};

/** DoubleCurve — virage à deux pistes jaunes relevées, bords verts. */
const doubleCurve: Make = (g) => {
  const m = mats();
  // deux virages dos à dos qui se rejoignent au centre : quatre branches, piste jaune à tirets blancs
  for (const k of [1, -1]) {
    const path = (off: number, y: (t: number) => number, w: number, h: number, t0: number, t1: number, n = 16): Station[] =>
      Array.from({ length: n + 1 }, (_, i) => {
        const t = t0 + ((t1 - t0) * i) / n,
          q = (t * PI) / 2;
        return { p: [k * (-3 + (4 + off) * Math.sin(q)), y(t), k * (-3 + (4 + off) * Math.cos(q))] as P3, w, h };
      });
    const up = (t: number) => Math.sin(PI * Math.min(1, Math.max(0, (t - 0.06) / 0.88))) ** 0.7;
    put(g, sweep(path(0, (t) => 0.03 + 0.17 * up(t), 2.0, 0.3, 0.09, 0.91).map((q, i) => ({ ...q, h: 0.3 + 0.34 * up(0.09 + (0.82 * i) / 16) })), m.green, { n: 5 }));
    put(g, sweep(path(0, (t) => 0.2 + 0.36 * up(t), 1.72, 0.1, 0.1, 0.9), m.yellow, { n: 5 }));
    for (let i = 0; i < 11; i++) {
      const t = 0.15 + (0.7 * i) / 10,
        q = (t * PI) / 2;
      const d = bar(0.3, 0.012, 0.05, m.white);
      d.rotation.y = -(k > 0 ? 0 : PI) + q;
      put(g, d, k * (-3 + 4 * Math.sin(q)), 0.262 + 0.36 * up(t), k * (-3 + 4 * Math.cos(q)));
    }
    pad(g, k * -2.72, k, k > 0 ? PI : 0, 2);
    pad(g, k, k * -2.72, k > 0 ? -PI / 2 : PI / 2, 2);
  }
  put(g, slab([[-0.75, -0.75], [0.95, -0.95], [0.75, 0.75], [-0.95, 0.95]], m.yellow, 0.605, 0.3, [], 5), 0, 0.3);
  mark(g, frogTex(BLUE), 0.7, 0.7, [0, 0.625, 0], [0, 1, 0], [-1, 0, -1]);
};

/** RoundAbout — grande coupole verte, îlot central jaune, quatre plots. */
const roundabout: Make = (g) => {
  const m = mats();
  put(g, lathe([[0, Y0], [2.3, Y0], [2.72, Y0 + 0.06], [2.78, 0.05], [2.7, 0.2], [2.2, 0.36], [1.3, 0.58], [1.05, 0.6], [0, 0.6]], m.green, 48));
  put(g, lathe([[0, 0.55], [1.02, 0.55], [1.12, 0.66], [1.12, 0.86], [1.04, 0.98], [0, 0.98]], m.blue, 40));
  put(g, lathe([[0, 1.08], [0.9, 1.08], [1.08, 1.02], [1.14, 0.95], [1.06, 0.9], [0, 0.9]].reverse() as [number, number][], m.yellow, 40));
  for (const [x, z, r] of [[2.72, 0, 0], [-2.72, 0, PI], [0, 2.72, PI / 2], [0, -2.72, -PI / 2]]) {
    pad(g, x, z, r, 2);
    put(g, rbox(Math.abs(x) ? 1 : 1.9, 0.26, Math.abs(z) ? 1 : 1.9, m.green, 0.1), x * 0.75, 0.02, z * 0.75);
  }
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * PI * 2;
    const d = bar(0.05, 0.012, 0.26, m.white);
    d.rotation.y = -a;
    put(g, d, Math.cos(a) * 1.85, 0.462, Math.sin(a) * 1.85);
  }
  mark(g, frogTex(BLUE), 1.5, 1.5, [0, 1.085, 0], [0, 1, 0], [-1, 0, 0]);
  for (const a of [0.6, 2.2, 3.8, 5.3]) mark(g, logo(), 0.5, 0.25, [Math.cos(a) * 1.13, 0.76, Math.sin(a) * 1.13], [Math.cos(a), 0, Math.sin(a)]);
};

// ---------------------------------------------------------------- surveillance

/** Mât rouge évasé et grand disque jaune à la main rouge. */
function parasol(g: G, x: number, y: number, z: number, top: number, r = 1.2) {
  const m = mats();
  const h = top - y;
  put(g, lathe([[0.001, 0], [0.36, 0], [0.35, h * 0.3], [0.24, h * 0.55], [0.23, h * 0.85], [0.34, h - 0.06], [0.001, h - 0.06]], m.red, 24), x, y, z);
  put(g, lathe([[0, -0.1], [r * 0.9, -0.07], [r, 0], [r * 0.96, 0.05], [0, 0.05]], m.red, 44), x, top - 0.02, z);
  put(g, lathe([[0, 0.02], [r * 0.93, 0.02], [r * 0.93, 0.075], [0, 0.09]], m.yellow, 44), x, top - 0.02, z);
  mark(g, frogTex(RED), r * 1.75, r * 1.75, [x, top + 0.085, z], [0, 1, 0], [-1, 0, 0]);
}
const watchAround: Make = (g) => {
  const m = mats();
  put(g, lathe([[0, Y0], [1.1, Y0], [1.24, 0.0], [1.22, 0.25], [1.12, 0.4], [1.02, 1.05], [0.92, 1.18], [0, 1.18]], m.green, 40));
  put(g, lathe([[0, 1.16], [0.72, 1.16], [0.72, 1.2], [0, 1.2]], m.yellow, 36));
  parasol(g, 0, 1.18, 0, 3.4, 1.2);
  mark(g, logo(), 0.95, 0.48, [Math.cos(0.75) * 1.09, 0.68, Math.sin(0.75) * 1.09], [Math.cos(0.75), 0.15, Math.sin(0.75)]);
};
const watchSpot: Make = (g, s) => {
  const m = mats();
  put(g, lathe([[0, Y0], [1.6, Y0], [1.78, -0.02], [1.8, 0.12], [1.72, 0.26], [1.35, 0.32], [1.18, 0.9], [1.02, 1.12], [0.95, 1.2], [0, 1.2]], m.green, 44));
  put(g, lathe([[0, 1.19], [0.9, 1.19], [0.9, 1.23], [0, 1.23]], m.yellow, 40));
  for (const d of [-1, 1]) {
    put(g, rbox(0.7, 0.28, 1.6, m.green, 0.1), d * 1.35, 0.02);
    pad(g, d * (s.L / 2 - 0.26), 0, d > 0 ? 0 : PI, 1.9, 0.5);
  }
  parasol(g, 0.1, 1.2, 0, 3.5, 1.2);
  mark(g, logo(), 1.0, 0.5, [Math.cos(1) * 1.28, 0.7, Math.sin(1) * 1.28], [Math.cos(1), 0.3, Math.sin(1)]);
};
const watchRaft: Make = (g, s) => {
  const m = mats();
  const c = 1.95,
    k = 1.3;
  put(g, slab([[-c, -k], [-k, -c], [k, -c], [c, -k], [c, k], [k, c], [-k, c], [-c, k]], m.green, 0.24, Y0, [], 3), 0, Y0);
  for (const [x, z, r] of [[c - 0.05, 0, 0], [-c + 0.05, 0, PI], [0, -c + 0.05, -PI / 2], [0, c - 0.05, PI / 2]]) {
    if (r !== 0 && r !== PI / 2) pad(g, x * 1.03, z * 1.03, r, 2, 0.5);
  }
  steps(g, s);
  put(g, lathe([[0, 0.2], [0.85, 0.2], [0.85, 0.255], [0, 0.26]], m.yellow, 36), -0.75, 0, 0.6);
  parasol(g, -0.75, 0.24, 0.6, 2.5, 1.15);
  const bench = rbox(2.3, 0.42, 0.55, m.greenDark, 0.14);
  bench.rotation.y = 0.35;
  put(g, bench, 0.65, 0.42, -0.35);
};
/** WatchTopper — selle posée sur un module : plateau jaune et quatre pieds verts. */
const watchTopper: Make = (g) => {
  const m = mats();
  put(g, rbox(2.2, 0.28, 1.2, m.green, 0.1), 0, 0.02);
  pads(g, 3, 1.9);
  for (const sz of [-1, 1])
    for (const sx of [-1, 1]) put(g, sweep([[sx * 0.55, 0, sz * 1.12], [sx * 0.5, 0.6, sz * 1.02], [sx * 0.42, 1.1, sz * 0.85]].map((p, i) => ({ p: p as P3, w: 0.5 - i * 0.03, h: 0.26 })), m.green, { side: [1, 0, 0], n: 3 }));
  put(g, slab([[-1.3, -0.55], [-0.6, -1.12], [0.6, -1.12], [1.3, -0.55], [1.3, 0.55], [0.6, 1.12], [-0.6, 1.12], [-1.3, 0.55]], m.yellow, 1.32, 1.08, [], 4), 0, 1.08);
  parasol(g, 0, 1.3, 0, 3.5, 1.2);
};

export const CONNECTORS: Record<string, Make> = {
  base,
  'base-sus': baseSus,
  't-connect-sus': tee,
  'y-connect': yee,
  sidekick,
  takeoff,
  step,
  step6,
  'startgate-sus': startGate,
  'comeback-sus': comeback,
  'l-connect-sus': (g, s) => flatTurn(g, s),
  'r-connect-sus': (g, s) => flatTurn(g, s),
  'turn-sus': (g, s) => flatTurn(g, s, true),
  curve,
  doublecurve: doubleCurve,
  roundabout,
  watcharound: watchAround,
  watchspot: watchSpot,
  watchraft: watchRaft,
  watchtopper: watchTopper,
};
