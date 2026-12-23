/*
 * Série de parcs à relire, avec leurs graines : npx vite-node scripts/review/parks.ts <sortie.json>
 * Les mêmes graines redonnent les mêmes parcs tant que le générateur ne change pas ; après une correction,
 * relancer la série montre ce qu'elle a changé, parc par parc.
 */
import { writeFileSync } from 'node:fs';
import { spec } from '../../src/catalog/modules';
import { parkScore } from '../../src/core/score';
import type { Project } from '../../src/core/types';
import { naturalOutline } from '../../src/core/region';
import { DEFAULT_PARAMS, generatePark, type GenParams } from '../../src/generator/generator';
import { computeStats, validate } from '../../src/rules/validate';

const lac = (length = 220, width = 140, depth = 3.5) => ({ length, width, depth, outline: naturalOutline(length, width) }) as Project['site'];
const bassin = (length: number, width: number, depth = 2) => ({ length, width, depth, kind: 'pool' }) as Project['site'];
const plain = { loop: false, bigSlide: false, standalones: false, course: false };
type Case = [string, Project['site'], Partial<GenParams>];
const direct: Case[] = Array.from({ length: 12 }, (_, i) => ['Lac, réglages par défaut', lac(), { capacity: 80, seed: `revue-${i + 1}` }]);
export const CASES: Case[] = [
  ...direct,
  ['Lac, enfants, 50 places', lac(), { audience: 'kids', capacity: 50, intensity: 1, seed: 'revue-13' }],
  ['Lac, familles, 120 places, grand toboggan', lac(), { audience: 'family', capacity: 120, bigSlide: true, seed: 'revue-14' }],
  ['Lac, sportif, 150 places, intensité 5', lac(260, 160, 4), { audience: 'sport', capacity: 150, intensity: 5, bigSlide: true, seed: 'revue-15' }],
  ['Lac, 200 places, boucle et modules autonomes', lac(300, 180, 4), { capacity: 200, loop: true, bigSlide: true, standalones: true, seed: 'revue-16' }],
  ['Lac, forme cercle, 100 places', lac(), { capacity: 100, shape: 'cercle', seed: 'revue-17' }],
  ['Lac, parcours chronométré, 60 places', lac(), { audience: 'sport', capacity: 60, course: true, seed: 'revue-18' }],
  ['Piscine 25 × 12,5 m', bassin(25, 12.5), { capacity: 22, seed: 'revue-19' }],
  ['Piscine 25 × 12,5 m', bassin(25, 12.5), { capacity: 22, seed: 'revue-20' }],
  ['Piscine 25 × 15 m, enfants', bassin(25, 15), { audience: 'kids', capacity: 27, intensity: 1, seed: 'revue-21' }],
  ['Piscine 50 × 25 m', bassin(50, 25), { capacity: 89, seed: 'revue-22' }],
  ['Piscine 50 × 25 m, familles', bassin(50, 25), { audience: 'family', capacity: 89, seed: 'revue-23' }],
  ['Piscine 50 × 25 m, profonde, sportif', bassin(50, 25, 3), { audience: 'sport', capacity: 80, intensity: 5, seed: 'revue-24' }],
];

const [out, part] = process.argv.slice(2);
const [k, n] = (part ?? '0/1').split('/').map(Number);
const parks = CASES.flatMap(([label, site, over], i) => {
  if (i % n !== k) return [];
  const p = { ...DEFAULT_PARAMS, ...plain, ...over } as GenParams;
  const r = generatePark(site, p);
  const project: Project = { version: 1, name: `Parc ${i + 1}`, site, audience: p.audience, modules: r.modules };
  const st = computeStats(project);
  const issues = validate(project);
  return [
    {
      n: i + 1,
      label,
      seed: p.seed,
      project,
      modules: r.modules.map((m) => spec(m.type).name),
      stats: { modules: st.modules, capacity: st.capacity, total: Math.round(st.total), loops: st.loops, score: parkScore(project, st, issues).total },
      issues: issues.filter((x) => x.level !== 'info').map((x) => `${x.level === 'error' ? 'Erreur' : 'Conseil'} : ${x.message}`),
      log: r.log,
    },
  ];
});
writeFileSync(out, JSON.stringify(parks));
console.log(parks.map((p) => `${p.n}: ${p.stats.modules} modules, ${p.stats.capacity} pers., ${p.stats.loops} boucle(s), ${p.stats.score}/100, ${p.issues.length} remarque(s)`).join('\n'));
