import { spec } from '../catalog/modules';
import { moduleOBB, obbCorners, obbDistance, rotate, snapTransform } from '../core/geometry';
import { bounds, obbInsideSite, siteOutline } from '../core/region';
import { reboard } from '../core/reboard';
import { edgeMarginOf } from '../rules/validate';
import type { Placed, Site } from '../core/types';

/*
 * Écrire avec des modules : un alphabet lisible vu du ciel, où chaque lettre est un vrai petit parcours.
 * Toutes les pièces d'une lettre sont reliées par leurs ports, et chacune a sa marche de remontée.
 *
 * Trame de 6 m : une Junction (3 m) à chaque nœud, un module de 3 m entre deux nœuds. Tout tombe juste :
 *   - angle droit : Junction ;
 *   - arrondi : Turn SUS, dont chaque bras vaut 4,5 m, soit un demi-nœud et un module ;
 *   - oblique à 45° : Y-Connect.
 * Repère d'une lettre : x vers la droite, y vers le large. Les traits vont de y = 0 à 12, soit 15 m hors tout.
 */

export const LETTER_HEIGHT = 15;
export const MESSAGE_MAX = 24;
const LETTER_GAP = 3;
const WORD_GAP = 7.5;
const LINE_GAP = 7;
/** Longueur de plan d'eau que l'on s'autorise à créer pour un message. */
const SITE_MAX = 400;
const K = Math.SQRT1_2;

interface Piece {
  type: string;
  x: number;
  y: number;
  rot: number;
}

/** Dessine une lettre pièce par pièce. */
class Pen {
  pieces: Piece[] = [];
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
  /** Trait droit entre deux ports : modules de 3 m bout à bout. */
  s(x1: number, y1: number, x2: number, y2: number) {
    const L = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.max(1, Math.round(L / 3));
    const ux = (x2 - x1) / L,
      uy = (y2 - y1) / L;
    for (let i = 0; i < n; i++) this.pieces.push({ type: 'base', x: x1 + ux * ((L / n) * (i + 0.5)), y: y1 + uy * ((L / n) * (i + 0.5)), rot: Math.atan2(uy, ux) });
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
  // cœur : diagonales en Base SUS (2,9 m), et 7 cm de jeu à deux joints du haut
  '♥': (p) => {
    const h = 3 + 8.7 * K;
    p.y(0, 0, 0, -1).y(0, h + 3, 0, -1);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) p.pieces.push({ type: 'base-sus', x: s * (1.5 + 2.9 * K * (i + 0.5)), y: 1.5 + 2.9 * K * (i + 0.5), rot: (s * Math.PI) / 4 });
      p.y(s * h, h, 0, 1).t(s * h, h + 6, -s, -1).y((s * (h - 3)) / 2, h + 6, s, 0);
    }
    return p;
  },
};

/** Lettres qui font jouer : de petits obstacles bas, aussi larges que la Base, sans creux ni saut. */
const PLAY = ['balancebar-s', 'hop', 'wiggleboard', 'v-connect', 'slide', 'quickjump'];

export interface Glyph {
  char: string;
  pieces: Piece[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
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

const cache = new Map<string, Glyph>();
/** Une lettre prête à poser (null : signe que l'on ne sait pas écrire). */
export function glyph(char: string): Glyph | null {
  const known = cache.get(char);
  if (known) return known;
  const draw = GLYPHS[char];
  if (!draw) return null;
  const pieces = withSteps(draw(new Pen()).pieces);
  const c = asPlaced(pieces).flatMap((p) => obbCorners(moduleOBB(p, spec(p.type))));
  const xs = c.map((p) => p.x),
    ys = c.map((p) => -p.z);
  const g = { char, pieces, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  cache.set(char, g);
  return g;
}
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
  /** Glisse de petits obstacles dans les traits. */
  play?: boolean;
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

/** Compose des lignes de texte, centrées autour de (0, 0). */
function compose(lines: string[], o: MessageOptions, pool: boolean): { modules: Placed[]; width: number; height: number } {
  const modules: Placed[] = [];
  let n = 0,
    toy = 0,
    top = 0,
    width = 0;
  const put = (type: string, x: number, y: number, rot: number) => modules.push({ uid: `lt${n++}`, type, x, z: -y, rot });
  let bottom = 0;
  for (const line of lines) {
    const gs = [...line].map((c) => (c === ' ' ? null : glyph(c)!));
    const w = gs.reduce((s, g, i) => s + (g ? g.maxX - g.minX + (i && gs[i - 1] ? LETTER_GAP : 0) : WORD_GAP), 0);
    width = Math.max(width, w);
    const high = Math.max(...gs.map((g) => g?.maxY ?? 0));
    const base = top - high;
    let x = -w / 2;
    /** Espaces entre les lettres : c'est là, sous la ligne, que se glissent les postes. */
    const gaps: number[] = [];
    gs.forEach((g, i) => {
      if (!g) return void (x += WORD_GAP);
      if (i && gs[i - 1]) {
        gaps.push(x + LETTER_GAP / 2);
        x += LETTER_GAP;
      }
      let last = false;
      for (const p of g.pieces) {
        // un obstacle sur deux modules au plus, jamais au bout d'un trait
        const inside = p.type === 'base' && g.pieces.filter((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 3.2).length > 1;
        const swap: boolean = !!o.play && inside && !last;
        last = swap;
        put(swap ? PLAY[toy++ % PLAY.length] : p.type, x + p.x - g.minX, base + p.y, p.rot);
      }
      x += g.maxX - g.minX;
    });
    bottom = base + Math.min(...gs.map((g) => g?.minY ?? 0));
    if (o.guards && !pool) {
      const cap = modules.reduce((s, m) => s + spec(m.type).cap, 0);
      const already = modules.filter((m) => spec(m.type).role === 'watch').length;
      const need = Math.max(Math.ceil((cap + 4) / 50) - already, Math.ceil(w / 45));
      const y = bottom - 1.5 - spec('watchspot').W / 2 - 0.3;
      for (let i = 0; i < need; i++) put('watchspot', -w / 2 + (w * (i + 0.5)) / need, y, -Math.PI / 2);
      if (need > 0) bottom = y - spec('watchspot').W / 2;
    }
    top = bottom - LINE_GAP;
  }
  const mid = bottom / 2;
  for (const m of modules) m.z += mid;
  return { modules, width, height: -bottom };
}

/** Toutes les façons de couper un message en `n` lignes équilibrées : on garde la plus étroite. */
function wrap(words: string[], n: number): string[] | null {
  if (words.length < n) return null;
  const w = (s: string) => [...s].reduce((a, c) => a + (c === ' ' ? WORD_GAP : glyph(c)!.maxX - glyph(c)!.minX + LETTER_GAP), 0);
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
  const composed = layouts.map((l) => ({ lines: l, ...compose(l, o, pool) }));
  const keep = o.keep ?? [];
  const taken = keep.map((m) => moduleOBB(m, spec(m.type)));
  const margin = edgeMarginOf(site) + 0.2;

  const place = (c: (typeof composed)[number], on: Site) => {
    const outline = siteOutline(on);
    const b = bounds(outline);
    const boxes = c.modules.map((m) => moduleOBB(m, spec(m.type)));
    const z1 = b.maxZ - margin - c.height / 2,
      z0 = b.minZ + margin + c.height / 2;
    const cx = (b.minX + b.maxX) / 2;
    const room = Math.max(0, (b.maxX - b.minX - c.width) / 2 - margin);
    const xs = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1].map((k) => cx + k * room);
    for (let z = z1; z >= z0 - 1e-6; z -= 2)
      for (const x of xs) {
        const at = boxes.map((q) => ({ ...q, cx: q.cx + x, cz: q.cz + z }));
        if (at.every((q) => obbInsideSite(q, outline, margin) && taken.every((t) => obbDistance(q, t) > 4))) return { x, z };
      }
    return null;
  };
  const done = (c: (typeof composed)[number], at: { x: number; z: number }, on: Site): Message => ({
    modules: c.modules.map((m) => ({ ...m, x: m.x + at.x, z: m.z + at.z })),
    site: on,
    enlarged: on !== site,
    lines: c.lines,
    skipped,
    letters,
    width: c.width,
    height: c.height,
  });
  for (const c of composed) {
    const at = place(c, site);
    if (at) return done(c, at, site);
  }
  if (pool) return fail('Le bassin est trop petit pour ce message : chaque lettre fait 15 m de haut.');
  if (site.geo || site.outline) return fail('Le message ne tient pas sur ce plan d’eau : raccourcissez-le, ou coupez-le en plusieurs lignes.');
  // plan d'eau rectangulaire : on l'agrandit juste ce qu'il faut, avec la mise en lignes la plus ramassée
  const c = [...composed].sort((a, b) => Math.max(a.width, a.height * 1.7) - Math.max(b.width, b.height * 1.7))[0];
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
  const at = place(c, on);
  return at ? done(c, at, on) : fail('Le message ne tient pas à côté du parc : commencez sur un plan d’eau vide.');
}
