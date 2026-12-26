export interface Tally {
  frames: number;
  /** Images où une partie du corps est à plus de 4 cm (et 10 cm) dans la matière. */
  p4: number;
  p10: number;
  /** Buste, bassin ou tête à plus de 5 cm. */
  core: number;
  jolts: number;
  spins: number;
  limbs: number;
  skate: number;
  skateN: number;
  /** Images où deux personnes se traversent. */
  pair: number;
}
export const zero = (): Tally => ({ frames: 0, p4: 0, p10: 0, core: 0, jolts: 0, spins: 0, limbs: 0, skate: 0, skateN: 0, pair: 0 });

export function report(stats: Map<string, Tally>, prefix: string, n = 14, by: keyof Tally = 'p10') {
  const pct = (a: number, b: number) => ((100 * a) / Math.max(1, b)).toFixed(1).padStart(6);
  console.log(`\n${prefix.padEnd(34)} images  >4cm%  >10cm% buste%  à-coups/min  rot/min  membre/min  glisse m/s  entre eux%`);
  for (const [k, s] of [...stats].filter(([k]) => k.startsWith(prefix)).sort((a, b) => b[1][by] - a[1][by]).slice(0, n)) {
    const min = s.frames / 1800;
    console.log(k.padEnd(34), String(s.frames).padStart(6), pct(s.p4, s.frames), pct(s.p10, s.frames), pct(s.core, s.frames), (s.jolts / min).toFixed(1).padStart(10), (s.spins / min).toFixed(1).padStart(9), (s.limbs / min).toFixed(1).padStart(9), (s.skate / Math.max(1, s.skateN)).toFixed(2).padStart(9), pct(s.pair ?? 0, s.frames).padStart(9));
  }
}


export function full(stats: Map<string, Tally>) {
  report(stats, 'tout');
  report(stats, 'acte', 30);
  report(stats, 'module', 90, 'p4');
  report(stats, 'choc', 25);
  report(stats, 'à-coup', 15, 'frames');
  report(stats, 'rotation', 8, 'frames');
  report(stats, 'membre', 12, 'frames');
}
