/*
 * Guidage : où en est le projet (quatre étapes) et quel conseil donner selon ce que fait l'utilisateur.
 * Fonctions pures : l'affichage est dans ui/guide.ts.
 */

export type StepId = 'site' | 'compose' | 'check' | 'quote';
export type StepState = 'done' | 'warn' | 'next' | 'todo';
export interface Step {
  id: StepId;
  label: string;
  /** Résumé court de l'étape : dimensions, nombre de modules, conformité, prix. */
  sub: string;
  state: StepState;
}

export interface StepInput {
  pool: boolean;
  size: string;
  modules: number;
  capacity: number;
  errors: number;
  warnings: number;
  price: string;
  quoted: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export function projectSteps(i: StepInput): Step[] {
  const built = i.modules > 0;
  const ok = built && !i.errors;
  return [
    { id: 'site', label: i.pool ? 'Bassin' : 'Plan d’eau', sub: i.size, state: built ? 'done' : 'next' },
    { id: 'compose', label: 'Modules', sub: built ? plural(i.modules, 'posé') : 'À composer', state: built ? 'done' : 'todo' },
    {
      id: 'check',
      label: 'Vérification',
      sub: !built ? 'Règles et score' : i.errors ? `${i.errors} à corriger` : i.warnings ? plural(i.warnings, 'conseil') : 'Parc conforme',
      state: !built ? 'todo' : i.errors ? 'warn' : 'done',
    },
    { id: 'quote', label: 'Devis', sub: i.quoted ? 'Demande envoyée' : built ? i.price : 'Sur demande', state: i.quoted ? 'done' : ok ? 'next' : 'todo' },
  ];
}

export type HintId = 'pen' | 'flag' | 'hand' | 'decor' | 'multi' | 'alone' | 'selected' | 'empty' | 'errors' | 'idle';
export interface Hint {
  id: HintId;
  text: string;
  /** Mode en cours : reste affiché tant que l'outil est actif, avec un bouton pour le quitter. */
  mode?: boolean;
  /** Bouton proposé à côté du conseil. */
  action?: { label: string; do: 'exit' | 'check' | 'fix' | 'random' };
}

export interface HintInput {
  tool: 'select' | 'hand' | 'pen' | 'shore' | 'flag';
  pool: boolean;
  modules: number;
  selected: number;
  /** Module sélectionné seul, qui a des points de connexion mais n'est relié à rien. */
  alone: boolean;
  decor: boolean;
  errors: number;
}

export function hintFor(i: HintInput): Hint | null {
  const exit = { label: 'Terminer', do: 'exit' as const };
  if (i.tool === 'shore') return null; // le remodelage a sa propre barre
  if (i.tool === 'pen') return { id: 'pen', mode: true, text: 'Tracez votre parcours sur l’eau, puis relâchez : les modules se posent le long du trait.', action: exit };
  if (i.tool === 'flag') return { id: 'flag', mode: true, text: `Cliquez là où le parc doit commencer, ${i.pool ? 'au bord du bassin ou dans l’eau' : 'sur la berge ou en pleine eau'}.`, action: { ...exit, label: 'Annuler' } };
  if (i.tool === 'hand') return { id: 'hand', mode: true, text: 'Glissez pour tourner autour du parc. Clic droit pour décaler la vue, molette pour zoomer.', action: exit };
  if (i.decor) return { id: 'decor', text: 'Cliquez un aménagement pour le déplacer. R le fait pivoter, Suppr le retire.' };
  if (i.selected > 1) return { id: 'multi', text: 'Glissez l’un des modules sélectionnés : tout le groupe suit.' };
  if (i.alone) return { id: 'alone', text: 'Ce module n’est relié à rien. Approchez-le d’un autre : il s’accroche tout seul.' };
  if (i.selected) return { id: 'selected', text: 'Glissez le module pour le déplacer. Le prochain module ajouté s’accrochera à lui.' };
  if (!i.modules) return { id: 'empty', text: 'Générez un parc complet, ou ajoutez vos modules un par un.', action: { label: 'Générer un parc', do: 'random' } };
  if (i.errors) return { id: 'errors', text: `${plural(i.errors, 'point')} à corriger dans le parc.`, action: { label: 'Voir', do: 'check' } };
  return { id: 'idle', text: 'Cliquez un module pour le régler, ou glissez sur l’eau pour en sélectionner plusieurs.' };
}
