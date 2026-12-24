import { icon } from './icons';
import { h } from './panels';
import './write.css';

/*
 * « Écrivez votre parc » : tout ce qui se fait au clavier, dans un seul panneau à côté du parc.
 *   - Une demande : décrire son projet, retoucher le parc, poser une question (src/assistant/chat.ts) ;
 *   - Un mot sur l'eau : un message composé en modules (src/ui/message.ts).
 */

export type WriteTab = 'ask' | 'word';
export interface WritePanel {
  /** Corps de chaque onglet, à remplir une fois. */
  ask: HTMLElement;
  word: HTMLElement;
  open(tab?: WriteTab): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
}

const TABS: [WriteTab, string, string][] = [
  ['ask', 'chat', 'Une demande'],
  ['word', 'type', 'Un mot sur l’eau'],
];

export function initWrite(on: { show: (tab: WriteTab) => void; toggled: () => void }): WritePanel {
  const el = h(`<section class="write-panel glass" id="write" aria-label="Écrivez votre parc" hidden>
    <div class="fly-head"><span class="badge">${icon('chat', 21)}</span><div><h2>Écrivez votre parc</h2><span>Une demande, ou un mot sur l’eau</span></div><button class="icon-btn" data-a="shut" aria-label="Fermer">${icon('x', 17)}</button></div>
    <div class="seg write-tabs" role="tablist">${TABS.map(([v, ic, t]) => `<button type="button" role="tab" id="write-tab-${v}" aria-controls="write-${v}" data-tab="${v}">${icon(ic, 16)}<span>${t}</span></button>`).join('')}</div>
    ${TABS.map(([v]) => `<div class="write-body ${v}" role="tabpanel" id="write-${v}" aria-labelledby="write-tab-${v}" hidden></div>`).join('')}
  </section>`);
  document.body.appendChild(el);
  let tab: WriteTab = 'ask';
  const pick = (t: WriteTab) => {
    tab = t;
    for (const [v] of TABS) {
      const b = el.querySelector<HTMLElement>(`#write-tab-${v}`)!;
      b.classList.toggle('on', v === t);
      b.setAttribute('aria-selected', String(v === t));
      b.tabIndex = v === t ? 0 : -1;
      el.querySelector<HTMLElement>(`#write-${v}`)!.hidden = v !== t;
    }
    on.show(t);
  };
  const api: WritePanel = {
    ask: el.querySelector('#write-ask')!,
    word: el.querySelector('#write-word')!,
    open(t = tab) {
      const was = !el.hidden;
      el.hidden = false;
      pick(t);
      if (!was) on.toggled();
    },
    close() {
      if (el.hidden) return;
      el.hidden = true;
      on.toggled();
    },
    toggle: () => (el.hidden ? api.open() : api.close()),
    isOpen: () => !el.hidden,
  };
  el.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => (b.onclick = () => pick(b.dataset.tab as WriteTab)));
  el.querySelector<HTMLElement>('.write-tabs')!.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    pick(tab === 'ask' ? 'word' : 'ask');
  };
  el.querySelector<HTMLElement>('[data-a=shut]')!.onclick = api.close;
  el.addEventListener('keydown', (e) => {
    e.stopPropagation(); // pas de raccourcis clavier de l'éditeur pendant la saisie
    if (e.key === 'Escape') api.close();
  });
  return api;
}
