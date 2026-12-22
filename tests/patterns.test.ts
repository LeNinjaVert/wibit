import { describe, expect, it } from 'vitest';
import { spec } from '../src/catalog/modules';
import type { Project } from '../src/core/types';
import { DEFAULT_PARAMS, generatePark, wantsPetals } from '../src/generator/generator';
import { LEARNED, REAL_PARKS, REAL_TRACKS, ZONES, readPatterns, realism, zoneOrder } from '../src/generator/patterns';
import { computeStats, validate } from '../src/rules/validate';

const site = { length: 260, width: 160, depth: 3.5 } as Project['site'];

describe('schémas appris des vrais parcs', () => {
  it('le relevé ne cite que des modules du catalogue', () => {
    const ids = [...REAL_PARKS.flatMap((p) => [...p.spurs, ...p.runs.flatMap((r) => r.split(' '))]), ...Object.values(REAL_TRACKS).flat(), ...Object.values(ZONES).flatMap((z) => z.ids)].filter((x) => x !== '.');
    for (const id of ids) expect(() => spec(id), id).not.toThrow();
  });

  it('on se repose le plus souvent après un seul obstacle', () => {
    expect(LEARNED.rest[1]).toBeGreaterThan(0.6);
    expect(LEARNED.rest[3]).toBeGreaterThanOrEqual(LEARNED.rest[2]);
  });

  it('les secteurs vont du plus facile au plus relevé', () => {
    const levels = zoneOrder('mixed', 4).map((z) => ZONES[z].level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(zoneOrder('kids', 3).every((z) => ZONES[z].level <= 2)).toBe(true);
  });

  it('les parcs générés suivent le rythme, les lignes de vitesse et les secteurs', () => {
    let speed = 0;
    let petals = 0;
    for (let k = 0; k < 6; k++) {
      const p = { ...DEFAULT_PARAMS, capacity: 150, seed: `schemas-${k}` };
      const r = generatePark(site, p, 8);
      const pr: Project = { version: 1, name: '', site, audience: 'mixed', modules: r.modules };
      expect(validate(pr).filter((i) => i.level === 'error')).toEqual([]);
      const pat = readPatterns(r.modules);
      expect(pat.meanRun).toBeLessThan(2.1);
      expect(pat.maxRun).toBeLessThanOrEqual(4);
      expect(pat.zones.length).toBeGreaterThanOrEqual(3);
      expect(pat.exits).toBeGreaterThanOrEqual(2);
      expect(realism(r.modules)).toBeGreaterThanOrEqual(75);
      if (pat.speedLine.modules >= 3) speed++;
      if (r.log.some((l) => l.startsWith('Parc en pétales'))) {
        petals++;
        expect(wantsPetals(p)).toBe(true);
        expect(computeStats(pr).loops).toBeGreaterThanOrEqual(2);
      }
    }
    expect(speed).toBeGreaterThanOrEqual(4);
    expect(petals).toBeGreaterThanOrEqual(1);
  }, 30000);
});
