import { CLIENT_NAME, PRODUCT_NAME } from '../brand';
import { icon } from './icons';
import LOGO from './logo.svg?raw';
import PARC from './parc.svg?raw';
import WORDMARK from './wordmark.svg?raw';

/* Éléments communs à toutes les pages : marque, barre du haut, connexion. */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Images fixes de nos modules 3D (public/modules), utilisables sans charger l'éditeur. */
const ART = {
  tower: '/modules/tower.webp',
  slope: '/modules/slope.webp',
  guard: '/modules/guard.webp',
  trampoline: '/modules/trampoline.webp',
  dome: '/modules/dome.webp',
  bridge: '/modules/bridge.webp',
  quickjump: '/modules/quickjump.webp',
  slide: '/modules/slide.webp',
  roundabout: '/modules/roundabout.webp',
};
type Art = keyof typeof ART;
const pics = (ids: Art[]) => ids.map((i) => `<img src="${ART[i]}" alt="">`).join('');

/** Trois modules qui flottent à droite du titre d'une fenêtre. */
export const headArt = (a: Art, b: Art, c: Art) => `<span class="dlg-art" aria-hidden="true">${pics([a, b, c])}</span>`;

/** Petit parc dessiné comme le logo, avec ses bouées. */
export const parkArt = `<span class="park-art" aria-hidden="true">${PARC}</span>`;

/** Le parc gonflé posé sur l'eau (src/ui/logo.svg, aussi icône de l'onglet). */
export const logoMark = `<span class="logo-mark" aria-hidden="true">${LOGO}</span>`;
/** « My Park » dans les lettres du logo. */
export const wordmark = `<span class="wordmark" role="img" aria-label="${PRODUCT_NAME}">${WORDMARK}</span>`;

/** Barre du haut des pages hors éditeur. */
export const topBar = (page: string, right: string, nav = '') => `<header class="app-top">
  <a class="home" href="/" title="Ouvrir l’outil de conception">${logoMark}<span class="brand-text">${wordmark}<small><span class="client">${CLIENT_NAME} · </span>${page}</small></span></a>
  ${nav ? `<nav>${nav}</nav>` : ''}<span class="grow"></span>${right}</header>`;

/** Connexion : un petit parc dans le style du logo à gauche, le formulaire à droite. */
export const authCard = (o: { title: string; text: string; points?: string[]; form: string }) => `<div class="auth">
  <aside class="auth-side"><div class="auth-logo">${logoMark}${wordmark}</div><h2>${esc(o.title)}</h2><p>${esc(o.text)}</p>
    ${o.points ? `<ul>${o.points.map((p) => `<li>${icon('check', 16)} ${esc(p)}</li>`).join('')}</ul>` : ''}
    <div class="auth-parc" aria-hidden="true">${PARC}</div>
  </aside>
  <form class="auth-form" method="dialog">${o.form}</form>
</div>`;

