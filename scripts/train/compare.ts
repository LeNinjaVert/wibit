/*
 * Note des parcs livrés pour des demandes jamais vues à l'entraînement (série « examen ») :
 * npx vite-node scripts/train/compare.ts <racine du générateur à mesurer> <demandes> <k/n> <sortie.json>
 * La racine peut être une copie d'une ancienne version : la note est toujours celle du code présent ici.
 */
import { reboard } from '../../src/core/reboard';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildGraph } from '../../src/core/graph';
import { parkScore } from '../../src/core/score';
import type { Project } from '../../src/core/types';
import { parkQuality } from '../../src/generator/quality';
import { computeStats, validate } from '../../src/rules/validate';
import { context } from './contexts';

const [root, n, part, out] = process.argv.slice(-4);
const gen = await import(resolve(root, 'src/generator/generator.ts'));
const [k, m] = part.split('/').map(Number);
const rows = [];
for (let i = k; i < Number(n); i += m) {
  const c = context('examen', i);
  const t = performance.now();
  const r = gen.generatePark(c.site, c.params);
  const ms = performance.now() - t;
  const project: Project = { version: 1, name: '', site: c.site, audience: c.params.audience, modules: r.modules };
  const graph = buildGraph(r.modules),
    issues = validate(project, graph),
    st = computeStats(project, graph);
  const q = parkQuality(project, graph, issues, st);
  const water = reboard(r.modules, c.site);
  rows.push({ key: c.key, closed: water.closed.filter((x) => x.falls > 1).length, swim: water.worst, mean: water.mean, pool: c.site.kind === 'pool', q: q.total, parts: q.parts, score: parkScore(project, st, issues).total, loops: st.loops, errors: issues.filter((x) => x.level === 'error').length, warnings: issues.filter((x) => x.level === 'warning').length, fit: Math.abs(st.capacity - c.params.capacity) / c.params.capacity, types: r.modules.map((x: { type: string }) => x.type), ms });
}
writeFileSync(out, JSON.stringify(rows));
