import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ModuleSpec } from '../core/types';
import { rbox } from './builders';
import { BLUE, RED, TOP, Y0, arrowTex, frogTex, hull, logo, mark, mats, mound, pads, pad, pipe, put, skin, slab, smooth, sweep, textTex, type G, type P3, type Station } from './kit';
import { stripedLog } from './obstacles';

/* GuardTower et modules de jeu : Dome, Bend, DipBars, Deck3, Hop, WiggleBoard, d'après leurs rendus officiels. */

type Make = (g: G, s: ModuleSpec) => void;
const PI = Math.PI;
const st = (p: P3, w: number, h: number): Station => ({ p, w, h });

/** Arêtes adoucies : la toile gonflée n'a pas de facettes. */
const soft = (o: THREE.Mesh) => {
  o.geometry = toCreasedNormals(o.geometry, 0.85);
  return o;
};

/** Hauteur du plancher de la GuardTower : le sauveteur s'y tient, entre la rampe et le toit. */
export const GUARD_FLOOR = 1.74;

/**
 * GuardTower — 6 × 3 × 4 m : deux rampes vertes adossées montent à une plateforme resserrée ; quatre montants
 * inclinés portent le toit carré. Garde-corps jaunes sur les flancs, traverses devant et derrière.
 */
const guardTower: Make = (g) => {
  const m = mats();
  const roof = 3.58;
  pads(g, 6, 1.9, 0.62);
  for (const d of [-1, 1]) {
    // rampe : large au ras de l'eau, resserrée à la plateforme, flancs galbés
    put(g, sweep([st([d * 0.42, 1.56, 0], 1.42, 0.3), st([d * 0.75, 1.42, 0], 1.5, 0.32), st([d * 1.15, 1.06, 0], 1.72, 0.34), st([d * 1.55, 0.7, 0], 2.1, 0.36), st([d * 1.92, 0.36, 0], 2.62, 0.36), st([d * 2.2, 0.1, 0], 2.96, 0.34), st([d * 2.42, 0.02, 0], 2.96, 0.28)], m.green, { side: [0, 0, 1], n: 6, round: 0.1 }));
    // boudins bleus au ras de l'eau, entre les deux rampes
    put(g, pipe([[-2.05, 0.04, d * 1.28], [2.05, 0.04, d * 1.28]], 0.17, m.blue));
    // bandeau sous la plateforme
    put(g, skin([[[-0.62, 1.52, d * 0.68], [0.62, 1.52, d * 0.68]], [[-1.02, 1.08, d * 0.76], [1.02, 1.08, d * 0.76]]], m.yellow, () => [0, 0, d]));
    put(g, skin([[[-0.62, 1.52, d * 0.665], [0.62, 1.52, d * 0.665]], [[-1.02, 1.08, d * 0.745], [1.02, 1.08, d * 0.745]]], m.yellow, () => [0, 0, -d]));
    mark(g, textTex('GUARD TOWER', RED), 1.35, 0.25, [0, 1.31, d * 0.72], [0, 0.18, d]);
  }
  // plateforme : ceinture verte, plancher noir antidérapant
  put(g, rbox(1.36, 0.3, 1.42, m.green, 0.1), 0, GUARD_FLOOR - 0.17);
  put(g, rbox(1.16, 0.04, 1.16, m.dark, 0.015), 0, GUARD_FLOOR - 0.02);
  // montants : de la plateforme aux angles du toit
  const y0 = 1.62,
    foot = 0.6;
  const at = (y: number): [number, number] => {
    const t = (y - y0) / (roof - y0);
    return [foot + t * 0.66, foot + t * 0.72];
  };
  const [tx, tz] = at(roof + 0.08);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, sweep([st([sx * foot, y0, sz * foot], 0.25, 0.25), st([sx * tx, roof + 0.08, sz * tz], 0.27, 0.27)], sx < 0 ? m.blue : m.yellow, { n: 3, round: 0.04 }));
  // garde-corps : panneaux jaunes gonflés sur les flancs, traverses devant et derrière, bord supérieur noir
  const rail = 2.52;
  const [ax, az] = at(GUARD_FLOOR - 0.02),
    [bx, bz] = at(rail);
  for (const d of [-1, 1]) {
    const face = (o: number, n: P3) => put(g, skin([[[-ax, GUARD_FLOOR - 0.02, d * (az + o)], [ax, GUARD_FLOOR - 0.02, d * (az + o)]], [[-bx, rail, d * (bz + o)], [bx, rail, d * (bz + o)]]], m.yellow, () => n));
    face(0.05, [0, -0.3, d]);
    face(-0.05, [0, 0.3, -d]);
    put(g, pipe([[-bx, rail, d * bz], [bx, rail, d * bz]], 0.065, m.dark));
    mark(g, logo(), 0.8, 0.4, [0, 2.13, d * (at(2.13)[1] + 0.052)], [0, -0.36, d]);
    put(g, pipe([[d * bx, rail - 0.07, -bz], [d * bx, rail - 0.07, bz]], 0.09, m.yellow));
    put(g, pipe([[d * bx, rail + 0.03, -bz + 0.1], [d * bx, rail + 0.03, bz - 0.1]], 0.05, m.dark));
  }
  // toit : dessus jaune, longs bords et angles verts
  put(g, rbox(2.86, 0.28, 2.9, m.yellow, 0.1), 0, roof + 0.15);
  for (const d of [-1, 1]) {
    put(g, rbox(2.94, 0.31, 0.26, m.green, 0.11), 0, roof + 0.145, d * 1.36);
    for (const e of [-1, 1]) put(g, rbox(0.24, 0.31, 0.52, m.green, 0.1), e * 1.35, roof + 0.145, d * 1.23);
    mark(g, textTex('GUARD TOWER', RED), 1.6, 0.28, [d * 1.432, roof + 0.15, 0], [d, 0, 0]);
  }
  mark(g, frogTex(RED), 0.85, 0.85, [-0.12, roof + 0.292, 0], [0, 1, 0], [-1, 0, 0]);
  mark(g, textTex('GUARD TOWER', RED), 1.5, 0.27, [0.6, roof + 0.292, 0], [0, 1, 0], [-1, 0, 0]);
  // rampe avant : flèche blanche et corde à nœuds
  const n: P3 = [0.67, 0.74, 0];
  mark(g, arrowTex(), 0.36, 1.1, [1.46, 1.04, 0.42], n, [-0.74, 0.67, 0]);
  const rope: P3[] = [[0.6, 1.72, -0.3], [0.88, 1.56, -0.32], [1.28, 1.2, -0.36], [1.68, 0.86, -0.4], [2.0, 0.56, -0.42]];
  put(g, pipe(rope, 0.022, m.dark));
  for (const p of rope.slice(1)) put(g, new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), m.blue), ...p);
};

/** Dome — 6 × 3 × 1,3 m : grand coussin jaune sur une plateforme verte effilée. */
const dome: Make = (g) => {
  const m = mats();
  put(g, soft(slab([[-2.18, -1.0], [-1.6, -1.22], [-0.6, -1.42], [0.6, -1.42], [1.6, -1.22], [2.18, -1.0], [2.18, 1.0], [1.6, 1.22], [0.6, 1.42], [-0.6, 1.42], [-1.6, 1.22], [-2.18, 1.0]], m.green, TOP - 0.01, Y0, [], 5)), 0, Y0);
  pads(g, 6, 2, 0.8);
  put(g, mound(2.12, 1.0, 1.24, m.yellow, 48, 2.25), 0, TOP);
  for (const k of [-1, 1]) {
    mark(g, frogTex(BLUE), 0.5, 0.5, [k * 1.42, 0.93, k * 0.4], [k * 0.52, 0.8, k * 0.3], [0, 1, 0]);
    mark(g, logo(), 0.7, 0.35, [0, 0.72, k * 1.12], [0, 0.55, k]);
  }
};

/** Bend — virage de 5,5 m pour eau peu profonde : deux échelles de boudins rayés et une plateforme d'angle. */
const bend: Make = (g, s) => {
  const m = mats();
  const [a, b] = s.ports; // a : bout vers −x ; b : bout vers −z
  const o = 0.86; // axe des longerons, de part et d'autre du milieu de la branche
  const outer: P3[] = [[-2.3, 0.03, a.z + o], [-0.6, 0.03, a.z + o], [0.7, 0.03, 2.52], [1.98, 0.03, 1.98], [2.52, 0.03, 0.7], [b.x + o, 0.03, -0.6], [b.x + o, 0.03, -2.3]];
  const inner: P3[] = [[-2.3, 0.03, a.z - o], [-1.1, 0.03, a.z - o + 0.02], [-0.2, 0.03, 0.55], [0.55, 0.03, -0.2], [b.x - o + 0.02, 0.03, -1.1], [b.x - o, 0.03, -2.3]];
  for (const p of [outer, inner]) put(g, pipe(p, 0.15, m.green, false, 8));
  put(g, soft(slab([[-0.75, 2.55], [0.7, 2.52], [1.98, 1.98], [2.52, 0.7], [2.55, -0.75], [2.25, -0.35], [1.75, -0.2], [1.25, -0.4], [0.86, -1.0], [0.52, -0.2], [-0.2, 0.52], [-1.0, 0.86], [-0.4, 1.25], [-0.2, 1.75], [-0.35, 2.25]], m.green, TOP, Y0, [], 6)), 0, Y0);
  pad(g, a.x + 0.35, a.z, PI, 2, 0.7);
  pad(g, b.x, b.z + 0.35, -PI / 2, 2, 0.7);
  const near = new THREE.Group();
  for (const [t, c] of [[-1.55, m.yellow], [-0.85, m.blue]] as const) stripedLog(near, t, 0.05, 1.5, 0.14, c);
  put(g, near, 0, 0, a.z);
  const leg = new THREE.Group();
  for (const [t, c] of [[-1.55, m.blue], [-0.85, m.yellow]] as const) stripedLog(leg, t, 0.05, 1.5, 0.14, c);
  leg.rotation.y = -PI / 2; // (x, z) → (−z, x)
  put(g, leg, b.x);
  mark(g, logo(), 1.0, 0.5, [1.25, TOP + 0.004, 1.25], [0, 1, 0], [-1, 0, -1]);
};

/** DipBars — 3 × 2 × 1,3 m : deux larges arches parallèles, intérieur jaune, eau libre au milieu. */
const dipBars: Make = (g) => {
  const m = mats();
  // arche : jambes larges au ras de l'eau, traverse haute ; `k` = retrait du bord (doublure jaune, côté intérieur)
  const arch = (z: number, w: number, k: number) =>
    smooth(([[-0.84, Y0, 0.46], [-0.79, 0.25, 0.44], [-0.68, 0.66, 0.44], [-0.42, 0.9, 0.5], [0, 0.93, 0.5], [0.42, 0.9, 0.5], [0.68, 0.66, 0.44], [0.79, 0.25, 0.44], [0.84, Y0, 0.46]] as P3[]).map(([x, y, h]) => st([x, y, z], w, h - 2 * k)), 6);
  for (const k of [-1, 1]) {
    put(g, sweep(arch(k * 0.82, 0.34, 0), m.green, { side: [0, 0, 1], n: 4 }));
    put(g, sweep(arch(k * 0.655, 0.05, 0.08), m.yellow, { side: [0, 0, 1], n: 6 }));
    mark(g, logo(), 0.56, 0.28, [0, 0.93, k * 0.985], [0, 0, k]);
    put(g, rbox(0.34, 0.26, 1.3, m.yellow, 0.08), k * 0.86, 0.03);
  }
  pads(g, 3, 2, 0.6);
};

/** Deck3 — 3 × 2,6 × 1,6 m : pyramide de trois étages, plots de raccord sur les quatre côtés. */
const deck3: Make = (g) => {
  const m = mats();
  put(g, rbox(2.2, 0.8, 1.96, m.green, 0.2), 0, Y0 + 0.4);
  pads(g, 3, 1.96, 0.5);
  for (const k of [-1, 1]) pad(g, 0, k * 1.08, (k * PI) / 2, 1.9, 0.44);
  put(g, rbox(1.46, 0.56, 1.34, m.yellow, 0.18), 0, 0.78);
  put(g, rbox(0.76, 0.66, 0.76, m.green, 0.2), 0, 1.15);
  for (const [n, d] of [[[1, 0, 0], 0.73], [[-1, 0, 0], 0.73], [[0, 0, 1], 0.67], [[0, 0, -1], 0.67]] as [P3, number][]) mark(g, logo(), 0.66, 0.33, [n[0] * d, 0.84, n[2] * d], n);
  mark(g, frogTex(BLUE), 0.42, 0.42, [0, 1.482, 0], [0, 1, 0]);
};

/** Hop — 3 × 2 × 1 m : borne centrale évasée, coiffée de jaune, à sauter à saute-mouton. */
const hop: Make = (g) => {
  const m = mats();
  put(g, hull([[-1.3, 2.0, Y0, TOP], [-1.0, 1.86, Y0, TOP], [-0.6, 1.3, Y0, TOP + 0.02], [-0.25, 0.92, Y0, TOP + 0.05], [0.25, 0.92, Y0, TOP + 0.05], [0.6, 1.3, Y0, TOP + 0.02], [1.0, 1.86, Y0, TOP], [1.3, 2.0, Y0, TOP]], m.green, { n: 6 }));
  const post = (rows: [number, number, number][], mt: THREE.Material, round = 0) => put(g, sweep(rows.map(([y, w, h]) => st([0, y, 0], w, h)), mt, { side: [1, 0, 0], n: 4, seg: 28, round }));
  post([[0.05, 1.7, 0.86], [0.17, 1.34, 0.8], [0.25, 1.02, 0.72], [0.36, 0.8, 0.65], [0.5, 0.68, 0.59], [0.66, 0.61, 0.54]], m.green);
  post([[0.645, 0.63, 0.56], [0.675, 0.625, 0.555]], m.blueDark);
  post([[0.56, 0.6, 0.53], [0.7, 0.61, 0.54], [0.78, 0.6, 0.53], [0.88, 0.57, 0.5]], m.yellow, 0.07);
  pads(g, 3, 2, 0.62);
  for (const k of [-1, 1]) {
    mark(g, logo(), 0.46, 0.23, [0, 0.47, k * 0.31], [0, 0.22, k]);
    mark(g, arrowTex(), 0.1, 0.24, [k * 0.375, 0.47, 0], [k, 0.4, 0], [0, -1, 0]);
    mark(g, frogTex(BLUE), 0.13, 0.13, [k * 0.302, 0.77, 0], [k, 0.1, 0]);
  }
};

/** WiggleBoard — 3 × 2 × 0,7 m : planche ovale jaune posée en équilibre sur une poutre étroite. */
const wiggleBoard: Make = (g) => {
  const m = mats();
  put(g, soft(slab([[-0.9, -0.9], [-0.68, -0.88], [-0.56, -0.7], [-0.62, -0.44], [-0.38, -0.24], [0.38, -0.24], [0.62, -0.44], [0.56, -0.7], [0.68, -0.88], [0.9, -0.9], [0.94, 0], [0.9, 0.9], [0.68, 0.88], [0.56, 0.7], [0.62, 0.44], [0.38, 0.24], [-0.38, 0.24], [-0.62, 0.44], [-0.56, 0.7], [-0.68, 0.88], [-0.9, 0.9], [-0.94, 0]], m.green, TOP - 0.01, Y0, [], 6)), 0, Y0);
  put(g, hull([[-0.5, 0.42, 0.05, 0.22], [-0.34, 0.5, 0.05, 0.42], [0, 0.52, 0.05, 0.46], [0.34, 0.5, 0.05, 0.42], [0.5, 0.42, 0.05, 0.22]], m.green, { n: 4 }));
  put(g, soft(slab([[-0.86, -0.2], [-0.6, -0.42], [0, -0.5], [0.6, -0.42], [0.86, -0.2], [0.86, 0.2], [0.6, 0.42], [0, 0.5], [-0.6, 0.42], [-0.86, 0.2]], m.yellow, 0.58, 0.42, [], 6)), 0, 0.42);
  mark(g, frogTex(BLUE), 0.66, 0.66, [0, 0.582, 0], [0, 1, 0], [1, 0, 0]);
  pads(g, 3, 2, 0.56);
};

export const FUN: Record<string, Make> = { guardtower: guardTower, dome, bend, dipbars: dipBars, deck3, hop, wiggleboard: wiggleBoard };
