/* Défi du mois de la galerie. */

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
