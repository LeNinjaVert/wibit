// @ts-expect-error module Node, absent des types du projet
import { readdirSync, readFileSync } from 'node:fs';
import { full, zero, type Tally } from './tally';

/** Réunit les mesures d'un dossier : npx vite-node scripts/motion/total.ts <dossier> */
const dir = (globalThis as any).process.argv.at(-1) as string;
const all = new Map<string, Tally>();
for (const f of readdirSync(dir).filter((x: string) => x.endsWith('.json')))
  for (const [k, t] of JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as [string, Tally][]) {
    const s = all.get(k) ?? zero();
    for (const q of Object.keys(t) as (keyof Tally)[]) s[q] += t[q];
    all.set(k, s);
  }
full(all);
