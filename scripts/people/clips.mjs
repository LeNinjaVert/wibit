// Mouvements captés (base CMU, libre de droits y compris en usage commercial) -> animations du squelette réduit.
import fs from 'node:fs';
import path from 'node:path';
import { add, cross, dot, loadBvh, norm, qaxis, qfrom, qinv, qmul, qrot, qslerp, sub } from './bvh.mjs';

export const FPS = 24;

/*
 * [nom, fichier, début (s), fin (s), genre]
 * genre : cycle = pas répété (boucle cherchée automatiquement entre min et max secondes),
 *         loop = attente en boucle (fondu de fin sur le début), once = geste joué une fois.
 */
export const CLIPS = [
  ['walkA', '07_01', 0.1, 2.5, 'cycle', 0.85, 1.35],
  ['walkB', '08_01', 0.1, 2.4, 'cycle', 0.85, 1.35],
  ['walkC', '16_15', 0.1, 3, 'cycle', 0.85, 1.4],
  ['walkSlow', '07_04', 0.1, 3.5, 'cycle', 1, 1.8],
  ['walkBouncy', '132_29', 0.3, 5, 'cycle', 0.7, 1.5],
  ['walkArms', '132_01', 0.3, 6, 'cycle', 0.9, 2.2],
  ['walkUneven', '03_01', 0.1, 3.5, 'cycle', 0.9, 1.8],
  ['jogA', '35_17', 0.05, 1.4, 'cycle', 0.55, 0.95],
  ['jogB', '02_03', 0.05, 1.4, 'cycle', 0.55, 0.95],
  ['run', '09_01', 0.02, 1.2, 'cycle', 0.5, 0.9],
  ['climb', '13_33', 2, 5.6, 'cycle', 1, 2.6],
  ['stairs', '13_35', 1.4, 4.6, 'cycle', 0.9, 2.2],
  ['crawl', '111_03', 4.6, 9.5, 'cycle', 1, 2.6],
  ['swimBreast', '126_03', 2, 12, 'cycle', 1.2, 3.4],
  ['swimBack', '126_01', 2, 12, 'cycle', 1.2, 3.4],
  ['standA', '40_10', 0.2, 6.2, 'loop'],
  ['standHips', '40_10', 12, 19, 'loop'],
  ['standB', '40_11', 4, 11, 'loop'],
  ['standC', '77_02', 0.3, 7, 'loop'],
  ['listen', '18_08', 1.5, 8.5, 'loop'],
  ['talkA', '19_08', 1.5, 8.5, 'loop'],
  ['talkB', '19_08', 9.5, 17, 'loop'],
  ['laughA', '79_70', 0.8, 5.6, 'once'],
  ['laughB', '80_44', 0.9, 7, 'once'],
  ['waveA', '111_37', 0.05, 2.6, 'once'],
  ['waveB', '113_27', 0.05, 2.9, 'once'],
  ['sitGround', '82_05', 1, 9, 'loop'],
  ['sitGroundB', '82_05', 10, 18, 'loop'],
  ['sitHigh', '14_29', 3.4, 5.6, 'loop'],
  ['sitStool', '13_05', 4, 10, 'loop'],
  ['hop', '49_02', 0.8, 3.4, 'loop'],
  ['jumpUp', '13_39', 0.2, 2.6, 'once'],
  ['jumpFar', '13_11', 1.1, 3, 'once'],
  ['jumpRun', '75_01', 0.6, 1.6, 'once'],
  ['leap', '49_04', 0.8, 2.05, 'once'],
  ['slip', '90_17', 2.1, 4, 'once'],
  ['rugPull', '90_18', 0.5, 1.6, 'once'],
  ['signalA', '13_26', 3, 11, 'loop'],
  ['signalB', '14_24', 2, 10, 'loop'],
  ['balance', '49_18', 4, 9, 'loop'],
];

// os du squelette réduit : [nom, parent, os source CMU, os suivant (direction) ou null]
export const BONES = [
  ['hips', -1, 'Hips'],
  ['spine', 0, 'LowerBack'],
  ['chest', 1, 'Spine1'],
  ['neck', 2, 'Neck1'],
  ['head', 3, 'Head'],
  ['clavL', 2, 'LeftShoulder'],
  ['armL', 5, 'LeftArm', 'LeftForeArm', 'foreL'],
  ['foreL', 6, 'LeftForeArm', 'LeftHand', 'handL'],
  ['handL', 7, 'LeftHand', null, null, 'foreL'],
  ['clavR', 2, 'RightShoulder'],
  ['armR', 9, 'RightArm', 'RightForeArm', 'foreR'],
  ['foreR', 10, 'RightForeArm', 'RightHand', 'handR'],
  ['handR', 11, 'RightHand', null, null, 'foreR'],
  ['thighL', 0, 'LeftUpLeg', 'LeftLeg', 'shinL'],
  ['shinL', 13, 'LeftLeg', 'LeftFoot', 'footL'],
  ['footL', 14, 'LeftFoot'],
  ['toeL', 15, 'LeftToeBase'],
  ['thighR', 0, 'RightUpLeg', 'RightLeg', 'shinR'],
  ['shinR', 17, 'RightLeg', 'RightFoot', 'footR'],
  ['footR', 18, 'RightFoot'],
  ['toeR', 19, 'RightToeBase'],
];
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));

const heading = (b, p) => {
  const l = p.pos[b.idx.LeftUpLeg],
    r = p.pos[b.idx.RightUpLeg];
  return Math.atan2(-(l[2] - r[2]), l[0] - r[0]);
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** @param rest positions des articulations du modèle de référence, par nom d'os */
export function buildClips(dir, rest) {
  const out = [];
  const tilt = [];
  for (const [name, file, t0, t1, kind, cmin, cmax] of CLIPS) {
    const b = loadBvh(path.join(dir, String(+file.split('_')[0]).padStart(3, '0'), file + '.bvh'));
    const T = b.frame(0);
    // correction : pose de repos du modèle (bras à 45°) -> pose en T du fichier
    const C = BONES.map(([, , src, next, mine]) => {
      if (!next) return [0, 0, 0, 1];
      const me = BONES.find((x) => x[4] === mine && x[2] === src)[0];
      return qfrom(sub(rest[mine], rest[me]), sub(T.pos[b.idx[next]], T.pos[b.idx[src]]));
    });
    C[BI.handL] = C[BI.foreL];
    C[BI.handR] = C[BI.foreR];
    const Tinv = BONES.map((x) => qinv(T.rot[b.idx[x[2]]]));
    const leg = Math.hypot(...sub(T.pos[b.idx.LeftLeg], T.pos[b.idx.LeftUpLeg])) + Math.hypot(...sub(T.pos[b.idx.LeftFoot], T.pos[b.idx.LeftLeg]));
    const fps = 1 / b.dt;
    const n = Math.max(2, Math.floor((Math.min(t1, (b.count - 2) / fps) - t0) * FPS) + 1);
    let fr = [];
    for (let i = 0; i < n; i++) {
      const p = b.frame(1 + Math.round((t0 + i / FPS) * fps));
      const g = BONES.map((x, k) => norm(qmul(qmul(p.rot[b.idx[x[2]]], Tinv[k]), C[k])));
      const hipMid = add(p.pos[b.idx.LeftUpLeg], p.pos[b.idx.RightUpLeg]).map((x) => x / 2);
      const foot = Math.min(p.pos[b.idx.LeftToeBase][1], p.pos[b.idx.RightToeBase][1], p.pos[b.idx.LeftFoot][1] - leg * 0.09, p.pos[b.idx.RightFoot][1] - leg * 0.09);
      fr.push({ g, hip: hipMid.map((x) => x / leg), foot: foot / leg, h: heading(b, p), lf: p.pos[b.idx.LeftFoot][1] / leg, rf: p.pos[b.idx.RightFoot][1] / leg });
    }
    // orientation déroulée
    for (let i = 1; i < fr.length; i++) fr[i].h = fr[i - 1].h + wrap(fr[i].h - fr[i - 1].h);
    let speed = 0,
      rise = 0;
    const swimming = name.startsWith('swim');
    const poseDist = (a, c) => {
      let d = 0;
      for (let k = 0; k < BONES.length; k++) {
        const qa = qmul(qaxis([0, 1, 0], -a.h), a.g[k]),
          qc = qmul(qaxis([0, 1, 0], -c.h), c.g[k]);
        d += 1 - Math.abs(dot(qa, qc));
      }
      return d;
    };
    let blend = 0;
    if (kind === 'cycle') {
      let best = { d: 1e9 };
      for (let i = 0; i < fr.length; i++)
        for (let j = i + Math.round(cmin * FPS); j <= Math.min(fr.length - 1, i + Math.round(cmax * FPS)); j++) {
          // on compare aussi l'image voisine pour que le sens du mouvement soit le même
          let d = poseDist(fr[i], fr[j]);
          if (i > 0) d += poseDist(fr[i - 1], fr[j - 1]);
          else if (j + 1 < fr.length) d += poseDist(fr[i + 1], fr[j + 1]);
          if (d < best.d) best = { d, i, j };
        }
      const { i, j } = best;
      const dur = (j - i) / FPS;
      const a = fr[i],
        z = fr[j];
      speed = Math.hypot(z.hip[0] - a.hip[0], z.hip[2] - a.hip[2]) / dur;
      rise = (z.hip[1] - a.hip[1]) / dur;
      // cap moyen de la marche : l'orientation est retirée en gardant le balancement du bassin
      const hm = Array.from({ length: j - i }, (_, k) => fr[i + k].h).reduce((s, x) => s + x, 0) / (j - i);
      const last = fr[j];
      const drift = (k) => k / (j - i);
      const seq = fr.slice(i, j).map((f, k) => ({ ...f, h0: hm, hip: [f.hip[0] - a.hip[0] - (z.hip[0] - a.hip[0]) * drift(k), f.hip[1] - (z.hip[1] - a.hip[1]) * drift(k), f.hip[2] - a.hip[2] - (z.hip[2] - a.hip[2]) * drift(k)], foot: f.foot - (z.hip[1] - a.hip[1]) * drift(k) }));
      // recolle la fin sur le début (écart réparti sur tout le cycle)
      for (let k = 0; k < seq.length; k++) {
        const w = drift(k);
        seq[k].g = seq[k].g.map((q, m) => {
          const e = qmul(fr[i].g[m], qinv(last.g[m]));
          return norm(qmul(qslerp([0, 0, 0, 1], e, w), q));
        });
      }
      fr = seq;
      console.log(`${name.padEnd(11)} cycle ${dur.toFixed(2)} s, écart ${best.d.toFixed(3)}, vitesse ${speed.toFixed(2)} jambes/s, montée ${rise.toFixed(2)}`);
    } else {
      const hm = kind === 'loop' ? fr.reduce((s, f) => s + f.h, 0) / fr.length : fr[0].h;
      const o = fr[0].hip;
      const cx = kind === 'loop' ? fr.reduce((s, f) => s + f.hip[0], 0) / fr.length : o[0],
        cz = kind === 'loop' ? fr.reduce((s, f) => s + f.hip[2], 0) / fr.length : o[2];
      fr = fr.map((f) => ({ ...f, h0: hm, hip: [f.hip[0] - cx, f.hip[1], f.hip[2] - cz] }));
      if (kind === 'loop') {
        blend = Math.min(18, Math.floor(fr.length / 4));
        const L = fr.length - blend;
        for (let k = 0; k < blend; k++) {
          const w = (k + 1) / (blend + 1);
          const s = w * w * (3 - 2 * w);
          const A = fr[L + k],
            B = fr[k];
          fr[k] = { ...B, g: B.g.map((q, m) => qslerp(A.g[m], q, s)), hip: B.hip.map((x, m) => A.hip[m] * (1 - s) + x * s), foot: A.foot * (1 - s) + B.foot * s };
        }
        fr = fr.slice(0, L);
      }
      console.log(`${name.padEnd(11)} ${kind} ${(fr.length / FPS).toFixed(2)} s`);
    }
    // sol : point le plus bas des pieds (percentile) pour les gestes au sol
    const lows = fr.map((f) => f.foot).sort((x, y) => x - y);
    const floor = lows[Math.floor(lows.length * 0.1)];
    const frames = fr.map((f) => {
      const un = qaxis([0, 1, 0], -f.h0);
      const g = f.g.map((q) => qmul(un, q));
      const loc = BONES.map((x, k) => {
        const q = norm(x[1] < 0 ? g[k] : qmul(qinv(g[x[1]]), g[k]));
        return q[3] < 0 ? q.map((v) => -v) : q;
      });
      const h = qrot(un, [f.hip[0], 0, f.hip[2]]);
      return { q: loc, hip: [h[0], f.hip[1] - floor, h[2]] };
    });
    // phase : instant où le pied gauche est le plus en avant (pour accorder les pas entre animations)
    let phase = 0;
    if (kind === 'cycle' && !swimming) {
      let bz = -1e9;
      fr.forEach((f, k) => {
        const un = qaxis([0, 1, 0], -f.h0);
        const l = qrot(qmul(un, f.g[BI.thighL]), [0, -1, 0])[2] - qrot(qmul(un, f.g[BI.thighR]), [0, -1, 0])[2];
        if (l > bz) {
          bz = l;
          phase = k / fr.length;
        }
      });
    }
    // regard : la nuque des fichiers CMU est penchée en avant ; relevé de l'écart moyen à l'horizontale
    if (/^(walk|jog|run|stand|listen|talk|wave|signal)/.test(name)) {
      let s = 0;
      for (const f of fr) {
        const un = qaxis([0, 1, 0], -f.h0);
        const d = qrot(qmul(un, f.g[BI.head]), [0, 0, 1]);
        s += Math.atan2(-d[1], Math.hypot(d[0], d[2]));
      }
      tilt.push([name, s / fr.length]);
    }
    out.push({ name, tilt: tilt.at(-1)?.[0] === name ? tilt.at(-1)[1] : 0, kind, n: frames.length, speed, rise, phase, frames });
  }
  console.log('tête', tilt.map(([n, t]) => `${n} ${((t * 180) / Math.PI).toFixed(0)}°`).join(', '));
  return out;
}
