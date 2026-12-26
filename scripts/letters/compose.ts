import { readFileSync, writeFileSync } from 'node:fs';
import { spec } from '../../src/catalog/modules';
import { footprint, moduleOBB, obbCorners, obbOverlap, zoneOBB } from '../../src/core/geometry';
import { reboard } from '../../src/core/reboard';
import type { Placed, Project } from '../../src/core/types';
import { ALPHABET, bare, dress, skeleton, type Fill, type Piece, type Skeleton } from '../../src/generator/letters';
import { makeRng } from '../../src/generator/rng';
import { validate } from '../../src/rules/validate';

/*
 * Garnit l'alphabet de toboggans et de jeux : pour chaque signe, une recherche au hasard améliorée pas à pas.
 * Une garniture n'est gardée que si la lettre ne déclenche aucune alerte, a sa marche de remontée et garde sa forme.
 *
 *   npx vite-node scripts/letters/compose.ts <sortie.json> [k/n] [essais]     une part de l'alphabet
 *   npx vite-node scripts/letters/compose.ts --join <a.json> <b.json>…        réunit les parts dans letters.json
 */

/** Ce qui amuse : les vraies glissades d'abord. */
const FUN: Record<string, number> = {
  wave: 40, slope: 14, 'actiontower-xl': 18, slide: 8, triplejump: 8, targetjump: 7, flip: 9,
  hop: 5, quickjump: 5, wiggleboard: 5, 'balancebar-s': 5, bridge: 5, cliff: 5, dipbars: 4, 'v-connect': 3,
  quarterpipe: 14, zigzag: 11, dome: 11, twist: 9, 'quickjump-l': 9, logroll: 10, peak: 12, powerhurdle: 9, hurdle: 7, matchball: 9, monkeybars: 9, wigglebridge: 8, 'balancebar-l': 8, plank: 6,
  ledge: 9, highroller: 15, curve: 6, cornerswing: 16,
  base: -7, 'base-sus': -3,
};
const THROUGH = Object.keys(FUN).filter((t) => spec(t).ports.length >= 2 && spec(t).model.kind !== 'turn');
const TAILS = Object.keys(FUN).filter((t) => spec(t).role === 'terminal');
const LAKE = { length: 160, width: 160, depth: 4 };

const placed = (ps: Piece[]): Placed[] => ps.map((p, i) => ({ uid: `m${i}`, type: p.type, x: p.x, z: -p.y, rot: p.rot }));
const extent = (ps: Piece[]) => {
  const c = placed(ps).flatMap((p) => footprint(p, spec(p.type)).flatMap(obbCorners));
  return { x0: Math.min(...c.map((q) => q.x)), x1: Math.max(...c.map((q) => q.x)), y0: Math.min(...c.map((q) => -q.z)), y1: Math.max(...c.map((q) => -q.z)) };
};

function search(char: string, style: 'play' | 'grand', seed: number, tries: number, avoid: Set<string>): { fill: Fill; score: number } | null {
  const k: Skeleton = skeleton(char);
  const plain: Fill = { s: k.strokes.map((t) => t.plain), n: {} };
  const ref = extent(dress(k, plain));
  const r = makeRng(seed);
  const audience = style === 'grand' ? 'mixed' : 'family';
  const tails = TAILS.filter((t) => style === 'grand' || t !== 'wave');
  const row = (t: Skeleton['strokes'][number]): string[] => {
    for (let n = 0; n < 400; n++) {
      const out: string[] = [];
      let left = t.L;
      const slack = t.end === 'tied' ? 0.12 : 1.6;
      if (t.end === 'loose' && r.next() < 0.8) {
        out.push(r.pick(tails));
        left -= spec(out[0]).L;
      }
      while (left > (t.end === 'tied' ? 0.12 : 0.6) && out.length < 8) {
        const last = t.end !== 'tied' && r.next() < 0.55;
        const c = last ? r.pick(tails) : r.next() < 0.12 ? 'base-sus' : r.pick(THROUGH);
        out.push(c === 'actiontower-xl' && r.next() < 0.5 ? `~${c}` : c);
        left -= spec(c).L;
        if (last) break;
      }
      if (left >= -slack && Math.abs(left) <= (t.end === 'tied' ? 0.12 : left > 0 ? 0.6 : slack)) return out;
    }
    return t.plain;
  };
  const node = (i: number): string | undefined => {
    const type = k.nodes[i].type;
    if (type === 'turn-sus') return r.pick(['curve', 'curve', undefined, style === 'grand' ? 'cornerswing' : undefined]);
    if (type === 'junction') return r.pick([undefined, 't-connect-sus@0', 't-connect-sus@1', 't-connect-sus@2', 't-connect-sus@3']);
    return undefined;
  };
  const score = (f: Fill): number => {
    const ps = dress(k, f);
    const mods = placed(ps);
    let v = 0;
    const seen: Record<string, number> = {};
    for (const p of ps) {
      const n = (seen[p.type] = (seen[p.type] ?? 0) + 1);
      const w = FUN[p.type] ?? 0;
      v += w > 0 && n > 1 && p.type !== 'slope' && p.type !== 'curve' ? w * (n > 2 ? 0.1 : 0.5) : w; // la variété compte
      if (avoid.has(p.type) && w > 0) v -= 1.5;
      v -= Math.max(0, spec(p.type).W - 3) * 3; // un trait trop large brouille la lettre
    }
    if ((seen.wave ?? 0) > 1) v -= 60;
    if ((seen.cornerswing ?? 0) > 1) v -= 30;
    // la forme : ne pas dépasser le dessin d'origine, ni finir court
    const e = extent(ps);
    for (const d of [ref.x0 - e.x0, e.x1 - ref.x1, ref.y0 - e.y0, e.y1 - ref.y1]) v -= Math.max(0, Math.abs(d) - 0.3) * 5;
    k.strokes.forEach((t, i) => {
      const end = bare(f.s[i][f.s[i].length - 1]);
      if (t.end !== 'tied' && !TAILS.includes(end) && end !== 'base-sus') v -= 4;
    });
    // les sorties de glisse restent près de la lettre et ne se croisent pas
    const zones = mods.flatMap((m) => spec(m.type).zones.map((z) => zoneOBB(m, z)));
    for (const z of zones) {
      const c = obbCorners(z);
      v -= Math.max(0, e.x0 - Math.min(...c.map((q) => q.x)) - 4.1, Math.max(...c.map((q) => q.x)) - e.x1 - 4.1) * 6;
      v -= Math.max(0, e.y0 - Math.min(...c.map((q) => -q.z)) - 5.1, Math.max(...c.map((q) => -q.z)) - e.y1 - 5.1) * 6;
    }
    for (let a = 0; a < zones.length; a++) {
      for (let b = a + 1; b < zones.length; b++) if (obbOverlap(zones[a], zones[b], 0.05)) v -= 40;
      if (mods.some((m) => obbOverlap(zones[a], moduleOBB(m, spec(m.type)), 0.05))) v -= 200;
    }
    if (v < best - 25) return v; // inutile d'aller plus loin
    const p: Project = { version: 1, name: '', audience, site: LAKE, modules: mods };
    for (const i of validate(p)) v -= i.level === 'error' ? 200 : i.level === 'warning' && i.rule !== 'R11' ? 120 : i.rule === 'R17' ? 30 : 0;
    const b = reboard(mods, LAKE);
    v -= b.closed.reduce((n, c) => n + c.falls, 0) * 60;
    if (!b.steps.some((s) => s.open && s.public)) v -= 400;
    v -= Math.max(0, b.worst - 14) * 1.5;
    return v;
  };
  let cur: Fill = { s: k.strokes.map(row), n: {} };
  let best = -Infinity;
  let top: Fill = cur;
  let now = score(cur);
  best = now;
  for (let n = 0; n < tries; n++) {
    const next: Fill = { s: [...cur.s], n: { ...cur.n } };
    const i = r.int(0, k.strokes.length + k.nodes.length - 1);
    if (i < k.strokes.length) next.s[i] = row(k.strokes[i]);
    else {
      const c = node(i - k.strokes.length);
      if (c) next.n[i - k.strokes.length] = c;
      else delete next.n[i - k.strokes.length];
    }
    const v = score(next);
    const heat = 14 * (1 - n / tries);
    if (v >= now || r.next() < Math.exp((v - now) / Math.max(0.5, heat))) [cur, now] = [next, v];
    if (v > best) [best, top] = [v, next];
  }
  // dernier contrôle, sans raccourci
  const mods = placed(dress(k, top));
  const bad = validate({ version: 1, name: '', audience, site: LAKE, modules: mods }).filter((i) => i.level !== 'info' && i.rule !== 'R11');
  const b = reboard(mods, LAKE);
  if (bad.length || b.closed.some((c) => c.falls > 1) || !b.steps.some((s) => s.open && s.public)) return null;
  return { fill: top, score: best };
}

const write = (f: Fill): [string, string] => [f.s.map((r) => r.join(' ')).join('|'), Object.entries(f.n).map(([i, c]) => `${i}:${c}`).join(' ')];
type Table = Record<'play' | 'grand', Record<string, [string, string][]>>;

const args = process.argv.slice(2).filter((a) => !a.endsWith('compose.ts'));
if (args[0] === '--join') {
  const all: Table = { play: {}, grand: {} };
  for (const f of args.slice(1)) {
    const t = JSON.parse(readFileSync(f, 'utf8')) as Table;
    for (const st of ['play', 'grand'] as const) Object.assign(all[st], t[st]);
  }
  for (const st of ['play', 'grand'] as const) all[st] = Object.fromEntries(ALPHABET.filter((c) => all[st][c]).map((c) => [c, all[st][c]]));
  writeFileSync(new URL('../../src/generator/letters.json', import.meta.url), `${JSON.stringify(all, null, 1)}\n`);
  console.log(Object.keys(all.play).length, 'signes');
} else {
  const [out, part = '1/1', tries = '1200'] = args;
  const [i, n] = part.split('/').map(Number);
  const table: Table = { play: {}, grand: {} };
  ALPHABET.forEach((c, at) => {
    if (at % n !== i - 1 || !skeleton(c).strokes.length) return;
    for (const style of ['play', 'grand'] as const) {
      const got: { fill: Fill; score: number }[] = [];
      const used = new Set<string>();
      for (let v = 0; v < (style === 'play' ? 3 : 1); v++) {
        const runs = [0, 1].map((s) => search(c, style, 1000 * at + 10 * v + s + (style === 'grand' ? 500 : 0), Number(tries), used)).filter((x) => !!x);
        const win = runs.sort((a, b) => b.score - a.score)[0];
        if (!win) continue;
        got.push(win);
        win.fill.s.flat().forEach((t) => used.add(bare(t)));
      }
      table[style][c] = got.map((g) => write(g.fill));
      console.log(c, style, got.map((g) => `${Math.round(g.score)} ${write(g.fill).join(' / ')}`).join('\n    '));
    }
  });
  writeFileSync(out, JSON.stringify(table));
}
