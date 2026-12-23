/*
 * Base de parcs : npx vite-node scripts/train/base.ts <sortie.json> <taille visée> <tirages…>
 * Parmi les parcs construits à l'entraînement, garde les mieux notés, sans erreur ni alerte, distincts entre
 * eux, et répartis entre publics, tailles et types de plan d'eau. Format : voir scripts/train/parcs/LISEZMOI.md.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spec } from '../../src/catalog/modules';
import { buildGraph } from '../../src/core/graph';
import type { Placed, Project } from '../../src/core/types';
import { zoneNames, type Quality } from '../../src/generator/quality';
import { sizeOf } from '../../src/generator/policy';
import { computeStats, validate } from '../../src/rules/validate';

const args = process.argv.slice(2);
const files = args.filter((a) => a.endsWith('.json'));
const out = files.shift()!;
const target = Number(args.find((a) => /^\d+$/.test(a)));
interface Row {
  key: string;
  site: Project['site'];
  params: { audience: string; capacity: number; intensity: number; bigSlide: boolean; standalones: boolean };
  q: Quality;
  mods: Placed[];
}
let seen = 0;
const rows: Row[] = files.flatMap((f) => {
  const d = JSON.parse(readFileSync(f, 'utf8'));
  seen += d.quals.length;
  return d.kept;
});
const groupOf = (r: Row) => `${r.site.kind === 'pool' ? 'piscine' : sizeOf(r.params.capacity)}|${r.params.audience}`;
const bag = (r: Row) => {
  const c = new Map<string, number>();
  for (const m of r.mods) c.set(m.type, (c.get(m.type) ?? 0) + 1);
  return c;
};
/** Part de modules communs entre deux parcs. */
const alike = (a: Map<string, number>, b: Map<string, number>) => {
  let both = 0,
    any = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    both += Math.min(a.get(k) ?? 0, b.get(k) ?? 0);
    any += Math.max(a.get(k) ?? 0, b.get(k) ?? 0);
  }
  return both / any;
};
const groups = new Map<string, Row[]>();
for (const r of rows.sort((a, b) => b.q.total - a.q.total)) {
  // plancher de qualité ; les petits bassins ne peuvent pas viser aussi haut
  if (r.q.total < (r.site.kind === 'pool' ? 78 : 88)) continue;
  const g = groupOf(r);
  if (!groups.has(g)) groups.set(g, []);
  groups.get(g)!.push(r);
}
const picked: Row[] = [];
const bags = new Map<string, Map<string, number>[]>();
const perKey = new Map<string, number>();
let left = [...groups.keys()];
const r2 = (v: number) => Math.round(v * 100) / 100;
while (picked.length < target && left.length) {
  left = left.filter((g) => {
    const list = groups.get(g)!;
    while (list.length) {
      const r = list.shift()!;
      if ((perKey.get(r.key) ?? 0) >= 2) continue;
      const b = bag(r);
      const near = bags.get(g) ?? [];
      if (near.some((x) => alike(x, b) > 0.8)) continue;
      const project: Project = { version: 1, name: '', site: r.site, audience: r.params.audience as Project['audience'], modules: r.mods };
      // même arrondi que dans le fichier : la version relue doit rester valide
      r.mods = r.mods.map((m) => ({ ...m, x: r2(m.x), z: r2(m.z), rot: ((Math.round((((m.rot * 180) / Math.PI) % 360) * 10) / 10) * Math.PI) / 180 }));
      if (r.site.outline) r.site = { ...r.site, outline: r.site.outline.map((q) => ({ x: Math.round(q.x * 10) / 10, z: Math.round(q.z * 10) / 10 })) };
      if (validate({ ...project, site: r.site, modules: r.mods }).some((i) => i.level !== 'info')) continue;
      bags.set(g, [...near, b]);
      perKey.set(r.key, (perKey.get(r.key) ?? 0) + 1);
      picked.push(r);
      return true;
    }
    return false;
  });
}
const types = [...new Set(picked.flatMap((r) => r.mods.map((m) => m.type)))].sort();
const parks = picked.slice(0, target).map((r, i) => {
  const project: Project = { version: 1, name: '', site: r.site, audience: r.params.audience as Project['audience'], modules: r.mods };
  const st = computeStats(project, buildGraph(r.mods));
  return {
    n: i + 1,
    demande: { public: r.params.audience, places: r.params.capacity, intensite: r.params.intensity },
    plan: { l: r.site.length, w: r.site.width, p: r.site.depth, ...(r.site.kind === 'pool' ? { piscine: 1 } : { contour: r.site.outline!.flatMap((q) => [Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10]) }) },
    note: r2(r.q.total),
    details: Object.fromEntries(Object.entries(r.q.parts).map(([k, v]) => [k, Math.round(v * 10) / 10])),
    places: st.capacity,
    boucles: st.loops,
    secteurs: zoneNames(r.mods),
    modules: r.mods.flatMap((m) => [types.indexOf(m.type), r2(m.x), r2(m.z), Math.round((((m.rot * 180) / Math.PI) % 360) * 10) / 10]),
  };
});
writeFileSync(out, `{"construits":${seen},"types":${JSON.stringify(types)},"parcs":[\n${parks.map((p) => JSON.stringify(p)).join(',\n')}\n]}\n`);
const by = (f: (r: Row) => string) => Object.entries(picked.reduce((a: Record<string, number>, r) => ((a[f(r)] = (a[f(r)] ?? 0) + 1), a), {})).map(([k, v]) => `${k} ${v}`).join(', ');
console.log(`${parks.length} parcs gardés sur ${seen} construits ; note moyenne ${(parks.reduce((a, p) => a + p.note, 0) / parks.length).toFixed(1)}, la plus basse ${Math.min(...parks.map((p) => p.note))}`);
console.log(by(groupOf));
console.log(`${types.length} modules différents : absents ${['obstacle', 'tower', 'connector', 'terminal'].flatMap((role) => [...new Set(rows.flatMap((r) => r.mods.map((m) => m.type)))].filter((t) => spec(t).role === role && !types.includes(t))).join(', ') || 'aucun'}`);
