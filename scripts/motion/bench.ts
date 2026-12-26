/* npx vite-node scripts/motion/bench.ts [secondes] [sortie.json] [i/n] : mesure la visite sur tout le catalogue (voir measure.ts). */
// @ts-expect-error module Node, absent des types du projet
import { writeFileSync } from 'node:fs';
import { run } from './measure';
import { benchParks } from './parks';
import { full, type Tally } from './tally';

const argv = (globalThis as any).process.argv as string[];
const rest = argv.filter((a) => !a.includes('/') || /^\d+\/\d+$/.test(a) || a.endsWith('.json'));
const seconds = Number(rest.find((a) => /^\d+$/.test(a)) ?? 40);
const [i, n] = (rest.find((a) => /^\d+\/\d+$/.test(a)) ?? '1/1').split('/').map(Number);
const out = rest.find((a) => a.endsWith('.json'));
const stats = new Map<string, Tally>();
for (const p of benchParks().filter((_, k) => k % n === i - 1)) await run(p, seconds, stats);
if (out) writeFileSync(out, JSON.stringify([...stats]));
else full(stats);
