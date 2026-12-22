import { FEATURES, LITTLE_INCLUDED, type Feature } from '../core/edition';
import { MISSIONS } from '../core/missions';
import { account, openAuthDialog } from '../ui/account';
import { openUpgrade, setUpgradeHost } from '../ui/edition';
import { icon } from '../ui/icons';
import '../pages/pages.css';
import { pageHead, toast } from '../pages/frame';

/* Page /offres : Little et Max côte à côte, à envoyer à un prospect. */

const app = document.getElementById('app')!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function draw() {
  const max = account.user?.access?.edition === 'max';
  const days = account.user?.access?.trialDays ?? 7;
  app.innerHTML = `
    ${pageHead('offres')}
    <section class="o-top"><div class="wrap">
      <h1>Imaginez votre parc avec Little. Ouvrez-le avec Max.</h1>
      <p>Un seul outil, deux accès. Vos parcs vous suivent de l’un à l’autre.</p>
    </div></section>
    <main class="wrap">
      <div class="o-two">
        <section class="o-little"><h2>Little</h2><p class="o-price">Gratuit, sans installation</p>
          <ul>${LITTLE_INCLUDED.map((t) => `<li>${icon('check', 18)}<span>${esc(t)}</span></li>`).join('')}</ul>
          <a class="pg-btn" href="/">Créer mon parc</a></section>
        <section class="o-max"><h2>Max</h2><p class="o-price">Accès ouvert par CDLD, avec votre projet</p>
          <p>Tout Little, et de quoi passer du rêve au chantier : chiffrer au module près, préparer l’ancrage, suivre la rentabilité et entretenir vos modules saison après saison.</p>
          ${
            max
              ? '<p class="o-have">Votre compte est en Max.</p><a class="pg-btn lime" href="/">Ouvrir l’outil</a>'
              : `<button class="pg-btn lime" data-a="ask">Demander l’accès Max</button>${account.user?.access?.trialUsed ? '' : `<p class="o-trial">Ou essayez-le ${days} jours : terminez les ${MISSIONS.length} missions de Little. <a href="/?panel=missions">Voir les missions</a></p>`}`
          }</section>
      </div>
      <h2 class="o-h">Fonction par fonction</h2>
      <div class="o-scroll"><table><thead><tr><th scope="col">Fonction</th><th scope="col">Little</th><th scope="col">Max</th></tr></thead><tbody>
        ${(Object.keys(FEATURES) as Feature[]).map((k) => `<tr><th scope="row"><b>${esc(FEATURES[k].title)}</b><span>${esc(FEATURES[k].text)}</span></th><td>${esc(FEATURES[k].little)}</td><td>${esc(FEATURES[k].max)}</td></tr>`).join('')}
      </tbody></table></div>
    </main>`;
  app.querySelector<HTMLElement>('[data-a=ask]')?.addEventListener('click', () => openUpgrade());
}

setUpgradeHost({
  toast,
  login: (then) => openAuthDialog(then, { mode: 'register', title: 'Demandez l’accès Max', reason: 'Un compte gratuit suffit pour envoyer votre demande : l’équipe CDLD vous recontacte.' }),
});
account.onChange(draw);
draw();
void account.refresh();
