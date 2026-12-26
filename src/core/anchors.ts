import { spec } from '../catalog/modules';
import { footprint, pointInOBB, rotate, zoneOBB, type OBB } from './geometry';
import { insideSite, segDistance, siteOutline } from './region';
import type { Geo, Placed, Site, Vec2 } from './types';

export type { Geo };

/*
 * Plan d'ancrage : position de chaque ancre au fond de l'eau, pour que l'équipe les pose
 * en bateau AVANT d'amener les modules, et câble qui la relie au bord du module.
 *
 * Le nombre d'ancres vient du catalogue (surface et hauteur du module). Pour chaque module, les moins
 * dégagés d'abord, on essaie des câbles partant de ses bords et de ses coins vers l'extérieur, et on garde
 * ceux qui :
 *  - ne passent sous aucun autre module et ne longent pas ses bords ;
 *  - ne croisent aucun câble déjà posé (40 cm d'écart au moins) ;
 *  - restent dans l'eau, et si possible hors des zones de glisse et de saut ;
 *  - entourent le mieux le module (ancres les plus écartées les unes des autres).
 * Deux ancres à moins de 1,2 m sont mutualisées. Un module sans côté libre est ancré à l'aplomb, sous lui.
 * L'écart de 2,5 m et le nombre d'ancres sont des hypothèses, à valider avec Wibit pour chaque site.
 */

export const ANCHOR_OFFSET = 2.5;
const SHARE = 1.2;
const GAP = 0.4;

export interface Cable {
  uid: string;
  /** Point d'attache au bord du module. */
  x: number;
  z: number;
}
export interface Anchor {
  /** Numéro dans l'ordre de pose (tournée en bateau). */
  n: number;
  x: number;
  z: number;
  /** Modules retenus par cette ancre. */
  uids: string[];
  modules: string[];
  /** Un câble par module retenu. */
  cables: Cable[];
}

/** Le segment ab traverse-t-il le rectangle ? */
function segHitsOBB(a: Vec2, b: Vec2, o: OBB): boolean {
  const p = rotate(a.x - o.cx, a.z - o.cz, -o.rot),
    q = rotate(b.x - o.cx, b.z - o.cz, -o.rot);
  let t0 = 0,
    t1 = 1;
  for (const [s, d, h] of [
    [p.x, q.x - p.x, o.hx - 0.02],
    [p.z, q.z - p.z, o.hz - 0.02],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(s) >= h) return false;
      continue;
    }
    const u = (-h - s) / d,
      v = (h - s) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 >= t1) return false;
  }
  return true;
}
function segsCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const side = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
/** Câble libre d'un module voisin : jamais dessous, et à 35 cm au moins de son bord une fois éloigné de l'attache. */
function clearOf(from: Vec2, to: Vec2, o: OBB): boolean {
  const k = Math.min(1, 0.7 / Math.max(0.01, dist(from, to)));
  const out = { x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k };
  return !segHitsOBB(from, to, o) && !segHitsOBB(out, to, { ...o, hx: o.hx + 0.35, hz: o.hz + 0.35 });
}
const segsApart = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) =>
  segsCross(a, b, c, d) ? 0 : Math.min(segDistance(a, c, d), segDistance(b, c, d), segDistance(c, a, b), segDistance(d, a, b));

interface Try {
  from: Vec2;
  to: Vec2;
  cost: number;
}

/** Câbles possibles d'un module : le long des côtés (droits ou inclinés) et aux coins. */
function tries(boxes: OBB[]): Try[] {
  const out: Try[] = [];
  const arc = boxes.length > 1;
  for (const o of boxes) {
    const push = (lx: number, lz: number, dir: number, cost: number) => {
      const f = rotate(lx, lz, o.rot);
      const from = { x: o.cx + f.x, z: o.cz + f.z };
      for (const [len, more] of [
        [ANCHOR_OFFSET, 0],
        [ANCHOR_OFFSET + 1.2, 0.35],
      ]) {
        const d = rotate(Math.cos(dir) * len, Math.sin(dir) * len, o.rot);
        out.push({ from, to: { x: from.x + d.x, z: from.z + d.z }, cost: cost + more });
      }
    };
    const Q = Math.PI / 2;
    // un virage n'est tenu que par ses deux flancs : ses bouts sont reliés à d'autres modules
    for (const [dir, half, at] of arc ? [[Q, o.hx, o.hz], [-Q, o.hx, o.hz]] : [[Q, o.hx, o.hz], [-Q, o.hx, o.hz], [0, o.hz, o.hx], [2 * Q, o.hz, o.hx]]) {
      const n = Math.max(1, Math.round((2 * half) / 1.5));
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n) * 2 * half - half;
        for (const tilt of [0, 0.6, -0.6]) {
          const s = Math.abs(dir) === Q;
          push(s ? t : Math.sign(Math.cos(dir)) * at, s ? Math.sign(dir) * at : t, dir + tilt, tilt ? 0.2 : 0);
        }
      }
    }
    if (!arc) for (const sx of [-1, 1]) for (const sz of [-1, 1]) push(sx * o.hx, sz * o.hz, Math.atan2(sz, sx), 0);
  }
  return out;
}

/** Points d'ancrage à l'aplomb d'un module. */
function plumb(boxes: OBB[]): Vec2[] {
  return boxes.flatMap((o) => {
    const nx = Math.max(1, Math.floor((2 * o.hx) / SHARE)),
      nz = Math.max(1, Math.floor((2 * o.hz) / SHARE));
    return Array.from({ length: nx * nz }, (_, i) => {
      const r = rotate((((i % nx) + 0.5) / nx - 0.5) * 2 * o.hx, ((Math.floor(i / nx) + 0.5) / nz - 0.5) * 2 * o.hz, o.rot);
      return { x: o.cx + r.x, z: o.cz + r.z };
    });
  });
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

export function computeAnchors(mods: Placed[], site?: Site): Anchor[] {
  const outline = site && siteOutline(site);
  const items = mods.map((p) => {
    const s = spec(p.type);
    return { p, s, boxes: footprint(p, s), zones: s.zones.map((z) => zoneOBB(p, z)), r: Math.hypot(s.L, s.W) / 2 };
  });
  const reach = ANCHOR_OFFSET + 2;
  const plans = items.map((it) => {
    const near = items.filter((o) => o !== it && dist(o.p, it.p) < o.r + it.r + reach);
    const zones = [it, ...items.filter((o) => o !== it && o.zones.length && dist(o.p, it.p) < o.r + it.r + 12)].flatMap((o) => o.zones);
    const ok: Try[] = [];
    for (const t of tries(it.boxes)) {
      if (it.boxes.length > 1 && it.boxes.some((b) => pointInOBB(t.to, { ...b, hx: b.hx + 0.5, hz: b.hz + 0.5 }))) continue;
      if (near.some((o) => o.boxes.some((b) => !clearOf(t.from, t.to, b)))) continue;
      if (outline && !insideSite(t.to, outline)) continue;
      if (zones.some((z) => segHitsOBB(t.from, t.to, z))) t.cost += 1.5;
      ok.push(t);
    }
    return { ...it, ok };
  });
  plans.sort((a, b) => a.ok.length / Math.max(1, a.s.anchors) - b.ok.length / Math.max(1, b.s.anchors));

  const placed: Omit<Anchor, 'n'>[] = [];
  const cables: { from: Vec2; to: Omit<Anchor, 'n'> }[] = [];
  for (const { p, s, boxes, ok, r } of plans) {
    const mine: Vec2[] = [];
    const attach = (from: Vec2, to: Omit<Anchor, 'n'>) => {
      to.uids.push(p.uid);
      to.modules.push(s.name);
      to.cables.push({ uid: p.uid, x: from.x, z: from.z });
      cables.push({ from, to });
      mine.push(to);
    };
    const anchorAt = (at: Vec2) => {
      const a = { x: at.x, z: at.z, uids: [], modules: [], cables: [] };
      placed.push(a);
      return a;
    };
    const around = plans.filter((o) => o.p !== p && dist(o.p, p) < o.r + r + reach);
    /** L'essai une fois les câbles `list` posés : intact, rabattu sur une ancre toute proche, ou impossible. */
    type Live = Try & { by?: Omit<Anchor, 'n'> };
    const check = (t: Live, list: typeof cables): Live | null => {
      const by = t.by ?? list.find((c) => dist(c.to, t.to) < SHARE)?.to;
      const live = by === t.by ? t : { ...t, by, to: by!, cost: t.cost + 0.5 };
      if (by && by !== t.by) {
        if (by.uids.includes(p.uid) || around.some((o) => o.boxes.some((b) => !clearOf(t.from, by, b)))) return null;
        list = cables;
      }
      return list.some((c) => c.to !== by && dist(c.to, live.to) < 2 * reach && segsApart(live.from, live.to, c.from, c.to) < GAP) ? null : live;
    };
    let left: Live[] = [];
    if (s.anchors) {
      const close = cables.filter((c) => dist(c.to, p) < r + reach * 2);
      left = ok.flatMap((t) => check(t, close) ?? []);
    }
    // les ancres s'écartent au maximum les unes des autres ; une ancre voisine ne sert qu'à défaut de place
    const score = (t: Live) => t.cost - (mine.length ? Math.min(...mine.map((m) => dist(m, t.to)), 2 * r) / r : dist(p, t.to) / (4 * r));
    while (mine.length < s.anchors && left.length) {
      let best = left[0],
        low = score(best);
      for (const t of left) {
        const c = score(t);
        if (c < low - 1e-9) (best = t), (low = c);
      }
      attach(best.from, best.by ?? anchorAt(best.to));
      const last = cables.slice(-1);
      left = left.flatMap((t) => (t === best || t.by === best.by && t.by ? [] : check(t, last) ?? []));
    }
    // aucun côté libre : ancrage à l'aplomb, sous le module
    const under = mine.length < s.anchors ? plumb(boxes) : [];
    while (mine.length < s.anchors) {
      const pt = under.length ? under.reduce((a, b) => (Math.min(...mine.map((m) => dist(m, b)), 99) > Math.min(...mine.map((m) => dist(m, a)), 99) + 1e-9 ? b : a)) : { x: p.x, z: p.z };
      under.splice(under.indexOf(pt), 1);
      attach(pt, anchorAt(pt));
    }
  }

  // tournée du bateau : plus proche voisin depuis le rivage (z max)
  const out: Anchor[] = [];
  const rest = [...placed];
  let cur: Vec2 | undefined = rest.reduce<Vec2 | undefined>((b, a) => (!b || a.z > b.z ? a : b), undefined);
  while (rest.length) {
    const next = rest.reduce((b, a) => (dist(a, cur!) < dist(b, cur!) ? a : b));
    rest.splice(rest.indexOf(next), 1);
    out.push({ n: out.length + 1, ...next });
    cur = next;
  }
  return out;
}

/** Longueur tendue d'un câble, du bord du module à l'ancre posée au fond (m). */
export const cableLength = (a: Vec2, c: Vec2, depth: number) => Math.hypot(dist(a, c), depth);

/** Contrôle du plan : câbles qui se croisent, câbles qui passent sous un autre module. */
export function anchorConflicts(anchors: Anchor[], mods: Placed[]): { crossings: number; under: number } {
  const all = anchors.flatMap((a) => a.cables.map((c) => ({ c, a })));
  let crossings = 0,
    under = 0;
  all.forEach((p, i) => {
    for (const q of all.slice(i + 1)) if (p.a !== q.a && segsCross(p.c, p.a, q.c, q.a)) crossings++;
    if (mods.some((m) => m.uid !== p.c.uid && footprint(m, spec(m.type)).some((o) => segHitsOBB(p.c, p.a, o)))) under++;
  });
  return { crossings, under };
}

// ------------------------------------------------ géoréférencement

const M_PER_DEG_LAT = 111_320;

/**
 * Coordonnées locales -> WGS84. Repère local : x le long du rivage (vers la droite quand on
 * regarde le large depuis la plage), −z vers le large, origine au centre du plan d'eau.
 */
export function toLatLon(geo: Geo, x: number, z: number): { lat: number; lon: number } {
  const b = (geo.bearing * Math.PI) / 180;
  const fwd = -z;
  const east = x * Math.cos(b) + fwd * Math.sin(b);
  const north = -x * Math.sin(b) + fwd * Math.cos(b);
  const lat = geo.lat + north / M_PER_DEG_LAT;
  const lon = geo.lon + east / (M_PER_DEG_LAT * Math.cos((geo.lat * Math.PI) / 180));
  return { lat, lon };
}

export function dms(v: number, pos: string, neg: string): string {
  const s = v >= 0 ? pos : neg;
  const a = Math.abs(v);
  const d = Math.floor(a);
  const mFloat = (a - d) * 60;
  return `${d}°${mFloat.toFixed(3).padStart(6, '0')}' ${s}`;
}

export function siteGeo(site: Site): Geo | null {
  return site.geo ?? null;
}
