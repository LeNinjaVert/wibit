import { APP_NAME } from '../brand';
import { LOGO, icon } from './icons';

/* Éléments communs à toutes les pages : marque, barre du haut, connexion, modules qui flottent. */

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

export const logoMark = `<span class="logo-mark">${LOGO}</span>`;

/** Barre du haut des pages hors éditeur. */
export const topBar = (page: string, right: string, nav = '') => `<header class="app-top">
  <a class="home" href="/" title="Ouvrir l’outil de conception">${logoMark}<span class="brand-text">${APP_NAME}<small>${page}</small></span></a>
  ${nav ? `<nav>${nav}</nav>` : ''}<span class="grow"></span>${right}</header>`;

/** Connexion : les modules à gauche, le formulaire à droite. */
export const authCard = (o: { title: string; text: string; points?: string[]; form: string }) => `<div class="auth">
  <aside class="auth-side">${logoMark}<h2>${esc(o.title)}</h2><p>${esc(o.text)}</p>
    ${o.points ? `<ul>${o.points.map((p) => `<li>${icon('check', 16)} ${esc(p)}</li>`).join('')}</ul>` : ''}
    <div class="flotilla" aria-hidden="true">${pics(['guard', 'tower', 'slope', 'trampoline', 'dome', 'bridge', 'roundabout'])}</div>
  </aside>
  <form class="auth-form" method="dialog">${o.form}</form>
</div>`;

