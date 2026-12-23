import { naturalOutline } from '../../src/core/region';
import type { Audience, Project } from '../../src/core/types';
import { DEFAULT_PARAMS, type GenParams } from '../../src/generator/generator';
import { hashSeed, makeRng } from '../../src/generator/rng';

export interface Context {
  key: string;
  site: Project['site'];
  params: GenParams;
}

const POOLS: [number, number][] = [[25, 10], [25, 12.5], [25, 15], [33, 15], [50, 21], [50, 25]];

/** Demande n° `i` d'une série : plan d'eau, public, capacité, intensité et options tirés au sort (même série, même demande). */
export function context(series: string, i: number): Context {
  const key = `${series}-${i}`;
  const r = makeRng(hashSeed(key));
  const audience = (['family', 'mixed', 'kids', 'sport'] as Audience[])[i % 4];
  const intensity = audience === 'kids' ? r.int(1, 2) : audience === 'sport' ? r.int(4, 5) : r.int(2, 4);
  const pool = i % 5 === 4;
  const base = { ...DEFAULT_PARAMS, audience, intensity, loop: false, bigSlide: false, standalones: false, course: false, seed: key };
  if (pool) {
    const [length, width] = r.pick(POOLS);
    const capacity = Math.round(Math.min(110, length * width * (0.055 + r.next() * 0.03)));
    return { key, site: { length, width, depth: r.pick([1.8, 2, 3]), kind: 'pool' } as Project['site'], params: { ...base, capacity } };
  }
  const capacity = Math.round(35 + r.next() ** 1.4 * 200);
  // un lac à la mesure du parc, plus ou moins généreux et découpé
  const k = Math.sqrt(capacity / 80) * (0.8 + r.next() * 0.5);
  const length = Math.round(Math.max(110, 190 * k)),
    width = Math.round(Math.max(85, 125 * k));
  const site = { length, width, depth: r.pick([2.5, 3.5, 4, 5]), outline: naturalOutline(length, width, r.int(1, 9999)) } as Project['site'];
  return { key, site, params: { ...base, capacity, bigSlide: r.next() < 0.35, loop: r.next() < 0.25, standalones: r.next() < 0.2 } };
}
