// Éditions de My Park : Little (gratuite, par défaut) et Max (accès complet).
// L'accès d'un compte tient dans users.access :
//   { plan: 'little'|'max', trial_until, trial_used, missions: { id: date }, requested_at, request }
export const MISSION_IDS = ['site', 'compose', 'score', 'play', 'business', 'publish'];
export const LIMITS = { little: { parks: 3, gallery: 3 }, max: { parks: Infinity, gallery: 30 } };
/** Durée de l'essai de Max offert quand toutes les missions sont faites. */
export const TRIAL_DAYS = Math.max(1, Number(process.env.TRIAL_DAYS) || 7);

export const onTrial = (u, ref = Date.now()) => !!u?.access?.trial_until && Date.parse(u.access.trial_until) > ref;
export const editionOf = (u, ref = Date.now()) => (u?.role === 'admin' || u?.access?.plan === 'max' || onTrial(u, ref) ? 'max' : 'little');

/** Ce que le navigateur connaît de l'accès d'un compte. */
export function publicAccess(u) {
  const a = u.access ?? {};
  return {
    edition: editionOf(u),
    trialUntil: u.role !== 'admin' && a.plan !== 'max' && onTrial(u) ? a.trial_until : null,
    trialUsed: !!a.trial_used,
    trialDays: TRIAL_DAYS,
    missions: Object.keys(a.missions ?? {}),
    maxRequested: a.requested_at ?? null,
  };
}

/**
 * Ajoute des missions faites ; quand les six le sont, ouvre l'essai de Max (une seule fois par compte).
 * Renvoie { access, trial } ; `trial` est vrai si l'essai vient de s'ouvrir.
 */
export function addMissions(u, ids, ref = Date.now()) {
  const a = u.access ?? {};
  const missions = { ...(a.missions ?? {}) };
  for (const id of ids) if (MISSION_IDS.includes(id) && !missions[id]) missions[id] = new Date(ref).toISOString();
  const access = { ...a, missions };
  const trial = MISSION_IDS.every((id) => missions[id]) && !a.trial_used && editionOf(u, ref) !== 'max';
  if (trial) Object.assign(access, { trial_used: true, trial_until: new Date(ref + TRIAL_DAYS * 864e5).toISOString() });
  return { access, trial };
}
