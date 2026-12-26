import { spec } from '../catalog/modules';
import { moduleOBB, obbCorners, pointInOBB, rotate, zoneOBB, type OBB } from './geometry';
import { distToBoundary, insideSite, siteOutline } from './region';
import type { ModuleSpec, Placed, Site, StepSpec, Vec2 } from './types';

/*
 * Remonter à bord quand on tombe à l'eau : distance à la nage jusqu'à la marche la plus proche, en
 * contournant les modules. Un bassin fermé par une boucle sans marche n'a pas de sortie du tout.
 */

export interface WorldStep {
  uid: string;
  /** Rang de la marche sur le module. */
  i: number;
  step: StepSpec;
  /** Point d'attente dans l'eau, devant l'échelle, et point d'arrivée sur le module. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  ex: number;
  ez: number;
  /** Rien ne barre l'eau devant la marche. */
  open: boolean;
  /** Ouverte aux baigneurs (les marches des postes de surveillance sont pour les sauveteurs). */
  public: boolean;
}

/** Place à garder libre devant une marche (m) : un nageur et son élan. */
export const STEP_CLEAR = 1.4;

/** Marches d'un parc, en position réelle. */
export function parkSteps(mods: Placed[], site?: Site): WorldStep[] {
  const obbs = mods.map((m) => moduleOBB(m, spec(m.type)));
  const outline = site && siteOutline(site);
  const out: WorldStep[] = [];
  mods.forEach((m, k) => {
    const s = spec(m.type);
    s.steps.forEach((step, i) => {
      const at = (d: number, side = 0): Vec2 => {
        const q = rotate(step.x + Math.cos(step.a) * d - Math.sin(step.a) * side, step.z + Math.sin(step.a) * d + Math.cos(step.a) * side, m.rot);
        return { x: m.x + q.x, z: m.z + q.z };
      };
      const p = at(step.out + 0.35),
        e = at(-0.55),
        d = rotate(Math.cos(step.a), Math.sin(step.a), m.rot);
      let open = true;
      for (const f of [step.out + 0.1, step.out + STEP_CLEAR / 2, step.out + STEP_CLEAR])
        for (const w of [-0.4, 0, 0.4]) {
          const q = at(f, w);
          if (obbs.some((o, j) => j !== k && pointInOBB(q, o) && onModule(spec(mods[j].type), mods[j], q.x, q.z)) || (outline && !insideSite(q, outline, 0))) open = false;
        }
      out.push({ uid: m.uid, i, step, x: p.x, z: p.z, dx: d.x, dz: d.z, ex: e.x, ez: e.z, open, public: s.role !== 'watch' });
    });
  });
  return out;
}

export interface Fall {
  uid: string;
  x: number;
  z: number;
  /** Nage jusqu'à la marche la plus proche (m) ; Infinity dans une eau fermée sans marche. */
  d: number;
}

export interface Reboard {
  steps: WorldStep[];
  /** Points de chute le long des modules et dans les zones de glisse et de saut. */
  falls: Fall[];
  /** Nage moyenne et nage la plus longue, hors eaux fermées. */
  mean: number;
  worst: number;
  /** Eaux fermées sans marche : modules qui les bordent, et nombre de points de chute. */
  closed: { uids: string[]; x: number; z: number; falls: number }[];
  /** Part des chutes d'où l'on ne rejoint aucune marche (0 à 1). */
  trapped: number;
  /** Carte des distances (Infinity : inaccessible, −1 : module ou terre). */
  grid: { x0: number; z0: number; cell: number; w: number; h: number; d: Float32Array };
}

const CELL = 0.6;

/** Un virage n'occupe que son arc : le creux de l'emprise est de l'eau. */
function onModule(s: ModuleSpec, m: Placed, x: number, z: number): boolean {
  if (s.model.kind !== 'turn' || s.ports.length !== 2) return true;
  const [a, b] = s.ports;
  const l = rotate(x - m.x, z - m.z, -m.rot);
  const rx = b.x + s.L / 2,
    rz = a.z + s.W / 2;
  const u = (l.x + s.L / 2) / rx,
    v = (l.z + s.W / 2) / rz;
  // la Curve, relevée côté extérieur, déborde un peu de l'arc au milieu du virage
  const out = s.model.variant === 'curve' ? 1 + 0.15 * Math.max(0, Math.sin(2 * Math.atan2(u, v))) : 1;
  return Math.abs(Math.hypot(u, v) - out) * Math.min(rx, rz) < 1.1;
}

export function reboard(mods: Placed[], site?: Site, margin = 6): Reboard {
  const steps = parkSteps(mods, site);
  const specs = mods.map((m) => spec(m.type));
  const obbs = mods.map((m, i) => moduleOBB(m, specs[i], 0.06)); // joints couverts : l'eau ne passe pas entre deux modules reliés
  const all = obbs.flatMap(obbCorners);
  const x0 = all.length ? Math.min(...all.map((p) => p.x)) - margin : 0,
    z0 = all.length ? Math.min(...all.map((p) => p.z)) - margin : 0,
    x1 = all.length ? Math.max(...all.map((p) => p.x)) + margin : 1,
    z1 = all.length ? Math.max(...all.map((p) => p.z)) + margin : 1;
  const w = Math.max(1, Math.ceil((x1 - x0) / CELL)),
    h = Math.max(1, Math.ceil((z1 - z0) / CELL));
  const d = new Float32Array(w * h).fill(Infinity);
  const owner = new Int16Array(w * h).fill(-1);
  const cellOf = (x: number, z: number) => {
    const i = Math.floor((x - x0) / CELL),
      j = Math.floor((z - z0) / CELL);
    return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i;
  };
  obbs.forEach((o: OBB, k) => {
    const c = obbCorners(o);
    const i0 = Math.max(0, Math.floor((Math.min(...c.map((p) => p.x)) - x0) / CELL)),
      i1 = Math.min(w - 1, Math.floor((Math.max(...c.map((p) => p.x)) - x0) / CELL)),
      j0 = Math.max(0, Math.floor((Math.min(...c.map((p) => p.z)) - z0) / CELL)),
      j1 = Math.min(h - 1, Math.floor((Math.max(...c.map((p) => p.z)) - z0) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        if (pointInOBB({ x: x0 + (i + 0.5) * CELL, z: z0 + (j + 0.5) * CELL }, o) && onModule(specs[k], mods[k], x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL)) {
          const n = j * w + i;
          d[n] = -1;
          owner[n] = k;
        }
  });
  // une marche côté intérieur d'un virage donne sur l'eau du creux : couloir ouvert jusqu'au bord de l'emprise
  const ks = new Map(mods.map((m, k) => [m.uid, k]));
  const starts: number[] = [];
  for (const s of steps) {
    if (!s.open || !s.public) continue;
    const k = ks.get(s.uid)!;
    for (let f = 0; f < 5; f += CELL / 2) {
      const n = cellOf(s.x + s.dx * f, s.z + s.dz * f);
      if (n < 0 || (owner[n] >= 0 && owner[n] !== k)) break;
      if (owner[n] === -1 && f > 0) break;
      if (d[n] === -1) d[n] = Infinity;
      if (!f) starts.push(n);
    }
  }
  // propagation par paliers (Dijkstra, pas droits et diagonaux)
  const R = CELL,
    D = CELL * Math.SQRT2;
  const buckets: number[][] = [];
  const push = (n: number, v: number) => {
    d[n] = v;
    (buckets[Math.floor(v / R)] ??= []).push(n);
  };
  for (const n of starts) push(n, 0);
  for (let b = 0; b < buckets.length; b++) {
    const q = buckets[b];
    if (!q) continue;
    for (let k = 0; k < q.length; k++) {
      const n = q[k],
        v = d[n];
      if (Math.floor(v / R) !== b) continue;
      const i = n % w,
        j = (n - i) / w;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const a = i + di,
            c = j + dj;
          if (a < 0 || c < 0 || a >= w || c >= h) continue;
          const m = c * w + a;
          if (di && dj && (d[j * w + a] === -1 || d[c * w + i] === -1)) continue; // pas de coin coupé
          const t = v + (di && dj ? D : R);
          if (d[m] > t + 1e-4) push(m, t);
        }
    }
  }
  // chutes : tous les 1,5 m le long des grands côtés, et au milieu des zones de glisse et de saut
  // en piscine, le bord du bassin est lui aussi une sortie
  const edge = site?.kind === 'pool' ? siteOutline(site) : null;
  const falls: Fall[] = [];
  const at = (uid: string, x: number, z: number) => {
    const n = cellOf(x, z);
    if (n < 0 || d[n] === -1) return;
    falls.push({ uid, x, z, d: edge && d[n] < Infinity ? Math.min(d[n], distToBoundary({ x, z }, edge)) : d[n] });
  };
  mods.forEach((m, k) => {
    const s = specs[k];
    if (s.role === 'watch' || s.role === 'entry') return;
    const n = Math.max(1, Math.round(s.L / 1.5));
    for (let i = 0; i < n; i++)
      for (const side of [-1, 1]) {
        const q = rotate(-s.L / 2 + ((i + 0.5) * s.L) / n, side * (s.W / 2 + 0.6), m.rot);
        at(m.uid, m.x + q.x, m.z + q.z);
      }
    for (const z of s.zones) {
      const o = zoneOBB(m, z);
      at(m.uid, o.cx, o.cz);
    }
  });
  const ok = falls.filter((f) => f.d < Infinity);
  // eaux fermées : on regroupe les chutes sans issue par nappe d'eau d'un seul tenant
  const pond = new Int32Array(w * h).fill(-1);
  const closed: Reboard['closed'] = [];
  for (const f of falls) {
    if (f.d < Infinity) continue;
    const n0 = cellOf(f.x, f.z);
    if (pond[n0] < 0) {
      const id = closed.push({ uids: [], x: 0, z: 0, falls: 0 }) - 1;
      const st = [n0];
      pond[n0] = id;
      while (st.length) {
        const n = st.pop()!,
          i = n % w;
        for (const m of [i ? n - 1 : -1, i < w - 1 ? n + 1 : -1, n - w, n + w])
          if (m >= 0 && m < d.length && pond[m] < 0 && d[m] === Infinity) {
            pond[m] = id;
            st.push(m);
          }
      }
    }
    const c = closed[pond[n0]];
    if (!c.uids.includes(f.uid)) c.uids.push(f.uid);
    c.x += (f.x - c.x) / ++c.falls;
    c.z += (f.z - c.z) / c.falls;
  }
  return {
    steps,
    falls,
    mean: ok.length ? ok.reduce((a, f) => a + f.d, 0) / ok.length : 0,
    worst: ok.length ? Math.max(...ok.map((f) => f.d)) : 0,
    closed,
    trapped: falls.length ? 1 - ok.length / falls.length : 0,
    grid: { x0, z0, cell: CELL, w, h, d },
  };
}

/** Trajet à la nage depuis un point jusqu'à la marche la plus proche ; null si aucune n'est accessible. */
export function swimRoute(r: Reboard, x: number, z: number): { path: Vec2[]; step: WorldStep } | null {
  const { x0, z0, cell, w, h, d } = r.grid;
  const mid = (n: number): Vec2 => ({ x: x0 + ((n % w) + 0.5) * cell, z: z0 + (Math.floor(n / w) + 0.5) * cell });
  const ci = Math.max(0, Math.min(w - 1, Math.floor((x - x0) / cell))),
    cj = Math.max(0, Math.min(h - 1, Math.floor((z - z0) / cell)));
  // contre une coque : la case d'eau libre la plus proche
  let n = -1,
    best = Infinity;
  for (let j = Math.max(0, cj - 3); j <= Math.min(h - 1, cj + 3); j++)
    for (let i = Math.max(0, ci - 3); i <= Math.min(w - 1, ci + 3); i++) {
      const k = j * w + i;
      if (d[k] < 0 || d[k] === Infinity) continue;
      const q = mid(k),
        e = Math.hypot(q.x - x, q.z - z) * 4 + d[k] * 0.05;
      if (e < best) [n, best] = [k, e];
    }
  if (n < 0) return null;
  const path: Vec2[] = [mid(n)];
  while (d[n] > 0) {
    const i = n % w,
      j = (n - i) / w;
    let to = n;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const a = i + di,
          c = j + dj;
        if (a < 0 || c < 0 || a >= w || c >= h) continue;
        const v = d[c * w + a];
        if (v < 0 || v >= d[to]) continue;
        if (di && dj && (d[j * w + a] === -1 || d[c * w + i] === -1)) continue;
        to = c * w + a;
      }
    if (to === n) return null;
    n = to;
    path.push(mid(n));
  }
  const end = path[path.length - 1];
  const step = r.steps.filter((s) => s.open && s.public).reduce((a, s) => (!a || Math.hypot(s.x - end.x, s.z - end.z) < Math.hypot(a.x - end.x, a.z - end.z) ? s : a), null as WorldStep | null);
  return step && { path, step };
}
