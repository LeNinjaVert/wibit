import { type Hint, type Step, type StepId } from '../core/steps';
import { icon } from './icons';
import { esc, h } from './panels';

/*
 * Assistance de l'éditeur : bulles d'aide des outils, étapes du projet, conseil du moment,
 * visite guidée et panneau d'aide.
 */

const KEY = 'parkcraft:guide';
interface Memory {
  /** Conseils affichés (réglage du panneau Aide). */
  hints: boolean;
  /** Nombre de fois où chaque conseil a été montré : il s'efface une fois appris. */
  seen: Record<string, number>;
  /** Visite guidée déjà proposée. */
  tour: boolean;
}
let mem: Memory = { hints: true, seen: {}, tour: false };
try {
  mem = { ...mem, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
} catch {
  /* première visite */
}
const persist = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(mem));
  } catch {
    /* stockage indisponible */
  }
};
/** Au-delà, le conseil est considéré comme acquis. */
const LEARNT = 4;

// ------------------------------------------------ bulles d'aide

/** Attributs d'une bulle : nom de l'outil, ce qu'il fait, touche du clavier. */
export const tipAttrs = (name: string, text = '', key = '', side: 'right' | 'bottom' | 'top' = 'bottom') =>
  `data-tip="${esc(name)}" data-tip-text="${esc(text)}" data-tip-key="${esc(key)}" data-tip-side="${side}" aria-label="${esc(name)}"`;

export function initTips() {
  const card = h(`<div class="tip-card" role="tooltip" hidden></div>`);
  document.body.appendChild(card);
  let timer = 0;
  let shown: HTMLElement | null = null;
  let warmUntil = 0;
  const hide = () => {
    clearTimeout(timer);
    if (!card.hidden) warmUntil = performance.now() + 400;
    card.hidden = true;
    shown = null;
  };
  const show = (el: HTMLElement) => {
    if (!el.isConnected) return;
    const { tip, tipText, tipKey, tipSide } = el.dataset;
    card.innerHTML = `<b>${esc(tip!)}</b>${tipKey ? `<kbd>${esc(tipKey)}</kbd>` : ''}${tipText ? `<span>${esc(tipText)}</span>` : ''}`;
    card.hidden = false;
    const r = el.getBoundingClientRect(),
      c = card.getBoundingClientRect(),
      gap = 10;
    let x = r.left + r.width / 2 - c.width / 2,
      y = tipSide === 'top' ? r.top - c.height - gap : r.bottom + gap;
    if (tipSide === 'right') (x = r.right + gap), (y = r.top + r.height / 2 - c.height / 2);
    card.style.left = `${Math.max(8, Math.min(innerWidth - c.width - 8, x))}px`;
    card.style.top = `${Math.max(8, Math.min(innerHeight - c.height - 8, y))}px`;
  };
  const enter = (t: EventTarget | null, wait: number) => {
    const el = (t as HTMLElement | null)?.closest?.<HTMLElement>('[data-tip]') ?? null;
    if (el === shown) return;
    hide();
    if (!el) return;
    shown = el;
    // d'un outil à l'autre, la bulle suivante vient tout de suite
    timer = window.setTimeout(() => show(el), performance.now() < warmUntil ? 40 : wait);
  };
  document.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && enter(e.target, 380));
  document.addEventListener('focusin', (e) => (e.target as HTMLElement).matches?.(':focus-visible') && enter(e.target, 120));
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', hide, true);
}

// ------------------------------------------------ étapes

export function renderSteps(el: HTMLElement, steps: Step[], open: StepId | null, go: (id: StepId) => void) {
  const TIP: Record<StepId, string> = {
    site: 'Dimensions, profondeur et public accueilli.',
    compose: 'Le catalogue des modules à poser.',
    check: 'Règles de sécurité, score et conseils pour améliorer le parc.',
    quote: 'Envoyez le parc à nos équipes : elles vous répondent avec un devis.',
  };
  // seulement ce qui change : le bouton garde le focus et la bulle ouverte
  const key = JSON.stringify([steps, open]);
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  if (el.children.length !== steps.length) {
    el.innerHTML = '';
    for (const s of steps) {
      const b = h(`<button class="step"><span class="step-n"></span><span class="step-t"><b></b><small></small></span></button>`);
      b.onclick = () => go(s.id);
      el.appendChild(b);
    }
  }
  steps.forEach((s, i) => {
    const b = el.children[i] as HTMLElement;
    b.className = `step ${s.state} ${open === s.id ? 'on' : ''}`;
    Object.assign(b.dataset, { step: s.id, tip: `Étape ${i + 1} : ${s.label}`, tipText: TIP[s.id], tipSide: 'bottom' });
    b.setAttribute('aria-label', `Étape ${i + 1}, ${s.label} : ${s.sub}`);
    b.querySelector('.step-n')!.innerHTML = s.state === 'done' ? icon('check', 13) : s.state === 'warn' ? '!' : String(i + 1);
    b.querySelector('b')!.textContent = s.label;
    b.querySelector('small')!.textContent = s.sub;
  });
}

// ------------------------------------------------ conseil du moment

export type HintDo = NonNullable<Hint['action']>['do'];
let hintId = '';
export function renderHint(el: HTMLElement, hint: Hint | null, run: (d: HintDo) => void) {
  const id = hint?.id ?? '';
  const sticky = !!hint && (hint.mode || hint.id === 'errors' || hint.id === 'empty');
  if (hint && id !== hintId) {
    if (!sticky && mem.hints) {
      mem.seen[id] = (mem.seen[id] ?? 0) + 1;
      persist();
    }
  }
  hintId = id;
  if (!hint || (!mem.hints && !hint.mode) || (!sticky && (mem.seen[id] ?? 0) > LEARNT)) {
    el.hidden = true;
    el.dataset.key = '';
    return;
  }
  el.hidden = false;
  const key = `${id}|${hint.text}`;
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.className = `hint-chip ${hint.mode ? 'mode' : ''}`;
  el.innerHTML = `${icon(hint.id === 'errors' ? 'alert' : hint.mode ? { pen: 'pen', flag: 'flag', hand: 'hand' }[id as 'pen'] : 'bulb', 17)}<span>${esc(hint.text)}</span>${hint.action ? `<button class="hint-act">${esc(hint.action.label)}</button>` : ''}${hint.mode ? '' : `<button class="hint-x" ${tipAttrs('Masquer les conseils', 'Vous pourrez les remettre dans Aide.', '', 'top')}>${icon('x', 14)}</button>`}`;
  el.querySelector<HTMLElement>('.hint-act')?.addEventListener('click', () => run(hint.action!.do));
  el.querySelector<HTMLElement>('.hint-x')?.addEventListener('click', () => {
    setHints(false);
    el.hidden = true;
    el.dataset.key = '';
  });
}
export const hintsOn = () => mem.hints;
export function setHints(on: boolean) {
  mem.hints = on;
  if (on) mem.seen = {};
  persist();
}

// ------------------------------------------------ visite guidée

export interface Stop {
  target: string;
  title: string;
  text: string;
}
/** Première visite : la visite guidée n'est proposée qu'une fois. */
export const tourOffered = () => mem.tour;

export function offerTour(start: () => void) {
  mem.tour = true;
  persist();
  document.querySelector('.save-nudge')?.remove();
  const card = h(`<div class="save-nudge tour-offer glass" role="dialog" aria-label="Visite guidée">
    <div class="sn-ico">${icon('bulb', 22)}</div>
    <div class="sn-text"><b>Votre premier parc est prêt</b><span>Je vous montre où tout se trouve ? Six étapes, moins d’une minute.</span></div>
    <div class="sn-actions"><button class="btn primary" data-a="ok">Suivre la visite</button><button class="link-btn" data-a="later">Non merci</button></div></div>`);
  card.querySelector<HTMLElement>('[data-a=ok]')!.onclick = () => (card.remove(), start());
  card.querySelector<HTMLElement>('[data-a=later]')!.onclick = () => card.remove();
  document.body.appendChild(card);
}

const visible = (sel: string) => {
  const el = document.querySelector<HTMLElement>(sel);
  const r = el?.getBoundingClientRect();
  return r && r.width > 4 && r.height > 4 && r.top < innerHeight && getComputedStyle(el!).visibility !== 'hidden' ? r : null;
};

let closeTour: (() => void) | null = null;
export function runTour(stops: Stop[]) {
  closeTour?.();
  const list = stops.filter((s) => visible(s.target));
  if (!list.length) return;
  const back = document.activeElement as HTMLElement | null;
  const root = h(`<div class="tour"><div class="tour-hole"></div><div class="tour-card" role="dialog" aria-modal="true" aria-live="polite"></div></div>`);
  const hole = root.querySelector<HTMLElement>('.tour-hole')!,
    card = root.querySelector<HTMLElement>('.tour-card')!;
  let i = 0;
  const place = () => {
    const r = visible(list[i].target);
    if (!r) return;
    const p = 6;
    Object.assign(hole.style, { left: `${r.left - p}px`, top: `${r.top - p}px`, width: `${r.width + p * 2}px`, height: `${r.height + p * 2}px` });
    const c = card.getBoundingClientRect(),
      gap = 18;
    // la carte se met là où il y a de la place : dessous, dessus, à droite, à gauche
    let x = r.left + r.width / 2 - c.width / 2,
      y = r.bottom + gap;
    if (y + c.height > innerHeight - 8) y = r.top - c.height - gap;
    if (y < 8) (y = r.top + r.height / 2 - c.height / 2), (x = r.right + gap + c.width < innerWidth ? r.right + gap : r.left - c.width - gap);
    card.style.left = `${Math.max(12, Math.min(innerWidth - c.width - 12, x))}px`;
    card.style.top = `${Math.max(12, Math.min(innerHeight - c.height - 12, y))}px`;
  };
  const draw = () => {
    const s = list[i],
      one = list.length === 1;
    card.setAttribute('aria-label', s.title);
    card.innerHTML = `${one ? '' : `<span class="tour-n">${i + 1} sur ${list.length}</span>`}<b>${esc(s.title)}</b><p>${esc(s.text)}</p>
      <div class="tour-foot">${one ? '' : `<button class="link-btn" data-a="end">Quitter</button>`}<span class="spacer"></span>${i ? '<button class="btn" data-a="prev">Précédent</button>' : ''}<button class="btn primary" data-a="next">${i === list.length - 1 ? 'J’ai compris' : 'Suivant'}</button></div>`;
    card.querySelector<HTMLElement>('[data-a=end]')?.addEventListener('click', end);
    card.querySelector<HTMLElement>('[data-a=prev]')?.addEventListener('click', () => step(-1));
    const next = card.querySelector<HTMLElement>('[data-a=next]')!;
    next.onclick = () => step(1);
    place();
    next.focus({ preventScroll: true });
  };
  const step = (d: number) => {
    i += d;
    if (i >= list.length) return end();
    i = Math.max(0, i);
    draw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') end();
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'Tab') {
      // le clavier reste dans la carte
      const f = [...card.querySelectorAll<HTMLElement>('button')];
      f[(f.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
    } else if (e.key === 'Enter' || e.key === ' ') return e.stopPropagation();
    e.preventDefault();
    e.stopPropagation();
  };
  function end() {
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', place);
    root.remove();
    closeTour = null;
    back?.focus?.({ preventScroll: true });
  }
  closeTour = end;
  addEventListener('keydown', onKey, true);
  addEventListener('resize', place);
  root.addEventListener('pointerdown', (e) => e.target === root && end());
  document.body.appendChild(root);
  draw();
}

// ------------------------------------------------ panneau Aide

export interface HelpTopic {
  q: string;
  a: string;
  /** Élément à montrer à l'écran. */
  show?: string;
}
export interface HelpHost {
  tour: () => void;
  assistant: () => void;
  onHints: () => void;
  close: () => void;
}
export function helpFlyout(topics: HelpTopic[], keys: [string, string][], host: HelpHost): HTMLElement {
  const el = h(`<div class="help"><h3>Aide</h3>
    <div class="help-top"><button class="btn primary" data-a="tour">${icon('play', 13)} Visite guidée</button><button class="btn" data-a="ask">${icon('chat', 16)} Demander à l’assistant</button></div>
    <h4>Comment faire</h4><div class="help-list"></div>
    <button class="switch-row" data-a="hints" role="switch" aria-checked="${mem.hints}"><span>Conseils pendant que je travaille</span><span class="switch ${mem.hints ? 'on' : ''}"></span></button>
    <details class="help-keys"><summary>Gestes et raccourcis clavier</summary><div class="keys">${keys.map(([k, t]) => `<kbd>${esc(k)}</kbd><span>${esc(t)}</span>`).join('')}</div></details></div>`);
  const list = el.querySelector('.help-list')!;
  for (const t of topics) {
    const d = h(`<details><summary>${esc(t.q)}</summary><p>${esc(t.a)}</p>${t.show && visible(t.show) ? '<button class="link-btn">Me montrer</button>' : ''}</details>`);
    d.querySelector('button')?.addEventListener('click', () => {
      host.close();
      runTour([{ target: t.show!, title: t.q, text: t.a }]);
    });
    // une seule réponse ouverte à la fois
    d.addEventListener('toggle', () => (d as HTMLDetailsElement).open && list.querySelectorAll('details').forEach((o) => o !== d && (o.open = false)));
    list.appendChild(d);
  }
  el.querySelector<HTMLElement>('[data-a=tour]')!.onclick = () => (host.close(), host.tour());
  el.querySelector<HTMLElement>('[data-a=ask]')!.onclick = () => (host.close(), host.assistant());
  const sw = el.querySelector<HTMLElement>('[data-a=hints]')!;
  sw.onclick = () => {
    setHints(!mem.hints);
    sw.setAttribute('aria-checked', String(mem.hints));
    sw.querySelector('.switch')!.classList.toggle('on', mem.hints);
    host.onHints();
  };
  return el;
}
