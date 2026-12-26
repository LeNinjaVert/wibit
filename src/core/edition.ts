/*
 * Deux étendues de My Park, gérées par CDLD depuis l'administration (server/editions.js) :
 *   - Little : visiteurs et comptes ordinaires. Tout le catalogue, de quoi créer seul un vrai parc et en parler à un conseiller.
 *   - Max : l'outil des professionnels, toutes les fonctions, accordé par CDLD. Aucune demande de devis.
 * Le client ne doit pas savoir qu'il existe deux éditions : rien de verrouillé n'est affiché, et ces noms
 * n'apparaissent que dans l'administration.
 */

export const LITTLE_LIMITS = { parks: 3, gallery: 3 };
export const MAX_LIMITS = { gallery: 30 };

/** Fourchette de prix affichée en Little : ±10 %, arrondie à 5 000 € (1 000 € sous 50 000 €). */
export function priceRange(total: number): [number, number] {
  const step = total < 50000 ? 1000 : 5000;
  return [Math.floor((total * 0.9) / step) * step, Math.ceil((total * 1.1) / step) * step];
}
const nf = (n: number) => Math.round(n).toLocaleString('fr-FR');
export const rangeText = (total: number) => {
  if (!total) return '0 €';
  const [a, b] = priceRange(total);
  return `${nf(a)} à ${nf(b)} €`;
};
/** Forme courte pour les petits espaces : « 180–220 k€ ». */
export const rangeShort = (total: number) => {
  if (!total) return '0 €';
  const [a, b] = priceRange(total);
  return `${nf(a / 1000)}–${nf(b / 1000)} k€`;
};
