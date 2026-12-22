/*
 * Missions de Little : elles apprennent l'outil en le faisant utiliser, et ouvrent un essai de Max.
 * L'avancement est gardé dans le navigateur, puis dans le compte. « Publier » n'est validée que par le serveur.
 */

export type MissionId = 'site' | 'compose' | 'score' | 'play' | 'business' | 'publish';
export interface Mission {
  id: MissionId;
  title: string;
  how: string;
  icon: string;
  cta: string;
}

export const COMPOSE_COUNT = 3;
export const SCORE_GOAL = 85;
export const MISSIONS: Mission[] = [
  { id: 'site', title: 'Chez vous', how: 'Posez votre parc sur votre vrai plan d’eau, ou dans votre piscine.', icon: 'waves', cta: 'Choisir mon site' },
  { id: 'compose', title: 'À votre main', how: `Ajoutez ${COMPOSE_COUNT} modules de votre choix depuis le catalogue.`, icon: 'grid', cta: 'Ouvrir le catalogue' },
  { id: 'score', title: 'Haut niveau', how: `Atteignez ${SCORE_GOAL}/100 sans aucune erreur de règles.`, icon: 'flag', cta: 'Voir mon score' },
  { id: 'play', title: 'Ouverture des portes', how: 'Regardez votre parc vivre en vidéo.', icon: 'play', cta: 'Lancer la vidéo' },
  { id: 'business', title: 'Les comptes', how: 'Estimez les recettes d’une saison.', icon: 'chart', cta: 'Ouvrir le simulateur' },
  { id: 'publish', title: 'En vitrine', how: 'Publiez votre parc dans la galerie.', icon: 'share', cta: 'Publier mon parc' },
];

// ------------------------------------------------------------------ défi du mois

export interface Challenge {
  /** « 2026-12 ». */
  id: string;
  title: string;
  text: string;
}
interface ChallengeStats {
  capacity: number;
  total: number;
  modules: number;
  loops: number;
  kinds: number;
  kind: 'pool' | 'lake';
}
const THEMES: [string, string, (s: ChallengeStats) => boolean][] = [
  ['Petit mais costaud', 'Le meilleur parc de 50 places au plus.', (s) => s.capacity <= 50 && s.capacity >= 20],
  ['Trois boucles', 'Un parc où l’on tourne sans jamais retomber à l’eau : 3 boucles au moins.', (s) => s.loops >= 3],
  ['Budget serré', 'Le plus beau parc à moins de 150 000 € HT.', (s) => s.total > 0 && s.total <= 150000],
  ['Spécial piscine', 'Le parc le plus malin dans un bassin.', (s) => s.kind === 'pool'],
  ['Tous différents', 'Un parc avec 15 modules différents au moins.', (s) => s.kinds >= 15],
  ['Grande jauge', '150 places ou plus, sans perdre en fluidité.', (s) => s.capacity >= 150],
];
/** Défi du mois : un thème différent chaque mois, le même pour tout le monde. */
export function challengeOf(date = new Date()): Challenge {
  const i = date.getUTCFullYear() * 12 + date.getUTCMonth();
  const [title, text] = THEMES[i % THEMES.length];
  return { id: date.toISOString().slice(0, 7), title, text };
}
export function meetsChallenge(id: string, s: ChallengeStats): boolean {
  const [y, m] = id.split('-').map(Number);
  return THEMES[(y * 12 + (m - 1)) % THEMES.length][2](s);
}
