import { spec } from '../catalog/modules';
import { moduleOBB, normAngle, obbOverlap, snapTransform, worldPorts } from './geometry';
import { obbInsideSite, siteOutline } from './region';
import { buildGraph, freePorts } from './graph';
import type { Placed, Site } from './types';

export const SNAP_RADIUS = 1.6;

/**
 * Aimantation : cherche le couple (port du module déplacé, port libre d'un autre module)
 * le plus proche et renvoie la transformation qui les colle. Le score pénalise les grandes
 * rotations pour respecter l'orientation choisie par l'utilisateur.
 */
export function findSnap(moving: Placed, others: Placed[]): { x: number; z: number; rot: number; target: string } | null {
  const s = spec(moving.type);
  if (!s.ports.length) return null;
  const free = freePorts(buildGraph(others));
  const mine = worldPorts(moving, s);
  let best: { x: number; z: number; rot: number; target: string; score: number } | null = null;
  for (const mp of mine) {
    for (const fp of free) {
      const d = Math.hypot(mp.x - fp.x, mp.z - fp.z);
      if (d > SNAP_RADIUS) continue;
      const tf = snapTransform(mp.port, fp);
      const dRot = Math.abs(normAngle(tf.rot - moving.rot));
      const score = d + dRot * 0.8;
      if (best && score >= best.score) continue;
      // refuse un collage qui fait chevaucher un autre module
      const o = moduleOBB(tf, s);
      if (others.some((q) => obbOverlap(o, moduleOBB(q, spec(q.type)), 0.08))) continue;
      best = { ...tf, target: fp.uid, score };
    }
  }
  return best ? { x: best.x, z: best.z, rot: best.rot, target: best.target } : null;
}

/** Accroche un nouveau module `type` à l'un des ports libres de `anchor` (pour le clic catalogue). */
export function attachTo(type: string, anchor: Placed, all: Placed[], site: Site): { x: number; z: number; rot: number } | null {
  const s = spec(type);
  const g = buildGraph(all);
  const free = freePorts(g).filter((f) => f.uid === anchor.uid);
  for (const fp of free) {
    for (const port of s.ports) {
      const tf = snapTransform(port, fp);
      const o = moduleOBB(tf, s);
      if (!obbInsideSite(o, siteOutline(site), 0)) continue;
      if (all.some((q) => obbOverlap(o, moduleOBB(q, spec(q.type)), 0.08))) continue;
      return tf;
    }
  }
  return null;
}

/**
 * Angle qui met un module posé en (x, z) d'équerre avec le parc : chaque module vote pour sa direction,
 * d'autant plus fort qu'il est long et proche. Le grand côté suit celui des voisins. Plan d'eau vide : 0.
 */
export function alignedRot(x: number, z: number, all: Placed[]): number {
  const votes = all.map((m) => {
    const s = spec(m.type);
    return { rot: m.rot, w: Math.max(s.L, s.W) / (1 + ((m.x - x) ** 2 + (m.z - z) ** 2) / 64) };
  });
  if (!votes.length) return 0;
  // écart entre deux directions, à « turn » près (quart de tour pour l'équerre, demi-tour pour le sens de la longueur)
  const gap = (a: number, b: number, turn: number) => Math.abs(a - b - Math.round((a - b) / turn) * turn);
  const support = (rot: number, turn: number) => votes.reduce((n, v) => n + (gap(v.rot, rot, turn) < 0.06 ? v.w : 0), 0);
  const best = votes.reduce((a, v) => (support(v.rot, Math.PI / 2) > support(a, Math.PI / 2) + 1e-9 ? v.rot : a), votes[0].rot);
  return normAngle(support(best + Math.PI / 2, Math.PI) > support(best, Math.PI) + 1e-9 ? best + Math.PI / 2 : best);
}

/** Cherche un emplacement libre près de (x, z) en spirale, d'équerre avec le parc. */
export function freeSpot(type: string, x: number, z: number, all: Placed[], site: Site): { x: number; z: number; rot: number } {
  const s = spec(type);
  const rot = alignedRot(x, z, all);
  for (let r = 0; r < 60; r += 1.5) {
    const n = Math.max(1, Math.round(r * 2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const tf = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, rot };
      const o = moduleOBB(tf, s, 1);
      if (!obbInsideSite(o, siteOutline(site), 2)) continue;
      if (all.some((q) => obbOverlap(o, moduleOBB(q, spec(q.type)), 0))) continue;
      return tf;
    }
  }
  return { x, z, rot };
}
