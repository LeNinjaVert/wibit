/*
 * Squelette d'une personne : lecture des mouvements captés, fondu entre deux attitudes, regard,
 * équilibre, puis matrices des os pour l'affichage. Aucun objet n'est créé pendant l'animation.
 */
import type { Clip, PeopleData } from './data';

export const NB = 21;
export const B = {
  hips: 0, spine: 1, chest: 2, neck: 3, head: 4,
  clavL: 5, armL: 6, foreL: 7, handL: 8,
  clavR: 9, armR: 10, foreR: 11, handR: 12,
  thighL: 13, shinL: 14, footL: 15, toeL: 16,
  thighR: 17, shinR: 18, footR: 19, toeR: 20,
} as const;

/** Pose : 21 quaternions locaux + position du bassin (en longueurs de jambe). */
export type Pose = Float32Array;
export const POSE_LEN = NB * 4 + 3;
const HIP = NB * 4;
export const newPose = (): Pose => {
  const p = new Float32Array(POSE_LEN);
  for (let i = 0; i < NB; i++) p[i * 4 + 3] = 1;
  p[HIP + 1] = 1;
  return p;
};

/** Pose d'un mouvement à l'instant t (s) ; les boucles raccordent la fin au début. */
export function sample(c: Clip, fps: number, t: number, out: Pose) {
  const loop = c.kind !== 'once';
  let f = t * fps;
  if (loop) {
    f %= c.n;
    if (f < 0) f += c.n;
  } else f = Math.max(0, Math.min(c.n - 1.001, f));
  const i0 = Math.floor(f),
    i1 = loop ? (i0 + 1) % c.n : Math.min(c.n - 1, i0 + 1);
  const w = f - i0;
  const a = i0 * NB * 4,
    b = i1 * NB * 4;
  const q = c.q;
  for (let k = 0; k < NB; k++) {
    const o = k * 4;
    const ax = q[a + o],
      ay = q[a + o + 1],
      az = q[a + o + 2],
      aw = q[a + o + 3];
    const bx = q[b + o],
      by = q[b + o + 1],
      bz = q[b + o + 2],
      bw = q[b + o + 3];
    const s = ax * bx + ay * by + az * bz + aw * bw < 0 ? -w : w;
    const x = ax * (1 - w) + bx * s,
      y = ay * (1 - w) + by * s,
      z = az * (1 - w) + bz * s,
      u = aw * (1 - w) + bw * s;
    const l = 1 / Math.sqrt(x * x + y * y + z * z + u * u || 1);
    out[o] = x * l;
    out[o + 1] = y * l;
    out[o + 2] = z * l;
    out[o + 3] = u * l;
  }
  for (let k = 0; k < 3; k++) out[HIP + k] = (c.hip[i0 * 3 + k] * (1 - w) + c.hip[i1 * 3 + k] * w) / 8000;
}

/** out = mélange de out (poids 1 − w) et p (poids w), éventuellement limité à certains os. */
export function mix(out: Pose, p: Pose, w: number, mask?: Float32Array) {
  for (let k = 0; k < NB; k++) {
    const m = mask ? w * mask[k] : w;
    if (m <= 0) continue;
    const o = k * 4;
    const s = out[o] * p[o] + out[o + 1] * p[o + 1] + out[o + 2] * p[o + 2] + out[o + 3] * p[o + 3] < 0 ? -m : m;
    const x = out[o] * (1 - m) + p[o] * s,
      y = out[o + 1] * (1 - m) + p[o + 1] * s,
      z = out[o + 2] * (1 - m) + p[o + 2] * s,
      u = out[o + 3] * (1 - m) + p[o + 3] * s;
    const l = 1 / Math.sqrt(x * x + y * y + z * z + u * u || 1);
    out[o] = x * l;
    out[o + 1] = y * l;
    out[o + 2] = z * l;
    out[o + 3] = u * l;
  }
  const h = mask ? w * mask[0] : w;
  for (let k = 0; k < 3; k++) out[HIP + k] = out[HIP + k] * (1 - h) + p[HIP + k] * h;
}

const maskOf = (bones: Partial<Record<keyof typeof B, number>>) => {
  const m = new Float32Array(NB);
  for (const [k, v] of Object.entries(bones)) m[B[k as keyof typeof B]] = v!;
  return m;
};
export const UPPER = maskOf({ spine: 0.4, chest: 0.8, neck: 1, head: 1, clavL: 1, armL: 1, foreL: 1, handL: 1, clavR: 1, armR: 1, foreR: 1, handR: 1 });
export const ARMS = maskOf({ clavL: 1, armL: 1, foreL: 1, handL: 1, clavR: 1, armR: 1, foreR: 1, handR: 1 });
export const RIGHT_ARM = maskOf({ clavR: 1, armR: 1, foreR: 1, handR: 1, chest: 0.2 });
export const LEGS = maskOf({ thighL: 1, shinL: 1, footL: 1, toeL: 1, thighR: 1, shinR: 1, footR: 1, toeR: 1 });

/** Rotation supplémentaire d'un os autour d'un axe exprimé dans le repère de son parent. */
export function turn(p: Pose, bone: number, ax: number, ay: number, az: number, ang: number) {
  if (Math.abs(ang) < 1e-4) return;
  const s = Math.sin(ang / 2),
    c = Math.cos(ang / 2);
  const x1 = ax * s,
    y1 = ay * s,
    z1 = az * s;
  const o = bone * 4;
  const x2 = p[o],
    y2 = p[o + 1],
    z2 = p[o + 2],
    w2 = p[o + 3];
  p[o] = c * x2 + x1 * w2 + y1 * z2 - z1 * y2;
  p[o + 1] = c * y2 - x1 * z2 + y1 * w2 + z1 * x2;
  p[o + 2] = c * z2 + x1 * y2 - y1 * x2 + z1 * w2;
  p[o + 3] = c * w2 - x1 * x2 - y1 * y2 - z1 * z2;
}
/** Dirige un os vers un quaternion local donné. */
export function setQ(p: Pose, bone: number, x: number, y: number, z: number, w: number, k = 1) {
  const o = bone * 4;
  const s = p[o] * x + p[o + 1] * y + p[o + 2] * z + p[o + 3] * w < 0 ? -k : k;
  let l = 0;
  const v = [x, y, z, w];
  for (let i = 0; i < 4; i++) {
    p[o + i] = p[o + i] * (1 - k) + v[i] * s;
    l += p[o + i] ** 2;
  }
  l = 1 / Math.sqrt(l || 1);
  for (let i = 0; i < 4; i++) p[o + i] *= l;
}

export interface Body {
  /** Articulations au repos (m), 21 × 3, déjà à l'échelle de la personne. */
  rest: Float32Array;
  leg: number;
  footH: number;
  height: number;
  a: number;
  b: number;
  mix: number;
  scale: number;
}
export function makeBody(d: PeopleData, a: number, b: number, t: number, scale: number): Body {
  const A = d.bodies[a],
    C = d.bodies[b];
  const rest = new Float32Array(NB * 3);
  for (let i = 0; i < NB; i++) for (let k = 0; k < 3; k++) rest[i * 3 + k] = (A.joints[i][k] * (1 - t) + C.joints[i][k] * t) * scale;
  const len = (i: number, j: number) => Math.hypot(rest[i * 3] - rest[j * 3], rest[i * 3 + 1] - rest[j * 3 + 1], rest[i * 3 + 2] - rest[j * 3 + 2]);
  return { rest, leg: len(B.thighL, B.shinL) + len(B.shinL, B.footL), footH: rest[B.toeL * 3 + 1], height: (A.height * (1 - t) + C.height * t) * scale, a, b, mix: t, scale };
}

const gq = new Float32Array(NB * 4);
/** Positions monde des articulations de la dernière personne calculée (mains, pieds, tête). */
export const world = new Float32Array(NB * 3);
let parents: Int8Array | null = null;

const rx = (o: number, x: number, y: number, z: number) => {
  const qx = gq[o],
    qy = gq[o + 1],
    qz = gq[o + 2],
    qw = gq[o + 3];
  const tx = 2 * (qy * z - qz * y),
    ty = 2 * (qz * x - qx * z),
    tz = 2 * (qx * y - qy * x);
  T[0] = x + qw * tx + qy * tz - qz * ty;
  T[1] = y + qw * ty + qz * tx - qx * tz;
  T[2] = z + qw * tz + qx * ty - qy * tx;
};
const T = new Float32Array(3);

export interface Root {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Hauteur de bassin imposée (m) ; sinon celle du mouvement. */
  hip?: number;
}

/** Cinématique directe : quaternions et positions monde (gq, world). */
export function forward(d: PeopleData, p: Pose, body: Body, r: Root) {
  parents ??= Int8Array.from(d.bones.map((b) => b.parent));
  const R = body.rest;
  // orientation de la racine : lacet, puis tangage, puis roulis
  const cy = Math.cos(r.yaw / 2),
    sy = Math.sin(r.yaw / 2),
    cp = Math.cos(r.pitch / 2),
    sp = Math.sin(r.pitch / 2),
    cr = Math.cos(r.roll / 2),
    sr = Math.sin(r.roll / 2);
  const ax = cy * sp,
    ay = sy * cp,
    az = -sy * sp,
    aw = cy * cp;
  const qx = ax * cr + ay * sr,
    qy = ay * cr - ax * sr,
    qz = az * cr + aw * sr,
    qw = aw * cr - az * sr;
  for (let i = 0; i < NB; i++) {
    const o = i * 4;
    let px = qx,
      py = qy,
      pz = qz,
      pw = qw;
    const m = parents[i];
    if (m >= 0) {
      px = gq[m * 4];
      py = gq[m * 4 + 1];
      pz = gq[m * 4 + 2];
      pw = gq[m * 4 + 3];
    }
    const x = p[o],
      y = p[o + 1],
      z = p[o + 2],
      w = p[o + 3];
    gq[o] = pw * x + px * w + py * z - pz * y;
    gq[o + 1] = pw * y - px * z + py * w + pz * x;
    gq[o + 2] = pw * z + px * y - py * x + pz * w;
    gq[o + 3] = pw * w - px * x - py * y - pz * z;
    if (m >= 0) {
      rx(m * 4, R[i * 3] - R[m * 3], R[i * 3 + 1] - R[m * 3 + 1], R[i * 3 + 2] - R[m * 3 + 2]);
      world[i * 3] = world[m * 3] + T[0];
      world[i * 3 + 1] = world[m * 3 + 1] + T[1];
      world[i * 3 + 2] = world[m * 3 + 2] + T[2];
    } else {
      // bassin : le mouvement donne sa position au-dessus des pieds
      const hx = p[HIP] * body.leg,
        hy = r.hip ?? p[HIP + 1] * body.leg + body.footH,
        hz = p[HIP + 2] * body.leg;
      const ux = 2 * (qy * hz - qz * hy),
        uy = 2 * (qz * hx - qx * hz),
        uz = 2 * (qx * hy - qy * hx);
      world[0] = r.x + hx + qw * ux + qy * uz - qz * uy;
      world[1] = r.y + hy + qw * uy + qz * ux - qx * uz;
      world[2] = r.z + hz + qw * uz + qx * uy - qy * ux;
    }
  }
}

const preRotate = (o: number, x1: number, y1: number, z1: number, w1: number) => {
  const x2 = gq[o],
    y2 = gq[o + 1],
    z2 = gq[o + 2],
    w2 = gq[o + 3];
  gq[o] = w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2;
  gq[o + 1] = w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2;
  gq[o + 2] = w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2;
  gq[o + 3] = w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2;
};
const align = (o: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
  let x = ay * bz - az * by,
    y = az * bx - ax * bz,
    z = ax * by - ay * bx,
    w = Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz)) + ax * bx + ay * by + az * bz;
  const l = Math.sqrt(x * x + y * y + z * z + w * w);
  if (l < 1e-6) return;
  x /= l;
  y /= l;
  z /= l;
  w /= l;
  preRotate(o, x, y, z, w);
};

/**
 * Membre à deux os (épaule-coude-main ou hanche-genou-cheville) amené sur une cible monde.
 * hx,hy,hz : direction vers laquelle plie l'articulation du milieu.
 */
export function reach(a: number, b: number, c: number, x: number, y: number, z: number, hx: number, hy: number, hz: number, k = 1) {
  const A = a * 3,
    M = b * 3,
    E = c * 3;
  const tx = world[E] + (x - world[E]) * k,
    ty = world[E + 1] + (y - world[E + 1]) * k,
    tz = world[E + 2] + (z - world[E + 2]) * k;
  const l1 = Math.hypot(world[M] - world[A], world[M + 1] - world[A + 1], world[M + 2] - world[A + 2]),
    l2 = Math.hypot(world[E] - world[M], world[E + 1] - world[M + 1], world[E + 2] - world[M + 2]);
  let dx = tx - world[A],
    dy = ty - world[A + 1],
    dz = tz - world[A + 2];
  const d0 = Math.hypot(dx, dy, dz) || 1e-4;
  const d = Math.max(Math.abs(l1 - l2) + 0.01, Math.min((l1 + l2) * 0.995, d0));
  dx /= d0;
  dy /= d0;
  dz /= d0;
  // direction du pli : celle du mouvement, ramenée perpendiculaire à l'axe du membre
  let px = world[M] - world[A] + hx * 0.15,
    py = world[M + 1] - world[A + 1] + hy * 0.15,
    pz = world[M + 2] - world[A + 2] + hz * 0.15;
  const pd = px * dx + py * dy + pz * dz;
  px -= dx * pd;
  py -= dy * pd;
  pz -= dz * pd;
  const pl = Math.hypot(px, py, pz) || 1;
  const ca = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))),
    sa = Math.sqrt(1 - ca * ca);
  const mx = world[A] + (dx * ca + (px / pl) * sa) * l1,
    my = world[A + 1] + (dy * ca + (py / pl) * sa) * l1,
    mz = world[A + 2] + (dz * ca + (pz / pl) * sa) * l1;
  const ex = world[A] + dx * d,
    ey = world[A + 1] + dy * d,
    ez = world[A + 2] + dz * d;
  align(a * 4, world[M] - world[A], world[M + 1] - world[A + 1], world[M + 2] - world[A + 2], mx - world[A], my - world[A + 1], mz - world[A + 2]);
  align(b * 4, world[E] - world[M], world[E + 1] - world[M + 1], world[E + 2] - world[M + 2], ex - mx, ey - my, ez - mz);
  const sx = ex - world[E],
    sy = ey - world[E + 1],
    sz = ez - world[E + 2];
  world[M] = mx;
  world[M + 1] = my;
  world[M + 2] = mz;
  // le bout du membre et ses suivants (pied + orteils) se déplacent d'un bloc
  world[E] = ex;
  world[E + 1] = ey;
  world[E + 2] = ez;
  if (c === B.footL || c === B.footR) {
    world[E + 3] += sx;
    world[E + 4] += sy;
    world[E + 5] += sz;
  }
}

/** Écrit les matrices des os (3 lignes par os) à l'emplacement donné du tableau. */
export function writeMatrices(body: Body, out: Float32Array, o: number) {
  const R = body.rest;
  const s = body.scale;
  for (let i = 0; i < NB; i++) {
    const q = i * 4;
    const x = gq[q],
      y = gq[q + 1],
      z = gq[q + 2],
      w = gq[q + 3];
    const m00 = 1 - 2 * (y * y + z * z),
      m01 = 2 * (x * y - w * z),
      m02 = 2 * (x * z + w * y);
    const m10 = 2 * (x * y + w * z),
      m11 = 1 - 2 * (x * x + z * z),
      m12 = 2 * (y * z - w * x);
    const m20 = 2 * (x * z - w * y),
      m21 = 2 * (y * z + w * x),
      m22 = 1 - 2 * (x * x + y * y);
    const a = R[i * 3],
      b = R[i * 3 + 1],
      c = R[i * 3 + 2];
    const k = o + i * 12;
    // la géométrie est stockée à l'échelle 1 : l'échelle de la personne passe par les matrices
    out[k] = m00 * s;
    out[k + 1] = m01 * s;
    out[k + 2] = m02 * s;
    out[k + 3] = world[i * 3] - (m00 * a + m01 * b + m02 * c);
    out[k + 4] = m10 * s;
    out[k + 5] = m11 * s;
    out[k + 6] = m12 * s;
    out[k + 7] = world[i * 3 + 1] - (m10 * a + m11 * b + m12 * c);
    out[k + 8] = m20 * s;
    out[k + 9] = m21 * s;
    out[k + 10] = m22 * s;
    out[k + 11] = world[i * 3 + 2] - (m20 * a + m21 * b + m22 * c);
  }
}
