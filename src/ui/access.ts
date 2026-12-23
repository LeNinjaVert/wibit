import { LITTLE_MODULES, rangeText } from '../core/edition';
import { eur } from '../io/export';
import { account } from './account';
import './access.css';

/*
 * Étendue des fonctions ouvertes au compte. Un client ne doit jamais apprendre qu'il existe deux éditions :
 * ce qui n'est pas ouvert n'est pas affiché, et aucun nom d'édition n'apparaît hors de l'administration.
 * Un administrateur peut afficher l'outil comme un client standard (le temps de l'onglet).
 */

const PREVIEW_KEY = 'parkcraft:client-view';
const previewOn = () => {
  try {
    return sessionStorage.getItem(PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
};

export const previewing = () => account.isAdmin && previewOn();
/** Toutes les fonctions sont ouvertes. */
export const isMax = () => !!account.user?.access?.full && !previewing();
export function setPreview(on: boolean) {
  try {
    if (on) sessionStorage.setItem(PREVIEW_KEY, '1');
    else sessionStorage.removeItem(PREVIEW_KEY);
  } catch {
    /* stockage indisponible */
  }
}

export const canUseModule = (id: string) => isMax() || LITTLE_MODULES.has(id);
/** Montant affiché au client : exact quand le chiffrage est ouvert, fourchette sinon. */
export const priceText = (total: number) => (isMax() ? eur(total) : rangeText(total));
