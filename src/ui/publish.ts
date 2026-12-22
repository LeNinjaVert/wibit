import { challengeOf, meetsChallenge } from '../core/missions';
import type { ParkScore } from '../core/score';
import type { Project } from '../core/types';
import type { Stats } from '../rules/validate';
import { track } from '../io/track';
import { account, type ProjectStats, type User } from './account';
import { applyAccess, complete } from './journey';
import { icon } from './icons';
import { esc, h } from './panels';

/*
 * Publication dans la galerie : titre, signature, aperçu. Le serveur retire la position GPS du site.
 */

export interface PublishInput {
  project: Project;
  stats: Stats;
  summary: ProjectStats;
  score: ParkScore;
  thumb: string;
  /** Parc de la galerie dont celui-ci est inspiré. */
  remixOf: number | null;
  toast: (m: string, ms?: number) => void;
  needAccount: (then: () => void) => void;
}

export function openPublish(p: PublishInput) {
  document.querySelector('.publish')?.remove();
  const ch = challengeOf();
  const fits = meetsChallenge(ch.id, { capacity: p.stats.capacity, total: p.stats.total, modules: p.stats.modules, loops: p.stats.loops, kinds: Object.keys(p.summary.types).length, kind: p.summary.kind ?? 'lake' });
  const u = account.user;
  const generic = /^(Nouveau parc|Parc sans nom|Parc [a-zéèûô]+-\d+)$/.test(p.project.name);
  const dlg = h(`<dialog class="dialog publish"><form method="dialog">
    <div class="dlg-head"><h2>Publier dans la galerie</h2><p>Les autres créateurs pourront l’admirer, l’aimer et s’en inspirer.</p></div>
    <div class="dlg-body">
      ${p.thumb ? `<img class="pub-img" src="${p.thumb}" alt="Aperçu de votre parc">` : ''}
      <div class="fields" style="grid-template-columns:1fr">
        <label class="field">Titre<input name="title" required maxlength="80" value="${generic ? '' : esc(p.project.name)}" placeholder="Le Grand Bain de Julie"></label>
        <label class="field">Signé<input name="author" required maxlength="60" value="${esc(u?.company?.replace(/ \(démo\)$/, '') || u?.name || '')}" placeholder="Votre prénom ou votre base nautique"></label>
        ${fits ? `<label class="check-pill pub-ch"><input type="checkbox" name="challenge" checked> Participer au défi du mois : ${esc(ch.title)}</label>` : ''}
      </div>
      ${fits ? '' : `<div class="note">Défi du mois, « ${esc(ch.title)} » : ${esc(ch.text)}</div>`}
      <div class="note">Visibles par tous : le titre, la signature, le parc et la forme du plan d’eau. Jamais votre adresse, votre e-mail ni la position GPS.</div>
      <div class="form-error" hidden></div>
    </div>
    <div class="dlg-foot"><button type="button" class="btn" data-a="cancel">Annuler</button><button type="submit" class="btn primary">Publier</button></div>
  </form></dialog>`) as HTMLDialogElement;
  document.body.appendChild(dlg);
  dlg.onclose = () => dlg.remove();
  dlg.querySelector<HTMLElement>('[data-a=cancel]')!.onclick = () => dlg.close();
  const form = dlg.querySelector('form')!;
  form.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = {
      project: p.project,
      stats: { ...p.summary, score: p.score.total, loops: p.stats.loops },
      thumb: p.thumb,
      title: String(fd.get('title') ?? '').trim(),
      author: String(fd.get('author') ?? '').trim(),
      challenge: fd.get('challenge') ? ch.id : null,
      remix_of: p.remixOf,
    };
    const send = async () => {
      const btn = form.querySelector<HTMLButtonElement>('[type=submit]')!;
      btn.disabled = true;
      try {
        const r = await account.call<{ item: { id: number }; user: User; trial: boolean }>('POST', '/gallery', body);
        track('gallery_open', { from: 'publish' });
        applyAccess(r);
        complete('publish');
        const link = `${location.origin}/galerie#${r.item.id}`;
        dlg.innerHTML = `<div class="pub-ok"><span>${icon('check', 30)}</span><h2>Votre parc est en vitrine</h2><p>« ${esc(body.title)} » est dans la galerie. Partagez le lien pour récolter des coups de cœur.</p>
          <div class="pub-link"><input readonly value="${esc(link)}"><button class="btn" data-a="copy">Copier</button></div>
          <div class="pub-end"><a class="btn primary" href="${esc(link)}">Voir la galerie</a><button class="btn" data-a="close">Revenir à mon parc</button></div></div>`;
        dlg.querySelector<HTMLElement>('[data-a=close]')!.onclick = () => dlg.close();
        dlg.querySelector<HTMLElement>('[data-a=copy]')!.onclick = async () => {
          dlg.querySelector('input')!.select();
          try {
            await navigator.clipboard.writeText(link);
            p.toast('Lien copié');
          } catch {
            /* la sélection permet Ctrl+C */
          }
        };
        if (!dlg.open) dlg.showModal();
      } catch (er) {
        btn.disabled = false;
        const box = form.querySelector<HTMLElement>('.form-error');
        if (box) (box.textContent = (er as Error).message), (box.hidden = false);
        if (!dlg.open) dlg.showModal();
      }
    };
    if (account.loggedIn) void send();
    else {
      // on garde la fenêtre (et la saisie) le temps de créer le compte
      dlg.onclose = null;
      dlg.close();
      p.needAccount(() => {
        dlg.onclose = () => dlg.remove();
        void send();
      });
    }
  };
  dlg.showModal();
}
