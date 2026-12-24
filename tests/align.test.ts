import { describe, expect, it } from 'vitest';
import { spec } from '../src/catalog/modules';
import { rotate } from '../src/core/geometry';
import { alignedRot, freeSpot } from '../src/core/snap';
import { DEFAULT_PARAMS, generatePark } from '../src/generator/generator';
import type { Site } from '../src/core/types';

const site: Site = { length: 160, width: 120, depth: 3.5 };
const off = (a: number, b: number, turn: number) => Math.abs(a - b - Math.round((a - b) / turn) * turn);
const row = (rot: number) =>
  [0, 1, 2, 3].map((i) => {
    const d = rotate(i * 6, 0, rot);
    return { uid: `m${i}`, type: 'bridge', x: d.x, z: d.z, rot };
  });

describe('module posé d’équerre avec le parc', () => {
  it('suit la direction des voisins, grand côté compris', () => {
    for (const rot of [0.2, -0.7, 1.9, 3]) expect(off(alignedRot(3, 8, row(rot)), rot, Math.PI)).toBeLessThan(1e-6);
    expect(alignedRot(0, 0, [])).toBe(0);
  });

  it('l’emplacement libre proposé pour un volley est aligné', () => {
    const tf = freeSpot('volley', 9, 0, row(0.24), site);
    expect(off(tf.rot, 0.24, Math.PI / 2)).toBeLessThan(1e-6);
  });

  it('les modules isolés des parcs générés sont d’équerre avec le reste', () => {
    let seen = 0;
    for (const seed of ['a1', 'b2', 'c3', 'd4', 'e5', 'f6']) {
      const mods = generatePark(site, { ...DEFAULT_PARAMS, standalones: true, seed }, 3).modules;
      const linked = mods.filter((m) => spec(m.type).ports.length);
      for (const m of mods.filter((q) => spec(q.type).role === 'standalone')) {
        seen++;
        expect(Math.min(...linked.map((q) => off(m.rot, q.rot, Math.PI / 2))), `${seed} ${m.type}`).toBeLessThan(0.01);
      }
    }
    expect(seen).toBeGreaterThan(2);
  });
});
