import { COMPOSE_COUNT, MISSIONS, SCORE_GOAL, type MissionId } from '../core/missions';
import type { ParkScore } from '../core/score';
import { account, type User } from './account';
import { edition, isMax } from './edition';
import { icon } from './icons';
import { esc, h } from './panels';

/*
 * Carnet de missions (Little) : avancement gardé dans le navigateur, fusionné avec le compte à la connexion.
 */

const KEY = 'parkcraft:missions';
interface State {
  done: MissionId[];
  /** Modules ajoutés à la main (mission « À votre main »). */
  added: number;
}
let state: State = { done: [], added: 0 };
try {
  const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  if (v && Array.isArray(v.done)) state = { done: v.done, added: Number(v.added) || 0 };
} catch {
  /* carnet vide */
}
const persist = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* stockage indisponible */
  }
};

export interface JourneyHost {
  toast: (m: string, ms?: number) => void;
  /** Un essai de Max vient de s'ouvrir. */
  onTrial: () => void;
  onProgress: () => void;
  go: (id: MissionId) => void;
}
let host: JourneyHost;
export const initJourney = (h: JourneyHost) => (host = h);

export const missionsDone = (): Set<string> => new Set([...state.done, ...(account.user?.access?.missions ?? [])]);
export const missionCount = () => MISSIONS.filter((m) => missionsDone().has(m.id)).length;
/** Le carnet concerne les comptes Little qui n'ont pas encore eu leur essai. */
export const journeyActive = () => !isMax() && !account.user?.access?.trialUsed;

/** Valide une mission ; « publish » vient du serveur. */
export function complete(id: MissionId) {
  if (missionsDone().has(id) || edition() === 'max') return;
  state.done.push(id);
  persist();
  const m = MISSIONS.find((x) => x.id === id)!;
  if (journeyActive()) host.toast(`Mission accomplie : ${m.title} (${missionCount()}/${MISSIONS.length})`, 4500);
  host.onProgress();
  void syncMissions();
}

export function moduleAdded() {
  state.added++;
  persist();
  if (state.added >= COMPOSE_COUNT) complete('compose');
  else host.onProgress();
}
export function scoreReached(s: ParkScore, errors: number) {
  // un tirage chanceux ne suffit pas : il faut avoir posé au moins un module soi-même
  if (state.added > 0 && s.total >= SCORE_GOAL && !errors) complete('score');
}

/** Envoie les missions faites ; le serveur ouvre l'essai quand toutes le sont. */
export async function syncMissions() {
  if (!account.loggedIn) return;
  const known = new Set(account.user?.access?.missions ?? []);
  if (!state.done.some((d) => !known.has(d))) return;
  try {
    applyAccess(await account.call<{ user: User; trial: boolean }>('POST', '/missions', { done: state.done }));
  } catch {
    /* hors ligne : renvoyé à la prochaine mission ou connexion */
  }
}
/** Réponse du serveur qui peut avoir ouvert l'essai (missions, publication). */
export function applyAccess(r: { user: User; trial?: boolean }) {
  account.setUser(r.user);
  if (r.trial) host.onTrial();
}
export function resetJourney() {
  state = { done: [], added: 0 };
  persist();
}

export function missionsFlyout(score: ParkScore): HTMLElement {
  const done = missionsDone();
  const n = missionCount();
  const days = account.user?.access?.trialDays ?? 7;
  const el = h(`<div class="journey">
    <h3>Mes missions</h3>
    <p class="jr-lead">Terminez-les toutes : <b>My Park Max est à vous pendant ${days} jours.</b></p>
    <div class="jr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${MISSIONS.length}" aria-valuenow="${n}"><i style="width:${(n / MISSIONS.length) * 100}%"></i></div>
    <ul></ul>
    ${account.loggedIn ? '' : '<div class="note">Votre avancement est gardé sur cet appareil. Créez un compte gratuit pour débloquer l’essai.</div>'}
  </div>`);
  const ul = el.querySelector('ul')!;
  for (const m of MISSIONS) {
    const ok = done.has(m.id);
    const extra = ok ? '' : m.id === 'compose' && state.added ? ` ${state.added}/${COMPOSE_COUNT} pour l’instant.` : m.id === 'score' && score.total ? ` Vous êtes à ${score.total}.` : '';
    const li = h(`<li class="${ok ? 'done' : ''}"><span class="jr-ico">${icon(ok ? 'check' : m.icon, 18)}</span><div><b>${esc(m.title)}</b><span>${esc(m.how)}${extra}</span>${ok ? '' : `<button class="link-btn">${esc(m.cta)}</button>`}</div></li>`);
    li.querySelector('button')?.addEventListener('click', () => host.go(m.id));
    ul.appendChild(li);
  }
  return el;
}
