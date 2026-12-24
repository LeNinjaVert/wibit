import REFS from '../catalog/references.json';
import { coverage, watchRange } from '../core/surveillance';
import { CATEGORY_LABELS, MODULES, spec } from '../catalog/modules';
import type { Audience, Category, ModuleSpec } from '../core/types';
import type { Store } from '../editor/store';
import { accessoryRows, eur, num } from '../io/export';
import { AUDIENCE_LIMITS, edgeMarginOf } from '../rules/validate';
import { icon } from './icons';
import { openModuleSheet, type SheetOptions } from './moduleSheet';
import { AXIS_LABEL, type Axis, type ParkScore } from '../core/score';
import { tipAttrs } from './guide';
import { rangeShort } from '../core/edition';
import { canUseModule, isMax, priceText } from './access';

export const thumbs = new Map<string, string>();

export const h = (html: string) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const level = (n: number) => `<span class="level" title="Difficulté ${n}/5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
export const sizeOf = (s: ModuleSpec) => s.displaySize ?? `${num(s.L)} × ${num(s.W)} m`;
/** Image d'un module en fond d'élément ; posée tout de suite si elle est prête, sinon dès qu'elle l'est (`showArt`). */
export const moduleArt = (id: string) => `<i data-art="${id}"${thumbs.get(id) ? ` style="background-image:url(${thumbs.get(id)})"` : ''}></i>`;
export const showArt = (id: string) => document.querySelectorAll<HTMLElement>(`[data-art="${id}"]`).forEach((e) => (e.style.backgroundImage = `url(${thumbs.get(id)})`));
/** Modules qui flottent sur la vague d'un en-tête. */
export const headArt = (...ids: string[]) => `<span class="dlg-art" aria-hidden="true">${ids.map(moduleArt).join('')}</span>`;
const thumbImg = (id: string) => (thumbs.get(id) ? `<img alt="" src="${thumbs.get(id)}">` : '');

const SHORT_CAT: Record<Category, string> = {
  fun: 'Parcours',
  matchtrack: 'MatchTrack',
  watch: 'Surveillance',
  technical: 'Bases & jonctions',
  standalone: 'Autonomes',
};

// ------------------------------------------------ catalogue plein format

export interface CatalogApi {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  redraw(): void;
  setThumb(id: string): void;
}

export function initCatalog(store: Store, onAdd: (type: string) => void, onVisibility: (open: boolean) => void): CatalogApi {
  const panel = document.getElementById('catalog')!;
  const grid = document.getElementById('catalog-grid')!;
  const tabs = document.getElementById('cat-tabs')!;
  const search = document.getElementById('search') as HTMLInputElement;
  const fit = document.getElementById('fit-site') as HTMLInputElement;
  document.querySelector('.search-ico')!.innerHTML = icon('search', 16);
  const closeBtn = document.getElementById('catalog-close')!;
  closeBtn.innerHTML = icon('x', 18);
  let cat: Category | 'all' = 'all';

  const fits = (s: ModuleSpec) => {
    const lim = AUDIENCE_LIMITS[store.project.audience];
    if (store.project.site.kind === 'pool' && s.category === 'watch') return false; // pas de tour de garde en piscine
    return s.depth <= store.project.site.depth && (s.role === 'watch' || (s.H <= lim.maxH && s.diff <= lim.maxDiff));
  };

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const list = MODULES.filter((s) => !s.disabled && canUseModule(s.id)).filter((s) => !q || s.name.toLowerCase().includes(q) || s.desc.toLowerCase().includes(q)).filter((s) => !fit.checked || fits(s));
    tabs.innerHTML = '';
    const cats: (Category | 'all')[] = ['all', ...(Object.keys(CATEGORY_LABELS) as Category[])];
    for (const c of cats) {
      const n = c === 'all' ? list.length : list.filter((s) => s.category === c).length;
      if (!n && cat !== c) continue; // famille sans module à proposer
      const b = h(`<button class="cat-tab ${cat === c ? 'on' : ''}">${c === 'all' ? 'Tous' : SHORT_CAT[c]}<small>${n}</small></button>`);
      b.onclick = () => {
        cat = c;
        draw();
      };
      tabs.appendChild(b);
    }
    grid.innerHTML = '';
    const shown = list.filter((s) => cat === 'all' || s.category === cat).sort((a, b) => a.name.localeCompare(b.name));
    const sheet = (s: ModuleSpec): SheetOptions => ({ list: shown, hidePrice: !isMax(), onAdd: () => onAdd(s.id), optionsFor: sheet });
    if (!shown.length) grid.appendChild(h(`<div class="empty">Aucun module ne correspond.</div>`));
    for (const s of shown) {
      const card = h(`<button class="card ${fits(s) ? '' : 'unfit'}" draggable="true" data-id="${s.id}" title="${esc(s.desc)}">
          <div class="thumb">${thumbImg(s.id)}</div>
          <div class="body">
            <div class="meta"><span class="name">${esc(s.name)}</span>${level(s.diff)}</div>
            <div class="meta"><span>${sizeOf(s)} · H ${num(s.H)} m</span></div>
          </div>
        </button>`);
      // clic : la fiche du module (3D manipulable) ; glisser-déposer : directement dans la scène
      card.onclick = () => openModuleSheet(s, sheet(s));
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/wibit-module', s.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
        // le catalogue s'efface pour laisser déposer dans la scène
        requestAnimationFrame(() => panel.classList.add('dragging'));
      });
      card.addEventListener('dragend', () => {
        panel.classList.remove('dragging');
        api.close();
      });
      grid.appendChild(card);
    }
  };

  const api: CatalogApi = {
    open() {
      panel.hidden = false;
      draw();
      onVisibility(true);
    },
    close() {
      panel.hidden = true;
      onVisibility(false);
    },
    toggle() {
      if (panel.hidden) api.open();
      else api.close();
    },
    isOpen: () => !panel.hidden,
    redraw: () => !panel.hidden && draw(),
    setThumb(id) {
      const t = grid.querySelector<HTMLElement>(`.card[data-id="${id}"] .thumb`);
      if (t) t.innerHTML = thumbImg(id);
    },
  };
  search.oninput = draw;
  fit.onchange = draw;
  closeBtn.onclick = api.close;
  return api;
}

// ------------------------------------------------ barre rapide

/** Quatre petits modules qui flottent et s'assemblent (décor du bouton « Parc surprise »). */
/** Bulle dont les points de saisie sont des modules. */
const BUBBLE = '<span class="bubble" aria-hidden="true"><i></i><i></i><i></i></span>';
/** Exemples qui défilent doucement sous « Écrivez votre parc », jusqu'au premier clic. */
const SAMPLES = ['un grand toboggan', 'pour 200 personnes', 'BONJOUR sur l’eau', 'encore plus sportif', 'à moins de 300 000 €'];
let sample = 0;
let quiet = false;
/** Le bouton a servi : le texte se pose et la bulle ne bouge plus. */
export const quietSamples = () => void (quiet = true);
const sampleText = () => (quiet ? 'en quelques mots' : SAMPLES[sample]);
export function glideSamples() {
  if (quiet || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const line = () => document.querySelector<HTMLElement>('[data-sample]');
  const soft = { duration: 620, easing: 'cubic-bezier(0.45, 0, 0.3, 1)', fill: 'both' } as const;
  const timer = window.setInterval(async () => {
    if (quiet) return clearInterval(timer);
    const el = line();
    if (document.hidden || !el) return;
    await el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }], soft).finished.catch(() => {});
    if (quiet) return;
    sample = (sample + 1) % SAMPLES.length;
    const now = line();
    if (!now) return;
    now.textContent = sampleText();
    now.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], soft);
  }, 3800);
}

export const BLOCKS = '<span class="blocks" aria-hidden="true"><i></i><i></i><i></i><i></i><u></u></span>';

export function renderHotbar(recent: string[], catalogOpen: boolean, writing: boolean, onAdd: (t: string) => void, onCatalog: () => void) {
  const bar = document.getElementById('hotbar')!;
  bar.innerHTML = '';
  if (!catalogOpen)
    bar.appendChild(
      h(`<div class="gen-duo"><button class="btn-generate" data-action="random" ${tipAttrs('Parc surprise', 'Un parc complet et cohérent, inventé pour votre plan d’eau. Recommencez autant de fois que vous voulez.', 'G', 'top')}>${BLOCKS}<span class="gen-txt"><b>Parc surprise</b><small>en un clic</small></span></button><button class="gen-set" data-action="gen-settings" ${tipAttrs('Sur mesure', 'Public, capacité, ambiance : décrivez votre parc idéal, il se construit tout seul.', '', 'top')}>${icon('settings', 17)}<span>Sur mesure</span></button><button class="btn-write ${writing ? 'on' : ''} ${quiet ? 'quiet' : ''}" aria-pressed="${writing}" data-action="write" ${tipAttrs('Écrivez votre parc', 'Décrivez votre parc, demandez une retouche ou posez une question. Ou écrivez un mot sur l’eau.', '', 'top')}>${BUBBLE}<span class="gen-txt"><b>Écrivez votre parc</b><small data-sample aria-hidden="true">${esc(sampleText())}</small></span></button></div>`),
    );
  const cat = h(`<button class="slot-catalog ${catalogOpen ? 'on' : ''}" ${tipAttrs(catalogOpen ? 'Fermer le catalogue' : 'Ajouter un module', catalogOpen ? '' : 'Ouvre le catalogue : choisissez un module, il se pose dans le parc.', 'C', 'top')}>${icon(catalogOpen ? 'x' : 'plus', 18)}<span>${catalogOpen ? 'Fermer le catalogue' : 'Ajouter un module'}</span></button>`);
  cat.onclick = onCatalog;
  bar.appendChild(cat);
  if (catalogOpen) return;
  if (!recent.length) return;
  bar.appendChild(h(`<span class="vsep"></span>`));
  recent.slice(0, 9).forEach((id, i) => {
    const s = spec(id);
    const b = h(`<button class="slot" ${tipAttrs(s.name, `${sizeOf(s)}. Cliquez pour l’ajouter, ou glissez-le sur l’eau.`, String(i + 1), 'top')}><span class="slot-img">${thumbImg(id) || icon('package', 20)}</span><span class="slot-name">${esc(s.name)}</span></button>`);
    b.onclick = () => onAdd(id);
    b.draggable = true;
    b.addEventListener('dragstart', (e) => e.dataTransfer?.setData('text/wibit-module', id));
    bar.appendChild(b);
  });
}

// ------------------------------------------------ tableau de bord (prix + règles)

let rulesOpen = false;
let detailsOpen = false;
let hudCollapsed = true; // replié par défaut : le prix et la capacité restent visibles

export interface HudHandlers {
  pick: (uids: string[]) => void;
  /** Dossier imprimable du parc (professionnels). */
  report: () => void;
  /** En parler avec un conseiller (visiteurs et comptes ordinaires). */
  quote: () => void;
  /** Demande déjà envoyée pour ce parc. */
  sent: boolean;
  business: () => void;
  fix: () => void;
  /** Placer des marches de remontée là où l'on tombe à l'eau. */
  steps: () => void;
  toggled: () => void;
  publish: () => void;
}

/** Anneau du score (0 à 100). */
const ring = (s: ParkScore) => `<span class="score-ring" style="--p:${s.total}" title="Score du parc : ${s.total}/100"><b>${s.total}</b></span>`;

export function renderHud(store: Store, score: ParkScore, on: HudHandlers) {
  const el = document.getElementById('hud')!;
  const st = store.derived.stats;
  const issues = store.derived.issues;
  const errors = issues.filter((i) => i.level === 'error').length;
  const warnings = issues.filter((i) => i.level === 'warning').length;
  const lvl = !st.modules ? 'info' : errors ? 'error' : warnings ? 'warning' : 'ok';
  const label = !st.modules ? 'Aucun module' : errors ? `${errors} point${errors > 1 ? 's' : ''} à corriger` : warnings ? `Conforme, ${warnings} conseil${warnings > 1 ? 's' : ''}` : 'Parc conforme';
  const again = () => {
    renderHud(store, score, on);
    on.toggled();
  };
  const max = isMax();
  el.hidden = !st.modules; // rien à résumer sur un plan d'eau vide
  // un professionnel garde son dossier ; un visiteur peut en parler à un conseiller
  const talk = max
    ? `<button class="hud-talk" data-a="talk">${icon('file', 15)}<span>Dossier du parc</span></button>`
    : `<button class="hud-talk" data-a="talk" ${on.sent ? 'disabled' : ''}>${icon(on.sent ? 'check' : 'chat', 15)}<span>${on.sent ? 'Demande envoyée' : 'En parler à un conseiller'}</span></button>`;
  const talkGo = max ? on.report : on.quote;
  el.classList.toggle('collapsed', hudCollapsed);
  if (hudCollapsed) {
    el.innerHTML = `<button class="hud-pill" ${tipAttrs('Bilan du parc', 'Le détail, le score et les conseils pour l’améliorer.')}>${ring(score)}<span class="hud-sum"><b>${max ? eur(st.total) : rangeShort(st.total)}</b><small>${st.capacity} personnes · ${st.modules} modules</small></span>${icon('chevron', 16)}</button>
      <div class="hud-foot"><button class="hud-state ${lvl}" data-a="state">${lvl === 'ok' ? icon('check', 14) : `<span class="dot ${lvl}"></span>`}<span>${label}</span></button>${talk}</div>`;
    el.querySelector<HTMLElement>('[data-a=talk]')!.onclick = talkGo;
    el.querySelector<HTMLElement>('[data-a=state]')!.onclick = () => {
      hudCollapsed = false;
      rulesOpen = issues.length > 0;
      again();
    };
    el.querySelector<HTMLElement>('.hud-pill')!.onclick = () => {
      hudCollapsed = false;
      again();
    };
    return;
  }
  el.innerHTML = `
    <div class="hud-total ${max ? '' : 'range'}"><b>${max ? priceText(st.total) : rangeShort(st.total)}</b><span>${max ? 'HT estimé' : 'HT, fourchette indicative'}</span><button class="icon-btn hud-fold" aria-label="Replier le bilan">${icon('chevron', 16)}</button></div>
    <div class="stats">
      <div class="stat"><b>${st.capacity}</b><span>personnes</span></div>
      <div class="stat"><b>${st.modules}</b><span>modules</span></div>
      <div class="stat"><b>${num(st.footprint.w, 0)}×${num(st.footprint.d, 0)}</b><span>mètres</span></div>
    </div>
    <button class="status ${rulesOpen ? 'open' : ''}" data-a="rules"><span class="dot ${lvl}"></span><span class="grow">${label}</span>${issues.length ? icon('chevron', 16) : ''}</button>`;
  if (rulesOpen && issues.length) {
    const order = { error: 0, warning: 1, info: 2 };
    const list = h(`<div class="issue-list"></div>`);
    for (const i of [...issues].sort((a, b) => order[a.level] - order[b.level])) {
      const b = h(`<button class="issue"><span class="dot ${i.level}"></span><span>${esc(i.message)}</span></button>`);
      b.onclick = () => i.uids.length && on.pick(i.uids);
      list.appendChild(b);
    }
    el.appendChild(list);
    if (issues.some((i) => i.rule === 'R16' || i.rule === 'R17')) {
      const f = h(`<div class="hud-fix"><button class="btn">${icon('waves', 15)} Placer les marches</button></div>`);
      f.querySelector('button')!.onclick = on.steps;
      el.appendChild(f);
    }
    if (errors) {
      const f = h(`<div class="hud-fix"><button class="btn">${icon('wrench', 15)} Corriger automatiquement</button></div>`);
      f.querySelector('button')!.onclick = on.fix;
      el.appendChild(f);
    }
  }
  if (st.modules) {
    el.appendChild(
      h(`<div class="score"><div class="score-top">${ring(score)}<div><strong>${esc(score.level)}</strong><span>Score du parc sur 100</span></div></div>
        <div class="score-axes">${(Object.keys(AXIS_LABEL) as Axis[]).map((a) => `<div title="${score.axes[a]} sur 25">${AXIS_LABEL[a]}<i style="--v:${score.axes[a]}"></i></div>`).join('')}</div>
        ${score.tips[0] ? `<p class="score-tip">${esc(score.tips[0].text)}</p>` : ''}</div>`),
    );
    const more = h(`<div class="hud-more"><button class="btn" data-a="biz">${icon('chart', 16)} Rentabilité</button><button class="btn" data-a="pub">${icon('share', 16)} Publier</button></div>`);
    more.querySelector<HTMLElement>('[data-a=biz]')!.onclick = on.business;
    more.querySelector<HTMLElement>('[data-a=pub]')!.onclick = on.publish;
    el.appendChild(more);
    const q = h(`<div class="hud-cta">${talk}</div>`);
    q.querySelector('button')!.onclick = talkGo;
    el.appendChild(q);
  }
  if (max) {
    const det = h(`<button class="link">${detailsOpen ? 'Masquer le détail' : 'Détail du prix'}</button>`);
    det.onclick = () => {
      detailsOpen = !detailsOpen;
      again();
    };
    el.appendChild(det);
  }
  if (detailsOpen && max) {
    const acc = accessoryRows(st);
    el.appendChild(
      h(`<div class="details">
        <div class="row"><span>Modules</span><span>${eur(st.price)}</span></div>
        ${acc.map((r) => `<div class="row"><span>${r.qty} × ${esc(r.name)}</span><span>${eur(r.qty * r.unit)}</span></div>`).join('')}
        <div class="row"><span>Boucles · accès · surveillance</span><span>${st.loops} · ${st.accesses} · ${st.watchPosts}</span></div>
        <div class="note">Prix, capacités et ancrages : estimations de démonstration.</div>
      </div>`),
    );
  }
  el.querySelector<HTMLElement>('.hud-fold')!.onclick = () => {
    hudCollapsed = true;
    again();
  };
  el.querySelector<HTMLElement>('[data-a=rules]')!.onclick = () => {
    rulesOpen = !rulesOpen;
    again();
  };
}
export const foldHud = () => (hudCollapsed = true);
export const hudOpen = () => !hudCollapsed;
/** Bilan déplié, points à corriger visibles. */
export const openCheck = () => ((hudCollapsed = false), (rulesOpen = true));

// ------------------------------------------------ inspecteur (sélection)

export interface InspectorHandlers {
  rotate: (deg: number) => void;
  duplicate: () => void;
  remove: () => void;
  focus: () => void;
}

/** Visuel produit officiel (fiche du catalogue Wibit Sports), pour comparer avec la 3D. */
function officialVisual(id: string): string {
  const r = (REFS.modules as Record<string, { render: string | null; article: string | null; name: string }>)[id];
  if (!r?.render) return '';
  const img = r.render.endsWith('.webp') ? r.render : `${r.render}.webp`;
  return `<details class="official"><summary>Visuel officiel${r.article ? ` · réf. ${esc(r.article)}` : ''}</summary>
    <img src="${esc(img)}" alt="${esc(r.name)}" loading="lazy" referrerpolicy="no-referrer">
    <a class="link" href="${esc(REFS.source)}" target="_blank" rel="noopener">Fiche sur wibitsports.com</a></details>`;
}

export function renderInspector(store: Store, hd: InspectorHandlers) {
  const el = document.getElementById('inspector')!;
  const sel = store.selected();
  el.hidden = sel.length === 0;
  if (!sel.length) return;
  if (sel.length > 1) {
    const price = sel.reduce((a, m) => a + spec(m.type).price, 0);
    el.innerHTML = `<div class="insp-head"><div><b>${sel.length} modules sélectionnés</b><div class="desc">${isMax() ? `${eur(price)} HT · ` : ''}déplacez, pivotez ou dupliquez tout le groupe</div></div></div>`;
  } else {
    const m = sel[0];
    const s = spec(m.type);
    const used = store.derived.graph.usedPorts.get(m.uid)?.size ?? 0;
    const issues = store.derived.issues.filter((i) => i.uids.includes(m.uid) && i.level !== 'info');
    el.innerHTML = `
      <div class="insp-head">${thumbImg(s.id)}<div><b>${esc(s.name)}</b><div class="desc">${esc(s.desc)}</div></div></div>
      <dl class="facts">
        <div><dt>Taille</dt><dd>${sizeOf(s)}</dd></div>
        <div><dt>Hauteur</dt><dd>${num(s.H)} m</dd></div>
        <div><dt>Eau nécessaire</dt><dd>${num(s.depth, 2)} m</dd></div>
        <div><dt>${s.role === 'watch' ? 'Rôle' : 'Capacité'}</dt><dd>${s.role === 'watch' ? 'Surveillance' : `${s.cap} pers.`}</dd></div>
        ${s.ports.length ? `<div><dt>Côtés reliés</dt><dd>${used} sur ${s.ports.length}</dd></div>` : ''}
        ${s.stepUp ? `<div><dt>Marches</dt><dd>${s.steps.length}</dd></div>` : ''}
        ${isMax() ? `<div><dt>Prix HT</dt><dd>${eur(s.price)}</dd></div>` : ''}
        ${s.role === 'watch' && isMax() ? `<div><dt>Portée</dt><dd>${watchRange(s)} m</dd></div><div><dt>Parc visible</dt><dd>${Math.round(coverage(store.project.modules, [m]).ratio * 100)} %</dd></div>` : ''}
      </dl>
      ${s.role === 'watch' && isMax() ? '<div class="note" style="margin-top:6px">Zone verte : eau visible depuis ce poste · rouge : angles morts derrière les modules hauts.</div>' : ''}
      ${issues.length ? `<div class="issue-list">${issues.map((i) => `<div class="issue"><span class="dot ${i.level}"></span><span>${esc(i.message)}</span></div>`).join('')}</div>` : ''}
      ${officialVisual(s.id)}`;
  }
  const actions = h(`<div class="insp-actions">
      <button data-a="l" ${tipAttrs('Pivoter à gauche', 'Un quart de tour. Maj+R tourne de 15°.', 'R', 'top')}>${icon('rotl', 18)}<span>Gauche</span></button>
      <button data-a="r" ${tipAttrs('Pivoter à droite', 'Un quart de tour.', '', 'top')}>${icon('rotr', 18)}<span>Droite</span></button>
      <button data-a="dup" ${tipAttrs('Dupliquer', 'Pose une copie juste à côté.', 'Ctrl+D', 'top')}>${icon('copy', 18)}<span>Dupliquer</span></button>
      <button data-a="focus" ${tipAttrs('Centrer la vue', 'Rapproche la caméra de la sélection.', 'F', 'top')}>${icon('focus', 18)}<span>Centrer</span></button>
      <button data-a="del" class="danger" ${tipAttrs('Supprimer', 'Retire la sélection du parc. Annuler la ramène.', 'Suppr', 'top')}>${icon('trash', 18)}<span>Supprimer</span></button>
    </div>`);
  actions.querySelector<HTMLElement>('[data-a=l]')!.onclick = () => hd.rotate(90);
  actions.querySelector<HTMLElement>('[data-a=r]')!.onclick = () => hd.rotate(-90);
  actions.querySelector<HTMLElement>('[data-a=dup]')!.onclick = hd.duplicate;
  actions.querySelector<HTMLElement>('[data-a=focus]')!.onclick = hd.focus;
  actions.querySelector<HTMLElement>('[data-a=del]')!.onclick = hd.remove;
  el.appendChild(actions);
}

// ------------------------------------------------ plan d'eau & public (panneau latéral)

export function siteFlyout(store: Store, onChange: () => void, gps = true): HTMLElement {
  const { site, audience } = store.project;
  const pool = site.kind === 'pool';
  const el = h(`<div>
    <div class="fields">
      <label class="field">Longueur${pool ? '' : ' (rivage)'}<input type="number" min="${pool ? 8 : 15}" max="400" step="${pool ? 0.5 : 1}" data-k="length" value="${site.length}"></label>
      <label class="field">Largeur<input type="number" min="${pool ? 6 : 15}" max="400" step="${pool ? 0.5 : 1}" data-k="width" value="${site.width}"></label>
      <label class="field">Profondeur<input type="number" min="0.8" max="15" step="0.1" data-k="depth" value="${site.depth}"></label>
      <label class="field">Public<select data-k="audience">${(Object.keys(AUDIENCE_LIMITS) as Audience[]).map((a) => `<option value="${a}" ${a === audience ? 'selected' : ''}>${AUDIENCE_LIMITS[a].label}</option>`).join('')}</select></label>
    </div>
    <div class="note">Dimensions en mètres. ${pool ? 'L’accès se fait depuis la plage dallée en bas de la scène' : 'La plage est en bas de la scène'} ; la ligne orange marque la distance de sécurité de ${String(edgeMarginOf(site)).replace(".", ",")} m aux bords.</div>
    ${pool || !gps ? '' : `    <h3 style="margin-top:20px">Position GPS</h3>
    <div class="fields">
      <label class="field">Latitude (centre)<input type="number" step="0.000001" data-g="lat" value="${site.geo?.lat ?? ''}" placeholder="45.899"></label>
      <label class="field">Longitude (centre)<input type="number" step="0.000001" data-g="lon" value="${site.geo?.lon ?? ''}" placeholder="6.129"></label>
      <label class="field">Azimut du large (°)<input type="number" min="0" max="359" step="1" data-g="bearing" value="${site.geo?.bearing ?? 0}"></label>
      <label class="field">&nbsp;<button class="btn" data-a="locate">Ma position</button></label>
    </div>
    <div class="note">Sert au plan d'ancrage (GPS Garmin, téléphone). Azimut : direction de la plage vers le large, 0° = nord, 90° = est.${site.geo ? ` <a class="link" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${site.geo.lat}&mlon=${site.geo.lon}#map=18/${site.geo.lat}/${site.geo.lon}">Vérifier sur la carte</a>` : ''}</div>`}
  </div>`);
  const setGeo = (geo: { lat: number; lon: number; bearing: number }) => {
    store.update((p) => (p.site = { ...p.site, geo }));
    onChange();
  };
  el.querySelectorAll<HTMLInputElement>('[data-g]').forEach((inp) => {
    inp.onchange = () => {
      const v = (k: string) => Number(el.querySelector<HTMLInputElement>(`[data-g=${k}]`)!.value);
      const lat = v('lat'),
        lon = v('lon');
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return;
      setGeo({ lat: Math.max(-85, Math.min(85, lat)), lon: Math.max(-180, Math.min(180, lon)), bearing: ((v('bearing') % 360) + 360) % 360 });
    };
  });
  el.querySelector<HTMLElement>('[data-a=locate]')?.addEventListener('click', () => {
    navigator.geolocation?.getCurrentPosition(
      (pos) => setGeo({ lat: +pos.coords.latitude.toFixed(6), lon: +pos.coords.longitude.toFixed(6), bearing: store.project.site.geo?.bearing ?? 0 }),
      () => alert('Position indisponible : autorisez la géolocalisation ou saisissez les coordonnées.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
  el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((inp) => {
    inp.onchange = () => {
      const k = inp.dataset.k!;
      store.update((p) => {
        if (k === 'audience') p.audience = inp.value as Audience;
        else {
          const i = inp as HTMLInputElement;
          const v = Math.max(Number(i.min), Math.min(Number(i.max), Number(i.value) || 0));
          // un rivage remodelé suit le changement de dimensions (mise à l'échelle)
          if (p.site.outline && (k === 'length' || k === 'width')) {
            const f = v / ((p.site as any)[k] || v);
            p.site.outline = p.site.outline.map((q) => (k === 'length' ? { x: q.x * f, z: q.z } : { x: q.x, z: q.z * f }));
          }
          (p.site as any)[k] = v;
        }
      });
      onChange();
    };
  });
  return el;
}
