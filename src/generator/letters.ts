import { MODULES, spec } from '../catalog/modules';
import { moduleOBB, obbCorners, obbDistance, obbOverlap, rotate, snapTransform, zoneOBB, type OBB } from '../core/geometry';
import { bounds, obbInsideSite, siteOutline } from '../core/region';
import { reboard } from '../core/reboard';
import { AUDIENCE_LIMITS, edgeMarginOf } from '../rules/validate';
import { COVERAGE_TARGET, MIN_WATCH_SPACING_SMALL, coverage } from '../core/surveillance';
import type { Audience, Placed, Site } from '../core/types';
import TABLE from './letters.json';

/*
 * Écrire avec des modules : un alphabet lisible vu du ciel, où chaque lettre est un vrai petit parcours.
 * Toutes les pièces d'une lettre sont reliées par leurs ports, et chacune a sa marche de remontée.
 *
 * Trame de 6 m : une Junction (3 m) à chaque nœud, un module de 3 m entre deux nœuds. Tout tombe juste :
 *   - angle droit : Junction ;
 *   - arrondi : Turn SUS, dont chaque bras vaut 4,5 m, soit un demi-nœud et un module ;
 *   - oblique à 45° : Y-Connect.
 * Le dessin d'une lettre donne ses nœuds et ses traits ; ce que l'on met dans les traits fait le jeu : toboggans
 * aux extrémités, obstacles entre deux nœuds. Ces garnitures sont cherchées et vérifiées une fois pour toutes par
 * scripts/letters/compose.ts, qui les range dans letters.json.
 * Repère d'une lettre : x vers la droite, y vers le large. Les traits vont de y = 0 à 12, soit 15 m hors tout.
 */

export const LETTER_HEIGHT = 15;
export const MESSAGE_MAX = 24;
const LETTER_GAP = 3;
const WORD_GAP = 10;
const LINE_GAP = 7;
/** Longueur de plan d'eau que l'on s'autorise à créer pour un message. */
const SITE_MAX = 400;
const K = Math.SQRT1_2;

export interface Piece {
  type: string;
  x: number;
  y: number;
  rot: number;
}

/** Un trait droit : départ, sens, longueur. Le bout libre est toujours à la fin ; `loose` : les deux bouts sont libres. */
export interface Stroke {
  x: number;
  y: number;
  ux: number;
  uy: number;
  L: number;
  end: 'tied' | 'free' | 'loose';
  /** Garniture sobre. */
  plain: string[];
}

/** Dessine une lettre : ses nœuds, et les traits qui les relient. */
class Pen {
  pieces: Piece[] = [];
  strokes: { x1: number; y1: number; x2: number; y2: number; plain: string[] }[] = [];
  /** Pose un module dont un port est en (x, y), tourné vers (dx, dy), et un autre en `also`. */
  private fit(type: string, x: number, y: number, dx: number, dy: number, also?: [number, number]) {
    const s = spec(type);
    for (const port of s.ports) {
      const t = snapTransform(port, { x, z: -y, dx: -dx, dz: dy });
      const hit = (q: { x: number; z: number }) => {
        const o = rotate(q.x, q.z, t.rot);
        return Math.hypot(t.x + o.x - also![0], t.z + o.z + also![1]) < 0.05;
      };
      if (!also || s.ports.some((q) => q !== port && hit(q))) return void this.pieces.push({ type, x: t.x, y: -t.z, rot: t.rot });
    }
    throw new Error(`Lettre impossible : ${type} en ${x}, ${y}`);
  }
  /** Nœuds. */
  j(...at: [number, number][]) {
    for (const [x, y] of at) this.pieces.push({ type: 'junction', x, y, rot: 0 });
    return this;
  }
  /** Trait droit entre deux ports : par défaut, des modules de 3 m bout à bout. */
  s(x1: number, y1: number, x2: number, y2: number, plain?: string[]) {
    const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 3));
    this.strokes.push({ x1, y1, x2, y2, plain: plain ?? Array(n).fill('base') });
    return this;
  }
  /** Trait en diagonale : départ, sens, nombre de modules. */
  d(x: number, y: number, sx: number, sy: number, n: number) {
    return this.s(x, y, x + sx * K * 3 * n, y + sy * K * 3 * n);
  }
  /** Arrondi : coin (x, y), bras vers (sx, 0) et (0, sy). */
  t(x: number, y: number, sx: number, sy: number) {
    this.fit('turn-sus', x + 4.5 * sx, y, sx, 0, [x, y + 4.5 * sy]);
    return this;
  }
  /** Fourche à 45° centrée en (x, y), tige vers (dx, dy). */
  y(x: number, y: number, dx: number, dy: number) {
    this.fit('y-connect', x + 1.5 * dx, y + 1.5 * dy, dx, dy);
    return this;
  }
  /** Point : un WatchRaft, posé seul comme poste de surveillance. */
  dot(x: number, y: number) {
    this.pieces.push({ type: 'watchraft', x, y, rot: 0 });
    return this;
  }
}

/** Demi-largeur d'un V fait de deux Y et de n modules en diagonale. */
const v = (n: number) => 3 + 3 * K * n;

const GLYPHS: Record<string, (p: Pen) => Pen> = {
  A: (p) => p.t(0, 12, 1, -1).t(9, 12, -1, -1).j([0, 6], [9, 6]).s(1.5, 6, 7.5, 6).s(0, 4.5, 0, -1.5).s(9, 4.5, 9, -1.5),
  B: (p) => p.j([0, 0], [0, 6], [0, 12], [6, 6]).s(0, 1.5, 0, 4.5).s(0, 7.5, 0, 10.5).t(6, 12, -1, -1).t(6, 0, -1, 1).s(1.5, 6, 4.5, 6),
  C: (p) => p.t(0, 12, 1, -1).t(0, 0, 1, 1).s(0, 4.5, 0, 7.5).s(4.5, 12, 10.5, 12).s(4.5, 0, 10.5, 0),
  D: (p) => p.j([0, 0], [0, 12]).s(0, 1.5, 0, 10.5).s(1.5, 12, 4.5, 12).s(1.5, 0, 4.5, 0).t(9, 12, -1, -1).t(9, 0, -1, 1).s(9, 4.5, 9, 7.5),
  E: (p) => p.j([0, 0], [0, 6], [0, 12]).s(0, 1.5, 0, 4.5).s(0, 7.5, 0, 10.5).s(1.5, 12, 7.5, 12).s(1.5, 6, 4.5, 6).s(1.5, 0, 7.5, 0),
  F: (p) => p.j([0, 6], [0, 12]).s(0, 4.5, 0, -1.5).s(0, 7.5, 0, 10.5).s(1.5, 12, 7.5, 12).s(1.5, 6, 4.5, 6),
  G: (p) => p.t(0, 12, 1, -1).t(0, 0, 1, 1).s(0, 4.5, 0, 7.5).s(4.5, 12, 13.5, 12).s(4.5, 0, 7.5, 0).t(12, 0, -1, 1).j([12, 6]).s(10.5, 6, 7.5, 6),
  H: (p) => p.j([0, 6], [9, 6]).s(0, 4.5, 0, -1.5).s(0, 7.5, 0, 13.5).s(9, 4.5, 9, -1.5).s(9, 7.5, 9, 13.5).s(1.5, 6, 7.5, 6),
  I: (p) => p.s(0, -1.5, 0, 13.5),
  J: (p) => p.t(9, 0, -1, 1).t(0, 0, 1, 1).s(9, 4.5, 9, 13.5),
  K: (p) => p.j([0, 6]).s(0, 4.5, 0, -1.5).s(0, 7.5, 0, 13.5).y(3, 6, -1, 0).d(4.5, 7.5, 1, 1, 2).d(4.5, 4.5, 1, -1, 2),
  L: (p) => p.j([0, 0]).s(0, 1.5, 0, 13.5).s(1.5, 0, 7.5, 0),
  M: (p) => p.j([-v(1) - 3, 12], [v(1) + 3, 12]).y(-v(1), 12, -1, 0).y(v(1), 12, 1, 0).d(-v(1) + 1.5, 10.5, 1, -1, 1).d(v(1) - 1.5, 10.5, -1, -1, 1).y(0, 12 - v(1), 0, -1).s(-v(1) - 3, 10.5, -v(1) - 3, -1.5).s(v(1) + 3, 10.5, v(1) + 3, -1.5),
  N: (p) => {
    const x = 6 + v(2),
      y = 12 - v(2);
    return p.j([0, 12], [x, y]).s(0, 10.5, 0, -1.5).y(3, 12, -1, 0).d(4.5, 10.5, 1, -1, 2).y(x - 3, y, 1, 0).s(x, y + 1.5, x, y + 10.5).s(x, y - 1.5, x, y - 4.5);
  },
  O: (p) => p.t(0, 12, 1, -1).t(0, 0, 1, 1).t(9, 12, -1, -1).t(9, 0, -1, 1).s(0, 4.5, 0, 7.5).s(9, 4.5, 9, 7.5),
  P: (p) => p.j([0, 3], [0, 12]).s(0, 1.5, 0, -1.5).s(0, 4.5, 0, 10.5).t(6, 12, -1, -1).t(6, 3, -1, 1),
  Q: (p) => p.t(0, 12, 1, -1).t(0, 0, 1, 1).t(9, 12, -1, -1).s(0, 4.5, 0, 7.5).s(9, 4.5, 9, 7.5).y(6, 0, -1, 0).y(9, 3, 0, 1).d(7.5, -1.5, 1, -1, 1),
  R: (p) => p.j([0, 3], [0, 12]).s(0, 1.5, 0, -1.5).s(0, 4.5, 0, 10.5).t(6, 12, -1, -1).y(6, 6, 0, 1).y(3, 3, -1, 0).d(4.5, 1.5, 1, -1, 1),
  S: (p) => p.s(10.5, 12, 1.5, 12).j([0, 12], [9, 0]).t(0, 6, 1, 1).t(9, 6, -1, -1).s(7.5, 0, -1.5, 0),
  T: (p) => p.j([6, 12]).s(4.5, 12, 1.5, 12).s(7.5, 12, 10.5, 12).s(6, 10.5, 6, -1.5),
  U: (p) => p.t(0, 0, 1, 1).t(9, 0, -1, 1).s(0, 4.5, 0, 13.5).s(9, 4.5, 9, 13.5),
  V: (p) => p.y(0, 0, 0, -1).d(-1.5, 1.5, -1, 1, 2).d(1.5, 1.5, 1, 1, 2).y(-v(2), v(2), 0, 1).y(v(2), v(2), 0, 1).s(-v(2), v(2) + 1.5, -v(2), v(2) + 4.5).s(v(2), v(2) + 1.5, v(2), v(2) + 4.5),
  W: (p) => p.j([-v(1) - 3, 0], [v(1) + 3, 0]).y(-v(1), 0, -1, 0).y(v(1), 0, 1, 0).d(-v(1) + 1.5, 1.5, 1, 1, 1).d(v(1) - 1.5, 1.5, -1, 1, 1).y(0, v(1), 0, 1).s(-v(1) - 3, 1.5, -v(1) - 3, 13.5).s(v(1) + 3, 1.5, v(1) + 3, 13.5),
  X: (p) => {
    p.pieces.push({ type: 'junction', x: 0, y: 6, rot: Math.PI / 4 });
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) p.d(sx * 1.5 * K, 6 + sy * 1.5 * K, sx, sy, 2);
    return p;
  },
  Y: (p) => p.y(0, 6, 0, -1).s(0, 4.5, 0, -1.5).d(1.5, 7.5, 1, 1, 2).d(-1.5, 7.5, -1, 1, 2),
  Z: (p) => {
    const x = -v(1),
      y = 9 - v(1);
    return p.j([0, 12], [x, y - 3]).s(-1.5, 12, -7.5, 12).y(0, 9, 0, 1).d(-1.5, 7.5, -1, -1, 1).y(x, y, 0, -1).s(x + 1.5, y - 3, x + 7.5, y - 3);
  },
  '0': (p) => GLYPHS.O(p),
  '1': (p) => p.j([0, 0], [0, 12]).s(0, 1.5, 0, 10.5).s(-1.5, 0, -4.5, 0).s(1.5, 0, 4.5, 0).s(-1.5, 12, -4.5, 12),
  '2': (p) => p.s(-1.5, 12, 7.5, 12).j([9, 12], [0, 0]).t(9, 6, -1, 1).t(0, 6, 1, -1).s(1.5, 0, 10.5, 0),
  '3': (p) => p.s(1.5, 12, 4.5, 12).s(1.5, 0, 4.5, 0).t(9, 12, -1, -1).t(9, 0, -1, 1).j([9, 6]).s(7.5, 6, 4.5, 6),
  '4': (p) => p.j([0, 6], [6, 6]).s(0, 7.5, 0, 13.5).s(1.5, 6, 4.5, 6).s(7.5, 6, 10.5, 6).s(6, 7.5, 6, 10.5).s(6, 4.5, 6, -1.5),
  '5': (p) => p.s(10.5, 12, 1.5, 12).j([0, 12], [0, 6], [9, 0]).s(0, 10.5, 0, 7.5).s(1.5, 6, 4.5, 6).t(9, 6, -1, -1).s(7.5, 0, -1.5, 0),
  '6': (p) => p.t(0, 12, 1, -1).s(4.5, 12, 10.5, 12).j([0, 6], [9, 6]).s(1.5, 6, 7.5, 6).t(0, 0, 1, 1).t(9, 0, -1, 1),
  '7': (p) => p.j([0, 12]).s(-1.5, 12, -10.5, 12).y(0, 9, 0, 1).d(-1.5, 7.5, -1, -1, 4),
  '8': (p) => p.t(0, 12, 1, -1).t(9, 12, -1, -1).j([0, 6], [9, 6]).s(1.5, 6, 7.5, 6).t(0, 0, 1, 1).t(9, 0, -1, 1),
  '9': (p) => p.t(0, 12, 1, -1).t(9, 12, -1, -1).j([0, 6], [9, 6]).s(1.5, 6, 7.5, 6).t(9, 0, -1, 1).s(4.5, 0, -1.5, 0),
  '!': (p) => p.s(0, 4.5, 0, 13.5).dot(0, 0.7),
  '?': (p) => p.s(1.5, 12, 4.5, 12).t(9, 12, -1, -1).y(9, 6, 0, 1).dot(6, 0.7),
  '.': (p) => p.dot(0, 0.7),
  '-': (p) => p.s(0, 6, 6, 6),
  '+': (p) => p.j([0, 6]).s(1.5, 6, 4.5, 6).s(-1.5, 6, -4.5, 6).s(0, 7.5, 0, 10.5).s(0, 4.5, 0, 1.5),
  // cœur : les diagonales font 8,84 m pour 8,5 m idéaux ; l'écart se partage entre les joints du haut (8 cm chacun)
  '♥': (p) => {
    const D = 8.84;
    const h = 3 + D * K;
    const e = (h - 9) / 3;
    p.y(0, 0, 0, -1).y(0, h + 3, 0, -1);
    for (const s of [-1, 1]) {
      p.s(s * 1.5, 1.5, s * (1.5 + D * K), 1.5 + D * K, ['base', 'base', 'base-sus']);
      p.y(s * h, h, 0, 1).t(s * (h - e), h + 6, -s, -1).y(s * (3 + e), h + 6, s, 0);
    }
    return p;
  },
};

export interface Skeleton {
  nodes: Piece[];
  strokes: Stroke[];
}
/** Nœuds et traits d'une lettre ; chaque trait part d'un nœud quand il en touche un. */
export function skeleton(char: string): Skeleton {
  const p = GLYPHS[char](new Pen());
  const ports = p.pieces.flatMap((n) => spec(n.type).ports.map((q) => ({ x: n.x + rotate(q.x, q.z, n.rot).x, y: n.y - rotate(q.x, q.z, n.rot).z })));
  const tied = (x: number, y: number) => ports.some((q) => Math.hypot(q.x - x, q.y - y) < 0.3);
  const strokes = p.strokes.map((t): Stroke => {
    const a = tied(t.x1, t.y1),
      b = tied(t.x2, t.y2);
    const [x1, y1, x2, y2] = !a && b ? [t.x2, t.y2, t.x1, t.y1] : [t.x1, t.y1, t.x2, t.y2];
    const L = Math.hypot(x2 - x1, y2 - y1);
    return { x: x1, y: y1, ux: (x2 - x1) / L, uy: (y2 - y1) / L, L, end: a && b ? 'tied' : a || b ? 'free' : 'loose', plain: t.plain };
  });
  return { nodes: p.pieces, strokes };
}

/** Garniture d'une lettre : les modules de chaque trait (« ~ » : tourné de l'autre côté), et les nœuds remplacés. */
export interface Fill {
  s: string[][];
  /** Rang du nœud → module de même emprise ; « t-connect-sus@k » : fermé sur le côté k. */
  n: Record<number, string>;
}
export const bare = (code: string) => code.replace(/^~|@.*$/g, '');
const isTail = (type: string) => spec(type).role === 'terminal';

/** Pose une garniture sur l'ossature d'une lettre. */
export function dress(k: Skeleton, f: Fill): Piece[] {
  const out = k.nodes.map((n, i): Piece => {
    const c = f.n[i];
    if (!c) return n;
    const side = Number(c.split('@')[1] ?? 0);
    return { ...n, type: bare(c), rot: n.rot + (side * Math.PI) / 2 };
  });
  k.strokes.forEach((t, i) => {
    const row = f.s[i];
    const long = row.reduce((n, c) => n + spec(bare(c)).L, 0);
    let d = t.end === 'free' ? 0 : (t.L - long) / 2;
    row.forEach((c, j) => {
      const type = bare(c),
        L = spec(type).L;
      const turned = c[0] === '~' || (j === 0 && t.end === 'loose' && isTail(type));
      out.push({ type, x: t.x + t.ux * (d + L / 2), y: t.y + t.uy * (d + L / 2), rot: Math.atan2(t.uy, t.ux) + (turned ? Math.PI : 0) });
      d += L;
    });
  });
  return out;
}

/** Ambiance d'un message : grand toboggan et virage à cordes en plus, toboggans et jeux, ou modules plats. */
export type Style = 'grand' | 'play' | 'plain';
const FILLS = TABLE as unknown as Record<'grand' | 'play', Record<string, [string, string][]>>;
/** Garnitures d'un signe : « a b|c » (traits), « 0:curve » (nœuds). */
export const parseFill = ([s, n]: [string, string]): Fill => ({
  s: s ? s.split('|').map((r) => r.split(' ')) : [],
  n: Object.fromEntries(
    n
      .split(' ')
      .filter(Boolean)
      .map((x) => [Number(x.split(':')[0]), x.split(':')[1]]),
  ),
});

/** Équivalents de même longueur, du plus drôle au plus simple : eau peu profonde, public enfants, module retiré du catalogue. */
const SWAPS: [number, 'tail' | 'through', string[]][] = [
  [3, 'tail', ['slope', 'triplejump', 'slide', 'quickjump', 'base']],
  [3, 'through', ['slide', 'hop', 'quickjump', 'wiggleboard', 'balancebar-s', 'v-connect', 'base']],
  [6, 'through', ['quickjump-l', 'twist', 'hurdle', 'plank', 'balancebeam', 'wigglebridge']],
];

export interface Glyph {
  char: string;
  pieces: Piece[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
/** Conditions du site : un module trop profond, trop dur ou retiré du catalogue laisse la place à un autre. */
export interface Fit {
  depth?: number;
  audience?: Audience;
}
const suits = (type: string, { depth = 99, audience = 'mixed' }: Fit) => {
  const s = spec(type),
    a = AUDIENCE_LIMITS[audience];
  return !s.disabled && s.depth <= depth && s.H <= a.maxH && s.diff <= a.maxDiff;
};
/** Rend une garniture possible sur ce site ; null si un de ses modules n'a pas d'équivalent. */
function adapt(f: Fill, fit: Fit): Fill | null {
  let ok = true;
  let turn = 0;
  const swap = (c: string): string => {
    const type = bare(c);
    if (suits(type, fit) || spec(type).role === 'entry') return c;
    const s = spec(type);
    const row = SWAPS.find(([L, kind]) => L === s.L && (kind === 'tail') === isTail(type));
    const fits = row?.[2].filter((t) => suits(t, fit)) ?? [];
    if (!fits.length) return ((ok = false), c);
    return isTail(type) ? fits[0] : fits[turn++ % Math.max(1, fits.length - 1)];
  };
  const s = f.s.map((r) => r.map(swap));
  const n = Object.fromEntries(Object.entries(f.n).filter(([, c]) => suits(bare(c), fit)));
  return ok ? { s, n } : null;
}

const asPlaced = (pieces: Piece[]): Placed[] => pieces.map((p, i) => ({ uid: `l${i}`, type: p.type, x: p.x, z: -p.y, rot: p.rot }));

/** Remplace le moins de Bases possible par des Base SUS (2,9 m, marche des deux côtés) pour que l'on remonte de partout. */
function withSteps(pieces: Piece[]): Piece[] {
  if (!pieces.some((p) => p.type === 'base')) return pieces;
  const out = pieces.map((p) => ({ ...p }));
  const cost = () => {
    const r = reboard(asPlaced(out));
    const far = r.falls.reduce((m, f) => Math.max(m, f.d === Infinity ? 0 : f.d), 0);
    return r.closed.reduce((n, c) => n + c.falls, 0) * 100 + (r.steps.some((s) => s.open && s.public) ? 0 : 1e6) + far;
  };
  let now = cost();
  for (let round = 0; round < 3; round++) {
    let best: Piece | null = null,
      low = now - 4;
    for (const p of out) {
      if (p.type !== 'base') continue;
      p.type = 'base-sus';
      const c = cost();
      p.type = 'base';
      if (c < low) [best, low] = [p, c];
    }
    if (!best) break;
    best.type = 'base-sus';
    now = low;
  }
  return out;
}

const box = (char: string, pieces: Piece[]): Glyph => {
  const c = asPlaced(pieces).flatMap((p) => obbCorners(moduleOBB(p, spec(p.type))));
  const xs = c.map((p) => p.x),
    ys = c.map((p) => -p.z);
  return { char, pieces, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
};
const cache = new Map<string, Glyph[]>();
/** Les façons d'écrire un signe dans une ambiance (vide : signe que l'on ne sait pas écrire). */
export function glyphs(char: string, style: Style = 'plain', fit: Fit = {}): Glyph[] {
  if (!GLYPHS[char]) return [];
  const key = `${char} ${style} ${fit.depth ?? ''} ${fit.audience ?? ''} ${style === 'plain' ? '' : MODULES.filter((m) => m.disabled).map((m) => m.id)}`;
  const known = cache.get(key);
  if (known) return known;
  const k = skeleton(char);
  let out: Glyph[] = [];
  if (style !== 'plain') out = (FILLS[style][char] ?? FILLS.play[char] ?? []).flatMap((t) => adapt(parseFill(t), fit) ?? []).map((f) => box(char, dress(k, f)));
  if (!out.length && style === 'grand') out = glyphs(char, 'play', fit);
  if (!out.length) out = [box(char, withSteps(dress(k, { s: k.strokes.map((t) => t.plain), n: {} })))];
  cache.set(key, out);
  return out;
}
/** Une lettre prête à poser (null : signe que l'on ne sait pas écrire). */
export const glyph = (char: string, style: Style = 'plain'): Glyph | null => glyphs(char, style)[0] ?? null;
export const ALPHABET = Object.keys(GLYPHS);

/** Majuscules sans accents ; les signes que l'on ne sait pas écrire sont signalés dans `skipped`. */
export function cleanMessage(text: string): { lines: string[]; skipped: string[] } {
  const skipped = new Set<string>();
  const lines = text
    .replace(/<3|❤️?/g, '♥')
    .replace(/œ/gi, 'OE')
    .replace(/æ/gi, 'AE')
    .replace(/ß/g, 'SS')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[’'`,;:]/g, ' ')
    .replace(/[–—_]/g, '-')
    .split(/\n/)
    .map((l) =>
      [...l]
        .filter((c) => c === ' ' || GLYPHS[c] || (skipped.add(c), false))
        .join('')
        .replace(/ +/g, ' ')
        .trim(),
    )
    .filter(Boolean);
  return { lines, skipped: [...skipped] };
}

export interface MessageOptions {
  /** Ambiance ; toboggans et jeux par défaut. */
  style?: Style;
  /** Public visé : règle la hauteur et la difficulté des obstacles. */
  audience?: Audience;
  /** Ajoute les postes de surveillance sous les lettres (jamais en piscine). */
  guards?: boolean;
  /** Parc déjà en place, à conserver. */
  keep?: Placed[];
}
export interface Message {
  modules: Placed[];
  site: Site;
  /** Le plan d'eau a dû être agrandi. */
  enlarged: boolean;
  lines: string[];
  skipped: string[];
  letters: number;
  width: number;
  height: number;
  error?: string;
}

/** Un signe et l'eau qu'il occupe, sorties de glisse et de saut comprises. */
interface Cut {
  g: Glyph;
  boxes: OBB[];
  zones: OBB[];
  /** Ce que l'on perd à choisir cette version (m d'écart équivalents). */
  loss: number;
  big: boolean;
}
const cuts = new WeakMap<Glyph, Cut[]>();
const measure = (g: Glyph, loss: number): Cut => {
  const m = asPlaced(g.pieces);
  return { g, loss, big: m.some((p) => BIG.has(p.type)), boxes: m.map((p) => moduleOBB(p, spec(p.type))), zones: m.flatMap((p) => spec(p.type).zones.map((z) => zoneOBB(p, z))) };
};
/** Les versions d'un signe : telle quelle, ou avec une Base SUS au lieu du toboggan qui sort à gauche ou à droite. */
function versions(g: Glyph): Cut[] {
  const known = cuts.get(g);
  if (known) return known;
  const side = (p: Piece) => {
    const [z] = spec(p.type).zones;
    if (!isTail(p.type) || !z || spec(p.type).L !== 3) return 0;
    const o = zoneOBB(asPlaced([p])[0], z);
    return Math.abs(o.cx - p.x) < 2 ? 0 : o.cx < g.minX ? -1 : o.cx > g.maxX ? 1 : 0;
  };
  const soft = (...on: number[]): Cut | null => {
    const hit = g.pieces.filter((p) => on.includes(side(p)));
    // la Base SUS est plus courte de 10 cm : elle reste collée au module qui la précède
    const L = (3 - spec('base-sus').L) / 2;
    return hit.length ? measure(box(g.char, g.pieces.map((p) => (hit.includes(p) ? { ...p, type: 'base-sus', x: p.x - Math.cos(p.rot) * L, y: p.y - Math.sin(p.rot) * L } : p))), 2.5 * hit.length) : null;
  };
  const out = [measure(g, 0), soft(-1), soft(1), soft(-1, 1)].filter((c): c is Cut => !!c);
  cuts.set(g, out);
  return out;
}
const BIG = new Set(['wave', 'cornerswing']);
const slid = (o: OBB, x: number, y: number): OBB => ({ ...o, cx: o.cx + x, cz: o.cz - y });
/** L'eau d'un signe gêne-t-elle son voisin ? Une sortie de toboggan ne touche ni un module ni une autre sortie. */
const clash = (a: { boxes: OBB[]; zones: OBB[] }, b: { boxes: OBB[]; zones: OBB[] }): boolean =>
  a.zones.some((z) => b.boxes.some((q) => obbOverlap(z, q, -0.3)) || b.zones.some((q) => obbOverlap(z, q, 0))) || a.boxes.some((q) => b.zones.some((z) => obbOverlap(z, q, -0.3)));

/** Compose des lignes de texte, centrées autour de (0, 0). */
function compose(lines: string[], o: MessageOptions, pool: boolean, fit: Fit): { modules: Placed[]; width: number; height: number } {
  const style = o.style ?? 'play';
  const modules: Placed[] = [];
  const done: { boxes: OBB[]; zones: OBB[] }[] = [];
  /** Versions déjà employées : deux lettres identiques ne se ressemblent pas. */
  const seen = new Map<Glyph, number>();
  let n = 0,
    bigs = 0,
    top = 0,
    bottom = 0,
    width = 0;
  const most = Math.ceil(lines.join('').replace(/ /g, '').length / 2);
  const put = (type: string, x: number, y: number, rot: number) => modules.push({ uid: `lt${n++}`, type, x, z: -y, rot });
  for (const line of lines) {
    const row: { c: Cut; x: number }[] = [];
    let edge = 0,
      space = false;
    for (const char of line) {
      if (char === ' ') {
        space = true;
        continue;
      }
      let best: { c: Cut; x: number; cost: number } | null = null;
      const least = row.length ? (space ? WORD_GAP : LETTER_GAP) : 0;
      const choices = [...glyphs(char, 'play', fit), ...(style === 'grand' && bigs < most ? glyphs(char, 'grand', fit) : [])];
      for (const g of style === 'plain' ? glyphs(char) : choices)
        for (const c of versions(g)) {
          if (c.big && (style !== 'grand' || bigs >= most)) continue;
          let gap = least;
          const near = row.slice(-2).map((r) => ({ boxes: r.c.boxes.map((q) => slid(q, r.x, 0)), zones: r.c.zones.map((q) => slid(q, r.x, 0)) }));
          const at = () => edge + gap - g.minX;
          while (gap < 16 && near.some((r) => clash(r, { boxes: c.boxes.map((q) => slid(q, at(), 0)), zones: c.zones.map((q) => slid(q, at(), 0)) }))) gap += 0.25;
          const cost = gap - least + c.loss + 3 * (seen.get(g) ?? 0) - (c.big ? 9 : 0);
          if (!best || cost < best.cost - 1e-6) best = { c, x: at(), cost };
        }
      const { c, x } = best!;
      seen.set(c.g, (seen.get(c.g) ?? 0) + 1);
      seen.set(versions(c.g)[0].g, (seen.get(versions(c.g)[0].g) ?? 0) + 1);
      if (c.big) bigs++;
      row.push({ c, x });
      edge = x + c.g.maxX;
      space = false;
    }
    const w = edge;
    width = Math.max(width, w);
    // la ligne descend jusqu'à ce que ses toboggans et ceux du dessus aient chacun leur eau
    let base = top - Math.max(...row.map((r) => r.c.g.maxY));
    const here = () => ({ boxes: row.flatMap((r) => r.c.boxes.map((q) => slid(q, r.x - w / 2, base))), zones: row.flatMap((r) => r.c.zones.map((q) => slid(q, r.x - w / 2, base))) });
    let water = here();
    while (done.some((d) => clash(d, water))) {
      base -= 0.5;
      water = here();
    }
    done.push(water);
    for (const r of row) for (const p of r.c.g.pieces) put(p.type, r.x - w / 2 + p.x, base + p.y, p.rot);
    bottom = base + Math.min(...row.map((r) => r.c.g.minY));
    if (o.guards && !pool) {
      const cap = modules.reduce((s, m) => s + spec(m.type).cap, 0);
      const watch = () => modules.filter((m) => spec(m.type).role === 'watch');
      const need = Math.max(Math.ceil((cap + 4) / 50) - watch().length, Math.ceil(w / 45));
      const post = spec((fit.depth ?? 9) < spec('watchspot').depth ? 'watchraft' : 'watchspot');
      let low = bottom;
      /** Le poste le plus proche de (x, y) qui n'est ni contre une lettre ni dans une sortie de toboggan. */
      const stand = (x: number, y: number): boolean => {
        for (let k = 0; k < 240; k++) {
          const px = x + (k % 2 ? 1 : -1) * Math.ceil((k % 16) / 2) * 1.2,
            py = y - Math.floor(k / 16) * 0.6;
          const at: Placed = { uid: '', type: post.id, x: px, z: -py, rot: -Math.PI / 2 };
          const q = moduleOBB(at, post);
          if (done.some((d) => d.boxes.some((t) => obbDistance(t, q) < 1.8) || d.zones.some((t) => obbOverlap(t, q, -0.3)))) continue;
          if (watch().some((t) => Math.hypot(t.x - px, t.z + py) < MIN_WATCH_SPACING_SMALL + 0.5)) continue;
          put(post.id, px, py, -Math.PI / 2);
          done.push({ boxes: [q], zones: [] });
          low = Math.min(low, py - post.L / 2);
          return true;
        }
        return false;
      };
      const y = bottom - 1.8 - post.L / 2;
      for (let i = 0; i < need; i++) stand(-w / 2 + (w * (i + 0.5)) / need, y);
      // un toboggan masque ce qui est derrière lui : un poste de plus là où il en découvre le plus
      for (let i = 0; i < 3; i++) {
        const cov = coverage(modules);
        if (cov.ratio >= COVERAGE_TARGET + 0.005) break;
        const size = modules.length;
        let best: { gain: number; m: Placed } | null = null;
        for (const side of [y, base + 22])
          for (let x = -w / 2; x <= w / 2; x += 9) {
            const old = low;
            if (!stand(x, side)) continue;
            const m = modules[size];
            const gain = coverage(modules).ratio - cov.ratio;
            if (gain > (best?.gain ?? 0.004)) best = { gain, m };
            modules.length = size;
            done.pop();
            low = old;
          }
        if (!best) break;
        const q = moduleOBB(best.m, post);
        modules.push(best.m);
        done.push({ boxes: [q], zones: [] });
        low = Math.min(low, -best.m.z - post.L / 2);
      }
      bottom = low;
    }
    top = bottom - LINE_GAP;
  }
  const z = modules.flatMap((m) => obbCorners(moduleOBB(m, spec(m.type)))).map((q) => q.z);
  const mid = (Math.min(...z) + Math.max(...z)) / 2;
  for (const m of modules) m.z -= mid;
  return { modules, width, height: Math.max(...z) - Math.min(...z) };
}

/** Toutes les façons de couper un message en `n` lignes équilibrées : on garde la plus étroite. */
function wrap(words: string[], n: number): string[] | null {
  if (words.length < n) return null;
  const w = (s: string) => [...s].reduce((a, c) => a + (c === ' ' ? WORD_GAP : glyph(c)!.maxX - glyph(c)!.minX + LETTER_GAP + 1), 0);
  let best: string[] | null = null,
    low = Infinity;
  const cut = (from: number, left: number, acc: string[]) => {
    if (left === 1) {
      const lines = [...acc, words.slice(from).join(' ')];
      const m = Math.max(...lines.map(w));
      if (m < low) [best, low] = [lines, m];
      return;
    }
    for (let i = from + 1; i <= words.length - left + 1; i++) cut(i, left - 1, [...acc, words.slice(from, i).join(' ')]);
  };
  cut(0, n, []);
  return best;
}

/** Écrit un message sur le plan d'eau : au plus près de la plage, en l'agrandissant s'il le faut. */
export function writeMessage(text: string, site: Site, o: MessageOptions = {}): Message {
  const { lines, skipped } = cleanMessage(text);
  const letters = lines.join('').replace(/ /g, '').length;
  const fail = (error: string): Message => ({ modules: [], site, enlarged: false, lines, skipped, letters, width: 0, height: 0, error });
  if (!letters) return fail('Écrivez au moins une lettre.');
  if (letters > MESSAGE_MAX) return fail(`${MESSAGE_MAX} lettres au maximum : raccourcissez un peu le message.`);
  const pool = site.kind === 'pool';
  if (site.depth < 1.25) return fail('Il faut au moins 1,25 m d’eau pour écrire avec des modules.');
  const words = lines.join(' ').split(' ');
  const layouts = lines.length > 1 ? [lines] : [1, 2, 3, 4].map((n) => wrap(words, n)).filter((l): l is string[] => !!l);
  const fit: Fit = { depth: site.depth, audience: o.audience };
  // les postes de surveillance se cherchent une fois la mise en lignes choisie
  const drafts = layouts.map((l) => ({ lines: l, ...compose(l, { ...o, guards: false }, pool, fit) }));
  const full = (l: string[]) => ({ lines: l, ...compose(l, o, pool, fit) });
  const keep = o.keep ?? [];
  const zonesOf = (ms: Placed[]) => ms.flatMap((m) => spec(m.type).zones.map((z) => zoneOBB(m, z)));
  const taken = keep.map((m) => moduleOBB(m, spec(m.type)));
  const wet = zonesOf(keep);
  const margin = edgeMarginOf(site) + 0.2;

  const place = (c: ReturnType<typeof full>, on: Site) => {
    const outline = siteOutline(on);
    const b = bounds(outline);
    const boxes = c.modules.map((m) => moduleOBB(m, spec(m.type)));
    const zones = zonesOf(c.modules);
    const z1 = b.maxZ - margin - c.height / 2,
      z0 = b.minZ + margin + c.height / 2;
    const cx = (b.minX + b.maxX) / 2;
    const room = Math.max(0, (b.maxX - b.minX - c.width) / 2 - margin);
    const xs = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1].map((k) => cx + k * room);
    for (let z = z1; z >= z0 - 1e-6; z -= 2)
      for (const x of xs) {
        const at = boxes.map((q) => ({ ...q, cx: q.cx + x, cz: q.cz + z }));
        if (at.every((q) => obbInsideSite(q, outline, margin) && taken.every((t) => obbDistance(q, t) > 4) && !wet.some((t) => obbOverlap(q, t, 0)))) {
          const out = zones.map((q) => ({ ...q, cx: q.cx + x, cz: q.cz + z }));
          if (out.every((q) => obbInsideSite(q, outline, 0.1) && ![...taken, ...wet].some((t) => obbOverlap(q, t, 0)))) return { x, z };
        }
      }
    return null;
  };
  const done = (c: ReturnType<typeof full>, at: { x: number; z: number }, on: Site): Message => ({
    modules: c.modules.map((m) => ({ ...m, x: m.x + at.x, z: m.z + at.z })),
    site: on,
    enlarged: on !== site,
    lines: c.lines,
    skipped,
    letters,
    width: c.width,
    height: c.height,
  });
  const reach = bounds(siteOutline(site));
  for (const d of drafts) {
    if (d.width > reach.maxX - reach.minX || d.height > reach.maxZ - reach.minZ) continue;
    const c = full(d.lines);
    const at = place(c, site);
    if (at) return done(c, at, site);
  }
  if (pool) return fail('Le bassin est trop petit pour ce message : chaque lettre fait 15 m de haut.');
  if (site.geo || site.outline) return fail('Le message ne tient pas sur ce plan d’eau : raccourcissez-le, ou coupez-le en plusieurs lignes.');
  // plan d'eau rectangulaire : on l'agrandit juste ce qu'il faut, avec la mise en lignes la plus ramassée
  const c = full([...drafts].sort((a, b) => Math.max(a.width, a.height * 1.7) - Math.max(b.width, b.height * 1.7))[0].lines);
  const ground = keep.length ? bounds(taken.flatMap(obbCorners)) : null;
  const up = (x: number) => Math.ceil(x / 5) * 5;
  const length = Math.max(site.length, up(c.width + 2 * margin + 4));
  const width = Math.max(site.width, up(c.height + 2 * margin + 4) + (ground ? up(ground.maxZ - ground.minZ + 10) : 0));
  if (length > SITE_MAX || width > SITE_MAX) return fail('Ce message est trop long pour un plan d’eau : coupez-le en plusieurs lignes.');
  // le rivage reste à sa place : le parc existant suit la berge
  const on: Site = { ...site, length, width };
  const shift = (width - site.width) / 2;
  const moved = keep.map((m) => ({ ...m, z: m.z + shift }));
  taken.splice(0, taken.length, ...moved.map((m) => moduleOBB(m, spec(m.type))));
  wet.splice(0, wet.length, ...zonesOf(moved));
  const at = place(c, on);
  return at ? done(c, at, on) : fail('Le message ne tient pas à côté du parc : commencez sur un plan d’eau vide.');
}
