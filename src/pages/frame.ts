import { CLIENT_NAME, PRODUCT_NAME } from '../brand';
import { account } from '../ui/account';
import { LOGO } from '../ui/icons';

/** En-tête commun aux pages publiques (galerie, offres). */
export function pageHead(on: 'galerie' | 'offres') {
  const ed = account.user?.access?.edition === 'max' ? 'max' : 'little';
  return `<header class="pg-head"><div class="wrap">
    <a class="pg-brand" href="/"><span>${LOGO}</span>${PRODUCT_NAME} <small>${CLIENT_NAME}</small></a>
    <nav><a href="/galerie" ${on === 'galerie' ? 'aria-current="page"' : ''}>Galerie</a><a href="/offres" ${on === 'offres' ? 'aria-current="page"' : ''}>Little et Max</a>${account.loggedIn ? `<a href="/compte">Mon espace${ed === 'max' ? ' Max' : ''}</a>` : ''}</nav>
    <a class="pg-btn lime" href="/">Créer un parc</a>
  </div></header>`;
}

let timer = 0;
export function toast(msg: string, ms = 3600) {
  const t = document.getElementById('toast')!;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => (t.hidden = true), ms);
}
