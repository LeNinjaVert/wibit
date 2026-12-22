/*
 * Fabrique public/people/people.bin : vrais corps (MakeHuman, CC0) habillés pour la baignade,
 * en trois niveaux de détail, et mouvements captés (CMU) recalés sur un squelette de 21 os.
 *
 *   node scripts/people/bake.mjs <dossier makehuman/data> <dossier cmu-mocap/data>
 *
 * Tous les corps partagent la même topologie : une seule géométrie par niveau de détail, dont les
 * positions viennent d'une table « corps × sommet ». Le moteur mélange deux corps par personne.
 */
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { add, cross, dot, norm, qaxis, qrot, sub } from './bvh.mjs';
import { BONES, FPS, buildClips } from './clips.mjs';

const [, , MH, CMU] = process.argv;
const OUT = path.resolve(import.meta.dirname, '../../public/people');
await MeshoptSimplifier.ready;

// ------------------------------------------------------------------ corps de base
const obj = fs.readFileSync(MH + '/3dobjs/base.obj', 'utf8').split('\n');
const base = [];
const faces = { body: [], eye: [] };
let group = '';
for (const l of obj) {
  if (l.startsWith('v ')) base.push(...l.split(/\s+/).slice(1, 4).map(Number));
  else if (l.startsWith('g ')) group = l.split(/\s+/)[1];
  else if (l.startsWith('f ')) {
    const k = group === 'body' ? 'body' : group === 'helper-l-eye' || group === 'helper-r-eye' ? 'eye' : null;
    if (!k) continue;
    const v = l.trim().split(/\s+/).slice(1).map((x) => parseInt(x) - 1);
    faces[k].push([v[0], v[1], v[2]]);
    if (v.length === 4) faces[k].push([v[0], v[2], v[3]]);
  }
}
const NV = base.length / 3;

const cacheT = new Map();
function target(f) {
  if (cacheT.has(f)) return cacheT.get(f);
  const p = `${MH}/targets/macrodetails/${f}.target`;
  const r = [];
  if (fs.existsSync(p))
    for (const l of fs.readFileSync(p, 'utf8').split('\n')) {
      if (!l || l[0] === '#') continue;
      const [i, x, y, z] = l.trim().split(/\s+/).map(Number);
      r.push([i, x, y, z]);
    }
  else console.warn('cible absente', f);
  cacheT.set(f, r);
  return r;
}

/** Corps : sexe, âge (ans), muscle, poids, taille (0..1), origines (caucasien, africain, asiatique). */
const BODIES = [
  { id: 'homme', g: 'male', age: 28, m: 0.66, w: 0.48, h: 0.55, r: [1, 0, 0] },
  { id: 'hommeFort', g: 'male', age: 46, m: 0.55, w: 0.8, h: 0.5, r: [0.8, 0, 0.2] },
  { id: 'hommeFin', g: 'male', age: 23, m: 0.6, w: 0.36, h: 0.62, r: [0.1, 0.9, 0] },
  { id: 'femme', g: 'female', age: 29, m: 0.5, w: 0.48, h: 0.5, r: [1, 0, 0] },
  { id: 'femmeForte', g: 'female', age: 45, m: 0.45, w: 0.76, h: 0.48, r: [0.6, 0.4, 0] },
  { id: 'femmeFine', g: 'female', age: 23, m: 0.58, w: 0.4, h: 0.55, r: [0, 0.3, 0.7] },
  { id: 'ado', g: 'male', age: 15, m: 0.52, w: 0.44, h: 0.5, r: [0.6, 0.3, 0.1] },
  { id: 'adote', g: 'female', age: 15, m: 0.5, w: 0.45, h: 0.5, r: [0.7, 0.1, 0.2] },
  { id: 'garcon', g: 'male', age: 9, m: 0.5, w: 0.48, h: 0.5, r: [0.6, 0.2, 0.2] },
  { id: 'fille', g: 'female', age: 9, m: 0.5, w: 0.46, h: 0.5, r: [0.6, 0.2, 0.2] },
];
const RACES = ['caucasian', 'african', 'asian'];
const tri = (v) => ({ min: Math.max(0, 1 - 2 * v), max: Math.max(0, 2 * v - 1), average: 1 - Math.abs(2 * v - 1) });

function shapeBody(B) {
  const V = Float64Array.from(base);
  const age = B.age < 25 ? (B.age - 1) / 48 : (B.age - 25) / 130 + 0.5;
  const A = { baby: 0, child: 0, young: 0, old: 0 };
  if (age < 0.5) {
    A.baby = Math.max(0, 1 - age * 5.333);
    A.young = Math.max(0, (age - 0.1875) * 3.2);
    A.child = Math.max(0, Math.min(1, 5.333 * age) - A.young);
  } else {
    A.old = Math.max(0, age * 2 - 1);
    A.young = 1 - A.old;
  }
  const M = tri(B.m),
    W = tri(B.w),
    H = tri(B.h);
  const apply = (f, k) => {
    if (k < 1e-4) return;
    for (const [i, x, y, z] of target(f)) {
      V[i * 3] += x * k;
      V[i * 3 + 1] += y * k;
      V[i * 3 + 2] += z * k;
    }
  };
  for (const [a, ka] of Object.entries(A)) {
    if (!ka) continue;
    RACES.forEach((r, i) => apply(`${r}-${B.g}-${a}`, ka * B.r[i]));
    for (const [m, km] of Object.entries(M))
      for (const [w, kw] of Object.entries(W)) {
        const k = ka * km * kw;
        if (k < 1e-4) continue;
        apply(`universal-${B.g}-${a}-${m}muscle-${w}weight`, k);
        for (const h of ['min', 'max']) apply(`height/${B.g}-${a}-${m}muscle-${w}weight-${h}height`, k * H[h]);
      }
  }
  for (let i = 0; i < V.length; i++) V[i] /= 10;
  return V;
}

// ------------------------------------------------------------------ squelette réduit
const skel = JSON.parse(fs.readFileSync(MH + '/rigs/default.mhskel', 'utf8'));
const mhw = JSON.parse(fs.readFileSync(MH + '/rigs/default_weights.mhw', 'utf8')).weights;
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
const toMine = (n) => {
  const s = n.endsWith('.L') ? 'L' : n.endsWith('.R') ? 'R' : '';
  const t = n.replace(/\.[LR]$/, '');
  if (/^(root|spine05|pelvis)/.test(t)) return BI.hips;
  if (/^spine0[34]/.test(t)) return BI.spine;
  if (/^(spine0[12]|breast)/.test(t)) return BI.chest;
  if (/^neck0[12]/.test(t)) return BI.neck;
  if (/^(clavicle|shoulder)/.test(t)) return BI['clav' + s];
  if (/^upperarm/.test(t)) return BI['arm' + s];
  if (/^lowerarm/.test(t)) return BI['fore' + s];
  if (/^(wrist|finger|metacarpal)/.test(t)) return BI['hand' + s];
  if (/^upperleg/.test(t)) return BI['thigh' + s];
  if (/^lowerleg/.test(t)) return BI['shin' + s];
  if (/^(foot|metatarsal)/.test(t)) return BI['foot' + s];
  if (/^toe/.test(t)) return BI['toe' + s];
  return BI.head;
};
const W = new Float32Array(NV * BONES.length);
for (const [n, list] of Object.entries(mhw)) for (const [v, w] of list) W[v * BONES.length + toMine(n)] += w;

const jointOf = (V, n, end = 'head') => {
  const ids = skel.joints[skel.bones[n][end]];
  const s = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) s[k] += V[i * 3 + k] / ids.length;
  return s;
};
function joints(V) {
  const J = {
    spine: jointOf(V, 'spine04'),
    chest: jointOf(V, 'spine02'),
    neck: jointOf(V, 'neck01'),
    head: jointOf(V, 'head'),
  };
  for (const s of ['L', 'R']) {
    J['clav' + s] = jointOf(V, 'clavicle.' + s);
    J['arm' + s] = jointOf(V, 'upperarm01.' + s);
    J['fore' + s] = jointOf(V, 'lowerarm01.' + s);
    J['hand' + s] = jointOf(V, 'wrist.' + s);
    J['thigh' + s] = jointOf(V, 'upperleg01.' + s);
    J['shin' + s] = jointOf(V, 'lowerleg01.' + s);
    J['foot' + s] = jointOf(V, 'foot.' + s);
    J['toe' + s] = jointOf(V, 'toe3-1.' + s);
  }
  J.hips = J.thighL.map((x, i) => (x + J.thighR[i]) / 2);
  return J;
}

/** Doigts détendus : légère flexion de chaque phalange (les mains du modèle de base sont tendues). */
function relaxFingers(V) {
  for (const s of ['L', 'R']) {
    const wrist = jointOf(V, 'wrist.' + s);
    const i1 = jointOf(V, 'finger2-1.' + s),
      p1 = jointOf(V, 'finger5-1.' + s);
    let palm = norm(cross(sub(i1, wrist), sub(p1, wrist)));
    if (s === 'R') palm = palm.map((x) => -x);
    for (let f = 1; f <= 5; f++) {
      const bend = f === 1 ? [0.1, 0.15, 0.15] : [0.22 + f * 0.04, 0.3, 0.22];
      for (let k = 3; k >= 1; k--) {
        // du bout vers la base : chaque articulation entraîne les phalanges suivantes
        const p = jointOf(V, `finger${f}-${k}.${s}`);
        const e = jointOf(V, `finger${f}-${k}.${s}`, 'tail');
        const ax = norm(cross(norm(sub(e, p)), palm));
        const q = qaxis(ax, bend[k - 1]);
        const w = new Map();
        for (let m = k; m <= 3; m++) for (const [v, x] of mhw[`finger${f}-${m}.${s}`] ?? []) w.set(v, (w.get(v) ?? 0) + x);
        for (const [v, x] of w) {
          const o = [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]];
          const r = add(p, qrot(q, sub(o, p)));
          for (let c = 0; c < 3; c++) V[v * 3 + c] = o[c] * (1 - x) + r[c] * x;
        }
      }
    }
  }
}

// voisinage pour le lissage (habits qui ne moulent pas les détails du corps)
const nb = Array.from({ length: NV }, () => new Set());
for (const [a, b, c] of faces.body) {
  nb[a].add(b).add(c);
  nb[b].add(a).add(c);
  nb[c].add(a).add(b);
}
function smooth(V, iter) {
  let a = Float64Array.from(V);
  for (let k = 0; k < iter; k++) {
    const o = Float64Array.from(a);
    for (let i = 0; i < NV; i++) {
      const n = nb[i];
      if (!n.size) continue;
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (const j of n) s += a[j * 3 + c];
        o[i * 3 + c] = a[i * 3 + c] * 0.4 + (s / n.size) * 0.6;
      }
    }
    a = o;
  }
  return a;
}
function normals(P, F, n) {
  const N = new Float64Array(n * 3);
  for (const [a, b, c] of F) {
    const ax = P[a * 3],
      ay = P[a * 3 + 1],
      az = P[a * 3 + 2];
    const ux = P[b * 3] - ax,
      uy = P[b * 3 + 1] - ay,
      uz = P[b * 3 + 2] - az;
    const vx = P[c * 3] - ax,
      vy = P[c * 3 + 1] - ay,
      vz = P[c * 3 + 2] - az;
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      N[i * 3] += x;
      N[i * 3 + 1] += y;
      N[i * 3 + 2] += z;
    }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
    for (let c = 0; c < 3; c++) N[i * 3 + c] /= l;
  }
  return N;
}

const bodies = BODIES.map((B) => {
  const V = shapeBody(B);
  relaxFingers(V);
  // pieds au sol, seulement d'après les sommets du corps
  let min = 1e9,
    max = -1e9;
  for (const [a] of faces.body) {
    min = Math.min(min, V[a * 3 + 1]);
    max = Math.max(max, V[a * 3 + 1]);
  }
  for (let i = 0; i < NV; i++) V[i * 3 + 1] -= min;
  console.log(B.id.padEnd(11), `${(max - min).toFixed(2)} m`);
  return { ...B, V, height: max - min };
});
// corps de référence : moyenne des adultes, support des découpes de vêtements et des peintures
const ref = { V: new Float64Array(NV * 3), id: 'ref' };
for (let i = 0; i < NV * 3; i++) for (let k = 0; k < 6; k++) ref.V[i] += bodies[k].V[i] / 6;
for (const b of [ref, ...bodies]) {
  b.J = joints(b.V);
  b.N = normals(b.V, faces.body, NV);
  b.S = smooth(b.V, 14);
  b.SN = normals(b.S, faces.body, NV);
  b.S2 = smooth(b.S, 40);
  b.SN2 = normals(b.S2, faces.body, NV);
}
const J = ref.J;
const R = (i) => [ref.V[i * 3], ref.V[i * 3 + 1], ref.V[i * 3 + 2]];
const eyeL = jointOf(ref.V, 'eye.L'),
  mouth = jointOf(ref.V, 'oris05', 'tail');
console.log('repères', Object.fromEntries(Object.entries(J).map(([k, v]) => [k, v.map((x) => +x.toFixed(3)).join(' ')])), 'œil', eyeL, 'bouche', mouth);

// ------------------------------------------------------------------ pièces
/* sommet « maître » : mélange de sommets du corps + décalage le long de la normale lissée */
const PART = { skin: 0, eye: 1, shorts: 2, tee: 3, vest: 4, trim: 5, hair: 6, long: 7, pony: 8, bun: 9, curly: 10, cap: 11, glasses: 12 };
const verts = []; // {src:[[i,w]], lay, off, part, aux, u, free, bw}
const tris = Object.fromEntries(Object.keys(PART).map((k) => [k, []]));
const wb = (i) => W.subarray(i * BONES.length, (i + 1) * BONES.length);
const arm = (i) => {
  const w = wb(i);
  return w[BI.armL] + w[BI.foreL] + w[BI.handL] + w[BI.armR] + w[BI.foreR] + w[BI.handR];
};

/** Découpe nette de la peau par une fonction (f > 0 à l'intérieur), avec anneaux supplémentaires. */
function clip(part, F, f, levels, off, lay = 1, keep = () => true) {
  const val = new Map();
  const V0 = new Map();
  const get = (i) => {
    if (!V0.has(i)) V0.set(i, { src: [[i, 1]], f: f(R(i), i) });
    return V0.get(i);
  };
  let T = F.filter((t) => t.every(keep)).map((t) => t.map(get));
  const cut = (a, b, L) => {
    const key = [a, b].map((v) => v.key ?? (v.key = clip.id = (clip.id ?? 0) + 1)).sort((x, y) => x - y).join('_') + '|' + L;
    if (!val.has(key)) {
      const t = (L - a.f) / (b.f - a.f);
      val.set(key, { src: [...a.src.map(([i, w]) => [i, w * (1 - t)]), ...b.src.map(([i, w]) => [i, w * t])], f: L });
    }
    return val.get(key);
  };
  for (const L of [0, ...levels]) {
    const O = [];
    for (const t of T) {
      const s = t.map((v) => v.f >= L - 1e-7);
      const n = s.filter(Boolean).length;
      if (n === 3 || n === 0) {
        if (n || L > 0) O.push(t);
        continue;
      }
      const k = n === 1 ? s.indexOf(true) : s.indexOf(false);
      const a = t[k],
        b = t[(k + 1) % 3],
        c = t[(k + 2) % 3];
      const ab = Math.abs(a.f - L) < 1e-7 ? a : cut(a, b, L),
        ac = Math.abs(a.f - L) < 1e-7 ? a : cut(a, c, L);
      const inA = [a, ab, ac],
        outA = [
          [ab, b, c],
          [ab, c, ac],
        ];
      if (n === 1) {
        O.push(inA);
        if (L > 0) O.push(...outA);
      } else {
        O.push(...outA);
        if (L > 0) O.push(inA);
      }
    }
    T = O.filter((t) => t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]);
  }
  const id = new Map();
  for (const t of T)
    tris[part].push(
      t.map((v) => {
        if (!id.has(v)) {
          const p = [0, 0, 0];
          for (const [i, w] of v.src) for (let c = 0; c < 3; c++) p[c] += ref.V[i * 3 + c] * w;
          id.set(v, verts.push({ src: v.src, lay, off: off(v.f, p), part, aux: v.f, u: 0 }) - 1);
        }
        return id.get(v);
      }),
    );
}
/** Pièce libre rattachée à un os (cheveux longs, casquette…) : coordonnées du corps de référence. */
function grid(part, nu, nv, fn, weights, closed = false) {
  const id = [];
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const u = i / nu,
        v = j / nv;
      const p = fn(u, v);
      id.push(verts.push({ free: p, bw: weights(p, v), part, aux: v * 0.1, u, lay: 0, off: 0 }) - 1);
    }
  const at = (i, j) => id[(closed && i === nu ? 0 : i) * (nv + 1) + j];
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      tris[part].push([at(i, j), at(i, j + 1), at(i + 1, j + 1)]);
      tris[part].push([at(i, j), at(i + 1, j + 1), at(i + 1, j)]);
    }
}

// peau : on retire l'intérieur de la bouche, jamais visible
const inMouth = (i) => {
  const p = R(i);
  return Math.abs(p[0]) < 0.036 && Math.abs(p[1] - mouth[1]) < 0.04 && p[2] < mouth[2] - 0.016 && wb(i)[BI.head] > 0.5 && dot([ref.N[i * 3], ref.N[i * 3 + 1], ref.N[i * 3 + 2]], sub([0, mouth[1], mouth[2] - 0.035], p)) > 0;
};
clip('skin', faces.body, () => 1, [], () => 0, 0, (i) => !inMouth(i));
clip('eye', faces.eye, () => 1, [], () => 0, 0);

const yH = J.hips[1],
  yN = J.neck[1],
  sh = J.armL;
const round = (f, r) => Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, f / r)) ** 2));
const ell = (p, c, r) => {
  const q = p.map((x, i) => (x - c[i]) / r[i]);
  const l = Math.hypot(...q);
  return (l - 1) * Math.min(...r.filter((x) => x < 5));
};
// gilet de sauvetage : mousse de 4 cm, encolure, emmanchures
clip(
  'vest',
  faces.body,
  (p, i) => {
    const q = [Math.abs(p[0]), p[1], p[2]];
    return Math.min(
      p[1] - (yH + 0.075),
      ell(p, [0, yN + 0.03, J.neck[2] + 0.045], [0.098, 0.105, 0.115]),
      ell(q, [sh[0] + 0.045, sh[1] - 0.05, 0], [0.085, 0.115, 99]),
      p[1] > sh[1] - 0.06 ? 0.148 - q[0] : 1,
      (0.45 - arm(i)) * 0.12,
      (0.3 - wb(i)[BI.head]) * 0.1,
      0.12,
    );
  },
  [0.004, 0.014, 0.03],
  (f, p) => 0.003 + 0.04 * round(f, 0.03) * (0.62 + 0.38 * Math.min(1, Math.max(0, (yN - 0.05 - p[1]) / 0.12))),
  2,
);
// short de bain ample
clip('shorts', faces.body, (p, i) => (arm(i) > 0.02 && Math.abs(p[0]) > 0.27 ? -0.05 : Math.min(yH + 0.055 - p[1], p[1] - (yH - 0.27), 0.12)), [0.004], (f, p) => 0.004 + (p[1] > yH ? 0.004 : 0.004 + 0.018 * Math.min(1, (yH - p[1]) / 0.27)) * Math.min(1, f / 0.004), 1);
// tee-shirt des surveillants
clip(
  'tee',
  faces.body,
  (p, i) => {
    const q = [Math.abs(p[0]), p[1], p[2]];
    const ax = norm(sub(J.foreL, J.armL));
    const along = dot(sub(q, J.armL), ax);
    if (wb(i)[BI.handL] + wb(i)[BI.handR] + wb(i)[BI.foreL] + wb(i)[BI.foreR] > 0.6) return -0.05;
    return Math.min(p[1] - (yH - 0.07), ell(p, [0, yN + 0.045, J.neck[2] + 0.02], [0.082, 0.085, 0.095]), arm(i) > 0.3 ? 0.17 - along : 1, (0.3 - wb(i)[BI.head]) * 0.1, 0.12);
  },
  [0.004],
  (f, p) => 0.004 + 0.009 * Math.min(1, f / 0.004) + 0.012 * Math.max(0, Math.min(1, (yN - 0.2 - p[1]) / 0.35)),
  1,
);

// ---- cheveux
const hc = [0, eyeL[1] + 0.035, J.head[2] + 0.012]; // centre du crâne
const EY = eyeL[1];
/** Ligne d'implantation : hauteur minimale des cheveux selon la profondeur (z). */
const hairY = (z, x) => {
  const zf = z - hc[2];
  const pts = [
    [-0.2, EY - 0.085],
    [-0.075, EY - 0.075],
    [-0.045, EY - 0.05],
    [-0.022, EY - 0.012],
    [0.0, EY + 0.012],
    [0.018, EY + 0.004],
    [0.03, EY - 0.012],
    [0.04, EY + 0.005],
    [0.052, EY + 0.04],
    [0.075, EY + 0.062],
    [0.2, EY + 0.07],
  ];
  for (let k = 1; k < pts.length; k++)
    if (zf <= pts[k][0]) {
      const [a, b] = [pts[k - 1], pts[k]];
      return a[1] + ((b[1] - a[1]) * (zf - a[0])) / (b[0] - a[0]);
    }
  return pts.at(-1)[1];
};
const ear = (p) => ell([Math.abs(p[0]), p[1], p[2]], [0.088, EY - 0.012, hc[2] - 0.004], [0.022, 0.036, 0.024]);
const scalp = (p, i) => (wb(i)[BI.head] < 0.5 ? -0.05 : Math.min(p[1] - hairY(p[2], p[0]) + 0.0035 * Math.sin(p[0] * 190 + p[2] * 90) * Math.sin(p[2] * 210), ear(p), 0.12));
const wob = (p, s) => Math.sin(p[0] * s + 1.3) * Math.sin(p[1] * s * 0.9 + 0.7) * Math.sin(p[2] * s * 1.1);
clip('hair', faces.body, scalp, [0.004, 0.012], (f, p) => 0.001 + 0.013 * round(f, 0.03) + 0.004 * wob(p, 90) * Math.min(1, f / 0.02) + 0.009 * Math.max(0, Math.min(1, (p[1] - EY - 0.07) / 0.05)), 1);
clip('curly', faces.body, scalp, [0.004, 0.012], (f, p) => 0.002 + 0.034 * round(f, 0.045) + 0.008 * wob(p, 120) * Math.min(1, f / 0.02) + 0.012 * Math.max(0, Math.min(1, (p[1] - EY - 0.05) / 0.06)), 1);

// distance de la surface du corps dans une direction (lancer de rayon sur la tête et le buste)
const upper = faces.body.filter((t) => t.every((i) => ref.V[i * 3 + 1] > yN - 0.3 && arm(i) < 0.5));
function surf(o, d) {
  let best = 0;
  for (const [a, b, c] of upper) {
    const A = R(a),
      e1 = sub(R(b), A),
      e2 = sub(R(c), A);
    const h = cross(d, e2),
      det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(o, A),
      u = dot(s, h) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1),
      v = dot(d, q) / det;
    if (v < 0 || u + v > 1) continue;
    const t = dot(e2, q) / det;
    if (t > best) best = t;
  }
  return best;
}
const headW = () => [[BI.head, 1]];
const hairW = (p) => {
  const t = Math.max(0, Math.min(1, (yN + 0.08 - p[1]) / 0.12));
  return t < 0.01 ? [[BI.head, 1]] : [[BI.head, 1 - t * 0.75], [BI.neck, t * 0.25], [BI.chest, t * 0.5]];
};
// cheveux longs : nappe qui descend de l'arrière du crâne jusqu'aux omoplates
clip('long', faces.body, scalp, [0.004, 0.012], (f, p) => 0.0015 + 0.016 * round(f, 0.03) + 0.003 * wob(p, 80) * Math.min(1, f / 0.02), 1);
{
  const cols = 16,
    rows = 9;
  const top = EY + 0.02,
    bottom = yN - 0.12;
  const rad = [];
  for (let i = 0; i <= cols; i++) {
    const a = Math.PI + ((i / cols) * 2 - 1) * 1.72; // autour de l'arrière, d'une oreille à l'autre
    const col = [];
    for (let j = 0; j <= rows; j++) {
      const y = top + (bottom - top) * (j / rows);
      const d = [Math.sin(a), 0, Math.cos(a)];
      col.push(Math.min(surf([0, y, hc[2] - 0.01], d), 0.125 + 0.03 * (j / rows)));
    }
    // la nappe ne rentre pas dans le creux de la nuque
    for (let j = 1; j <= rows; j++) col[j] = Math.max(col[j], col[j - 1] * 0.95);
    rad.push([a, col]);
  }
  for (const side of [0, 1])
    grid(
      'long',
      cols,
      rows,
      (u, v) => {
        const [a, col] = rad[Math.round((side ? 1 - u : u) * cols)];
        const y = top + (bottom - top) * v + 0.018 * Math.abs(Math.sin(u * 17)) * v * v;
        const r = col[Math.round(v * rows)] + (side ? 0.004 : 0.021 * (1 - v * v * 0.55)) + 0.004 * Math.sin(u * 40 + v * 3) * v;
        return [Math.sin(a) * r, y, hc[2] - 0.01 + Math.cos(a) * r];
      },
      hairW,
    );
}
const tube = (part, pts, rad, seg, rows, w) =>
  grid(
    part,
    seg,
    rows,
    (u, v) => {
      const t = v * (pts.length - 1),
        k = Math.min(pts.length - 2, Math.floor(t)),
        f = t - k;
      const p = pts[k].map((x, c) => x * (1 - f) + pts[k + 1][c] * f);
      const d = norm(sub(pts[k + 1], pts[k]));
      const s = [1, 0, 0],
        o = norm(cross(d, s));
      const r = rad(v);
      const a = -u * Math.PI * 2;
      return p.map((x, c) => x + (s[c] * Math.cos(a) + o[c] * Math.sin(a) * 0.8) * r);
    },
    w,
    true,
  );
const back = surf(hc, [0, 0.25, -0.97]);
const root = [0, hc[1] + 0.25 * back, hc[2] - 0.97 * back];
tube(
  'pony',
  [add(root, [0, -0.005, 0.01]), add(root, [0, 0.02, -0.035]), add(root, [0, 0, -0.065]), add(root, [0, -0.06, -0.075]), add(root, [0, -0.14, -0.066]), add(root, [0, -0.23, -0.05])],
  (v) => (v < 0.12 ? 0.014 + v * 0.08 : 0.029 * (1 - ((v - 0.12) / 0.88) ** 2.2) + 0.002),
  9,
  10,
  hairW,
);
{
  const c = add(root, [0, 0.045, -0.006]);
  grid('bun', 10, 7, (u, v) => {
    const a = -u * Math.PI * 2,
      b = v * Math.PI;
    const r = 0.036 * (1 + 0.06 * Math.sin(a * 3 + b * 4));
    return [c[0] + Math.sin(b) * Math.cos(a) * r, c[1] + Math.cos(b) * r * 0.85, c[2] + Math.sin(b) * Math.sin(a) * r];
  }, headW, true);
}
// casquette et lunettes de soleil des surveillants
clip('cap', faces.body, (p, i) => (wb(i)[BI.head] < 0.5 ? -0.05 : Math.min(p[1] - (EY + 0.036 - (p[2] - hc[2]) * -0.12), 0.12)), [0.003], (f, p) => 0.012 + 0.008 * Math.min(1, f / 0.03) + 0.004 * Math.min(1, f / 0.003), 2);
for (const under of [0, 1])
  grid('cap', 12, 4, (u, v) => {
    const a = (u * 2 - 1) * 1.05 * (under ? -1 : 1);
    const y = EY + 0.052;
    const r = surf([0, y, hc[2]], [Math.sin(a), 0, Math.cos(a)]) + 0.012 + v * 0.072 * Math.cos(a * 1.25);
    return [Math.sin(a) * r, y + 0.004 - v * 0.016 - Math.sin(a) ** 2 * 0.012 * v - under * 0.003, hc[2] + Math.cos(a) * r];
  }, headW);
{
  const z0 = eyeL[2] + 0.028;
  const lens = (x) => Math.max(0.2, 1 - Math.abs((Math.abs(x) - 0.034) / 0.034) ** 3);
  grid('glasses', 20, 2, (u, v) => {
    const x = (u * 2 - 1) * 0.07;
    return [x, EY + 0.006 - (v - 0.35) * 0.034 * lens(x), z0 - x * x * 4.2];
  }, headW);
  for (const s of [-1, 1])
    grid('glasses', 1, 1, (u, v) => [s * (0.07 + 0.008 * u), EY + 0.011 - v * 0.007, z0 - 0.0206 - u * 0.095], headW);
}
// boucles des sangles du gilet
for (const y of [yH + 0.14, yH + 0.25]) {
  const c = [0, y, 0];
  c[2] = surf([0, y, 0], [0, 0, 1]) + 0.043;
  const b = [0.022, 0.014, 0.007];
  const q = [
    [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]],
    [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]],
    [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]],
    [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]],
  ];
  for (const f of q) {
    const id = f.map((d) => verts.push({ free: d.map((x, k) => c[k] + x * b[k]), torso: true, bw: [[BI.spine, 0.6], [BI.chest, 0.4]], part: 'trim', aux: 0, u: 0, lay: 0, off: 0 }) - 1);
    tris.trim.push([id[0], id[1], id[2]], [id[0], id[2], id[3]]);
  }
}

// ------------------------------------------------------------------ évaluation sur chaque corps
const headBox = (b) => {
  // repère de la tête : centre des yeux/crâne et échelle (largeur et hauteur du crâne)
  const e = jointOf(b.V, 'eye.L');
  let top = -1e9,
    z0 = 1e9,
    z1 = -1e9,
    x1 = 0;
  for (let i = 0; i < 13380; i++) {
    if (wb(i)[BI.head] < 0.9) continue;
    top = Math.max(top, b.V[i * 3 + 1]);
    if (b.V[i * 3 + 1] > e[1] + 0.02) {
      z0 = Math.min(z0, b.V[i * 3 + 2]);
      z1 = Math.max(z1, b.V[i * 3 + 2]);
      x1 = Math.max(x1, b.V[i * 3]);
    }
  }
  return { c: [0, e[1], (z0 + z1) / 2], s: [x1, top - e[1], (z1 - z0) / 2] };
};
const hbRef = headBox(ref);
/** Enveloppe du buste en coordonnées (hauteur, angle) : le gilet tombe droit devant, sans suivre la poitrine. */
function hull(b) {
  const ny = 40,
    na = 48;
  const y0 = b.J.hips[1],
    y1 = b.J.neck[1];
  const z0 = b.J.spine[2] + 0.03;
  const r = Array.from({ length: ny }, () => new Float64Array(na));
  for (let i = 0; i < 13380; i++) {
    if (arm(i) > 0.35 || wb(i)[BI.head] > 0.2) continue;
    const v = (b.V[i * 3 + 1] - y0) / (y1 - y0);
    if (v < 0 || v >= 1) continue;
    const x = b.V[i * 3],
      z = b.V[i * 3 + 2] - z0;
    const a = Math.floor(((Math.atan2(x, z) / (2 * Math.PI) + 1) % 1) * na);
    const k = Math.floor(v * ny);
    r[k][a] = Math.max(r[k][a], Math.hypot(x, z));
  }
  const pass = (src, fn) => src.map((row, k) => row.map((_, a) => fn(src, k, a)));
  const at = (s, k, a) => s[Math.max(0, Math.min(ny - 1, k))][(a + na) % na];
  // trous, puis dilatation verticale (6 cm) et lissage
  let s = pass(r, (q, k, a) => Math.max(q[k][a], at(q, k, a - 1) * 0.98, at(q, k, a + 1) * 0.98, at(q, k - 1, a), at(q, k + 1, a)));
  s = pass(s, (q, k, a) => {
    let m = 0;
    for (let d = -4; d <= 4; d++) m = Math.max(m, at(q, k + d, a) - Math.abs(d) * 0.0025);
    return m;
  });
  for (let n = 0; n < 7; n++) s = pass(s, (q, k, a) => (q[k][a] * 2 + at(q, k - 1, a) + at(q, k + 1, a) + at(q, k, a - 1) + at(q, k, a + 1)) / 6);
  return (y, x, z) => {
    const v = ((y - y0) / (y1 - y0)) * ny - 0.5,
      a = ((Math.atan2(x, z - z0) / (2 * Math.PI) + 1) % 1) * na - 0.5;
    const k = Math.floor(v),
      m = Math.floor(a),
      fv = v - k,
      fa = a - m;
    return (at(s, k, m) * (1 - fa) + at(s, k, m + 1) * fa) * (1 - fv) + (at(s, k + 1, m) * (1 - fa) + at(s, k + 1, m + 1) * fa) * fv;
  };
}
function evaluate(b) {
  const hb = headBox(b);
  const P = new Float64Array(verts.length * 3);
  const tSurf = (z) => z;
  void tSurf;
  verts.forEach((v, k) => {
    if (v.free) {
      if (v.torso) {
        // boucles : suivent la face avant du gilet (sommet du gilet le plus proche sur le corps de référence)
        for (let c = 0; c < 3; c++) P[k * 3 + c] = v.free[c];
        return;
      }
      // cheveux : proportionnés à la tête ; sous la mâchoire on suit aussi la taille du cou et des épaules
      const s = v.free.map((x, c) => (x - hbRef.c[c]) * (hb.s[c] / hbRef.s[c]));
      for (let c = 0; c < 3; c++) P[k * 3 + c] = hb.c[c] + s[c];
      return;
    }
    const A = v.lay === 0 ? b.V : v.lay === 1 ? b.S : b.S2;
    const NN = v.lay === 2 ? b.SN2 : b.SN;
    const body = b.height ? b.height / 1.72 : 1;
    const off = v.off * (v.lay === 2 ? Math.max(0.72, body) : Math.max(0.8, body));
    for (let c = 0; c < 3; c++) {
      let x = 0,
        n = 0,
        raw = 0;
      for (const [i, w] of v.src) {
        x += A[i * 3 + c] * w;
        raw += b.V[i * 3 + c] * w;
        n += NN[i * 3 + c] * w;
      }
      // au bord, le vêtement rejoint la peau
      const t = v.lay ? Math.min(1, Math.max(0, v.aux / 0.02)) : 0;
      P[k * 3 + c] = v.lay ? raw * (1 - t) + x * t + n * off : raw;
    }
  });
  // le lissage a pu rentrer sous la peau : on repousse vers l'extérieur
  verts.forEach((v, k) => {
    if (v.free || !v.lay) return;
    let d = 0;
    const n = [0, 0, 0],
      raw = [0, 0, 0];
    for (const [i, w] of v.src)
      for (let c = 0; c < 3; c++) {
        n[c] += b.SN[i * 3 + c] * w;
        raw[c] += b.V[i * 3 + c] * w;
      }
    for (let c = 0; c < 3; c++) d += (P[k * 3 + c] - raw[c]) * n[c];
    const min = Math.min(v.off * 0.6, 0.012);
    if (d < min) for (let c = 0; c < 3; c++) P[k * 3 + c] += n[c] * (min - d);
  });
  const H = hull(b);
  const zc = b.J.spine[2] + 0.03,
    ya = b.J.armL[1];
  verts.forEach((v, k) => {
    if (v.part !== 'vest') return;
    const x = P[k * 3],
      y = P[k * 3 + 1],
      z = P[k * 3 + 2];
    // au-dessus des aisselles le gilet passe sur les épaules : l'enveloppe ne s'applique plus
    const t = Math.min(1, Math.max(0, (ya + 0.02 - y) / 0.09)) * Math.min(1, v.aux / 0.012);
    const r = Math.hypot(x, z - zc) || 1;
    const goal = H(y, x, z) + v.off * 0.92;
    const m = r + (Math.max(goal, r * 0.9) - r) * t;
    P[k * 3] = (x / r) * m;
    P[k * 3 + 2] = zc + ((z - zc) / r) * m;
  });
  const all = Object.values(tris).flat();
  // boucles posées sur le gilet
  let bz = 0;
  void bz;
  verts.forEach((v, k) => {
    if (!v.torso) return;
    const scale = (b.J.neck[1] - b.J.hips[1]) / (J.neck[1] - J.hips[1]);
    const y = b.J.hips[1] + (v.free[1] - J.hips[1]) * scale;
    if (v.zz === undefined || v.zb !== b) {
      let best = -1;
      verts.forEach((w, m) => {
        if (w.part === 'vest' && Math.abs(P[m * 3]) < 0.03 && Math.abs(P[m * 3 + 1] - y) < 0.03) best = Math.max(best, P[m * 3 + 2]);
      });
      v.zz = best;
      v.zb = b;
    }
    P[k * 3] = v.free[0];
    P[k * 3 + 1] = y;
    P[k * 3 + 2] = v.zz + (v.free[2] > 0 ? (v.top ? 0.006 : 0.004) : -0.004);
  });
  return { P, N: normals(P, all, verts.length) };
}
// boucles : dessus/dessous de la boîte
{
  const z = verts.filter((v) => v.torso).map((v) => v.free[2]);
  const mid = (Math.min(...z) + Math.max(...z)) / 2;
  verts.forEach((v) => {
    if (v.torso) v.top = v.free[2] > mid;
  });
}
const E0 = evaluate(ref);
const EV = bodies.map(evaluate);

// ------------------------------------------------------------------ niveaux de détail
const BUDGET = [
  { skin: 7600, eye: 280, shorts: 620, tee: 1100, vest: 1500, trim: 99, hair: 900, long: 900, pony: 180, bun: 140, curly: 900, cap: 420, glasses: 99 },
  { skin: 1900, eye: 60, shorts: 190, tee: 320, vest: 420, trim: 0, hair: 230, long: 300, pony: 80, bun: 50, curly: 240, cap: 160, glasses: 44 },
  { skin: 520, eye: 0, shorts: 70, tee: 110, vest: 130, trim: 0, hair: 60, long: 90, pony: 30, bun: 0, curly: 70, cap: 50, glasses: 0 },
];
const attr = new Float32Array(verts.length * 3);
const sp = new Float32Array(verts.length * 3);
for (let k = 0; k < verts.length; k++) {
  const p = [E0.P[k * 3], E0.P[k * 3 + 1], E0.P[k * 3 + 2]];
  // visage et mains comptent davantage dans la mesure d'erreur
  const v = verts[k];
  const bw = v.free ? 0 : v.src.reduce((s, [i, w]) => s + w * wb(i)[BI.head], 0);
  const face = v.part === 'skin' ? bw * Math.max(0, Math.min(1, (p[2] - hc[2]) / 0.05 + 0.4)) : 0;
  for (let c = 0; c < 3; c++) {
    sp[k * 3 + c] = p[c] + (p[c] - hc[c]) * 1.6 * face;
    attr[k * 3 + c] = E0.N[k * 3 + c];
  }
}
const lods = BUDGET.map((bud, L) => {
  const idx = [];
  for (const [part, T] of Object.entries(tris)) {
    const goal = bud[part];
    if (!goal || !T.length) continue;
    let ind = Uint32Array.from(T.flat());
    if (T.length > goal) {
      const lock = new Uint8Array(verts.length);
      const [r] = MeshoptSimplifier.simplifyWithAttributes(ind, sp, 3, attr, 3, [0.35, 0.35, 0.35], lock, goal * 3, 1, []);
      ind = r;
      if (ind.length > goal * 3 * 1.3) {
        const [q] = MeshoptSimplifier.simplifySloppy(ind, sp, 3, null, goal * 3, 1);
        if (q.length > 60) ind = q;
      }
    }
    // la simplification peut souder deux parties voisines : ces triangles s'étireraient quand l'une est masquée
    for (let i = 0; i < ind.length; i += 3) if (verts[ind[i]].part === verts[ind[i + 1]].part && verts[ind[i]].part === verts[ind[i + 2]].part) idx.push(ind[i], ind[i + 1], ind[i + 2]);
    if (L < 3) console.log(`  niveau ${L} ${part.padEnd(8)} ${T.length} -> ${ind.length / 3}`);
  }
  const map = new Map();
  const out = idx.map((i) => {
    if (!map.has(i)) map.set(i, map.size);
    return map.get(i);
  });
  return { idx: out, ids: [...map.keys()] };
});

// ------------------------------------------------------------------ écriture
const chunks = [];
let size = 0;
const put = (arr) => {
  const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  const o = size;
  chunks.push(b);
  size += b.length;
  const pad = (4 - (size % 4)) % 4;
  if (pad) {
    chunks.push(Buffer.alloc(pad));
    size += pad;
  }
  return [o, arr.length];
};
const q16 = (x, s) => Math.max(-32767, Math.min(32767, Math.round(x * s)));
const POS = 15000; // 1/15 mm, ±2,18 m
const oct = (x, y, z) => {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let a = x / l,
    b = y / l;
  if (z < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
  return [Math.round(a * 127), Math.round(b * 127)];
};
const meta = {
  fps: FPS,
  posScale: POS,
  bones: BONES.map((b) => ({ name: b[0], parent: b[1] })),
  parts: PART,
  face: { eye: eyeL, mouth, hc },
  land: { hips: yH, neck: yN, shoulder: sh, neckZ: J.neck[2] },
  bodies: bodies.map((b) => ({ id: b.id, height: b.height, joints: BONES.map((x) => b.J[x[0]].map((v) => +v.toFixed(4))) })),
  refJoints: BONES.map((x) => J[x[0]].map((v) => +v.toFixed(4))),
  lods: [],
  clips: [],
};
for (const { idx, ids } of lods) {
  const n = ids.length;
  const refP = new Int16Array(n * 4),
    info = new Uint8Array(n * 4),
    bi = new Uint8Array(n * 4),
    bw = new Uint8Array(n * 4),
    pos = new Int16Array(n * 3 * bodies.length),
    nor = new Int8Array(n * 2 * bodies.length);
  ids.forEach((id, k) => {
    const v = verts[id];
    for (let c = 0; c < 3; c++) refP[k * 4 + c] = q16(E0.P[id * 3 + c], POS);
    info[k * 4] = PART[v.part];
    info[k * 4 + 1] = Math.max(0, Math.min(255, Math.round(v.aux * 2000)));
    info[k * 4 + 2] = Math.round(v.u * 255);
    const w = new Float64Array(BONES.length);
    if (v.bw) for (const [b, x] of v.bw) w[b] += x;
    else for (const [i, x] of v.src) for (let b = 0; b < BONES.length; b++) w[b] += wb(i)[b] * x;
    // le gilet est raide : il ne suit pas les bras
    if (v.part === 'vest') for (const [a, t] of [['armL', 'chest'], ['armR', 'chest'], ['clavL', 'chest'], ['clavR', 'chest']]) {
      const m = a.startsWith('arm') ? 0.85 : 0.5;
      w[BI[t]] += w[BI[a]] * m;
      w[BI[a]] *= 1 - m;
    }
    const best = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4);
    const tot = best.reduce((s, b) => s + w[b], 0) || 1;
    let left = 255;
    best.forEach((b, m) => {
      const x = m === 3 ? 0 : Math.round((w[b] / tot) * 255);
      bi[k * 4 + m] = b;
      bw[k * 4 + m] = x;
      left -= x;
    });
    bw[k * 4] += left;
    EV.forEach((e, s) => {
      for (let c = 0; c < 3; c++) pos[(s * n + k) * 3 + c] = q16(e.P[id * 3 + c], POS);
      const [a, b] = oct(e.N[id * 3], e.N[id * 3 + 1], e.N[id * 3 + 2]);
      nor[(s * n + k) * 2] = a;
      nor[(s * n + k) * 2 + 1] = b;
    });
  });
  meta.lods.push({ verts: n, tris: idx.length / 3, index: put(Uint16Array.from(idx)), ref: put(refP), info: put(info), bi: put(bi), bw: put(bw), pos: put(pos), nor: put(nor) });
  if (n > 65535) throw new Error('trop de sommets');
}
for (const c of buildClips(CMU, J)) {
  const q = new Int16Array(c.n * BONES.length * 4),
    h = new Int16Array(c.n * 3);
  c.frames.forEach((f, k) => {
    f.q.forEach((x, b) => x.forEach((v, m) => (q[(k * BONES.length + b) * 4 + m] = q16(v, 32767))));
    f.hip.forEach((v, m) => (h[k * 3 + m] = q16(v, 8000)));
  });
  meta.clips.push({ name: c.name, kind: c.kind, n: c.n, speed: +c.speed.toFixed(3), rise: +c.rise.toFixed(3), phase: +c.phase.toFixed(3), tilt: +c.tilt.toFixed(3), q: put(q), hip: put(h) });
}
fs.mkdirSync(OUT, { recursive: true });
const head = Buffer.from(JSON.stringify(meta));
const pre = Buffer.alloc(4);
pre.writeUInt32LE(head.length + ((4 - (head.length % 4)) % 4));
fs.writeFileSync(path.join(OUT, 'people.bin'), Buffer.concat([pre, head, Buffer.alloc((4 - (head.length % 4)) % 4, 32), ...chunks]));
console.log('people.bin', (size / 1024).toFixed(0), 'Ko', meta.lods.map((l) => `${l.verts} sommets / ${l.tris} triangles`));
