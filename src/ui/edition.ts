import { EDITION_LABEL, FEATURES, allowsModule, rangeText, type Edition, type Feature } from '../core/edition';
import { MISSIONS } from '../core/missions';
import { eur } from '../io/export';
import { track } from '../io/track';
import { account } from './account';
import { icon } from './icons';
import './edition.css';

/*
 * Édition affichée (Little ou Max) et fenêtre « Débloquer avec Max ».
 * Un compte Max peut afficher l'outil comme un client Little (aperçu, le temps de l'onglet).
 */

const PREVIEW_KEY = 'parkcraft:preview-little';
const previewOn = () => {
  try {
    return sessionStorage.getItem(PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
};

/** Édition réelle du compte, sans tenir compte de l'aperçu. */
export const realEdition = (): Edition => account.user?.access?.edition ?? 'little';
export const previewing = () => realEdition() === 'max' && previewOn();
export const edition = (): Edition => (previewing() ? 'little' : realEdition());
export const isMax = () => edition() === 'max';
export function setPreview(on: boolean) {
  try {
    if (on) sessionStorage.setItem(PREVIEW_KEY, '1');
    else sessionStorage.removeItem(PREVIEW_KEY);
  } catch {
    /* stockage indisponible */
  }
}

export const canUseModule = (id: string) => allowsModule(edition(), id);
/** Montant affiché au client : exact en Max, fourchette en Little. */
export const priceText = (total: number) => (isMax() ? eur(total) : rangeText(total));

/** Jours restants de l'essai de Max (null hors essai). */
export function trialDaysLeft(): number | null {
  const t = account.user?.access?.trialUntil;
  if (!t || previewing()) return null;
  return Math.max(1, Math.ceil((Date.parse(t) - Date.now()) / 864e5));
}

export const editionBadge = () => {
  const d = trialDaysLeft();
  return `<span class="ed-badge ed-${edition()}">${EDITION_LABEL[edition()]}</span>${d ? `<span class="ed-trial">essai, ${d} j</span>` : ''}`;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface UpgradeHost {
  toast: (m: string, ms?: number) => void;
  /** Ouvre la création de compte, puis reprend. */
  login: (then: () => void) => void;
  /** Ouvre le carnet de missions (absent hors de l'outil : on y renvoie). */
  missions?: () => void;
}
let host: UpgradeHost | null = null;
export const setUpgradeHost = (h: UpgradeHost) => (host = h);

let dlg: HTMLDialogElement | null = null;

/** Fenêtre de présentation de Max, centrée sur la fonction demandée. */
export function openUpgrade(feature?: Feature) {
  track('upgrade_view', { feature: feature ?? 'general' });
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'ed-dialog';
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => e.target === dlg && dlg!.close());
  }
  const d = dlg;
  const a = account.user?.access;
  const f = feature ? FEATURES[feature] : null;
  const others = (Object.keys(FEATURES) as Feature[]).filter((k) => k !== feature);
  const picks = f ? others.slice(0, 4) : others.slice(0, 6);
  const done = a?.missions.length ?? 0;
  const days = a?.trialDays ?? 7;
  const canTrial = !a?.trialUsed;
  d.innerHTML = `
    <button class="ed-close" data-a="close" aria-label="Fermer">${icon('x', 18)}</button>
    <div class="ed-hero">
      <span class="ed-badge ed-max">Max</span>
      <h2>${f ? esc(f.title) : 'Passez à My Park Max'}</h2>
      <p>${f ? esc(f.text) : 'Toutes les fonctions pour concevoir, chiffrer et exploiter votre parc.'}</p>
    </div>
    <div class="ed-body">
      <div class="ed-also">
        <h3>${f ? 'Avec Max, vous avez aussi' : 'Ce que Max ajoute'}</h3>
        <ul>${picks.map((k) => `<li>${icon(FEATURES[k].icon, 17)}<span><b>${esc(FEATURES[k].title)}</b>${esc(FEATURES[k].max)}</span></li>`).join('')}</ul>
        <a class="link" href="/offres" target="_blank" rel="noopener">Comparer Little et Max</a>
      </div>
      <div class="ed-ways">
        ${
          canTrial
            ? `<div class="ed-way"><b>${days} jours offerts</b><p>Terminez les ${MISSIONS.length} missions pour essayer Max gratuitement.${done ? ` Vous en avez fait ${done}.` : ''}</p><button class="btn primary" data-a="missions">Voir mes missions</button></div>`
            : ''
        }
        <div class="ed-way"><b>Accès Max</b>
          ${
            a?.maxRequested
              ? `<p>Demande envoyée le ${new Date(a.maxRequested).toLocaleDateString('fr-FR')}. L’équipe CDLD vous recontacte.</p>`
              : `<p>L’équipe CDLD ouvre votre accès et vous accompagne sur votre projet.</p>
                 <label class="field">Votre projet en une phrase <small class="muted">(facultatif)</small><textarea rows="2" maxlength="1000" placeholder="Base nautique, ouverture en juin…"></textarea></label>
                 <button class="btn ${canTrial ? '' : 'primary'}" data-a="ask">Demander l’accès Max</button>`
          }
        </div>
      </div>
    </div>`;
  d.querySelector<HTMLElement>('[data-a=close]')!.onclick = () => d.close();
  d.querySelector<HTMLElement>('[data-a=missions]')?.addEventListener('click', () => {
    d.close();
    if (host?.missions) host.missions();
    else location.href = '/?panel=missions';
  });
  d.querySelector<HTMLElement>('[data-a=ask]')?.addEventListener('click', () => {
    const message = d.querySelector('textarea')!.value.trim();
    const send = async () => {
      try {
        const r = await account.call<{ user: NonNullable<typeof account.user> }>('POST', '/max-request', { message });
        account.setUser(r.user);
        host?.toast('Demande envoyée : l’équipe CDLD vous recontacte pour ouvrir votre accès Max.', 6000);
      } catch (e) {
        host?.toast((e as Error).message);
      }
    };
    d.close();
    if (account.loggedIn) void send();
    else host?.login(() => void send());
  });
  if (!d.open) d.showModal();
}
