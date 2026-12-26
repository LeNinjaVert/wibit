import { icon } from './icons';
import { esc, h } from './panels';

/*
 * Ce que l'on montre quand un parc vient d'être proposé : une carte courte (le parc, ses ambiances, quoi en
 * faire), et l'invitation à le garder dans un compte. L'invitation n'est faite qu'une fois par appareil, à un
 * moment où le parc plaît (après une visite, après plusieurs essais), et jamais par-dessus autre chose.
 */

export interface Found {
  name: string;
  modules: number;
  capacity: number;
  /** Secteurs du parc : détente, équilibre… */
  moods: string[];
  /** Le parc est déjà dans le compte, ou peut y aller d'un clic. */
  loggedIn: boolean;
  /** Un parc précédent peut être rappelé. */
  back: boolean;
}
export interface FoundHandlers {
  again: () => void;
  keep: () => void;
  visit: () => void;
  back: () => void;
  /** La carte s'est effacée toute seule. */
  expired: () => void;
}

let timer = 0;

export function hideFound() {
  clearTimeout(timer);
  document.getElementById('found')!.hidden = true;
}

export function showFound(f: Found, on: FoundHandlers, ms = 14_000) {
  const el = document.getElementById('found')!;
  clearTimeout(timer);
  el.innerHTML = `
    <div class="found-txt"><b>${esc(f.name)}</b><span>${f.capacity} personnes, ${f.modules} modules</span>${f.moods.length ? `<div class="moods">${f.moods.map((m) => `<i>${esc(m)}</i>`).join('')}</div>` : ''}</div>
    <div class="found-act">
      ${f.back ? `<button class="btn found-back" data-a="back" title="Revenir au parc précédent" aria-label="Revenir au parc précédent">${icon('undo', 16)}<span>Parc précédent</span></button>` : ''}
      <button class="btn" data-a="again">${icon('shuffle', 16)}<span>Un autre</span></button>
      <button class="btn" data-a="visit">${icon('play', 14)}<span>Le visiter</span></button>
      <button class="btn keep" data-a="keep">${icon('heart', 16)}<span>${f.loggedIn ? 'L’enregistrer' : 'Je le garde'}</span></button>
    </div>
    <button class="hint-x" data-a="close" aria-label="Fermer">${icon('x', 15)}</button>`;
  const act = (a: string, fn: () => void) => el.querySelector<HTMLElement>(`[data-a=${a}]`)?.addEventListener('click', fn);
  act('again', on.again);
  act('keep', on.keep);
  act('visit', () => {
    hideFound();
    on.visit();
  });
  act('back', on.back);
  act('close', hideFound);
  el.hidden = false;
  // l'animation d'entrée repart à chaque nouveau parc
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  const wait = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => (hideFound(), on.expired()), ms);
  };
  el.onpointerenter = () => clearTimeout(timer);
  el.onpointerleave = wait;
  wait();
}

// ------------------------------------------------ invitation à garder le parc

const KEY = 'parkcraft:nudged';
const seen = () => {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return true; // sans mémoire possible, on préfère ne rien demander plutôt que de redemander
  }
};

/** Propose, une seule fois, de garder le parc affiché. Renvoie vrai si la carte est montrée. */
export function inviteToKeep(name: string, image: () => string, keep: () => void): boolean {
  if (seen() || document.querySelector('dialog[open], .tour, .save-nudge') || document.body.classList.contains('playing')) return false;
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    return false;
  }
  const card = h(`<div class="save-nudge keep-card glass" role="dialog" aria-label="Garder ce parc">
    <button class="hint-x" data-a="close" aria-label="Fermer">${icon('x', 16)}</button>
    <img src="${image()}" alt="">
    <b>Ce parc vous plaît ?</b>
    <p>Gardez « ${esc(name)} » dans votre espace gratuit : vous le retrouvez partout, et vous pouvez le montrer autour de vous.</p>
    <button class="btn keep" data-a="ok">${icon('heart', 16)}<span>Garder ce parc</span></button>
  </div>`);
  card.querySelector<HTMLElement>('[data-a=ok]')!.onclick = () => (card.remove(), keep());
  card.querySelector<HTMLElement>('[data-a=close]')!.onclick = () => card.remove();
  document.body.appendChild(card);
  return true;
}
