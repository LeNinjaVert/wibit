// Lecture d'un fichier BVH (CMU) : positions et rotations globales par image.
import fs from 'node:fs';

export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
export const qaxis = (ax, ang) => {
  const s = Math.sin(ang / 2);
  return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)];
};
export const norm = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
};
export const sub = (a, b) => a.map((x, i) => x - b[i]);
export const add = (a, b) => a.map((x, i) => x + b[i]);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
/** Plus petite rotation qui amène a sur b. */
export const qfrom = (a, b) => {
  a = norm(a);
  b = norm(b);
  const c = cross(a, b);
  return norm([...c, 1 + dot(a, b)]);
};
export const qslerp = (a, b, t) => {
  const s = dot(a, b) < 0 ? -1 : 1;
  return norm(a.map((x, i) => x * (1 - t) + s * b[i] * t));
};

export function loadBvh(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const joints = [];
  const stack = [];
  let i = 0,
    ch = 0;
  for (; i < lines.length; i++) {
    const w = lines[i].trim().split(/\s+/);
    if (w[0] === 'ROOT' || w[0] === 'JOINT') {
      joints.push({ name: w[1], parent: stack.length ? stack[stack.length - 1] : -1, offset: [0, 0, 0], ch: 0, n: 0 });
      stack.push(joints.length - 1);
    } else if (w[0] === 'End') {
      joints.push({ name: joints[stack[stack.length - 1]].name + '_end', parent: stack[stack.length - 1], offset: [0, 0, 0], ch: 0, n: 0 });
      stack.push(joints.length - 1);
    } else if (w[0] === '}') stack.pop();
    else if (w[0] === 'OFFSET') joints[stack[stack.length - 1]].offset = w.slice(1, 4).map(Number);
    else if (w[0] === 'CHANNELS') {
      const j = joints[stack[stack.length - 1]];
      j.ch = ch;
      j.n = +w[1];
      ch += j.n;
    } else if (w[0] === 'MOTION') break;
  }
  const dt = +lines[i + 2].split(':')[1];
  const rows = lines.slice(i + 3).filter((l) => l.trim());
  const D = Math.PI / 180;
  const X = [1, 0, 0],
    Y = [0, 1, 0],
    Z = [0, 0, 1];
  const idx = Object.fromEntries(joints.map((j, k) => [j.name, k]));
  /** Pose globale à l'image f (0 = pose en T). */
  const frame = (f) => {
    const v = rows[f].trim().split(/\s+/).map(Number);
    const pos = [],
      rot = [];
    joints.forEach((j, k) => {
      let q = [0, 0, 0, 1],
        o = j.offset;
      if (j.n) {
        const c = j.ch + (j.n === 6 ? 3 : 0);
        q = qmul(qmul(qaxis(Z, v[c] * D), qaxis(Y, v[c + 1] * D)), qaxis(X, v[c + 2] * D));
        if (j.n === 6) o = add(o, [v[0], v[1], v[2]]);
      }
      if (j.parent < 0) {
        pos.push(o);
        rot.push(q);
      } else {
        pos.push(add(pos[j.parent], qrot(rot[j.parent], o)));
        rot.push(qmul(rot[j.parent], q));
      }
    });
    return { pos, rot };
  };
  return { joints, idx, dt, count: rows.length, frame };
}
