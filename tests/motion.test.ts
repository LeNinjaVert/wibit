import { describe, expect, it } from 'vitest';
import { run } from '../scripts/motion/measure';
import { benchParks } from '../scripts/motion/parks';
import type { Tally } from '../scripts/motion/tally';

/** La visite, mesurée os par os sur les modules les plus exigeants : on ne traverse rien, on ne saccade pas. */
describe('visite filmée', () => {
  it('ne fait passer personne à travers les modules', async () => {
    const stats = new Map<string, Tally>();
    for (const p of benchParks(8, ['actiontower-xl', 'bridge', 'cliff', 'monkeybars', 'overclimb', 'slide', 'trampoline-4', 'wave'])) await run(p, 12, stats);
    const all = stats.get('tout')!;
    expect(all.frames).toBeGreaterThan(5000);
    expect(all.p4 / all.frames).toBeLessThan(0.015); // corps à plus de 4 cm dans la matière
    expect(all.core / all.frames).toBeLessThan(0.002); // buste, bassin ou tête
    expect(all.jolts / (all.frames / 30 / 60)).toBeLessThan(5); // à-coups par personne et par minute
    // on circule vraiment : la marche domine, et l'on grimpe
    expect(stats.get('acte walk')!.frames / all.frames).toBeGreaterThan(0.2);
    expect(stats.get('acte climb')!.frames).toBeGreaterThan(100);
  }, 60000);
});
