/*
 * Met la politique à jour : npx vite-node scripts/train/fit.ts <politique.json> <nouvelle.json> <tirages…>
 * Poids ← poids × (fréquence chez les meilleurs / fréquence générale)^pas, lissé sur les petits effectifs et borné.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { Policy } from '../../src/generator/policy';

const args = process.argv.slice(2).filter((a) => a.endsWith('.json'));
const [from, to, ...files] = args;
const pol = JSON.parse(readFileSync(from, 'utf8')) as Policy;
const all = new Map<string, number>(),
  top = new Map<string, number>();
const quals: number[] = [];
for (const f of files) {
  const d = JSON.parse(readFileSync(f, 'utf8'));
  for (const [k, v] of Object.entries(d.all)) all.set(k, (all.get(k) ?? 0) + (v as number));
  for (const [k, v] of Object.entries(d.top)) top.set(k, (top.get(k) ?? 0) + (v as number));
  quals.push(...d.quals);
}
/** Famille de choix en concurrence : même public, même module de départ, même type de recette. */
const family = (k: string) => (k[0] === 'p' ? k.split('>')[0] : k[0] === 'm' ? k.slice(0, k.lastIndexOf('|')) : k.split(':')[0]);
const sum = (m: Map<string, number>) => {
  const s = new Map<string, number>();
  for (const [k, v] of m) s.set(family(k), (s.get(family(k)) ?? 0) + v);
  return s;
};
const A = sum(all),
  T = sum(top);
// bornes serrées : on apprend des préférences, tous les plans et tous les modules restent proposés
const LIM = { m: [0.5, 2], p: [0.5, 2], r: [0.35, 2.5] } as Record<string, number[]>;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
for (const [k, a] of all) {
  const fa = A.get(family(k))!,
    ft = T.get(family(k)) ?? 0;
  if (!ft) continue;
  // attendu si ce choix n'avait aucun effet ; huit occurrences fictives calment les choix rares
  const expected = ft * (a / fa);
  const lift = ((top.get(k) ?? 0) + 8) / (expected + 8);
  const up = (w: number | undefined) => r3(Math.max(LIM[k[0]][0], Math.min(LIM[k[0]][1], (w ?? 1) * lift ** 0.7)));
  const [kind, x, y] = k.split('|');
  if (kind === 'm') ((pol.modules as any)[x] ??= {})[y] = up((pol.modules as any)[x]?.[y]);
  else if (kind === 'p') {
    const w = up(pol.pairs[x]);
    if (Math.abs(w - 1) > 0.08) pol.pairs[x] = w;
    else delete pol.pairs[x];
  } else (pol.recipe[x] ??= {})[y] = up(pol.recipe[x]?.[y]);
}
writeFileSync(to, JSON.stringify(pol));
quals.sort((a, b) => a - b);
const at = (q: number) => quals[Math.floor((quals.length - 1) * q)].toFixed(1);
console.log(`${quals.length} parcs notés : moyenne ${(quals.reduce((a, v) => a + v, 0) / quals.length).toFixed(1)}, médiane ${at(0.5)}, 15 % meilleurs ≥ ${at(0.85)}`);
