import * as THREE from 'three';

/*
 * Volume plein d'un module, lu sur la géométrie réellement affichée.
 *
 * Chaque triangle est projeté sur une grille horizontale ; dans chaque case, les faces rencontrées de haut
 * en bas délimitent des tranches pleines. On en tire un champ de distance signé (positif dehors, négatif
 * dedans) : c'est lui qui empêche un corps d'entrer dans une paroi, un poteau ou une arche.
 * Repère du module : x = longueur, z = largeur, y = hauteur, eau en y = 0.
 */

export interface Solid {
  /** Pas horizontal (m) et origine de la grille. */
  c: number;
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  /** Tranches pleines [bas, haut] de la case i : y[2k], y[2k+1] pour k de start[i] à start[i+1]. */
  start: Uint32Array;
  y: Float32Array;
}

/** Sous l'eau, tout volume est prolongé : personne ne passe sous un module. */
const DEEP = -0.6;
const MARGIN = 0.4;

/** Composantes connexes d'un maillage et étanchéité de chacune (volume fermé ou simple panneau). */
function components(pos: Float64Array, tri: Uint32Array): { of: Int32Array; closed: boolean[] } {
  const n = pos.length / 3;
  const key = new Map<string, number>();
  const weld = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] * 5000)},${Math.round(pos[i * 3 + 1] * 5000)},${Math.round(pos[i * 3 + 2] * 5000)}`;
    let v = key.get(k);
    if (v === undefined) key.set(k, (v = i));
    weld[i] = v;
  }
  const parent = new Uint32Array(n).map((_, i) => i);
  const find = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const edges = new Map<number, number>();
  const T = tri.length / 3;
  for (let t = 0; t < T; t++) {
    const a = weld[tri[t * 3]],
      b = weld[tri[t * 3 + 1]],
      c = weld[tri[t * 3 + 2]];
    if (a === b || b === c || a === c) continue;
    parent[find(a)] = find(b);
    parent[find(b)] = find(c);
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const k = u < v ? u * n + v : v * n + u;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  }
  const ids = new Map<number, number>();
  const of = new Int32Array(T);
  const open: number[] = [],
    all: number[] = [];
  const idOf = (r: number) => {
    let i = ids.get(r);
    if (i === undefined) {
      ids.set(r, (i = all.length));
      all.push(0);
      open.push(0);
    }
    return i;
  };
  for (let t = 0; t < T; t++) of[t] = idOf(find(weld[tri[t * 3]]));
  for (const [k, m] of edges) {
    const i = idOf(find(Math.floor(k / n)));
    all[i]++;
    if (m % 2) open[i]++;
  }
  // une reconstruction 3D garde quelques trous : elle reste un volume
  return { of, closed: all.map((a, i) => open[i] <= a * 0.03) };
}

/** Relevé du volume d'un modèle placé à l'origine (sans rotation). */
export function buildSolid(model: THREE.Object3D, L: number, W: number, c = 0.08): Solid {
  const x0 = -L / 2 - MARGIN,
    z0 = -W / 2 - MARGIN;
  const nx = Math.ceil((L + 2 * MARGIN) / c),
    nz = Math.ceil((W + 2 * MARGIN) / c);
  const hits: number[][] = Array.from({ length: nx * nz }, () => []); // triplets y, sens, volume
  const thin: number[][] = Array.from({ length: nx * nz }, () => []);
  let base = 0;
  model.updateMatrixWorld(true);
  const inv = model.matrixWorld.clone().invert();
  const v = new THREE.Vector3();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.decal) return;
    const P = mesh.geometry.getAttribute('position');
    const M = inv.clone().multiply(mesh.matrixWorld);
    const flip = M.determinant() < 0;
    const pos = new Float64Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(M);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const I = mesh.geometry.index;
    const tri = I ? Uint32Array.from(I.array) : new Uint32Array(P.count).map((_, i) => i);
    const { of, closed } = components(pos, tri);
    for (let t = 0; t < tri.length / 3; t++) {
      const [a, b, d] = [tri[t * 3] * 3, tri[t * 3 + 1] * 3, tri[t * 3 + 2] * 3];
      const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
      const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
      const dx = pos[d], dy = pos[d + 1], dz = pos[d + 2];
      const area = (bx - ax) * (dz - az) - (bz - az) * (dx - ax); // > 0 : face tournée vers le bas
      const solid = closed[of[t]];
      if (!solid) {
        // panneau, filet, sangle : mince tranche partout où il passe
        const l = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(dx - ax, dy - ay, dz - az), Math.hypot(dx - bx, dy - by, dz - bz));
        const n = Math.max(1, Math.ceil(l / (c * 0.7)));
        for (let i = 0; i <= n; i++)
          for (let j = 0; j <= n - i; j++) {
            const u = i / n,
              w = j / n;
            const ix = Math.floor((ax + (bx - ax) * u + (dx - ax) * w - x0) / c),
              iz = Math.floor((az + (bz - az) * u + (dz - az) * w - z0) / c);
            if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue;
            const y = ay + (by - ay) * u + (dy - ay) * w;
            thin[iz * nx + ix].push(y - c * 0.45, y + c * 0.45);
          }
        continue;
      }
      if (Math.abs(area) < 1e-9) continue;
      const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, dx) - x0) / c - 0.5)),
        i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, dx) - x0) / c - 0.5));
      const j0 = Math.max(0, Math.ceil((Math.min(az, bz, dz) - z0) / c - 0.5)),
        j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, dz) - z0) / c - 0.5));
      const dir = area > 0 !== flip ? -1 : 1;
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          // léger décalage : jamais pile sur une arête
          const px = x0 + (i + 0.5) * c + 1.3e-5,
            pz = z0 + (j + 0.5) * c + 2.7e-5;
          const u = ((px - ax) * (dz - az) - (pz - az) * (dx - ax)) / area,
            w = ((bx - ax) * (pz - az) - (bz - az) * (px - ax)) / area;
          if (u < 0 || w < 0 || u + w > 1) continue;
          hits[j * nx + i].push(ay + (by - ay) * u + (dy - ay) * w, dir, base + of[t]);
        }
    }
    base += closed.length;
  });
  const start = new Uint32Array(nx * nz + 1);
  const ys: number[] = [];
  for (let i = 0; i < nx * nz; i++) {
    const spans: [number, number][] = [];
    const h = hits[i];
    if (h.length) {
      const by = new Map<number, [number, number][]>();
      for (let k = 0; k < h.length; k += 3) {
        const l = by.get(h[k + 2]);
        if (l) l.push([h[k], h[k + 1]]);
        else by.set(h[k + 2], [[h[k], h[k + 1]]]);
      }
      for (const l of by.values()) {
        l.sort((a, b) => b[0] - a[0]);
        let depth = 0,
          top = 0;
        for (const [y, d] of l) {
          if (depth === 0) top = y;
          depth += d;
          if (depth === 0 || (depth < 0 && d < 0)) {
            spans.push([y, top]);
            depth = 0;
          }
        }
        if (depth !== 0) spans.push([Math.min(top - 0.04, l[l.length - 1][0]), top]);
      }
    }
    for (let k = 0; k < thin[i].length; k += 2) spans.push([thin[i][k], thin[i][k + 1]]);
    spans.sort((a, b) => a[0] - b[0]);
    start[i] = ys.length / 2;
    let cur: [number, number] | null = null;
    for (const s of spans) {
      if (s[0] < 0.02) s[0] = DEEP;
      if (cur && s[0] <= cur[1] + 0.05) cur[1] = Math.max(cur[1], s[1]);
      else {
        if (cur) ys.push(cur[0], cur[1]);
        cur = [s[0], s[1]];
      }
    }
    if (cur) ys.push(cur[0], cur[1]);
  }
  start[nx * nz] = ys.length / 2;
  return { c, x0, z0, nx, nz, start, y: Float32Array.from(ys) };
}

/** Champ de distance signé, en centimètres (−127 à 127), sur une grille régulière. */
export interface Field {
  c: number;
  x0: number;
  y0: number;
  z0: number;
  nx: number;
  ny: number;
  nz: number;
  d: Int8Array;
}

/** Transformée de distance euclidienne exacte à une dimension (Felzenszwalb). */
function edt(f: Float32Array, n: number, off: number, stride: number, v: Int32Array, z: Float32Array, g: Float32Array) {
  let k = 0;
  for (let q = 0; q < n; q++) g[q] = f[off + q * stride];
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    f[off + q * stride] = (q - v[k]) * (q - v[k]) + g[v[k]];
  }
}

export function buildField(s: Solid, top: number): Field {
  const { c, x0, z0, nx, nz } = s;
  const y0 = -0.4;
  const ny = Math.ceil((top + 0.5 - y0) / c);
  const N = nx * ny * nz;
  const out = new Float32Array(N).fill(1e6),
    inn = new Float32Array(N).fill(0);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++)
      for (let k = s.start[j * nx + i]; k < s.start[j * nx + i + 1]; k++) {
        const a = Math.max(0, Math.ceil((s.y[2 * k] - y0) / c - 0.5)),
          b = Math.min(ny - 1, Math.floor((s.y[2 * k + 1] - y0) / c - 0.5));
        for (let q = a; q <= b; q++) {
          const o = (j * ny + q) * nx + i;
          out[o] = 0;
          inn[o] = 1e6;
        }
      }
  const m = Math.max(nx, ny, nz);
  const v = new Int32Array(m),
    z = new Float32Array(m + 1),
    g = new Float32Array(m);
  for (const f of [out, inn]) {
    for (let j = 0; j < nz; j++) for (let q = 0; q < ny; q++) edt(f, nx, (j * ny + q) * nx, 1, v, z, g);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) edt(f, ny, j * ny * nx + i, nx, v, z, g);
    for (let q = 0; q < ny; q++) for (let i = 0; i < nx; i++) edt(f, nz, q * nx + i, nx * ny, v, z, g);
  }
  const d = new Int8Array(N);
  for (let i = 0; i < N; i++) {
    const e = out[i] > 0 ? Math.sqrt(out[i]) - 0.5 : 0.5 - Math.sqrt(inn[i]);
    d[i] = Math.max(-127, Math.min(127, Math.round(e * c * 100)));
  }
  return { c, x0, y0, z0, nx, ny, nz, d };
}

/** Distance signée (m) au module le plus proche de ce point, dans son repère ; 1,27 au-delà de la grille. */
export function distance(f: Field, x: number, y: number, z: number): number {
  const fx = (x - f.x0) / f.c - 0.5,
    fy = (y - f.y0) / f.c - 0.5,
    fz = (z - f.z0) / f.c - 0.5;
  if (fx < 0 || fz < 0 || fx >= f.nx - 1 || fz >= f.nz - 1 || fy >= f.ny - 1) return 1.27;
  const gy = Math.max(0, fy);
  const i = fx | 0,
    k = gy | 0,
    j = fz | 0;
  const u = fx - i,
    v = gy - k,
    w = fz - j;
  const o = (j * f.ny + k) * f.nx + i,
    Y = f.nx,
    Z = f.nx * f.ny,
    d = f.d;
  const a = (d[o] * (1 - u) + d[o + 1] * u) * (1 - v) + (d[o + Y] * (1 - u) + d[o + Y + 1] * u) * v;
  const b = (d[o + Z] * (1 - u) + d[o + Z + 1] * u) * (1 - v) + (d[o + Z + Y] * (1 - u) + d[o + Z + Y + 1] * u) * v;
  return (a * (1 - w) + b * w) / 100;
}
