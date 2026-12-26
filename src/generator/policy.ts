import type { Audience } from '../core/types';
import type { Rng } from './rng';
import trained from './trained.json';

/*
 * Ce que le générateur a appris en s'entraînant (scripts/train).
 *
 * À chaque tour, des milliers de parcs sont construits sur des plans d'eau et pour des publics variés, puis
 * notés (quality.ts : règles, circulation, rythme et secteurs des vrais parcs, variété, compacité). Les choix
 * plus fréquents chez les meilleurs que dans l'ensemble voient leur poids monter, les autres baissent.
 * Les poids restent des préférences bornées : aucune option n'est interdite, les règles de sécurité priment.
 */

export type Style = 'petales' | 'reseau' | 'anneau' | 'libre';
export const STYLES: Style[] = ['petales', 'reseau', 'anneau', 'libre'];
/** Part de la capacité donnée au parcours principal, et longueur des branches. */
export const TRAILS = [0.45, 0.65, 0.85];
export const BRANCHES: [number, number][] = [[1, 2], [1, 4], [3, 6]];

/** Choix de construction d'une tentative. */
export interface Recipe {
  style: Style;
  trail: number;
  branch: number;
}

export interface Policy {
  /** Poids des modules, par public, puis identifiant. */
  modules: Partial<Record<Audience, Record<string, number>>>;
  /** Poids d'un enchaînement « a>b » entre deux modules reliés. */
  pairs: Record<string, number>;
  /** Poids des choix de construction, par taille de parc : « style:reseau », « trail:1 », « branch:0 ». */
  recipe: Record<string, Record<string, number>>;
}

export const NEUTRAL: Policy = { modules: {}, pairs: {}, recipe: {} };
let policy: Policy = trained as Policy;
export const currentPolicy = () => policy;
/** Entraînement et comparaisons : remplace la politique apprise. */
export const setPolicy = (p: Policy) => void (policy = p);

/** Taille de parc : les bons choix ne sont pas les mêmes à 40 et à 200 baigneurs. */
export const sizeOf = (capacity: number) => (capacity < 60 ? 'petit' : capacity < 120 ? 'moyen' : 'grand');

export const moduleWeight = (audience: Audience, id: string, prev?: string) => (policy.modules[audience]?.[id] ?? 1) * (prev ? (policy.pairs[`${prev}>${id}`] ?? 1) : 1);

export function drawRecipe(rng: Rng, capacity: number, styles: Style[]): Recipe {
  const w = policy.recipe[sizeOf(capacity)] ?? {};
  const pick = <T>(items: T[], key: (t: T) => string) => rng.weightedOrder(items.map((item) => ({ item, w: w[key(item)] ?? 1 })))[0];
  return {
    style: pick(styles, (s) => `style:${s}`),
    trail: pick([0, 1, 2], (i) => `trail:${i}`),
    branch: pick([0, 1, 2], (i) => `branch:${i}`),
  };
}
