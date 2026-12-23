/*
 * Construit et note des parcs : npx vite-node scripts/train/pool.ts <politique.json> <série> <demandes> <tentatives> <k/n> <sortie.json>
 * Garde pour chaque demande les meilleurs parcs, et compte les choix faits par les meilleurs et par l'ensemble.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spec } from '../../src/catalog/modules';
import { buildGraph } from '../../src/core/graph';
import type { Placed, Project } from '../../src/core/types';
import { attempt } from '../../src/generator/generator';
import { placeSteps } from '../../src/generator/reboarding';
import { setPolicy, sizeOf, type Policy } from '../../src/generator/policy';
import { parkQuality, type Quality } from '../../src/generator/quality';
import { hashSeed, makeRng } from '../../src/generator/rng';
import { computeStats, validate } from '../../src/rules/validate';
import { context } from './contexts';

const [pol, series, nCtx, nTry, part, out] = process.argv.slice(2).filter((a) => !a.endsWith('.ts') && !a.endsWith('vite-node'));
setPolicy(JSON.parse(readFileSync(pol, 'utf8')) as Policy);
const [k, n] = part.split('/').map(Number);
const KEEP = 6;

type Count = Record<string, number>;
const all: Count = {},
  top: Count = {};
const quals: number[] = [];
const kept: unknown[] = [];

/** Choix faits dans un parc : modules par public, enchaînements, recette. */
function choices(mods: Placed[], audience: string, capacity: number, recipe: { style: string; trail: number; branch: number }): string[] {
  const graph = buildGraph(mods);
  const type = new Map(mods.map((m) => [m.uid, m.type]));
  const l: string[] = [];
  for (const m of mods) {
    const role = spec(m.type).role;
    if (['watch', 'entry', 'standalone'].includes(role)) continue;
    l.push(`m|${audience}|${m.type}`);
    if (role === 'terminal') continue;
    for (const v of graph.adj.get(m.uid) ?? []) if (['obstacle', 'tower'].includes(spec(type.get(v)!).role) && ['obstacle', 'tower'].includes(role)) l.push(`p|${m.type}>${type.get(v)}`);
  }
  const size = sizeOf(capacity);
  l.push(`r|${size}|style:${recipe.style}`, `r|${size}|trail:${recipe.trail}`, `r|${size}|branch:${recipe.branch}`);
  return l;
}

for (let i = k; i < Number(nCtx); i += n) {
  const c = context(series, i);
  const list: { q: Quality; mods: Placed[]; picks: string[]; seed: number; fit: number }[] = [];
  for (let t = 0; t < Number(nTry); t++) {
    const seed = hashSeed(c.key) + t * 7919;
    const b = attempt(c.site, c.params, makeRng(seed));
    if (!b.mods.length) continue;
    placeSteps(b);
    const project: Project = { version: 1, name: '', site: c.site, audience: c.params.audience, modules: b.mods };
    const graph = buildGraph(b.mods);
    const issues = validate(project, graph);
    const stats = computeStats(project, graph);
    const fit = Math.abs(stats.capacity - c.params.capacity) / c.params.capacity;
    const q = parkQuality(project, graph, issues, stats);
    // un très beau parc qui n'a pas la capacité demandée ne répond pas à la demande
    q.total = Math.max(0, q.total - Math.max(0, fit - 0.05) * 60);
    quals.push(q.total);
    list.push({ q, mods: b.mods, picks: choices(b.mods, c.params.audience, c.params.capacity, b.recipe!), seed, fit });
  }
  list.sort((a, b) => b.q.total - a.q.total);
  const elite = Math.max(1, Math.round(list.length * 0.15));
  list.forEach((x, j) => {
    for (const p of x.picks) {
      all[p] = (all[p] ?? 0) + 1;
      if (j < elite) top[p] = (top[p] ?? 0) + 1;
    }
  });
  kept.push(...list.slice(0, KEEP).map((x) => ({ key: c.key, i, site: c.site, params: c.params, q: x.q, mods: x.mods, seed: x.seed })));
}
writeFileSync(out, JSON.stringify({ all, top, quals, kept }));
