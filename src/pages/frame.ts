import { account } from '../ui/account';
import { icon } from '../ui/icons';
import { topBar } from '../ui/shell';

/** En-tête commun aux pages publiques (galerie). */
export const pageHead = () =>
  topBar('Galerie des parcs', `${account.loggedIn ? `<a class="btn" href="/compte">${icon('user', 16)} <span>Mon espace</span></a>` : ''}<a class="btn primary" href="/">${icon('cube', 16)} <span>Créer un parc</span></a>`);

let timer = 0;
export function toast(msg: string, ms = 3600) {
  const t = document.getElementById('toast')!;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => (t.hidden = true), ms);
}
