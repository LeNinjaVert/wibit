import { spec } from '../catalog/modules';
import { AUDIENCE_LIMITS, RULES, computeStats, validate, type Stats } from '../rules/validate';
import type { Issue, Project } from './types';

/*
 * Score du parc sur 100 : un jeu, pas une certification. Quatre notes sur 25, chacune avec un conseil
 * concret pour progresser. La conformité (règles R01 à R16) reste affichée à part.
 */

export type Axis = 'thrill' | 'variety' | 'flow' | 'safety';
export const AXIS_LABEL: Record<Axis, string> = { thrill: 'Sensations', variety: 'Variété', flow: 'Circulation', safety: 'Sécurité' };

export interface ParkScore {
  total: number;
  axes: Record<Axis, number>;
  level: string;
  /** Conseils, du plus utile au moins utile. */
  tips: { axis: Axis; text: string }[];
}

export const LEVELS: [number, string][] = [
  [0, 'Clapotis'],
  [40, 'Belle vague'],
  [60, 'Grand large'],
  [75, 'Déferlante'],
  [90, 'Légende du lac'],
];

const BIG = new Set(['wave', 'mountain', 'actionloop', 'springboard']);

export function parkScore(project: Project, stats: Stats = computeStats(project), issues: Issue[] = validate(project)): ParkScore {
  const mods = project.modules;
  const empty: ParkScore = { total: 0, axes: { thrill: 0, variety: 0, flow: 0, safety: 0 }, level: LEVELS[0][1], tips: [{ axis: 'thrill', text: 'Générez un parc ou posez vos premiers modules.' }] };
  if (!mods.length) return empty;
  const pool = project.site.kind === 'pool';
  const types = [...new Set(mods.map((m) => m.type))].map(spec);
  const tips: { axis: Axis; text: string; gain: number }[] = [];

  // sensations : modules relevés pour le public visé, grand toboggan, tour, rebond ou balançoire
  const hard = Math.min(3, AUDIENCE_LIMITS[project.audience].maxDiff);
  const spicy = types.filter((s) => s.diff >= hard && s.role !== 'watch').length;
  const slide = types.some((s) => BIG.has(s.id)) || ((hard < 3 || pool) && types.some((s) => s.role === 'terminal' && s.zones.length));
  const tower = types.some((s) => s.role === 'tower' && s.zones.length) || types.some((s) => s.role === 'tower');
  const bounce = types.some((s) => ['tramp', 'swing'].includes(s.model.kind) || /tramp|swing|bouncer/.test(s.id));
  const thrill = Math.min(10, spicy * 1.5) + (slide ? 7 : 0) + (tower ? 4 : 0) + (bounce ? 4 : 0);
  if (!slide) tips.push({ axis: 'thrill', text: hard < 3 || pool ? 'Terminez un parcours par un toboggan (Slope).' : 'Ajoutez un grand toboggan : cochez « Grand toboggan » dans « Sur mesure ».', gain: 7 });
  if (spicy < 6) tips.push({ axis: 'thrill', text: hard < 3 ? 'Ajoutez quelques obstacles plus vifs : Hop, QuickJump, Twist.' : 'Corsez le parcours : Swing, ActionTower XL ou d’autres modules de difficulté 3 et plus.', gain: 10 - spicy * 1.5 });
  if (!bounce) tips.push({ axis: 'thrill', text: 'Ajoutez un Trampoline 4 ou un Swing.', gain: 4 });
  if (!tower && !pool && hard >= 3) tips.push({ axis: 'thrill', text: 'Ajoutez une tour, par exemple l’ActionTower XL.', gain: 4 });

  // variété : nombre de modules différents rapporté à la taille du parc
  const want = Math.min(20, Math.max(7, mods.length * 0.8));
  const variety = Math.min(25, (types.length / want) * 25);
  if (variety < 23) tips.push({ axis: 'variety', text: `Variez les plaisirs : ${types.length} modules différents, visez-en ${Math.ceil(want)}.`, gain: 25 - variety });

  // circulation : boucles, accès, extrémités sans fin de parcours (en piscine, une boucle tient rarement)
  const accesses = stats.accesses >= Math.ceil(stats.capacity / RULES.usersPerAccess);
  const deadEnds = issues.filter((i) => i.rule === 'R13').length;
  const flow = (pool ? 12 : Math.min(4, stats.loops) * 3) + (accesses ? 7 : 0) + Math.max(0, 6 - deadEnds * 3);
  if (!pool && stats.loops < 4) tips.push({ axis: 'flow', text: stats.loops ? 'Reliez deux branches pour créer une boucle de plus.' : 'Créez une boucle : on fait le tour sans retourner à l’eau.', gain: 3 });
  if (!accesses) tips.push({ axis: 'flow', text: `Ajoutez un accès (Step ou Base SUS) : il en faut un pour ${RULES.usersPerAccess} baigneurs.`, gain: 7 });
  if (deadEnds) tips.push({ axis: 'flow', text: 'Terminez chaque branche par un toboggan (Slope) ou un TakeOff.', gain: Math.min(6, deadEnds * 3) });

  // sécurité : règles de conception
  const errors = issues.filter((i) => i.level === 'error').length;
  const warnings = issues.filter((i) => i.level === 'warning').length;
  const safety = Math.max(0, 25 - errors * 8 - warnings * 3);
  if (errors) tips.push({ axis: 'safety', text: `Corrigez ${errors > 1 ? `les ${errors} erreurs` : 'l’erreur'} signalée${errors > 1 ? 's' : ''} dans le tableau de bord, ou demandez-le dans « Écrivez votre parc ».`, gain: 20 });
  else if (warnings) tips.push({ axis: 'safety', text: `Regardez ${warnings > 1 ? `les ${warnings} alertes` : 'l’alerte'} du tableau de bord.`, gain: warnings * 3 });

  // un parc minuscule ne peut pas être une légende : pleine note à partir de 30 places (12 en piscine)
  const size = Math.min(1, stats.capacity / (pool ? 12 : 30));
  const r = (n: number) => Math.round(n * size);
  const axes = { thrill: r(thrill), variety: r(variety), flow: r(flow), safety: r(safety) };
  const total = axes.thrill + axes.variety + axes.flow + axes.safety;
  if (size < 1) tips.push({ axis: 'variety', text: 'Agrandissez le parc pour débloquer la note maximale.', gain: 30 });
  return { total, axes, level: levelOf(total), tips: tips.sort((a, b) => b.gain - a.gain).map(({ axis, text }) => ({ axis, text })) };
}

export const levelOf = (total: number) => [...LEVELS].reverse().find(([min]) => total >= min)![1];
