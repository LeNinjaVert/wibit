import { climb, Mode, type Step } from './nav';

/** Trajet d'un baigneur, en coordonnées du parc : points, longueur cumulée, allure et cap. */
export interface Route {
  p: Step[];
  s: Float32Array;
  h: Float32Array;
  end: number;
}

const flat = (a: Step, b: Step) => Math.hypot(b.x - a.x, b.z - a.z);

/** Relie `from` au début du tracé (marche, ou paroi si la différence de niveau l'exige), puis calcule longueurs et caps. */
export function makeRoute(from: { x: number; y: number; z: number }, steps: Step[], yaw: number): Route {
  const p: Step[] = [];
  const first = steps[0];
  const start: Step = { x: from.x, y: from.y, z: from.z, m: Mode.Walk };
  const add = (q: Step) => {
    const l = p[p.length - 1];
    if (l && l.m === q.m && Math.hypot(l.x - q.x, l.y - q.y, l.z - q.z) < 0.02) return;
    p.push(q);
  };
  add(start);
  if (first) {
    const dy = first.y - from.y;
    if (Math.abs(dy) > 0.34 && flat(start, first) > 0.02) for (const q of climb(dy > 0 ? start : first, dy > 0 ? first : start, dy > 0 ? Mode.Up : Mode.Down)) add(q);
    else {
      const n = Math.floor(flat(start, first) / 0.12);
      for (let i = 1; i < n; i++) add({ x: from.x + ((first.x - from.x) * i) / n, y: from.y + (dy * i) / n, z: from.z + ((first.z - from.z) * i) / n, m: first.m === Mode.Hang ? Mode.Walk : first.m });
    }
  }
  for (const q of steps) add(q);
  const n = p.length;
  const s = new Float32Array(n),
    h = new Float32Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y, p[i].z - p[i - 1].z);
  let last = yaw;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && p[j].m === p[i].m) j++;
    const m = p[i].m;
    if (m === Mode.Up || m === Mode.Down) {
      const a = p[i],
        b = p[j - 1];
      if (flat(a, b) > 0.03) last = Math.atan2(b.x - a.x, b.z - a.z);
      // descente d'une vraie paroi : à reculons, face à elle
      const face = m === Mode.Down && a.y - b.y > 0.75 ? last + Math.PI : last;
      for (let k = i; k < j; k++) h[k] = face;
      if (face !== last) last = face;
    } else
      for (let k = i; k < j; k++) {
        const a = p[Math.max(i, k - 1)],
          b = p[Math.min(j - 1, k + 3)];
        if (flat(a, b) > 0.05) last = Math.atan2(b.x - a.x, b.z - a.z);
        h[k] = last;
      }
    i = j;
  }
  return { p, s, h, end: s[n - 1] };
}

export interface Spot {
  i: number;
  x: number;
  y: number;
  z: number;
  m: Mode;
  h: number;
  /** Avancement 0..1 dans le passage en cours (saut, paroi, suspension). */
  k: number;
}

/** Position à la distance `s` du départ ; `i` : dernier indice connu. */
export function along(r: Route, s: number, i: number, out: Spot): Spot {
  const n = r.p.length;
  while (i < n - 2 && r.s[i + 1] <= s) i++;
  const a = r.p[i],
    b = r.p[Math.min(n - 1, i + 1)];
  const d = r.s[Math.min(n - 1, i + 1)] - r.s[i];
  const t = d > 1e-5 ? Math.max(0, Math.min(1, (s - r.s[i]) / d)) : 0;
  out.i = i;
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.m = b.m;
  out.h = r.h[Math.min(n - 1, i + 1)];
  if (b.m === Mode.Leap || b.m === Mode.Hang || b.m === Mode.Up || b.m === Mode.Down) {
    let u = i + 1,
      v = i + 1;
    while (u > 0 && r.p[u - 1].m === b.m) u--;
    while (v < n - 1 && r.p[v + 1].m === b.m) v++;
    out.k = Math.max(0, Math.min(1, (s - r.s[u]) / Math.max(0.01, r.s[v] - r.s[u])));
  } else out.k = 0;
  return out;
}
