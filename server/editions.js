// Éditions de My Park : Little (gratuite, par défaut) et Max (accès complet).
// L'accès d'un compte tient dans users.access :
//   { plan: 'little'|'max', trial_until, trial_used, requested_at, request }
export const LIMITS = { little: { parks: 3, gallery: 3 }, max: { parks: Infinity, gallery: 30 } };

export const onTrial = (u, ref = Date.now()) => !!u?.access?.trial_until && Date.parse(u.access.trial_until) > ref;
export const editionOf = (u, ref = Date.now()) => (u?.role === 'admin' || u?.access?.plan === 'max' || onTrial(u, ref) ? 'max' : 'little');

/** Ce que le navigateur connaît de l'accès d'un compte : jamais le nom d'une édition, le client n'a pas à le savoir. */
export const publicAccess = (u) => ({ full: editionOf(u) === 'max' });
