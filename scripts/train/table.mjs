// node scripts/train/table.mjs <avant…> -- <après…> : tableau avant / après des mesures de compare.ts
import { readFileSync } from 'node:fs';
const cut = process.argv.indexOf('--');
const load = (l) => l.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')));
const [A, B] = [load(process.argv.slice(2, cut)), load(process.argv.slice(cut + 1))];
const mean = (l, f) => l.reduce((a, r) => a + f(r), 0) / Math.max(1, l.length);
const pct = (f) => (l) => mean(l, (r) => (f(r) ? 100 : 0));
const kinds = (l) => new Set(l.flatMap((r) => r.types)).size;
const spread = (l) => { const c = {}; let n = 0; for (const r of l) for (const t of r.types) { c[t] = (c[t] ?? 0) + 1; n++; } return Math.exp(-Object.values(c).reduce((a, v) => a + (v / n) * Math.log(v / n), 0)); };
const low = (l) => { const q = l.map((r) => r.q).sort((a, b) => a - b); return q[Math.floor(q.length * 0.1)]; };
const lines = [['note de conception', (l) => mean(l, (r) => r.q)], ['  10 % les moins bons', low], ...['rules', 'flow', 'rhythm', 'sectors', 'variety', 'shape', 'water'].map((p) => ['  ' + p, (l) => mean(l, (r) => r.parts[p])]), ['score client', (l) => mean(l, (r) => r.score)], ['boucles', (l) => mean(l, (r) => r.loops)], ['% avec eau fermée', pct((r) => r.closed)], ['nage la plus longue m', (l) => mean(l, (r) => r.swim)], ['nage moyenne m', (l) => mean(l, (r) => r.mean)], ['% sans boucle', pct((r) => !r.loops)], ['% avec erreur', pct((r) => r.errors)], ['% avec alerte', pct((r) => r.warnings)], ['écart de capacité %', (l) => mean(l, (r) => r.fit * 100)], ['modules différents', kinds], ['diversité (équivalent)', spread], ['durée ms', (l) => mean(l, (r) => r.ms)]];
for (const [name, pool] of [['LAC', false], ['PISCINE', true]]) { const a = A.filter((r) => r.pool === pool), b = B.filter((r) => r.pool === pool); console.log(`\n${name} (${a.length} demandes)`.padEnd(30), 'avant'.padStart(8), 'après'.padStart(8)); for (const [t, f] of lines) console.log(t.padEnd(28), f(a).toFixed(1).padStart(8), f(b).toFixed(1).padStart(8)); }
