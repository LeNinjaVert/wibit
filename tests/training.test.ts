import { describe, expect, it } from 'vitest';
import base from '../scripts/train/parcs/parcs.json';
import { context } from '../scripts/train/contexts';
import { spec } from '../src/catalog/modules';
import type { Placed, Project } from '../src/core/types';
import { generatePark } from '../src/generator/generator';
import { currentPolicy } from '../src/generator/policy';
import { onLoops, parkQuality } from '../src/generator/quality';
import { buildGraph } from '../src/core/graph';
import { computeStats, validate } from '../src/rules/validate';

const load = (p: (typeof base.parcs)[number]): Project => {
  const modules: Placed[] = [];
  for (let i = 0; i < p.modules.length; i += 4) modules.push({ uid: `m${i / 4 + 1}`, type: base.types[p.modules[i]], x: p.modules[i + 1], z: p.modules[i + 2], rot: (p.modules[i + 3] * Math.PI) / 180 });
  const plan = p.plan as { l: number; w: number; p: number; piscine?: number; contour?: number[] };
  const outline = plan.contour?.flatMap((v, i, a) => (i % 2 ? [] : [{ x: v, z: a[i + 1] }]));
  return { version: 1, name: '', audience: p.demande.public, site: { length: plan.l, width: plan.w, depth: plan.p, outline, kind: plan.piscine ? 'pool' : undefined }, modules } as Project;
};

describe('base de parcs et apprentissage', () => {
  it('la base compte au moins 1 000 parcs distincts, sans erreur, équilibrés entre publics', () => {
    expect(base.parcs.length).toBeGreaterThanOrEqual(1000);
    expect(new Set(base.parcs.map((p) => p.modules.join())).size).toBe(base.parcs.length);
    for (const pub of ['family', 'mixed', 'kids', 'sport']) expect(base.parcs.filter((p) => p.demande.public === pub).length, pub).toBeGreaterThan(150);
    for (const p of base.parcs) {
      const project = load(p);
      expect(validate(project).filter((i) => i.level === 'error').map((i) => i.message), `parc ${p.n}`).toEqual([]);
      expect(computeStats(project).loops, `parc ${p.n}`).toBe(p.boucles);
    }
  }, 60000);

  it('les poids appris restent des préférences bornées', () => {
    const w = currentPolicy();
    const all = [...Object.values(w.modules).flatMap((m) => Object.values(m!)), ...Object.values(w.pairs), ...Object.values(w.recipe).flatMap((r) => Object.values(r))];
    expect(all.length).toBeGreaterThan(200);
    for (const v of all) {
      expect(v).toBeGreaterThanOrEqual(0.35);
      expect(v).toBeLessThanOrEqual(2.5);
    }
    for (const m of Object.values(w.modules)) for (const id of Object.keys(m!)) expect(() => spec(id)).not.toThrow();
  });

  it('livre de bons parcs pour des demandes jamais vues', () => {
    const q: number[] = [];
    for (let i = 0; i < 24; i++) {
      const c = context('controle', i);
      const r = generatePark(c.site, c.params);
      const project: Project = { version: 1, name: '', site: c.site, audience: c.params.audience, modules: r.modules };
      expect(validate(project).filter((x) => x.level === 'error'), c.key).toEqual([]);
      if (c.site.kind !== 'pool') expect(computeStats(project).loops, c.key).toBeGreaterThanOrEqual(1);
      q.push(parkQuality(project).total);
    }
    expect(q.reduce((a, v) => a + v, 0) / q.length).toBeGreaterThan(92);
    expect(Math.min(...q)).toBeGreaterThan(75);
  }, 60000);

  it('repère les modules placés sur une boucle', () => {
    const p = load(base.parcs.find((x) => x.boucles > 0)!);
    const on = onLoops(buildGraph(p.modules), p.modules);
    expect(on.size).toBeGreaterThan(6);
    expect(on.size).toBeLessThanOrEqual(p.modules.length);
  });
});
