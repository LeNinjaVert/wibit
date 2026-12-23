import { distance, type Field, type Solid } from './solid';

/*
 * Chemins praticables d'un module, dans son repère.
 *
 * Le relevé du volume (solid.ts) donne, case par case, les sols où l'on tient et la place libre autour du
 * corps. Un plus court chemin relie n'importe quel point à une sortie en contournant parois, poteaux et
 * arches ; il préfère l'axe du module (on passe par l'obstacle, pas à côté), escalade quand il n'y a pas
 * d'autre moyen, se baisse ou rampe sous un plafond bas. Le tracé est ensuite arrondi.
 */

/** Allure imposée par le terrain. */
export const enum Mode {
  Walk,
  Up,
  Down,
  Duck,
  Crawl,
  /** Petit saut par-dessus un vide. */
  Leap,
  /** Suspendu par les mains sous une barre. */
  Hang,
}
export interface Step {
  x: number;
  y: number;
  z: number;
  m: Mode;
}

/** Particularités que la géométrie seule ne dit pas. */
interface Hint {
  /** Au-dessus de cette hauteur, ce n'est pas un sol (portique, arche, filet). */
  cap?: number;
  axis?: number;
  /** Traversée suspendue : hauteur des barreaux. */
  hang?: number;
}
const HINTS: Record<string, Hint> = {
  monkeybars: { cap: 0.6, hang: 1.78 },
  highbars: { cap: 0.6 },
  swing: { cap: 0.6 },
  battlelogs: { cap: 0.8 },
  hangshake: { cap: 0.8 },
  matchball: { cap: 0.9 },
  cornerswing: { cap: 0.9 },
  swingaround: { cap: 0.9 },
  spin: { cap: 1.4 },
  roundabout: { cap: 0.9 },
  'level-r-connect': { cap: 1 },
  'parcour-l-connect': { cap: 0.8 },
  launchgate: { cap: 1.2 },
  'startgate-sus': { cap: 0.6 },
  ledge: { cap: 1 },
  volley: { cap: 0.8 },
  pologoal: { cap: 0.6 },
  cliff: { axis: 4 },
  bridge: { axis: 4 },
  hop: { axis: 4 },
  hurdle: { axis: 2 },
  slide: { axis: 3 },
  dome: { axis: 2 },
  plank: { axis: 3 },
  peak: { axis: 1 },
};

const G = 0.16;
/** Vide franchissable d'un pas ou d'un petit saut (en cases). */
const LEAP = 7;
const DIRS = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => [a, b])).filter(([a, b]) => a || b);
/** Demi-largeur du corps debout, bras le long du buste. */
const BODY = 0.24;
const UP_MAX = 3.4;

/** Le long d'une paroi : à la verticale, puis on bascule sur le rebord (ou l'inverse en descendant). */
export function climb(lo: Step, hi: Step, m: Mode): Step[] {
  const H = hi.y - lo.y;
  const n = Math.max(3, Math.ceil(H / 0.1));
  const out: Step[] = [];
  for (let k = 0; k <= n; k++) {
    const y = lo.y + (H * k) / n;
    const u = Math.max(0, Math.min(1, (y - (hi.y - 0.42)) / 0.42));
    const over = u * u * (3 - 2 * u);
    out.push({ x: lo.x + (hi.x - lo.x) * over, y, z: lo.z + (hi.z - lo.z) * over, m });
  }
  return m === Mode.Down ? out.reverse() : out;
}

export class Nav {
  private X: Float32Array;
  private Y: Float32Array;
  private Z: Float32Array;
  private M: Uint8Array;
  private room: Float32Array;
  private cells: Int32Array;
  private nx: number;
  private nz: number;
  private x0: number;
  private z0: number;
  private count: Uint8Array;
  private trees = new Map<string, Int32Array>();
  /** Sols par case du relevé, vides étroits comblés : [hauteur…]. */
  private ts: Uint32Array;
  private ty: Float32Array;
  private readonly axis: number;
  readonly hint: Hint;

  constructor(
    readonly solid: Solid,
    readonly field: Field,
    readonly L: number,
    readonly W: number,
    role = '',
    id = '',
  ) {
    this.hint = HINTS[id] ?? {};
    // on passe par l'obstacle, pas à côté
    this.axis = this.hint.axis ?? (role === 'obstacle' || role === 'tower' ? 0.8 : 0);
    [this.ts, this.ty] = this.tops();
    this.nx = Math.max(1, Math.round(L / G));
    this.nz = Math.max(1, Math.round(W / G));
    this.x0 = -L / 2 + (L - this.nx * G) / 2 + G / 2;
    this.z0 = -W / 2 + (W - this.nz * G) / 2 + G / 2;
    const X: number[] = [],
      Y: number[] = [],
      Z: number[] = [],
      M: number[] = [],
      R: number[] = [];
    this.cells = new Int32Array(this.nx * this.nz);
    this.count = new Uint8Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) {
        const c = j * this.nx + i;
        this.cells[c] = X.length;
        const x = this.x0 + i * G,
          z = this.z0 + j * G;
        for (const [y, head] of this.floors(x, z)) {
          const p = this.posture(x, y, z, head);
          if (!p) continue;
          X.push(x);
          Y.push(y);
          Z.push(z);
          M.push(p[0]);
          R.push(p[1]);
          this.count[c]++;
        }
      }
    this.X = Float32Array.from(X);
    this.Y = Float32Array.from(Y);
    this.Z = Float32Array.from(Z);
    this.M = Uint8Array.from(M);
    this.room = Float32Array.from(R);
  }

  /** Dessus praticables de chaque case ; un vide de moins de 40 cm entre deux appuis s'enjambe sans y penser. */
  private tops(): [Uint32Array, Float32Array] {
    const s = this.solid;
    const N = s.nx * s.nz;
    const cap = this.hint.cap ?? 9;
    const own: number[][] = Array.from({ length: N }, (_, c) => {
      const l: number[] = [];
      for (let k = s.start[c]; k < s.start[c + 1]; k++) {
        const y = s.y[2 * k + 1];
        const head = k + 1 < s.start[c + 1] ? s.y[2 * k + 2] - y : 9;
        if (y > 0.03 && y <= cap && head > 0.7) l.push(y);
      }
      return l;
    });
    const start = new Uint32Array(N + 1);
    const ys: number[] = [];
    const R = Math.round(0.4 / s.c);
    for (let j = 0; j < s.nz; j++)
      for (let i = 0; i < s.nx; i++) {
        const c = j * s.nx + i;
        const l = [...own[c]];
        for (const [di, dj] of [
          [1, 0],
          [0, 1],
        ])
          for (let a = 1; a < R; a++) {
            const i0 = i - di * a,
              j0 = j - dj * a;
            if (i0 < 0 || j0 < 0) break;
            const A = own[j0 * s.nx + i0];
            if (!A.length) continue;
            for (let b = 1; b <= R - a; b++) {
              const i1 = i + di * b,
                j1 = j + dj * b;
              if (i1 >= s.nx || j1 >= s.nz) break;
              for (const ya of A)
                for (const yb of own[j1 * s.nx + i1]) {
                  if (Math.abs(ya - yb) > 0.25) continue;
                  const y = (ya * b + yb * a) / (a + b);
                  if (!l.some((h) => Math.abs(h - y) < 0.3)) l.push(y);
                }
            }
            break;
          }
        l.sort((p, q) => p - q);
        start[c] = ys.length;
        ys.push(...l);
      }
    start[N] = ys.length;
    return [start, Float32Array.from(ys)];
  }

  /** Sols de cette case, du plus bas au plus haut : [hauteur, place au-dessus]. */
  private floors(x: number, z: number): [number, number][] {
    const s = this.solid;
    const i = Math.floor((x - s.x0) / s.c),
      j = Math.floor((z - s.z0) / s.c);
    if (i < 0 || j < 0 || i >= s.nx || j >= s.nz) return [];
    const c = j * s.nx + i;
    const out: [number, number][] = [];
    for (let k = this.ts[c]; k < this.ts[c + 1]; k++) {
      const y = this.ty[k];
      let head = 9;
      for (let q = s.start[c]; q < s.start[c + 1]; q++) if (s.y[2 * q] > y + 0.05) head = Math.min(head, s.y[2 * q] - y);
      if (head > 0.7) out.push([y, head]);
    }
    return out;
  }

  /** Debout, baissé ou à quatre pattes, et place libre autour du corps ; null si l'on ne passe pas. */
  private posture(x: number, y: number, z: number, head: number): [Mode, number] | null {
    const d = (h: number) => distance(this.field, x, y + h, z);
    if (head > 1.72) {
      const r = Math.min(d(0.55), d(0.85), d(1.15), d(1.45));
      if (r > 0.13) return [Mode.Walk, r];
    }
    if (head > 1.2) {
      const r = Math.min(d(0.5), d(0.75), d(1));
      if (r > 0.13) return [Mode.Duck, r];
    }
    const r = Math.min(d(0.35), d(0.45));
    return r > 0.12 ? [Mode.Crawl, r] : null;
  }

  /** Point praticable le plus proche ; `y` départage les étages. */
  nearest(x: number, z: number, y = 0.2, reach = 1.2, ok?: (n: number) => boolean): number {
    let best = -1,
      bd = Infinity;
    const r = Math.ceil(reach / G);
    const ci = Math.round((x - this.x0) / G),
      cj = Math.round((z - this.z0) / G);
    for (let j = Math.max(0, cj - r); j <= Math.min(this.nz - 1, cj + r); j++)
      for (let i = Math.max(0, ci - r); i <= Math.min(this.nx - 1, ci + r); i++) {
        const c = j * this.nx + i;
        for (let n = this.cells[c]; n < this.cells[c] + this.count[c]; n++) {
          if (ok && !ok(n)) continue;
          const d = Math.hypot(this.X[n] - x, this.Z[n] - z) + Math.abs(this.Y[n] - y) * 1.5 + (this.M[n] === Mode.Walk ? 0 : 0.5) + Math.max(0, BODY - this.room[n]);
          if (d < bd) {
            bd = d;
            best = n;
          }
        }
      }
    return best;
  }

  at(n: number): Step {
    return { x: this.X[n], y: this.Y[n], z: this.Z[n], m: this.M[n] };
  }

  /** Coût pour aller de u à v, à `k` cases l'un de l'autre ; Infinity si impossible. */
  private cost(u: number, v: number, d: number, k: number): number {
    const dy = this.Y[v] - this.Y[u];
    const m = this.M[v];
    let c = d * (m === Mode.Crawl ? 14 : m === Mode.Duck ? 2 : 1);
    if (this.room[v] < BODY + 0.06) c += (BODY + 0.06 - this.room[v]) * 42 * d;
    // bord extérieur : on n'y marche que faute de mieux
    if (this.axis) c += (this.axis * Math.abs(this.Z[v]) + (Math.abs(this.Z[v]) > this.W / 2 - 0.3 ? 2 : 0)) * d;
    const wall = dy > 0.34 || dy < -0.4;
    if (k > 1 && !wall) return this.leap(u, v, d) ? c + 2.2 + Math.abs(dy) : Infinity;
    if (!wall) return c + Math.abs(dy) * 0.5;
    if (Math.abs(dy) > UP_MAX || k > 3 || d > G * 3.1 || m === Mode.Crawl) return Infinity;
    // il faut de la place le long de la paroi pour se hisser ou descendre
    const [lo, hi] = dy > 0 ? [u, v] : [v, u];
    for (let h = this.Y[lo] + 0.5; h < this.Y[hi] + 0.7; h += 0.3) if (distance(this.field, this.X[lo], h, this.Z[lo]) < 0.02) return Infinity;
    return dy > 0 ? c + 1 + dy * 1.6 : c + 1.6 - dy * 2;
  }

  /** Saut au-dessus d'un vide : rien sur la trajectoire du corps. */
  private leap(u: number, v: number, d: number): boolean {
    if (this.M[u] !== Mode.Walk || this.M[v] !== Mode.Walk) return false;
    let gap = false;
    const n = Math.ceil(d / 0.12);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = this.X[u] + (this.X[v] - this.X[u]) * t,
        z = this.Z[u] + (this.Z[v] - this.Z[u]) * t,
        y = this.Y[u] + (this.Y[v] - this.Y[u]) * t + 0.5 * t * (1 - t);
      if (Math.min(distance(this.field, x, y + 0.15, z), distance(this.field, x, y + 0.6, z), distance(this.field, x, y + 1, z), distance(this.field, x, y + 1.4, z)) < 0.1) return false;
      const h = this.floor(x, z, y, 0.1);
      if (h === null || h < y - 0.45) gap = true;
    }
    return gap;
  }

  /** Arbre des plus courts chemins vers un but : suivant[n], ou −1. */
  private tree(goal: number): Int32Array {
    const key = String(goal);
    const known = this.trees.get(key);
    if (known) return known;
    const N = this.X.length;
    const dist = new Float64Array(N).fill(Infinity);
    const next = new Int32Array(N).fill(-1);
    dist[goal] = 0;
    next[goal] = goal;
    const heap: number[] = [goal],
      prio: number[] = [0];
    const swap = (a: number, b: number) => {
      [heap[a], heap[b]] = [heap[b], heap[a]];
      [prio[a], prio[b]] = [prio[b], prio[a]];
    };
    while (heap.length) {
      const v = heap[0],
        p = prio[0];
      const ln = heap.pop()!,
        lp = prio.pop()!;
      if (heap.length) {
        heap[0] = ln;
        prio[0] = lp;
        for (let i = 0; ; ) {
          let k = i;
          const l = 2 * i + 1;
          if (l < heap.length && prio[l] < prio[k]) k = l;
          if (l + 1 < heap.length && prio[l + 1] < prio[k]) k = l + 1;
          if (k === i) break;
          swap(i, k);
          i = k;
        }
      }
      if (p > dist[v]) continue;
      const i = Math.round((this.X[v] - this.x0) / G),
        j = Math.round((this.Z[v] - this.z0) / G);
      for (const [da, db] of DIRS)
        for (let k = 1; k <= (da && db ? 1 : LEAP); k++) {
          const a = da * k,
            b = db * k;
          if (i + a < 0 || j + b < 0 || i + a >= this.nx || j + b >= this.nz) break;
          const c = (j + b) * this.nx + i + a;
          for (let u = this.cells[c]; u < this.cells[c] + this.count[c]; u++) {
            if (p + G * k >= dist[u]) continue;
            const q = p + this.cost(u, v, a && b ? G * 1.414 : G * k, k);
            if (q >= dist[u]) continue;
            dist[u] = q;
            next[u] = v;
            heap.push(u);
            prio.push(q);
            for (let e = heap.length - 1; e > 0; ) {
              const f = (e - 1) >> 1;
              if (prio[f] <= prio[e]) break;
              swap(f, e);
              e = f;
            }
          }
        }
    }
    this.trees.set(key, next);
    return next;
  }

  reachable(from: number, to: number) {
    return from >= 0 && to >= 0 && this.tree(to)[from] >= 0;
  }

  /** Hauteur du sol sous un point, la plus haute à portée de pas de `y` ; null au-dessus de l'eau. */
  floor(x: number, z: number, y = 9, up = 0.42): number | null {
    const s = this.solid;
    const fx = (x - s.x0) / s.c - 0.5,
      fz = (z - s.z0) / s.c - 0.5;
    const i = Math.floor(fx),
      j = Math.floor(fz);
    let sum = 0,
      w = 0;
    for (let b = 0; b <= 1; b++)
      for (let a = 0; a <= 1; a++) {
        const I = i + a,
          J = j + b;
        if (I < 0 || J < 0 || I >= s.nx || J >= s.nz) continue;
        const c = J * s.nx + I;
        let h = -1;
        for (let k = this.ts[c]; k < this.ts[c + 1]; k++) if (this.ty[k] <= y + up) h = this.ty[k];
        if (h < 0) continue;
        const q = (a ? fx - i : 1 - fx + i) * (b ? fz - j : 1 - fz + j) + 1e-5;
        sum += h * q;
        w += q;
      }
    return w > 1e-3 ? sum / w : null;
  }

  private clear(x: number, y: number, z: number, m: Mode) {
    const f = this.field;
    return m === Mode.Walk ? Math.min(distance(f, x, y + 0.55, z), distance(f, x, y + 0.85, z), distance(f, x, y + 1.15, z), distance(f, x, y + 1.45, z)) : m === Mode.Duck ? Math.min(distance(f, x, y + 0.5, z), distance(f, x, y + 0.95, z)) : distance(f, x, y + 0.4, z);
  }

  /** Peut-on aller tout droit de a à b sans changer d'allure ? */
  private straight(a: Step, b: Step): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.ceil(d / 0.09);
    const need = Math.min(BODY, this.clear(a.x, a.y, a.z, a.m), this.clear(b.x, b.y, b.z, b.m)) - 0.01;
    let y = a.y;
    for (let i = 1; i < n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n,
        z = a.z + ((b.z - a.z) * i) / n;
      const h = this.floor(x, z, y, 0.2);
      if (h === null || Math.abs(h - y) > 0.2 || this.clear(x, h, z, a.m) < need) return false;
      y = h;
    }
    return Math.abs(b.y - y) < 0.22;
  }

  /** Chemin lissé d'un point à un autre (nœuds), points tous les 10 cm environ. */
  path(from: number, to: number, start?: { x: number; z: number }, end?: { x: number; z: number }): Step[] | null {
    if (from < 0 || to < 0) return null;
    const next = this.tree(to);
    if (next[from] < 0) return null;
    const raw: Step[] = [this.at(from)];
    for (let n = from, k = 0; n !== to && k < 4000; k++) {
      n = next[n];
      raw.push(this.at(n));
    }
    // vrais vides à sauter, repérés avant d'ajuster les deux bouts
    const gaps = raw.map((b, i) => i > 0 && Math.hypot(b.x - raw[i - 1].x, b.z - raw[i - 1].z) > G * 1.5);
    if (start && Math.hypot(start.x - raw[0].x, start.z - raw[0].z) < 0.6) raw[0] = { ...raw[0], x: start.x, z: start.z };
    const e = raw[raw.length - 1];
    if (end && raw.length > 1 && Math.hypot(end.x - e.x, end.z - e.z) < 0.35) raw[raw.length - 1] = { ...e, x: end.x, z: end.z };
    const out: Step[] = [];
    let run: Step[] = [raw[0]];
    const flush = () => {
      out.push(...this.round(run));
      run = [];
    };
    for (let i = 1; i < raw.length; i++) {
      const a = raw[i - 1],
        b = raw[i];
      const dy = b.y - a.y;
      if (dy > 0.34 || dy < -0.4) {
        // paroi : à la verticale, puis on bascule sur le rebord
        flush();
        const m = dy > 0 ? Mode.Up : Mode.Down;
        const lo = dy > 0 ? a : b,
          hi = dy > 0 ? b : a;
        out.push(...climb(lo, hi, m));
      } else if (gaps[i]) {
        flush();
        const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1);
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + dy * t + 1.1 * t * (1 - t) * Math.min(1, n / 9), z: a.z + (b.z - a.z) * t, m: Mode.Leap });
        }
      }
      run.push(b);
    }
    flush();
    return out;
  }

  /** Traversée suspendue d'un bout à l'autre (barres de singe), ou null si le module n'en a pas. */
  hang(from: number, to: number): Step[] | null {
    const bar = this.hint.hang;
    if (!bar || from < 0 || to < 0) return null;
    const s = Math.sign(this.X[to] - this.X[from]) || 1;
    // dernier appui avant le vide et premier après, dans l'axe
    let a = -1,
      b = -1;
    for (let n = 0; n < this.X.length; n++) {
      if (Math.abs(this.Z[n]) > G * 0.8 || this.Y[n] > 0.5) continue;
      const x = this.X[n] * s;
      if (x < 0 && (a < 0 || x > this.X[a] * s) && this.reachable(from, n)) a = n;
      if (x > 0 && (b < 0 || x < this.X[b] * s) && this.reachable(n, to)) b = n;
    }
    if (a < 0 || b < 0) return null;
    const p = this.path(from, a),
      q = this.path(b, to);
    if (!p || !q) return null;
    const A = this.at(a),
      B = this.at(b);
    const n = Math.ceil(Math.abs(B.x - A.x) / 0.1);
    const mid: Step[] = Array.from({ length: n + 1 }, (_, k) => ({ x: A.x + ((B.x - A.x) * k) / n, y: A.y, z: A.z + ((B.z - A.z) * k) / n, m: Mode.Hang }));
    return [...p, ...mid, ...q];
  }

  private round(run: Step[]): Step[] {
    if (run.length < 3) return run;
    // raccourcis en ligne droite, courts pour garder l'axe des obstacles
    const key: Step[] = [run[0]];
    for (let i = 0; i < run.length - 1; ) {
      let k = i + 1;
      for (let j = Math.min(run.length - 1, i + 9); j > i + 1; j--)
        if (run.slice(i, j + 1).every((s) => s.m === run[i].m) && this.straight(run[i], run[j])) {
          k = j;
          break;
        }
      key.push(run[k]);
      i = k;
    }
    // coins arrondis (Chaikin)
    let pts = key;
    for (let r = 0; r < 3; r++) {
      const q: Step[] = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i],
          b = pts[i + 1];
        if (i) q.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25, z: a.z * 0.75 + b.z * 0.25, m: a.m });
        if (i < pts.length - 2) q.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75, z: a.z * 0.25 + b.z * 0.75, m: b.m });
      }
      q.push(pts[pts.length - 1]);
      pts = q;
    }
    // points réguliers, hauteur lue sur le sol puis adoucie
    const out: Step[] = [{ ...pts[0], y: run[0].y }];
    let y = run[0].y;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.round(d / 0.1));
      for (let k = 1; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n,
          z = a.z + ((b.z - a.z) * k) / n;
        // au ras d'un bord, la case peut donner l'étage du dessous : le tracé fait foi
        const ref = a.y + ((b.y - a.y) * k) / n;
        const h = this.floor(x, z, y) ?? y;
        y = h < y - 0.3 && h < ref - 0.4 ? ref : h;
        out.push({ x, y, z, m: b.m });
      }
    }
    const ys = out.map((s) => s.y);
    for (let i = 1; i < out.length - 1; i++) {
      let sum = 0,
        w = 0;
      for (let k = Math.max(0, i - 2); k <= Math.min(out.length - 1, i + 2); k++) {
        sum += ys[k];
        w++;
      }
      // jamais sous le sol de plus d'un ou deux centimètres
      out[i].y = Math.max(sum / w, ys[i] - 0.02);
    }
    return out;
  }

  /** Points du sol au bord de l'eau, dehors dans la direction (dx, dz) : pour s'asseoir, sauter, remonter. */
  edge(x: number, z: number, dx: number, dz: number, maxY = 9): Step | null {
    let last: Step | null = null;
    for (let s = 0; s < 14; s += 0.06) {
      const px = x + dx * s,
        pz = z + dz * s;
      const h = this.floor(px, pz, last ? last.y : maxY, last ? 0.25 : 0);
      if (h === null || (last && h < last.y - 0.25)) {
        if (last || s > 9) break;
        continue;
      }
      last = { x: px, y: h, z: pz, m: Mode.Walk };
    }
    return last;
  }
}
