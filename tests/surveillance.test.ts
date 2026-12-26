import '../scripts/motion/node';
import { describe, expect, it } from 'vitest';
import { visit } from '../scripts/motion/measure';
import { rotate } from '../src/core/geometry';
import { MODULES, spec } from '../src/catalog/modules';
import { DEFAULT_PARAMS, generatePark } from '../src/generator/generator';
import { coverage, crowdedWatches } from '../src/core/surveillance';
import { validate } from '../src/rules/validate';

describe('surveillance', () => {
  it('un poste pour 50 baigneurs, 90 % du parc visible, postes répartis', () => {
    const site = { length: 260, width: 160, depth: 3.5 };
    for (const [i, cap] of [40, 80, 120, 160, 200].entries()) {
      const r = generatePark(site, { ...DEFAULT_PARAMS, capacity: cap, seed: `surv-${i}`, loop: i % 2 === 0 });
      const watches = r.modules.filter((m) => spec(m.type).role === 'watch');
      const capacity = r.modules.reduce((a, m) => a + (spec(m.type).role === 'watch' ? 0 : spec(m.type).cap), 0);
      expect(watches.length).toBeGreaterThanOrEqual(Math.ceil(capacity / 50));
      expect(coverage(r.modules).ratio).toBeGreaterThanOrEqual(0.9);
      expect(crowdedWatches(r.modules)).toEqual([]);
      expect(validate({ version: 1, name: '', site, audience: 'mixed', modules: r.modules }).filter((x) => x.level === 'error')).toEqual([]);
    }
  });
  it('un module haut crée un angle mort derrière lui', () => {
    const mods = [
      { uid: 'w', type: 'watchraft', x: 0, z: 0, rot: 0 },
      { uid: 't', type: 'actiontower-xxl', x: 10, z: 0, rot: 0 },
      { uid: 'b', type: 'base', x: 20, z: 0, rot: 0 },
    ];
    const c = coverage(mods);
    expect(c.perModule.get('b')!).toBeLessThan(0.5);
  });

  it('piscine : aucune tour de garde, surveillance depuis la plage du bassin', () => {
    const site = { length: 50, width: 25, depth: 2.2, kind: 'pool' as const };
    const r = generatePark(site, { ...DEFAULT_PARAMS, capacity: 80, seed: 'piscine' });
    expect(r.modules.filter((m) => spec(m.type).category === 'watch')).toEqual([]);
    const withTower = [...r.modules, { uid: 'gt', type: 'guardtower', x: 0, z: 0, rot: 0 }];
    expect(validate({ version: 1, name: '', site, audience: 'mixed', modules: withTower }).some((i) => i.rule === 'R11' && i.uids.includes('gt'))).toBe(true);
  });
  it('le sauveteur est debout sur le plateau, sous le parasol, quelle que soit l’orientation du poste', async () => {
    const posts = MODULES.filter((m) => m.role === 'watch');
    expect(posts.every((m) => m.post)).toBe(true);
    for (const turn of [0, 1.1, 2.7, 4.2]) {
      const modules = [{ uid: 'c', type: 'base', x: 0, z: 0, rot: 0 }, ...posts.map((m, i) => ({ uid: m.id, type: m.id, x: Math.cos(i) * 20, z: Math.sin(i) * 20, rot: turn + i }))];
      const play = await visit({ version: 1, name: '', site: { length: 120, width: 90, depth: 3.5 }, audience: 'mixed', modules });
      expect(play.guards).toHaveLength(posts.length);
      for (const g of play.guards) {
        const { p, s } = g.mod;
        const l = rotate(g.pos.x - p.x, g.pos.z - p.z, -p.rot);
        expect(g.pos.y, s.id).toBeCloseTo(s.post.y, 2);
        const d = Math.hypot(l.x - s.post.x, l.z - s.post.z);
        expect(d, s.id).toBeCloseTo(s.post.r, 2); // hors du mât (0,36 m), sous le disque (1,15 m)
        if (s.post.r) expect(g.pos.y + 1.95, s.id).toBeLessThan(s.H);
      }
    }
  }, 30000);
});
