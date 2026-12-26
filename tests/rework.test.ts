import { describe, expect, it } from 'vitest';
import { spec } from '../src/catalog/modules';
import { buildGraph } from '../src/core/graph';
import { naturalOutline } from '../src/core/region';
import type { Project } from '../src/core/types';
import { DEFAULT_PARAMS, generatePark } from '../src/generator/generator';
import { anchorWork, changes, coreOf, countTypes, fitting, reworks, sum, swapPlaces, type Ask, type Rework } from '../src/generator/rework';

const site = { length: 140, width: 90, depth: 4, outline: naturalOutline(140, 90) };
const project: Project = { version: 1, name: 'Départ', site, audience: 'mixed', modules: generatePark(site, { ...DEFAULT_PARAMS, capacity: 50, seed: 'atelier' }).modules };
const all = (ask: Ask) => [...reworks(project, ask, 'essai')].filter((r): r is Rework => !!r);
const sane = (r: Rework) => {
  expect(r.after.errors).toBeLessThanOrEqual(r.before.errors);
  expect(r.count.kept + r.count.moved + r.count.new).toBe(r.modules.length);
  expect(sum(r.bought)).toBe(r.count.new);
  const a = r.anchors;
  expect(a.kept + a.moved + a.added).toBe(a.after);
  expect(a.kept + a.moved + a.removed).toBe(a.before);
  expect(a.rework).toBe(a.moved + a.added + a.removed);
  expect(a.redo).toHaveLength(a.moved + a.added);
};

describe('atelier', () => {
  it('compte les ancres gardées, déplacées, ajoutées et retirées', () => {
    const before = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 20, z: 0 }];
    expect(anchorWork(before, before)).toMatchObject({ kept: 3, rework: 0, redo: [] });
    expect(anchorWork(before, [{ x: 0.5, z: 0 }, { x: 14, z: 0 }, { x: 20, z: 0 }, { x: 40, z: 0 }])).toMatchObject({ kept: 2, moved: 1, added: 1, removed: 0, rework: 2 });
    // une ancre ne sert qu'une fois
    expect(anchorWork([{ x: 0, z: 0 }], [{ x: 0.2, z: 0 }, { x: -0.2, z: 0 }])).toMatchObject({ kept: 1, added: 1 });
    expect(anchorWork(before, [])).toMatchObject({ kept: 0, removed: 3, rework: 3 });
  });

  it('mêmes modules : jamais d’achat, les absents sont signalés', () => {
    const rs = all({ kind: 'same' });
    expect(rs.length).toBeGreaterThanOrEqual(3);
    for (const r of rs) {
      sane(r);
      expect(r.cost).toBe(0);
      expect(r.count.new).toBe(0);
      expect(r.modules.length + sum(r.spare)).toBe(project.modules.length);
    }
  }, 30000);

  it('budget en plus : dépensé sans être dépassé, le parc en place est conservé si on le dit', () => {
    const rs = all({ kind: 'budget', budget: 40000 });
    expect(rs.length).toBeGreaterThanOrEqual(3);
    for (const r of rs) {
      sane(r);
      expect(r.cost).toBeGreaterThan(0);
      expect(r.cost).toBeLessThanOrEqual(40040);
      if (r.title.startsWith('On garde tout')) expect(r.count.kept).toBe(project.modules.length);
      if (r.title.startsWith('On ouvre')) {
        // on n'a décroché que des bouts, tous reposés
        expect(sum(r.spare)).toBe(0);
        expect(r.count.moved).toBeGreaterThan(0);
        expect(r.count.kept).toBeGreaterThanOrEqual(project.modules.length - 2);
      }
      const { adj } = buildGraph(r.modules);
      expect(r.apart).toBe(r.modules.filter((m) => r.state.get(m.uid) === 'new' && !adj.get(m.uid)!.size).length);
    }
  }, 30000);

  it('un agrandissement part du parc, jamais d’un îlot de surveillance', () => {
    const lone = new Set(project.modules.filter((m) => !buildGraph(project.modules).adj.get(m.uid)!.size).map((m) => `${m.type}${m.x}${m.z}`));
    expect(lone.size).toBeGreaterThan(0);
    for (const r of all({ kind: 'budget', budget: 30000 }).filter((x) => x.title.startsWith('On '))) {
      const { adj } = buildGraph(r.modules);
      for (const m of r.modules) if (lone.has(`${m.type}${m.x}${m.z}`)) expect(adj.get(m.uid)!.size).toBe(0);
    }
  }, 30000);

  it('modules choisis : chaque proposition en intègre, et dit ce qui manque', () => {
    const wanted = { slope: 1, 'actiontower-xl': 1 };
    const ids = new Set(fitting(project).map((s) => s.id));
    const ask = Object.fromEntries(Object.entries(wanted).filter(([id]) => ids.has(id)));
    expect(sum(ask)).toBeGreaterThan(0);
    const rs = all({ kind: 'modules', modules: ask });
    expect(rs.length).toBeGreaterThan(0);
    for (const r of rs) {
      sane(r);
      expect(sum(r.missing)).toBeLessThan(sum(ask));
      for (const [id, n] of Object.entries(ask)) expect((r.bought[id] ?? 0) + (r.missing[id] ?? 0)).toBeGreaterThanOrEqual(n);
      if (sum(r.missing)) expect(changes(r, (c) => c * 100, String).some((c) => !c.good && c.text.startsWith('Sans place'))).toBe(true);
    }
  }, 30000);

  it('échanger des obstacles ne change ni le tracé ni l’inventaire', () => {
    const out = swapPlaces(project.modules, 'x');
    if (!out) return;
    expect(countTypes(out)).toEqual(countTypes(project.modules));
    expect(buildGraph(out).links.length).toBe(buildGraph(project.modules).links.length);
    out.forEach((m, i) => expect(spec(m.type).L).toBe(spec(project.modules[i].type).L));
  });

  it('le cœur gardé reste d’un seul tenant', () => {
    const core = coreOf(project.modules, 0.5, 'c');
    expect(core.length).toBeLessThan(project.modules.length);
    const { adj } = buildGraph(core.filter((m) => spec(m.type).role !== 'watch'));
    const uids = [...adj].filter(([, v]) => v.size).map(([u]) => u);
    const seen = new Set([uids[0]]);
    for (const u of seen) for (const v of adj.get(u)!) seen.add(v);
    expect(seen.size).toBe(uids.length);
  });
});
