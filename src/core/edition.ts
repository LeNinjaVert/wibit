/*
 * Deux éditions de My Park :
 *   - Little : ouverte à tous (visiteurs et comptes gratuits). Assez complète pour créer seul un vrai parc,
 *     le voir vivre, le partager et demander un devis ; les fonctions professionnelles restent visibles, verrouillées.
 *   - Max : accès complet, accordé par CDLD, ou offert à l'essai quand les missions sont terminées.
 * L'édition d'un compte est calculée par le serveur (server/editions.js) ; ce module décrit ce qu'elle ouvre.
 */

export type Edition = 'little' | 'max';
export const EDITION_LABEL: Record<Edition, string> = { little: 'Little', max: 'Max' };

export type Feature = 'catalog' | 'pen' | 'shape' | 'generator' | 'evolve' | 'surveillance' | 'pricing' | 'anchors' | 'files' | 'parks' | 'business' | 'fleet';

export interface FeatureInfo {
  title: string;
  /** Une ligne : ce que la fonction apporte. */
  text: string;
  icon: string;
  /** Dans le tableau comparatif : ce que propose Little / ce que propose Max. */
  little: string;
  max: string;
}

export const FEATURES: Record<Feature, FeatureInfo> = {
  catalog: { title: 'Catalogue complet', text: 'Choisissez parmi les 89 modules, dont les grands toboggans, les tours XXL et les modules de course.', icon: 'grid', little: '32 modules essentiels', max: '89 modules' },
  pen: { title: 'Stylo', text: 'Tracez un parcours à main levée sur l’eau : les modules se posent tout seuls le long du trait.', icon: 'pen', little: '—', max: 'Tracé à main levée' },
  shape: { title: 'Rivage et point de départ', text: 'Redessinez les berges ou le bassin, et choisissez où commence le parc.', icon: 'shore', little: '—', max: 'Berges et départ modifiables' },
  generator: { title: 'Générateur avancé', text: 'Réglez l’intensité, le budget maximum, la forme du parc (cercle, triangle…) et retrouvez une variante par son nom.', icon: 'settings', little: 'Public, capacité, grand toboggan', max: 'Budget, forme, intensité, variantes' },
  evolve: { title: 'Faire évoluer un parc', text: 'Ajoutez un budget à un parc existant, ou recomposez-le avec les mêmes modules, sans rien acheter.', icon: 'shuffle', little: 'Aperçu du résultat', max: 'Agrandir, recomposer' },
  surveillance: { title: 'Zones de surveillance', text: 'Voyez ce que chaque sauveteur surveille, et ses angles morts.', icon: 'users', little: 'Postes placés automatiquement', max: 'Portée et angles morts affichés' },
  pricing: { title: 'Chiffrage détaillé', text: 'Prix de chaque module, devis PDF et liste Excel ligne par ligne.', icon: 'euro', little: 'Fourchette de prix', max: 'Prix par module, PDF, Excel' },
  anchors: { title: 'Plan d’ancrage GPS', text: 'La position de chaque ancre, à charger dans un GPS Garmin ou un téléphone.', icon: 'anchor', little: '—', max: 'GPX, KML, CSV, plan imprimable' },
  files: { title: 'Fichiers de projet', text: 'Importez et exportez vos parcs pour les archiver ou les transmettre.', icon: 'folder', little: 'Lien de partage et image', max: 'Import et export de fichiers' },
  parks: { title: 'Parcs illimités', text: 'Enregistrez autant de projets et de variantes que nécessaire.', icon: 'cloud', little: '3 parcs enregistrés', max: 'Illimités' },
  business: { title: 'Rentabilité complète', text: 'Charges, marge par saison et nombre d’années pour rembourser l’investissement.', icon: 'chart', little: 'Recettes par saison', max: 'Marge, seuil et amortissement' },
  fleet: { title: 'Gestion des modules', text: 'Un passeport par module possédé : usure, contrôles, réparations et renouvellements à prévoir.', icon: 'package', little: '—', max: 'Registre, entretien, renouvellement' },
};

/** Tout ce que Little offre sans condition (page de présentation). */
export const LITTLE_INCLUDED = [
  'Lac libre, piscine ou votre vrai plan d’eau sur la carte',
  'Génération d’un parc complet en un clic',
  'Modules à glisser, tourner et assembler en 3D',
  'Mode vidéo avec des baigneurs',
  'Score du parc et conseils pour l’améliorer',
  'Galerie : publier, aimer, s’inspirer',
  'Assistant en français et demande de devis',
];

/** Modules que l'on peut poser à la main en Little : de quoi composer un parc complet et varié. */
export const LITTLE_MODULES = new Set([
  'base', 'base-sus', 'step', 'junction', 't-connect-sus', 'y-connect', 'turn-sus', 'bend', 'curve', 'roundabout', 'trampoline-4',
  'bridge', 'balancebeam', 'balancebar-s', 'hop', 'hurdle', 'slide', 'plank', 'wiggleboard', 'wigglebridge', 'quickjump', 'triplejump', 'dome', 'v-connect', 'twist', 'swing',
  'actiontower-xl', 'slope', 'takeoff', 'guardtower', 'watchspot', 'volley',
]);

export const LITTLE_LIMITS = { parks: 3, gallery: 3 };
export const MAX_LIMITS = { gallery: 30 };

export const allowsModule = (e: Edition, id: string) => e === 'max' || LITTLE_MODULES.has(id);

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
