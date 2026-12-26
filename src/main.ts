import { APP_NAME, CLIENT_NAME } from './brand';
import { MODULES, spec } from './catalog/modules';
import { alignedRot, attachTo, findSnap, freeSpot } from './core/snap';
import type { Placed, Project } from './core/types';
import { Store } from './editor/store';
import { naturalOutline } from './core/region';
import { anchorConflicts, computeAnchors } from './core/anchors';
import { followStroke } from './generator/freehand';
import { ACCESSORY_FACTOR, DEFAULT_PARAMS, SHAPE_LABELS, addToPark, extendPark, generatePark, type GenParams } from './generator/generator';
import { addSteps, fixErrors, removeFromPark, replaceInPark, type EditResult } from './generator/edit';
import { answer, matcher, type Command } from './assistant/commands';
import { parkName, randomSeed } from './generator/rng';
import { TEMPLATES, type Template } from './generator/templates';
import { autosave, downloadCSV, downloadJSON, downloadPNG, loadAutosave, parseProject, printReport, projectFromHash, shareLink } from './io/export';
import { AUDIENCE_LIMITS, computeStats, validate } from './rules/validate';
import { renderThumbnails } from './scene/thumbnails';
import { Viewport } from './scene/viewport';
import { PlayMode } from './scene/play';
import { icon } from './ui/icons';
import { exportAnchors, printAnchorPlan } from './io/anchorplan';
import { eur, num } from './io/export';
import { fleetFlyout, resetFleet } from './ui/fleet';
import { funOf, initMessage, messagePlan } from './ui/message';
import { initWrite } from './ui/write';
import { cleanMessage, writeMessage, type Message } from './generator/letters';
import { PRIVACY, account, openAuthDialog, optinField, parksFlyout, type ProjectStats } from './ui/account';
import { googleBox } from './ui/google';
import { headArt, logoMark, wordmark } from './ui/shell';
import { initTracking, track } from './io/track';
import { initAssistant } from './assistant/chat';
import { DECOR, defaultPoolDecor } from './scene/decor';
import { isOffshore, moveParkToStart, snapToShore } from './editor/flag';
import { loadRecent, modeOf, pushRecent as pushRecentPark, thumbnail } from './io/recent';
import { applyOverrides } from './catalog/modules';
import { BLOCKS, esc, h, initCatalog, moduleArt, showArt, renderHotbar, writeSamples, renderHud, renderInspector, siteFlyout, thumbs, foldHud, hudOpen, openCheck } from './ui/panels';
import { helpFlyout, initTips, offerTour, renderHint, runTour, tipAttrs, tourOffered, type HelpTopic, type HintDo, type Stop } from './ui/guide';
import { hintFor } from './core/hints';
import { rangeShort } from './core/edition';
import { planSvg } from './gallery/plan';
import { hideFound, inviteToKeep, showFound } from './ui/found';
import { parkScore, type ParkScore } from './core/score';
import { isMax, previewing, priceText, setPreview } from './ui/access';
import { initAtelier } from './ui/atelier';
import { openBusiness } from './ui/business';
import { openPublish } from './ui/publish';

const store = new Store();
const viewport = new Viewport(document.getElementById('viewport')!, store);
const onThumb = (id: string, url: string) => {
  thumbs.set(id, url);
  catalog.setThumb(id);
  showArt(id);
  // rafraîchie si la barre montre ce module, y compris quand elle reprend ceux du parc affiché
  if (quickModules().includes(id)) refreshHotbar();
};
// accès console pour démonstration / tests automatisés
(window as any).__app = { store, viewport };
// réglages du générateur par défaut : aucune option imposée (ni boucle InfinityLoop, ni grand toboggan, ni modules autonomes)
let genParams: GenParams = { ...DEFAULT_PARAMS, loop: false, bigSlide: false, standalones: false, course: false, seed: randomSeed() };
const play = new PlayMode(viewport, store);
(window as any).__app.play = play;
function startPlay() {
  store.select([]);
  catalog.close();
  closeFlyout();
  if (!play.start()) toast('Construisez ou générez d’abord un parc.');
  else track('play');
}

/** Résumé chiffré envoyé avec chaque enregistrement (suivi commercial). */
function projectStats(): ProjectStats {
  const { stats, issues } = store.derived;
  const types: Record<string, number> = {};
  for (const m of store.project.modules) types[m.type] = (types[m.type] ?? 0) + 1;
  return {
    modules: stats.modules,
    capacity: stats.capacity,
    total: stats.total,
    errors: issues.filter((i) => i.level === 'error').length,
    warnings: issues.filter((i) => i.level === 'warning').length,
    types,
    kind: store.project.site.kind === 'pool' ? 'pool' : 'lake',
  };
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
document.title = APP_NAME;
const refreshBrand = () => {
  $('#brand-name').innerHTML = `${wordmark}<small>${CLIENT_NAME}</small>`;
  $('#brand-name').title = `${APP_NAME}, distribué par ${CLIENT_NAME}`;
  document.body.classList.toggle('ranged', !isMax());
};
refreshBrand();
$('.brand-mark').innerHTML = logoMark;
// le logo ramène au choix du terrain (bac à sable, piscine, vrai terrain) ; le parc affiché reste en place tant qu'on ne choisit rien
{
  const brand = $('.brand');
  brand.setAttribute('role', 'button');
  brand.tabIndex = 0;
  brand.title = 'Choisir un terrain : bac à sable, piscine ou vrai terrain';
  const go = () => openStartDialog();
  brand.addEventListener('click', go);
  brand.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go()));
}

// ------------------------------------------------ notifications

let toastTimer = 0;
function toast(msg: string, ms = 3400) {
  const t = $('#toast');
  // « Ctrl+Z pour annuler » devient un vrai bouton
  const undo = /\s*(?:—|·|\.)?\s*Ctrl\+Z pour (annuler|revenir)\.?/;
  const m = undo.exec(msg);
  t.textContent = msg.replace(undo, '');
  if (m) {
    const b = h(`<button class="toast-undo">${m[1] === 'annuler' ? 'Annuler' : 'Revenir en arrière'}</button>`);
    b.onclick = () => {
      rewind('undo');
      t.hidden = true;
    };
    t.appendChild(b);
    ms = Math.max(ms, 6000);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}

// ------------------------------------------------ modules récents (barre rapide)

const RECENT_KEY = 'parkcraft:recent';
let recent: string[] = [];
try {
  recent = (JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]).filter((id) => MODULES.some((m) => m.id === id));
} catch {
  recent = [];
}
function pushRecent(type: string) {
  recent = [type, ...recent.filter((t) => t !== type)].slice(0, 9);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    /* stockage indisponible */
  }
}

// ------------------------------------------------ opérations d'édition

function addModule(type: string, at?: { x: number; z: number }) {
  const { project } = store;
  const s = spec(type);
  let tf: { x: number; z: number; rot: number } | null = null;
  const sel = store.selected();
  if (!at && sel.length === 1 && s.ports.length) tf = attachTo(type, sel[0], project.modules, project.site);
  if (!tf) {
    const c = at ?? viewport.centerOfView();
    tf = at ? { x: at.x, z: at.z, rot: alignedRot(at.x, at.z, project.modules) } : freeSpot(type, c.x, c.z, project.modules, project.site);
    const snap = findSnap({ uid: '_', type, ...tf }, project.modules);
    if (snap) tf = snap;
  }
  const uid = store.newUid();
  const placed: Placed = { uid, type, ...tf };
  pushRecent(type);
  if (catalog.isOpen()) catalog.close();
  store.update((p) => p.modules.push(placed));
  store.select([uid]);
}

function rotateSelection(deg: number) {
  const sel = store.selected();
  if (!sel.length) return;
  const a = (deg * Math.PI) / 180;
  const cx = sel.reduce((s, m) => s + m.x, 0) / sel.length;
  const cz = sel.reduce((s, m) => s + m.z, 0) / sel.length;
  store.update((p) => {
    for (const m of p.modules) {
      if (!store.selection.has(m.uid)) continue;
      // rotation autour du centre de la sélection (même convention que three.js)
      const dx = m.x - cx,
        dz = m.z - cz;
      m.x = cx + dx * Math.cos(a) + dz * Math.sin(a);
      m.z = cz - dx * Math.sin(a) + dz * Math.cos(a);
      m.rot += a;
    }
  });
}

function duplicateSelection() {
  const sel = store.selected();
  if (!sel.length) return;
  const copies = sel.map((m) => ({ ...m, uid: store.newUid(), x: m.x + 2, z: m.z + 2 }));
  store.update((p) => p.modules.push(...copies));
  store.select(copies.map((c) => c.uid));
}

function deleteSelection() {
  if (!store.selection.size) return;
  store.update((p) => {
    p.modules = p.modules.filter((m) => !store.selection.has(m.uid));
  });
  store.select([]);
}

function nudge(dx: number, dz: number) {
  if (!store.selection.size) return;
  store.update((p) => {
    for (const m of p.modules)
      if (store.selection.has(m.uid)) {
        m.x += dx;
        m.z += dz;
      }
  });
}

// ------------------------------------------------ génération

function runGenerator(params: GenParams, opts: { site?: Project['site']; name?: string } = {}) {
  const site = opts.site ?? store.project.site;
  // départ du parc : drapeau posé sur la berge (s'il y en a un)
  const res = generatePark(site, { ...params, start: site.start });
  const had = store.project.modules.length > 0;
  if (!res.modules.length) {
    toast(res.log[0] ?? 'Génération impossible sur ce plan d’eau.');
    return;
  }
  remixOf = null;
  // un autre parc : il ne remplace pas celui du compte, et n'a pas encore été montré à un conseiller
  if (had) before = { key: JSON.stringify(store.project.modules), id: account.currentParkId, quoted };
  account.currentParkId = null;
  quoted = false;
  const decor = site.kind === store.project.site.kind && site.length === store.project.site.length && site.width === store.project.site.width ? store.project.decor : undefined;
  store.setProject({ ...store.project, name: opts.name ?? parkName(params.seed), site, audience: params.audience, modules: res.modules, decor });
  viewport.frameAll();
  track(opts.name ? 'template' : 'generate', { seed: params.seed, capacity: params.capacity, budget: params.budget ?? 0, modules: res.modules.length });
  if (!opts.name) rememberGeneration();
  const st = store.derived.stats;
  // composition du parc, telle que le générateur l'a pensée (secteurs, ligne de vitesse, repos)
  const moods = (res.log.find((l) => l.startsWith('Secteurs :')) ?? '').slice(11).replace(/ \(niveau \d\)|\.$/g, '').split(', ').filter(Boolean);
  made++;
  viewport.playIntro();
  $('#toast').hidden = true;
  foundPark = JSON.stringify(store.project.modules);
  showFound(
    { name: store.project.name, modules: st.modules, capacity: st.capacity, moods: moods.map((m) => m[0].toUpperCase() + m.slice(1)).slice(0, 4), loggedIn: account.loggedIn, back: had },
    {
      again: surprise,
      keep: () => {
        hideFound();
        actions.save($('#save-state'));
      },
      visit: startPlay,
      back: () => {
        hideFound();
        store.undo();
        viewport.frameAll();
      },
      // la carte s'est effacée d'elle-même : la personne regarde son parc, après plusieurs essais
      expired: () => made >= 3 && invite('tries'),
    },
  );
  if (params.shape && res.log[0]?.startsWith('Forme')) toast(res.log[0], 6000);
}

/** Parc de la galerie dont le projet affiché est parti (repris à la publication). */
let remixOf: number | null = null;

let decorSeq = 0;
const decorUid = () => `d${Date.now().toString(36)}${++decorSeq}`;

const templateSite = (t: Template): Project['site'] => ({ ...t.site, outline: naturalOutline(t.site.length, t.site.width, t.site.length + t.site.width) });
/** Petit plan de chaque modèle, calculé une fois, l'un après l'autre, sans retarder l'ouverture du panneau. */
const tplPlans = new Map<string, string>();
let tplQueue: Promise<void> = Promise.resolve();
function templatePlan(t: Template, site: Project['site'], el: HTMLElement) {
  const key = `${t.id}|${site.length}|${site.width}|${JSON.stringify(site.outline ?? '')}|${JSON.stringify(site.start ?? '')}`;
  const put = () => (el.innerHTML = tplPlans.get(key)!);
  if (tplPlans.has(key)) return void put();
  tplQueue = tplQueue.then(async () => {
    await new Promise((r) => setTimeout(r, 30));
    if (!el.isConnected) return;
    if (!tplPlans.has(key)) tplPlans.set(key, planSvg(generatePark(site, { ...t.params, start: site.start }).modules.map((m) => [m.type, m.x, m.z, m.rot])));
    put();
  });
}

/** Garde la génération affichée parmi les 3 dernières (avec une miniature), après rendu de la scène. */
function rememberGeneration() {
  const project = structuredClone(store.project);
  const st = store.derived.stats;
  requestAnimationFrame(() =>
    requestAnimationFrame(async () => {
      const thumb = await thumbnail(viewport.screenshot());
      pushRecentPark({ at: Date.now(), name: project.name, modules: st.modules, capacity: st.capacity, total: st.total, thumb, project });
      if (flyout === 'templates') (flyout = null), openFlyout('templates');
    }),
  );
}

/** Nouvelle disposition avec exactement les modules du parc affiché (aucun achat). Renvoie un compte rendu. */
function variantSameModules(): string[] {
  if (!isMax()) return ['Je ne sais pas recomposer ce parc avec exactement les mêmes modules. « Parc surprise » vous propose d’autres idées.'];
  const mods = store.project.modules;
  if (!mods.length) return ['Aucun parc affiché : générez ou ouvrez d’abord un parc.'];
  const stock: Record<string, number> = {};
  for (const m of mods) stock[m.type] = (stock[m.type] ?? 0) + 1;
  const before = store.derived.stats;
  // réseau de boucles dimensionné sur la capacité actuelle ; plusieurs tirages, on garde le plus maillé
  let r: ReturnType<typeof generatePark> | null = null;
  let best = -Infinity;
  for (let k = 0; k < 3; k++) {
    const res = generatePark(store.project.site, { ...genParams, audience: store.project.audience, capacity: before.capacity, stock, budget: 0, start: store.project.site.start, network: true, seed: randomSeed() }, 8);
    if (!res.modules.length) continue;
    const loops = computeStats({ ...store.project, modules: res.modules }).loops;
    const score = Math.min(loops, 4) * 10 + (res.stockUsed ?? 0) * 0.5 - (res.score > 900 ? 100 : 0);
    if (score > best) (best = score), (r = res);
  }
  if (!r) return ['Pas d’autre disposition possible avec ces modules sur ce plan d’eau.'];
  store.update((p) => (p.modules = r.modules.map((m) => ({ ...m, uid: store.newUid() }))));
  viewport.frameAll();
  rememberGeneration();
  track('variant_same', { modules: r.modules.length });
  const st = store.derived.stats;
  return [
    `Nouvelle disposition avec vos modules : ${r.stockUsed ?? r.modules.length} sur ${mods.length} réutilisés, aucun achat${(r.stockUsed ?? mods.length) < mods.length ? ' (les autres restent en stock)' : ''}.`,
    `${st.modules} modules, ${st.capacity} personnes (avant : ${before.capacity})${st.loops ? `, ${st.loops} boucle${st.loops > 1 ? 's' : ''}` : ''}. Ctrl+Z pour revenir.`,
  ];
}

/** Agrandit le parc affiché dans la limite d'un budget supplémentaire (HT, produits à prévoir compris). */
function extendWithBudget(budget: number): string[] {
  const mods = store.project.modules;
  if (!mods.length) return ['Aucun parc affiché : générez ou ouvrez d’abord un parc.'];
  const before = store.derived.stats;
  const r = extendPark(store.project.site, mods, { ...genParams, audience: store.project.audience, budget, seed: randomSeed() }, 8);
  if (!r || !r.modules.length) return [`Avec ${eur(budget)} de plus, je ne trouve pas de module à raccorder sans enfreindre les règles (place, profondeur, public).`];
  // sans chiffrage détaillé : on montre ce que ce budget permettrait, sans le poser
  if (!isMax()) {
    track('extend_budget', { budget, modules: r.modules.length, preview: true });
    const cap = r.modules.reduce((a, m) => a + (spec(m.type).role === 'watch' ? 0 : spec(m.type).cap), 0);
    return [
      `Avec ${eur(budget)} de plus, votre parc gagnerait ${r.modules.length} module${r.modules.length > 1 ? 's' : ''} et ${cap} places : ${[...new Set(r.modules.map((m) => spec(m.type).name))].slice(0, 4).join(', ')}.`,
      'Envie d’aller plus loin ? Un conseiller peut les raccorder à votre parc avec vous.',
    ];
  }
  const added = r.modules.map((m) => ({ ...m, uid: store.newUid() }));
  store.update((p) => (p.modules = [...p.modules, ...added]));
  store.select(added.map((m) => m.uid));
  viewport.focusSelection();
  track('extend_budget', { budget, modules: added.length });
  const st = store.derived.stats;
  const names = [...new Set(added.map((m) => spec(m.type).name))].slice(0, 5).join(', ');
  return [
    `Avec ${eur(budget)} de plus : ${added.length} module${added.length > 1 ? 's' : ''} ajouté${added.length > 1 ? 's' : ''} (${names}) pour environ ${eur(r.spent * ACCESSORY_FACTOR)} HT.`,
    `Le parc passe à ${st.modules} modules, ${st.capacity} personnes (+${st.capacity - before.capacity}) et ${eur(st.total)} HT. Les ajouts sont sélectionnés : Ctrl+Z pour annuler, ou redemandez pour une autre proposition.`,
  ];
}

function randomPark() {
  genParams = { ...genParams, audience: store.project.audience, seed: randomSeed() };
  runGenerator(genParams);
}

/** Parc affiché avant la dernière génération : son lien avec le compte revient avec lui si l'on annule. */
let before: { key: string; id: number | null; quoted: boolean } | null = null;

/** Le parc que présente la carte : elle s'efface dès que l'on y touche. */
let foundPark: string | null = null;
/** Parcs proposés depuis l'ouverture de la page. */
let made = 0;

/** Bouton « Parc surprise » : il s'anime pendant que le parc se calcule. */
let inventing = false;
function surprise() {
  if (inventing) return;
  inventing = true;
  const btns = document.querySelectorAll('.btn-generate, .tool.gen');
  btns.forEach((b) => b.classList.add('busy'));
  setTimeout(() => {
    try {
      randomPark();
    } finally {
      inventing = false;
      btns.forEach((b) => b.classList.remove('busy'));
    }
  }, 260);
}

/** Annuler ou rétablir ; la vue suit quand c'est un tout autre parc qui revient (mot sur l'eau, génération…). */
function rewind(way: 'undo' | 'redo') {
  const before = new Set(store.project.modules.map((m) => m.uid));
  store[way]();
  const after = store.project.modules;
  if (after.length && before.size && !after.some((m) => before.has(m.uid))) viewport.frameAll();
}

/** Le parc est centré dans ce que la colonne d'outils et le panneau « Écrivez votre parc » laissent visible. */
const recentre = () => viewport.setAside((innerWidth > 760 ? 88 : 0) + (write.isOpen() && innerWidth > 960 ? 396 : 0));
/** Panneau « Écrivez votre parc » : une demande, ou un mot en modules, lisible vu du ciel. */
const write = initWrite({
  show: (tab) => (tab === 'ask' ? assistant.shown() : word.shown()),
  toggled: () => {
    recentre();
    if (write.isOpen()) {
      closeFlyout();
      catalog.close();
    }
    refreshRail();
    refreshHotbar();
  },
});
recentre();
addEventListener('resize', recentre);
/** Atelier : réaménager un parc existant (version complète). */
const atelier = initAtelier({
  project: () => store.project,
  parkId: () => account.currentParkId,
  uid: () => store.newUid(),
  toast,
  show: (project, id) => {
    remixOf = null;
    before = null;
    hideFound();
    closeFlyout();
    write.close();
    catalog.close();
    account.currentParkId = id;
    quoted = false;
    store.setProject(project);
    viewport.frameAll(true);
  },
});
const word = initMessage(write.word, { site: () => store.project.site, audience: () => store.project.audience, modules: () => store.project.modules, write: putMessage });
/** Ouvre l'onglet du mot sur l'eau, avec un texte déjà proposé. */
function openWord(text: string) {
  write.open('word');
  word.shown(text);
}
function putMessage(m: Message, mode: 'new' | 'add', text: string) {
  const { project } = store;
  const had = project.modules.length > 0;
  const add = mode === 'add' && had;
  // plan d'eau agrandi : le parc en place suit le rivage
  const shift = (m.site.width - project.site.width) / 2;
  const keep = add ? project.modules.map((x) => ({ ...x, z: x.z + shift })) : [];
  const written = m.modules.map((x) => ({ ...x, uid: store.newUid() }));
  hideFound();
  if (add) {
    store.setProject({ ...project, site: m.site, modules: [...keep, ...written] });
    store.select(written.map((x) => x.uid));
  } else {
    remixOf = null;
    if (had) before = { key: JSON.stringify(project.modules), id: account.currentParkId, quoted };
    account.currentParkId = null;
    quoted = false;
    store.setProject({ ...project, name: cleanMessage(text).lines.join(' ').slice(0, 60), site: m.site, modules: written, decor: m.enlarged ? undefined : project.decor });
  }
  closeFlyout();
  write.close();
  viewport.frameAll(true);
  viewport.playIntro();
  track('message', { letters: m.letters, modules: written.length, mode });
  toast(add ? 'Le message est sélectionné : glissez-le pour le déplacer d’un bloc.' : had ? 'Votre message est sur l’eau. Ctrl+Z pour revenir.' : 'Votre message est sur l’eau.', 6000);
}

function openGeneratorDialog() {
  const dlg = $<HTMLDialogElement>('#gen-dialog');
  const max = isMax();
  const p = { ...genParams, audience: store.project.audience, ...(max ? {} : { shape: undefined, budget: 0, course: false }) };
  const seg = (k: string, opts: [string, string][], cur: string) =>
    `<div class="seg" data-seg="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const option = (k: keyof GenParams, art: string, label: string, text: string) =>
    `<label class="option ${p[k] ? 'on' : ''}"><input type="checkbox" data-k="${k}" ${p[k] ? 'checked' : ''}>${moduleArt(art)}<span><b>${label}</b><small>${text}</small></span></label>`;
  // une petite scène (scripts/people/publics.ts) et quelques mots par public
  const who: Record<GenParams['audience'], [string, string]> = {
    kids: ['/publics/kids.webp', 'De 6 à 12 ans'],
    family: ['/publics/family.webp', 'Parents et enfants'],
    sport: ['/publics/sport.webp', 'Ados et adultes'],
    mixed: ['/publics/mixed.webp', 'Tous les âges'],
  };
  const audiences = Object.keys(AUDIENCE_LIMITS) as GenParams['audience'][];
  dlg.innerHTML = `
    <div class="dlg-head"><h2>Un parc sur mesure</h2><p>Dites-nous pour qui et pour combien de monde&nbsp;: le parc se construit tout seul.</p>${headArt('slope', 'guard', 'trampoline')}</div>
    <div class="dlg-body">
      <section><h3>Pour qui ?</h3><div class="pick" data-seg="audience">${audiences.map((a) => `<button type="button" data-v="${a}" class="${a === p.audience ? 'on' : ''}" aria-pressed="${a === p.audience}"><span class="pool"><img src="${who[a][0]}" alt="" width="480" height="330"></span><b>${AUDIENCE_LIMITS[a].label.split(' (')[0]}</b><small>${who[a][1]}</small></button>`).join('')}</div></section>
      ${max ? `<label class="field full">Forme du parc${seg('shape', [['', 'Libre'], ...(Object.entries(SHAPE_LABELS) as [string, string][])], p.shape ?? '')}</label>` : ''}
      <section><div class="size-head"><h3>Combien de personnes en même temps ?</h3><output data-a="size"></output></div>
        <div class="crowd" aria-hidden="true">${'<i></i>'.repeat(25)}</div>
        <input class="water-range" type="range" min="15" max="250" step="5" data-k="capacity" value="${p.capacity}" aria-label="Nombre de personnes en même temps"></section>
      ${max ? `<label class="field full">Intensité<div class="range-row"><input type="range" min="1" max="5" step="1" data-k="intensity" value="${p.intensity}"><output>${p.intensity}</output></div></label>
      <label class="field full">Budget maximum (HT, produits à prévoir inclus)<div class="range-row"><input type="range" min="0" max="1000000" step="10000" data-k="budget" value="${p.budget ?? 0}"><output>${p.budget ? eur(p.budget) : 'Sans limite'}</output></div></label>` : ''}
      <section><h3>Un petit plus ?</h3><div class="options">${option('bigSlide', 'slope', 'Un grand toboggan', 'Pour finir le parcours en beauté')}${max ? option('loop', 'curve', 'Boucle InfinityLoop', 'On tourne sans s’arrêter') + option('standalones', 'saturn', 'Modules autonomes', 'À l’écart du parcours') : ''}</div></section>
      ${max ? `<label class="field full">Variante (la même redonne toujours le même parc)<input data-k="seed" value="${esc(p.seed)}"></label>` : ''}
    </div>
    <div class="dlg-foot"><span class="where">Sur votre ${store.project.site.kind === 'pool' ? 'bassin' : 'plan d’eau'} de ${num(store.project.site.length)} × ${num(store.project.site.width)} m</span><button class="btn" data-a="cancel">Annuler</button>${max ? '<button class="btn" data-a="reseed">Autre variante</button>' : ''}<button class="btn-generate" data-a="go">${BLOCKS}<span>Créer mon parc</span></button></div>`;
  const size = () => {
    const c = p.capacity;
    dlg.querySelector('[data-a=size]')!.innerHTML = `<b>${c}</b> · ${c < 50 ? 'petit parc' : c < 120 ? 'parc moyen' : c < 190 ? 'grand parc' : 'très grand parc'}`;
    dlg.querySelectorAll('.crowd i').forEach((x, i) => x.classList.toggle('in', i < Math.round(c / 10)));
    dlg.querySelector<HTMLElement>('.water-range')!.style.setProperty('--v', `${((c - 15) / 235) * 100}%`);
  };
  size();
  dlg.querySelectorAll<HTMLElement>('[data-seg]').forEach((g) =>
    g.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.onclick = () => {
        g.querySelectorAll('button').forEach((x) => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        (p as any)[g.dataset.seg!] = b.dataset.v || undefined;
      };
    }),
  );
  dlg.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((r) => {
    r.oninput = () => {
      const v = Number(r.value);
      if (r.dataset.k === 'capacity') {
        p.capacity = v;
        return size();
      }
      (r.nextElementSibling as HTMLOutputElement).value = r.dataset.k === 'budget' ? (v ? eur(v) : 'Sans limite') : r.value;
      (p as any)[r.dataset.k!] = v;
    };
  });
  dlg.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((c) => {
    c.onchange = () => {
      (p as any)[c.dataset.k!] = c.checked;
      c.closest('.option')!.classList.toggle('on', c.checked);
    };
  });
  const seedIn = dlg.querySelector<HTMLInputElement>('[data-k=seed]');
  if (seedIn) {
    seedIn.oninput = () => (p.seed = seedIn.value || 'parc');
    dlg.querySelector<HTMLElement>('[data-a=reseed]')!.onclick = () => {
      p.seed = randomSeed();
      seedIn.value = p.seed;
    };
  } else p.seed = randomSeed();
  dlg.querySelector<HTMLElement>('[data-a=cancel]')!.onclick = () => dlg.close();
  dlg.querySelector<HTMLElement>('[data-a=go]')!.onclick = () => {
    genParams = { ...p };
    dlg.close();
    store.update((pr) => (pr.audience = p.audience), false);
    runGenerator(genParams);
  };
  dlg.showModal();
  dlg.querySelector<HTMLElement>('.pick .on')?.focus();
}

/** Bassins de piscine proposés : [longueur, largeur, libellé]. */
const POOL_SIZES: [number, number, string][] = [
  [25, 12.5, '25 × 12,5 m'],
  [25, 15, '25 × 15 m'],
  [50, 25, '50 × 25 m'],
];
const SANDBOX: [number, number] = [220, 140];

/**
 * Créer un projet : trois cartes (bac à sable, piscine, vrai terrain) ; chacune démarre avec un
 * parc généré, prêt à ajuster. En dessous : connexion (ou accès à « Mes parcs ») et description par écrit.
 */
function openStartDialog() {
  const dlg = $<HTMLDialogElement>('#start-dialog');
  let pool = 0;
  dlg.innerHTML = `
    ${store.project.modules.length ? `<button class="icon-btn dlg-x" data-a="close" aria-label="Fermer et garder mon parc">${icon('x', 18)}</button>` : ''}
    <div class="dlg-head">${isMax() ? `<h2>Créer un projet</h2><p>Choisissez votre terrain : un parc est proposé tout de suite, vous l'ajustez ensuite librement.</p>` : `<h2>Dessinez votre parc aquatique</h2><p>Choisissez un plan d’eau&nbsp;: votre premier parc apparaît tout de suite. À vous de le transformer, de le voir vivre et de le partager.</p>`}${headArt('tower', 'dome', 'slope')}</div>
    <div class="dlg-body start">
      <div class="mode-cards">
        <div class="mode-card">
          <b>Bac à sable</b><img class="mode-img" src="/start/sandbox.jpg" alt="" loading="lazy"><span>Un lac imaginaire pour composer librement et tester des idées.</span>
          <button class="btn primary" data-go="sandbox">Commencer</button>
        </div>
        <div class="mode-card">
          <b>Piscine</b><img class="mode-img" src="/start/pool.jpg" alt="" loading="lazy"><span>Un bassin carrelé aux dimensions de votre piscine.</span>
          <div class="seg pool-sizes">${POOL_SIZES.map(([, , l], i) => `<button type="button" data-p="${i}" class="${i === pool ? 'on' : ''}">${l}</button>`).join('')}</div>
          <button class="btn primary" data-go="pool">Commencer</button>
        </div>
        <div class="mode-card">
          <b>Vrai terrain</b><img class="mode-img" src="/start/real.jpg" alt="" loading="lazy"><span>Votre lac sur la carte, par adresse ou géolocalisation : on reprend sa vraie forme.</span>
          <button class="btn primary" data-go="real">Trouver mon site</button>
        </div>
      </div>
      <div class="start-foot">
        ${
          account.loggedIn
            ? `<span>Connecté : ${esc(account.user!.email)}</span><button class="btn" data-a="parks">${icon('cloud', 16)} Ouvrir un de mes parcs</button>`
            : `<span>Déjà un compte ?</span><button class="btn" data-a="login">${icon('user', 16)} Se connecter</button>`
        }
        <button class="link-btn" data-a="ask">Décrire mon projet par écrit</button>
        <a class="link-btn" href="/galerie">S’inspirer de la galerie</a>
      </div>
    </div>`;
  dlg.querySelector<HTMLElement>('[data-a=close]')?.addEventListener('click', () => dlg.close());
  dlg.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => {
    b.onclick = () => {
      pool = Number(b.dataset.p);
      dlg.querySelectorAll('[data-p]').forEach((x) => x.classList.toggle('on', x === b));
    };
  });
  const start = (site: Project['site'], params: Partial<GenParams>) => {
    dlg.close();
    genParams = { ...genParams, audience: store.project.audience, ...params, seed: randomSeed() };
    runGenerator(genParams, { site });
    if (site.kind === 'pool') store.update((p) => (p.decor = defaultPoolDecor(p.site, decorUid)), false);
    account.currentParkId = null; // nouveau projet : il ne remplace pas le parc ouvert dans le compte
    quoted = false;
    if (!tourOffered() && innerWidth >= 900) {
      hideFound();
      offerTour(startTour);
    }
  };
  const go = (mode: string) => {
    track('start_mode', { mode });
    if (mode === 'sandbox') {
      const [L, W] = SANDBOX;
      start({ length: L, width: W, depth: 3.5, outline: naturalOutline(L, W) }, { capacity: 80 });
    } else if (mode === 'pool') {
      const [L, W] = POOL_SIZES[pool];
      start({ length: L, width: W, depth: 2, kind: 'pool' }, { capacity: Math.max(15, Math.min(90, Math.round((L * W) / 14))) });
    } else {
      dlg.close();
      void openRealSite(() => {
        genParams = { ...genParams, audience: store.project.audience, capacity: 80, course: false, seed: randomSeed() };
        account.currentParkId = null;
        quoted = false;
        runGenerator(genParams);
      });
    }
  };
  dlg.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go!)));
  dlg.querySelector<HTMLElement>('[data-a=ask]')!.onclick = () => {
    dlg.close();
    viewport.frameAll();
    write.open('ask');
  };
  dlg.querySelector<HTMLElement>('[data-a=parks]')?.addEventListener('click', () => {
    dlg.close();
    flyout = null;
    openFlyout('parks');
  });
  dlg.querySelector<HTMLElement>('[data-a=login]')?.addEventListener('click', () => {
    dlg.close();
    openAuthDialog(
      async () => {
        refreshUserBtn();
        toast(`Connecté : ${account.user!.email}`);
        if (await openParkFromUrl()) return;
        openStartDialog();
      },
      { onCancel: openStartDialog },
    );
  });
  dlg.showModal();
}

/** Carte : adresse ou point -> contour réel du plan d'eau (décor 3D stylisé). `then` : suite (ex. générer). */
async function openRealSite(then?: () => void) {
  const { openSiteMap } = await import('./ui/sitemap');
  openSiteMap({
    current: store.project.site,
    toast,
    onCancel: then ? openStartDialog : undefined,
    onApply: (site, label) => {
      store.update((p) => {
        p.site = site;
        if (p.name === 'Nouveau parc') p.name = `Parc — ${label.split(',')[0]}`;
      });
      viewport.frameAll(true);
      track('real_site', { label });
      if (then) return then();
      const outside = store.derived.issues.filter((i) => i.rule === 'R02').length;
      toast(outside ? `Site réel chargé : ${outside} module(s) hors de l’eau, à déplacer ou régénérer.` : 'Site réel chargé : générez ou dessinez votre parc sur le vrai plan d’eau.');
    },
  });
}

// ------------------------------------------------ catalogue & barre rapide

const catalog = initCatalog(store, (t) => addModule(t), () => {
  refreshHotbar();
  refreshRail();
});
/** Barre du bas : modules récents ou, si rien n'a encore été posé à la main, ceux du parc affiché. */
function quickModules(): string[] {
  return (recent.length ? recent : [...new Set(store.project.modules.map((m) => m.type))]).slice(0, 9);
}
function refreshHotbar() {
  renderHotbar(quickModules(), catalog.isOpen(), write.isOpen(), (t) => addModule(t), () => {
    closeFlyout();
    catalog.toggle();
  });
}
renderThumbnails(MODULES, onThumb);
writeSamples();

// ------------------------------------------------ outils & panneaux latéraux

type Tool = 'select' | 'hand' | 'pen' | 'shore' | 'flag';
let tool: Tool = 'select';
/** Demande de devis envoyée pour le parc affiché. */
let quoted = false;
let flyout: string | null = null;
let parksTab: 'projects' | 'fleet' = 'projects';

let shoreBar: HTMLElement | null = null;
/** Outils de dessin : absents de l'interface tant qu'ils ne sont pas ouverts au compte. */
const DRAW_TOOLS = new Set<Tool>(['pen', 'shore', 'flag']);
function setTool(t: Tool) {
  if (!isMax() && DRAW_TOOLS.has(t)) return;
  tool = t;
  viewport.setPenMode(t === 'pen');
  viewport.setShoreEdit(t === 'shore');
  viewport.flagMode = t === 'flag';
  viewport.handMode = t === 'hand';
  document.body.classList.toggle('flag-mode', t === 'flag');
  document.body.classList.toggle('hand-mode', t === 'hand');
  shoreBar?.remove();
  shoreBar = null;
  if (t === 'shore') {
    track('shore_edit');
    catalog.close();
    closeFlyout();
    store.select([]);
    viewport.frameAll(true);
    const pool = store.project.site.kind === 'pool';
    shoreBar = h(`<div class="shore-bar glass"><div><b>${pool ? 'Remodeler le bassin' : 'Remodeler le rivage'}</b><span>Glissez les points blancs · cliquez un point jaune pour en ajouter · clic droit pour supprimer</span></div>
      ${pool ? '<button class="btn" data-a="lagoon">Forme lagon</button>' : ''}<button class="btn" data-a="reset">Revenir au rectangle</button><button class="btn primary" data-a="done">Terminer</button></div>`);
    shoreBar.querySelector<HTMLElement>('[data-a=done]')!.onclick = () => setTool('select');
    shoreBar.querySelector<HTMLElement>('[data-a=lagoon]')?.addEventListener('click', () => {
      // piscine lagon : contour arrondi et irrégulier aux dimensions du bassin
      store.update((p) => (p.site = { ...p.site, outline: naturalOutline(p.site.length, p.site.width, 3) }));
      viewport.setShoreEdit(true);
    });
    shoreBar.querySelector<HTMLElement>('[data-a=reset]')!.onclick = () => {
      store.update((p) => (p.site = { ...p.site, outline: undefined }));
      viewport.setShoreEdit(true);
    };
    document.body.appendChild(shoreBar);
  }
  if (t === 'flag') {
    catalog.close();
    closeFlyout();
  }
  if (t === 'pen') {
    catalog.close();
    closeFlyout();
  }
  refreshRail();
}

const LAYERS: [keyof Viewport['opts'], string][] = [
  ['grid', 'Grille'],
  ['ports', 'Points de connexion'],
  ['zones', 'Zones de glisse et de saut'],
  ['steps', 'Marches de remontée'],
  ['swim', 'Distance à la nage jusqu’à une marche'],
  ['anchors', 'Ancrages et câbles'],
  ['buoys', 'Balisage'],
  ['decor', 'Aménagements de piscine (gradins, transats…)'],
  ['watch', 'Zones de surveillance et angles morts'],
];

/** Contrôles de sécurité, dans la barre de gauche de la version complète. */
const RAIL_LAYERS: (keyof Viewport['opts'])[] = ['watch', 'swim', 'anchors'];
function toggleSafety(k: 'watch' | 'swim' | 'anchors') {
  const { modules, site } = store.project;
  const on = !viewport.opts[k];
  if (on && !modules.length) return toast('Posez d’abord quelques modules sur l’eau.');
  if (on && k === 'watch' && !modules.some((m) => spec(m.type).role === 'watch')) return toast('Aucun poste de surveillance dans ce parc : ajoutez-en un pour voir ses angles morts.');
  viewport.opts[k] = on;
  // deux cartes de couleurs superposées seraient illisibles : l'une remplace l'autre
  if (on && k !== 'anchors') viewport.opts[k === 'watch' ? 'swim' : 'watch'] = false;
  viewport.refreshOverlays();
  refreshRail();
  if (!on) return;
  if (k === 'watch') toast('Vert : eau visible depuis un poste. Rouge : angle mort.', 5000);
  else if (k === 'swim') toast('Vert : à côté d’une marche. Orange : plus loin à la nage. Rouge : eau fermée, sans marche.', 5000);
  else {
    const anchors = computeAnchors(modules, site);
    const { crossings } = anchorConflicts(anchors, modules);
    toast(`${anchors.length} ancres, ${crossings ? `${crossings} croisement${crossings > 1 ? 's' : ''} de câbles à reprendre` : 'aucun câble ne se croise'}. En rouge : l’ancre, en blanc : son câble.`, 5000);
  }
}

/** Bandeau d'un panneau : ce qu'on y trouve, et de quoi le fermer. */
function flyoutHead(name: string): HTMLElement | null {
  const { kind, length } = store.project.site;
  const pool = kind === 'pool';
  const heads: Record<string, [string, string, string]> = {
    site: ['waves', pool ? 'Bassin' : 'Plan d’eau', pool ? 'Ses dimensions, votre public, ses abords' : 'Ses dimensions, ou votre vrai lac'],
    templates: ['layout', 'Modèles', pool ? `Idées pour un bassin de ${length >= 40 ? 50 : 25} m` : 'Des parcs pour s’inspirer'],
    layers: ['layers', 'Affichage', 'Les repères visibles sur l’eau'],
    help: ['help', 'Aide', 'Les bons gestes, en deux mots'],
    parks: ['cloud', 'Mes parcs', 'Gardés dans votre espace'],
  };
  if (!heads[name]) return null;
  const [ic, title, sub] = heads[name];
  const head = h(`<div class="fly-head"><span class="badge">${icon(ic, 21)}</span><div><h2>${title}</h2><span>${sub}</span></div><button class="icon-btn" aria-label="Fermer">${icon('x', 17)}</button></div>`);
  head.querySelector('button')!.onclick = closeFlyout;
  return head;
}
function openFlyout(name: string) {
  const el = $('#flyout');
  if (flyout === name) return closeFlyout();
  catalog.close();
  write.close();
  if (viewport.decorEditing) {
    viewport.decorEditing = false;
    viewport.selectDecor(null);
    viewport.refreshOverlays();
  }
  flyout = name;
  el.innerHTML = '';
  const head = flyoutHead(name);
  if (head) el.appendChild(head);
  if (name === 'site' && store.project.site.kind !== 'pool') {
    const real = h(`<button class="btn primary real-btn">${icon('waves', 16)} Choisir mon site réel sur la carte</button>`);
    real.onclick = () => {
      closeFlyout();
      void openRealSite();
    };
    el.appendChild(real);
  }
  if (name === 'site') {
    el.appendChild(siteFlyout(store, () => catalog.redraw(), isMax()));
    if (store.project.site.kind === 'pool') {
    viewport.decorEditing = true;
    viewport.refreshOverlays();
    const deco = h(`<div><h3 style="margin-top:20px">Aménagements</h3><div class="decor-add"></div><div class="note">Visibles pendant que ce panneau est ouvert et pendant la visite filmée, masqués sinon pour ne pas encombrer la conception. Cliquez dessus pour les déplacer, R pour pivoter, Suppr pour retirer. Hors devis.</div></div>`);
    const add = deco.querySelector<HTMLElement>('.decor-add')!;
    for (const [type, d] of Object.entries(DECOR) as [keyof typeof DECOR, (typeof DECOR)[keyof typeof DECOR]][]) {
      const b = h(`<button class="btn">${icon('plus', 15)} ${esc(d.name)}</button>`);
      b.onclick = () => {
        const t = viewport.controls.target;
        const uid = decorUid();
        store.update((p) => (p.decor = [...(p.decor ?? []), { uid, type, x: Math.round(t.x), z: Math.round(t.z), rot: 0 }]));
        viewport.selectDecor(uid);
      };
      add.appendChild(b);
    }
    el.appendChild(deco);
    }
  }
  if ((name === 'season' || name === 'fleet') && !isMax()) {
    return openFlyout('parks');
  }
  if (name === 'parks' || name === 'season' || name === 'fleet') {
    // « Mes parcs » : projets enregistrés et bibliothèque des modules possédés (passeports, propositions)
    if (name === 'season' || name === 'fleet') parksTab = 'fleet';
    if (!isMax()) parksTab = 'projects';
    flyout = 'parks';
    const draw = () => {
      el.innerHTML = '';
      el.appendChild(flyoutHead('parks')!);
      const tabs = h(`<div class="flyout-tabs"><button data-t="projects" class="${parksTab === 'projects' ? 'on' : ''}">Mes projets</button><button data-t="fleet" class="${parksTab === 'fleet' ? 'on' : ''}">Mes modules</button></div>`);
      tabs.querySelectorAll<HTMLElement>('[data-t]').forEach((b) => {
        b.onclick = () => {
          parksTab = b.dataset.t as typeof parksTab;
          draw();
        };
      });
      if (isMax()) el.appendChild(tabs);
      if (parksTab === 'projects') {
        el.appendChild(
          parksFlyout(
            {
              current: () => store.project,
              stats: projectStats,
              open: (p) => {
                store.setProject(p);
                viewport.frameAll();
              },
              toast,
              login: () => openAuthDialog(afterLogin),
              mode: () => modeOf(store.project),
            },
            draw,
          ),
        );
        refreshUserBtn();
      } else {
        el.appendChild(
          fleetFlyout(
            {
              store,
              params: () => genParams,
              toast,
              frame: () => viewport.frameAll(),
              login: () => openAuthDialog(afterLogin),
              apply: (mods, newName) => {
                const before = new Set(store.project.modules.map((m) => m.uid));
                const withUids = mods.map((m) => (m.uid && before.has(m.uid) ? m : { ...m, uid: store.newUid() }));
                store.update((p) => {
                  p.modules = withUids;
                  if (newName) p.name = newName;
                });
                store.select(withUids.filter((m) => !before.has(m.uid)).map((m) => m.uid));
              },
            },
            draw,
          ),
        );
      }
    };
    draw();
  }
  if (name === 'templates') {
    // modes séparés : en piscine, seulement les générations de piscine ; sinon seulement celles des lacs
    const mode = modeOf(store.project);
    // 1. modèles du mode en cours uniquement. En piscine : ceux prévus pour la taille du bassin (25 m ou 50 m),
    // appliqués sur le bassin affiché, dont les dimensions ne changent pas.
    const lake = store.project.site;
    const isPool = lake.kind === 'pool';
    const sizeClass = (L: number) => (L >= 40 ? 50 : 25);
    const items = TEMPLATES.filter((t) => (t.site.kind === 'pool') === isPool && (!isPool || sizeClass(t.site.length) === sizeClass(lake.length)));
    const words = h(`<button class="tpl msg-tpl" data-action="word"><span class="tpl-plan">${messagePlan(writeMessage('ABC', { length: 200, width: 100, depth: 4 }).modules)}</span><span class="tpl-txt"><b>Un mot sur l’eau</b><span>Votre message en modules, qui se lit vu du ciel.</span></span></button>`);
    el.appendChild(words);
    const list = h(`<div class="tpl-list"></div>`);
    for (const t of items) {
      const where = isPool ? `Sur votre bassin de ${String(lake.length).replace('.', ',')} × ${String(lake.width).replace('.', ',')} m` : `Plan d’eau de ${t.site.length} × ${t.site.width} m`;
      const b = h(`<button class="tpl"><span class="tpl-plan"></span><span class="tpl-txt"><b>${t.name}</b><span>${t.desc}<br>${where}</span></span></button>`);
      templatePlan(t, isPool ? lake : templateSite(t), b.querySelector('.tpl-plan')!);
      b.onclick = () => {
        genParams = { ...t.params };
        if (isPool) {
          // même bassin (dimensions, profondeur et aménagements conservés)
          runGenerator(t.params, { site: lake, name: t.name });
          if (!store.project.decor?.length) store.update((p) => (p.decor = defaultPoolDecor(p.site, decorUid)), false);
        } else {
          runGenerator(t.params, { site: templateSite(t), name: t.name });
          store.update((p) => (p.decor = undefined), false);
        }
        closeFlyout();
      };
      list.appendChild(b);
    }
    el.appendChild(list);
    const recent = loadRecent(mode);
    if (recent.length) el.appendChild(h(`<h3 class="next">Vos derniers essais</h3>`));
    const rl = h(`<div class="recent-list"></div>`);
    for (const r of recent) {
      const b = h(`<button class="recent">${r.thumb ? `<img src="${r.thumb}" alt="">` : '<span class="noimg"></span>'}<span><b>${esc(r.name)}</b><small>${r.modules} modules · ${r.capacity} pers. · ${priceText(r.total)}</small><small>${new Date(r.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></span></button>`);
      b.onclick = () => {
        store.setProject(structuredClone(r.project));
        account.currentParkId = null;
        viewport.frameAll();
        track('recent_open');
        toast(`« ${r.name} » rouvert — Ctrl+Z pour revenir`);
      };
      rl.appendChild(b);
    }
    el.appendChild(rl);
    // la suite est dans l'atelier en version complète
    if (!isMax()) {
      // 2. le parc affiché : agrandissement avec un budget
      if (store.project.modules.length) {
        const cur = h(`<div class="tpl-current"><h3 class="next">Faire évoluer ce parc</h3>
          <div class="budget-row"><label>Budget en plus (€ HT)<input type="number" min="1000" step="1000" value="20000" inputmode="numeric"></label><button class="btn primary" data-a="extend">${icon('plus', 15)} Proposer</button></div>
          <div class="note" data-a="msg"></div></div>`);
        const msg = cur.querySelector<HTMLElement>('[data-a=msg]')!;
        const say = (lines: string[]) => (msg.innerHTML = lines.map((l) => `<p>${esc(l)}</p>`).join(''));
        cur.querySelector<HTMLElement>('[data-a=extend]')!.onclick = () => {
          const v = Number(cur.querySelector<HTMLInputElement>('input')!.value);
          say(v >= 500 ? extendWithBudget(v) : ['Indiquez un budget supplémentaire (en € HT).']);
          if (v >= 500) {
            const b = h(`<button class="btn">En parler à un conseiller</button>`);
            b.onclick = requestQuote;
            msg.appendChild(b);
          }
        };
        el.appendChild(cur);
      }
      // 3. parcs du compte : les charger ici, ou ouvrir la page « Mes parcs »
      const saved = h(`<div class="tpl-saved"><h3>Mes parcs</h3><a class="link open-page" href="/compte#parcs" target="_blank" rel="noopener">Tous mes parcs ↗</a><div class="saved-list"><div class="empty">${account.loggedIn ? 'Chargement…' : 'Vos parcs gardés vous attendent ici.'}</div></div></div>`);
      const sl = saved.querySelector<HTMLElement>('.saved-list')!;
      if (!account.loggedIn) {
        const b = h(`<button class="btn">Ouvrir mon espace</button>`);
        b.onclick = () => openAuthDialog(afterLogin);
        sl.appendChild(b);
      } else
        void account
          .list()
          .then((all) => {
            const parks = all.filter((p) => (p.stats?.kind === 'pool' ? 'pool' : 'lake') === mode).slice(0, 6);
            sl.innerHTML = parks.length ? '' : '<div class="empty">Aucun parc enregistré pour l’instant.</div>';
            for (const p of parks) {
              const b = h(`<button class="recent saved ${p.id === account.currentParkId ? 'current' : ''}"><span class="ico">${icon('folder', 18)}</span><span><b>${esc(p.name)}</b><small>${p.modules} modules · ${new Date(p.updated_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</small></span></button>`);
              b.onclick = async () => {
                try {
                  const park = await account.load(p.id);
                  account.currentParkId = park.id;
                  store.setProject(park.project);
                  viewport.frameAll();
                  toast(`« ${p.name} » chargé`);
                  flyout = null;
                  openFlyout('templates');
                } catch (e) {
                  toast((e as Error).message);
                }
              };
              sl.appendChild(b);
            }
          })
          .catch((e) => (sl.innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`));
      el.appendChild(saved);
    }
  }
  if (name === 'layers') {
    for (const [k, label] of LAYERS) {
      // en version complète, ces trois-là sont directement dans la barre de gauche ; sinon, seule la distance à la nage est proposée
      if (isMax() ? RAIL_LAYERS.includes(k) : k === 'watch' || k === 'anchors') continue;
      const row = h(`<button class="switch-row"><span>${label}</span><span class="switch ${viewport.opts[k] ? 'on' : ''}"></span></button>`);
      row.onclick = () => {
        viewport.opts[k] = !viewport.opts[k];
        row.querySelector('.switch')!.classList.toggle('on', viewport.opts[k]);
        viewport.refreshOverlays();
      };
      el.appendChild(row);
    }
  }
  if (name === 'profile') {
    if (!account.loggedIn) return openAuthDialog(afterLogin);
    el.appendChild(profileFlyout());
  }
  if (name === 'help') {
    el.appendChild(helpFlyout(HELP(), KEYS(), { tour: startTour, ask: () => write.open('ask'), onHints: refreshGuide, close: closeFlyout }));
  }
  el.hidden = false;
  refreshRail();
}
function closeFlyout() {
  flyout = null;
  if (viewport.decorEditing) {
    viewport.decorEditing = false;
    viewport.selectDecor(null);
    viewport.refreshOverlays();
  }
  $('#flyout').hidden = true;
  refreshRail();
}

function refreshRail() {
  const rail = $('#toolrail');
  const pool = store.project.site.kind === 'pool';
  // icône, nom court, explication, touche, action, actif
  type Item = [string, string, string, string, () => void, boolean];
  const draw: Item[] = [
    ['pen', 'Stylo', 'Tracez un parcours à main levée : les modules suivent le trait.', 'P', () => setTool(tool === 'pen' ? 'select' : 'pen'), tool === 'pen'],
    ['shore', pool ? 'Forme' : 'Berges', pool ? 'Donnez une forme libre au bassin, par exemple un lagon.' : 'Remodelez le rivage point par point.', 'B', () => setTool(tool === 'shore' ? 'select' : 'shore'), tool === 'shore'],
    ['flag', 'Départ', 'Choisissez où commence le parc : sur la berge ou en pleine eau.', 'D', () => setTool(tool === 'flag' ? 'select' : 'flag'), tool === 'flag'],
  ];
  const safety: Item[] = [
    ['blind', 'Angles morts', 'Ce que voient les postes de surveillance, et l’eau qui leur échappe.', '', () => toggleSafety('watch'), viewport.opts.watch],
    ['swim', 'Nage', 'Distance à la nage jusqu’à la marche de remontée la plus proche.', '', () => toggleSafety('swim'), viewport.opts.swim],
    ['anchor', 'Ancrages', 'Position des ancres et tracé des câbles.', '', () => toggleSafety('anchors'), viewport.opts.anchors],
  ];
  // null : simple trait ; 'push' : ce qui suit est rangé en bas de la barre
  const items: (Item | null | 'push')[] = [
    ['cursor', 'Sélection', 'Cliquez un module pour le régler, ou glissez sur l’eau pour en sélectionner plusieurs.', 'V', () => setTool('select'), tool === 'select'],
    ['hand', 'Main', 'Tournez autour du parc sans risquer de déplacer un module.', 'H', () => setTool(tool === 'hand' ? 'select' : 'hand'), tool === 'hand'],
    null,
    ['waves', pool ? 'Bassin' : 'Plan d’eau', pool ? 'Dimensions, profondeur, public et aménagements.' : 'Dimensions, public accueilli, ou votre vrai lac sur la carte.', '', () => openFlyout('site'), flyout === 'site'],
    ['layout', 'Modèles', isMax() ? 'Parcs prêts à l’emploi et dernières générations.' : 'Parcs prêts à l’emploi, dernières générations et parcs enregistrés.', '', () => openFlyout('templates'), flyout === 'templates'],
    ...(isMax() ? [['wrench', 'Atelier', 'Réaménager un parc existant : mêmes modules, budget en plus ou modules choisis.', '', () => (closeFlyout(), write.close(), atelier.open()), false] as Item] : []),
    ...(isMax() ? [null, ...draw] : []),
    'push',
    ...(isMax() ? [...safety, null] : []),
    ['layers', 'Affichage', 'Montrer ou cacher la grille, les connexions, les marches de remontée et les zones de sécurité.', '', () => openFlyout('layers'), flyout === 'layers'],
    ['help', 'Aide', 'Visite guidée, réponses aux questions courantes et raccourcis.', '?', () => openFlyout('help'), flyout === 'help'],
  ];
  // téléphone : la barre de composition est remplacée par ces deux boutons
  const phone: Item[] = [
    ['plus', 'Ajouter', 'Ouvrir le catalogue', '', () => (closeFlyout(), write.close(), catalog.toggle()), catalog.isOpen()],
    ['shuffle', 'Surprise', 'Un parc complet en un geste', '', surprise, false],
    ['chat', 'Écrire', 'Une demande, ou un mot sur l’eau', '', () => write.toggle(), write.isOpen()],
  ];
  rail.innerHTML = '';
  const add = (it: Item, cls = '') => {
    const [ic, name, tip, key, fn, on] = it;
    const b = h(`<button class="tool ${cls} ${on ? 'on' : ''}" ${tipAttrs(name, tip, key, 'right')}>${icon(ic, 20)}<span class="tool-name">${esc(name)}</span></button>`);
    if (on) b.setAttribute('aria-pressed', 'true');
    b.onclick = fn;
    rail.appendChild(b);
  };
  phone.forEach((it, i) => add(it, ['phone', 'phone gen', 'phone write'][i]));
  for (const it of items) it && it !== 'push' ? add(it) : rail.appendChild(h(`<span class="tool-sep ${it ?? ''}"></span>`));
  refreshGuide();
  refreshHotbarIfNeeded();
}
let lastCatalogState: boolean | null = null;
function refreshHotbarIfNeeded() {
  if (lastCatalogState !== catalog.isOpen()) {
    lastCatalogState = catalog.isOpen();
    refreshHotbar();
  }
}

// ------------------------------------------------ barre supérieure

const top = $('#top-actions');
for (const [a, ic, name, key] of [
  ['undo', 'undo', 'Annuler', 'Ctrl+Z'],
  ['redo', 'redo', 'Rétablir', 'Ctrl+Y'],
])
  $('#history').appendChild(h(`<button class="icon-btn" data-action="${a}" ${tipAttrs(name, '', key)}>${icon(ic, 19)}</button>`));
const fileBtn = h(`<button class="top-btn" data-action="export-menu" aria-haspopup="menu" ${tipAttrs('Fichier', 'Nouveau parc, enregistrer, importer, exporter, partager.')}>${icon('folder', 17)}<span>Fichier</span>${icon('chevron', 13)}</button>`);
const userBtn = h(`<button class="top-btn user-btn" data-action="account"></button>`);
const saveBtn = h(`<button class="top-btn save-btn" data-action="save"></button>`);
top.append(fileBtn, userBtn, saveBtn);
function refreshUserBtn() {
  userBtn.innerHTML = account.loggedIn ? `<span class="avatar">${esc((account.user!.name || account.user!.email).slice(0, 1).toUpperCase())}</span>` : `${icon('user', 17)}<span>Connexion</span>`;
  userBtn.setAttribute('aria-label', account.loggedIn ? `Mon compte (${account.user!.email})` : 'Se connecter ou créer un compte');
}
// ------------------------------------------------ menu du compte (icône en haut à droite)

const accountMenu = h(`<div class="menu glass account-menu" hidden></div>`);
document.body.appendChild(accountMenu);
function toggleAccountMenu(btn: HTMLElement) {
  if (!accountMenu.hidden) return void (accountMenu.hidden = true);
  const u = account.user!;
  accountMenu.innerHTML = `
    <div class="am-head"><span class="avatar">${esc((u.name || u.email).slice(0, 1).toUpperCase())}</span><div><b>${esc(u.name || 'Mon compte')}</b><span>${esc(u.email)}</span></div></div>
    <a href="/compte#tableau">${icon('home', 17)}Mon espace</a>
    <a href="/compte#parcs">${icon('folder', 17)}Mes parcs</a>
    ${isMax() ? `<a href="/compte#modules">${icon('package', 17)}Mes modules</a><a href="/compte#entretien">${icon('wrench', 17)}Entretien</a>` : ''}
    <a href="/compte#profil">${icon('user', 17)}Mon profil</a>
    <a href="/galerie">${icon('heart', 17)}Galerie</a>
    ${account.isAdmin ? `<a href="/admin">${icon('chart', 17)}Administration</a>` : ''}
    <div class="menu-sep"></div>
    ${account.isAdmin ? `<button data-m="preview">${icon('focus', 17)}${previewing() ? 'Revenir à la vue complète' : 'Voir comme un client'}</button>` : ''}
    <button data-m="logout">${icon('logout', 17)}Se déconnecter</button>`;
  accountMenu.querySelectorAll<HTMLElement>('[data-m]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      accountMenu.hidden = true;
      const m = b.dataset.m!;
      if (m === 'logout') {
        account.logout();
        setPreview(false);
        resetFleet();
        refreshUserBtn();
        closeFlyout();
        return toast('Déconnecté');
      }
      if (m === 'preview') {
        setPreview(!previewing());
        refreshEdition();
        return toast(previewing() ? 'Vous voyez l’outil comme un client.' : 'Vue complète rétablie.');
      }
      if (m === 'parks') parksTab = 'projects';
      flyout = null;
      openFlyout(m === 'fleet' ? 'fleet' : m);
    };
  });
  const r = btn.getBoundingClientRect();
  accountMenu.style.top = `${$('.topbar').getBoundingClientRect().bottom + 8}px`;
  accountMenu.style.left = `${Math.min(r.right - 260, window.innerWidth - 270)}px`;
  accountMenu.hidden = false;
}
document.addEventListener('click', (e) => {
  if (!accountMenu.hidden && !(e.target as HTMLElement).closest('.account-menu, [data-action=account]')) accountMenu.hidden = true;
});

/** Mon profil : nom, société, téléphone, mot de passe. */
function profileFlyout(): HTMLElement {
  const u = account.user!;
  const el = h(`<div class="profile">
    <h3>Mon profil</h3>
    <div class="fields">
      <label class="field full">E-mail<input value="${esc(u.email)}" disabled></label>
      <label class="field full">Nom<input data-k="name" value="${esc(u.name ?? '')}" autocomplete="name"></label>
      <label class="field full">Société / site<input data-k="company" value="${esc(u.company ?? '')}" placeholder="Base nautique, camping…" autocomplete="organization"></label>
      <label class="field full">Téléphone<input data-k="phone" type="tel" value="${esc(u.phone ?? '')}" autocomplete="tel"></label>
      ${optinField(u.optin, isMax())}
    </div>
    <div class="btn-row"><button class="btn primary" data-a="save">Enregistrer</button></div>
    <h3 style="margin-top:22px">Mot de passe</h3>
    <div class="fields">
      ${u.has_password === false ? '<p class="muted full">Vous vous connectez avec Google. Un mot de passe vous permettrait aussi d’entrer avec votre e-mail.</p>' : '<label class="field full">Mot de passe actuel<input data-k="password" type="password" autocomplete="current-password"></label>'}
      <label class="field full">Nouveau mot de passe<input data-k="newPassword" type="password" minlength="8" autocomplete="new-password" placeholder="8 caractères minimum"></label>
    </div>
    <div class="btn-row"><button class="btn" data-a="pw">${u.has_password === false ? 'Créer un mot de passe' : 'Changer le mot de passe'}</button></div>
  </div>`);
  const v = (k: string) => el.querySelector<HTMLInputElement>(`[data-k=${k}]`)?.value ?? '';
  el.querySelector<HTMLElement>('[data-a=save]')!.onclick = async () => {
    try {
      await account.updateProfile({ name: v('name').trim(), company: v('company').trim(), phone: v('phone').trim(), optin: el.querySelector<HTMLInputElement>('[name=optin]')!.checked });
      refreshUserBtn();
      toast('Profil enregistré');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  el.querySelector<HTMLElement>('[data-a=pw]')!.onclick = async () => {
    try {
      await account.updateProfile({ password: v('password'), newPassword: v('newPassword') });
      el.replaceWith(profileFlyout());
      toast('Mot de passe enregistré');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return el;
}

function afterLogin() {
  refreshUserBtn();
  toast(`Connecté : ${account.user!.email}`);
  flyout = null;
  openFlyout('parks');
}
refreshUserBtn();
const playBtn = h(`<button class="btn-play" data-action="play" ${tipAttrs('Voir le parc en action', 'Une visite filmée, avec le public sur les modules.', 'Espace')}>${icon('play', 15)}<span>Visiter</span></button>`);
top.append(playBtn);
// ------------------------------------------------ compte : sauvegarde et exports

/**
 * Invite à créer un compte (gratuit) : pour sauvegarder le projet, ou avant un export. Une fois le compte
 * créé ou la connexion faite, le projet affiché est enregistré dans le compte, puis l'action demandée reprend.
 */
function askAccount(why: 'save' | 'export' | 'import' | 'nudge' | 'publish', then?: () => void) {
  track('account_prompt', { why });
  openAuthDialog(
    async () => {
      refreshUserBtn();
      if (store.project.modules.length && why !== 'publish' && why !== 'import') {
        try {
          await account.save(store.project, false, projectStats());
          refreshGuide();
          toast(`C’est gardé : « ${store.project.name} » est dans votre espace`);
        } catch {
          toast(`Connecté : ${account.user!.email}`);
        }
      } else toast(`Connecté : ${account.user!.email}`);
      then?.();
    },
    {
      mode: 'register',
      title: { export: 'Créez votre compte pour exporter', import: 'Créez votre compte pour importer', publish: 'Signez votre parc', save: 'Créez votre compte pour enregistrer', nudge: 'Gardez votre parc' }[why],
      reason:
        why === 'export'
          ? 'Créez votre compte gratuit pour exporter et partager votre projet. Votre parc y est sauvegardé au passage.'
          : why === 'import'
            ? 'Créez votre compte gratuit pour importer un parc depuis un fichier : il s’ouvre ici, et vous pourrez le sauvegarder.'
          : why === 'publish'
            ? 'Un compte gratuit suffit pour publier dans la galerie et recevoir des coups de cœur.'
            : 'Votre parc vous attend dans votre espace, sur tous vos appareils. C’est gratuit, et vous pouvez en garder plusieurs.',
    },
  );
}

/**
 * Invitation à garder le parc : une seule fois par appareil, au premier bon moment (retour de visite, plusieurs
 * parcs essayés, ou 5 minutes passées à composer). Refermée, elle ne revient pas.
 */
function invite(why: 'visit' | 'tries' | 'time') {
  if (account.loggedIn || !store.project.modules.length || flyout || catalog.isOpen()) return;
  if (inviteToKeep(store.project.name, () => viewport.screenshot(), () => askAccount('nudge'))) {
    hideFound();
    refreshGuide();
    track('account_prompt', { why: `nudge_${why}` });
  }
}
play.onExit = () => void setTimeout(() => invite('visit'), 1800);
{
  let activeMs = 0;
  let lastInput = Date.now();
  for (const ev of ['pointerdown', 'keydown', 'wheel']) addEventListener(ev, () => (lastInput = Date.now()), { passive: true });
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastInput < 60_000) activeMs += 15_000;
    if (activeMs < 5 * 60_000) return;
    clearInterval(timer);
    invite('time');
  }, 15_000);
}

/** Exports absents du menu tant qu'ils ne sont pas ouverts au compte. */
const FULL_ACTIONS = new Set(['report', 'csv', 'anchors-gpx', 'anchors-kml', 'anchors-csv', 'anchors-print']);
const closedAction = (a: string) => !isMax() && FULL_ACTIONS.has(a);
const exportMenu = $('#export-menu');
function refreshExportMenu() {
  const rows: [string, string, string][] = [
    ['new', 'plus', 'Nouveau parc'],
    ['my-parks', 'cloud', 'Mes parcs'],
    ['save', 'save', 'Enregistrer'],
    ['open', 'folder', 'Importer un parc'],
    ['-', '', 'Partager'],
    ['publish', 'heart', 'Publier dans la galerie'],
    ['share', 'share', 'Copier le lien de partage'],
    ['-', '', 'Exporter'],
    ['png', 'image', 'Image du parc'],
    ['report', 'file', 'Dossier du parc (PDF)'],
    ['csv', 'table', 'Liste Excel (.csv)'],
    ['json', 'download', 'Fichier du parc, à réimporter'],
    ['-', '', "Plan d'ancrage"],
    ['anchors-gpx', 'anchor', 'GPS Garmin / traceur (.gpx)'],
    ['anchors-kml', 'anchor', 'Téléphone, Google Earth (.kml)'],
    ['anchors-csv', 'table', 'Coordonnées (.csv)'],
    ['anchors-print', 'file', 'Plan imprimable'],
  ];
  exportMenu.innerHTML = rows
    .filter(([a, , l]) => !closedAction(a) && (isMax() || l !== "Plan d'ancrage"))
    .map(([a, ic, l]) => (a === '-' ? `<div class="menu-title">${l}</div>` : `<button data-action="${a}">${icon(ic, 17)}<span>${l}</span></button>`))
    .join('');
}

/** Le plan d'ancrage exige la position GPS du plan d'eau. */
function withGeo(fn: (geo: NonNullable<Project['site']['geo']>) => void) {
  track('export_anchors');
  if (!store.project.modules.length) return toast('Aucun module : rien à ancrer.');
  if (store.project.site.kind === 'pool') return toast('En piscine, les modules s’amarrent aux parois et au fond du bassin : pas de plan d’ancrage GPS.');
  const geo = store.project.site.geo;
  if (!geo) {
    openFlyout('site');
    return toast('Renseignez la position GPS du plan d’eau (panneau Plan d’eau) pour exporter le plan d’ancrage.');
  }
  fn(geo);
}

const nameInput = $<HTMLInputElement>('#project-name');
nameInput.onchange = () => store.update((p) => (p.name = nameInput.value || 'Parc sans nom'));

// ------------------------------------------------ demande de devis

/**
 * Le client demande à parler de son parc (jamais proposé aux professionnels), en un seul formulaire : coordonnées (création du compte au passage,
 * pour retrouver son projet), message, envoi. Le parc est enregistré puis transmis à l'équipe commerciale.
 */
function requestQuote() {
  openQuote();
}
function openQuote({ title = 'Parler de ce parc', message = '' } = {}) {
  if (isMax()) return void actions.report(document.body);
  if (!store.project.modules.length) return toast('Construisez d’abord votre parc.');
  const dlg = $<HTMLDialogElement>('#quote-dialog');
  const st = store.derived.stats;
  const errors = store.derived.issues.filter((i) => i.level === 'error').length;
  let mode: 'register' | 'login' = 'register';
  let msg = message;
  let email = '';
  const draw = (err = '') => {
    const guest = !account.loggedIn;
    dlg.innerHTML = `
    <form method="dialog" class="quote-form">
    <div class="dlg-head"><h2>${title}</h2><p>Un conseiller CDLD regarde « ${esc(store.project.name)} » avec vous&nbsp;: implantation, options, et un chiffrage précis si vous le souhaitez. C’est gratuit et sans engagement.</p>${headArt('bridge', 'tower', 'dome')}</div>
    <div class="dlg-body">
      <div class="quote-sum"><div><b>${st.modules}</b><span>modules</span></div><div><b>${st.capacity}</b><span>personnes</span></div><div><b>${rangeShort(st.total)}</b><span>fourchette HT</span></div></div>
      ${errors ? `<div class="form-error">${errors} point${errors > 1 ? 's' : ''} de règles à corriger : on les règle avec vous.</div>` : ''}
      ${
        guest
          ? `<div data-google></div><div class="fields quote-fields">
          ${
            mode === 'register'
              ? `<label class="field">Nom<input name="name" autocomplete="name" required></label>
                 <label class="field"><span>Société / site <small class="muted">(facultatif)</small></span><input name="company" autocomplete="organization" placeholder="Base nautique, camping…"></label>
                 <label class="field">E-mail<input name="email" type="email" autocomplete="email" required></label>
                 <label class="field"><span>Téléphone <small class="muted">(facultatif)</small></span><input name="phone" type="tel" autocomplete="tel"></label>
                 <label class="field full"><span>Mot de passe <small class="muted">(pour retrouver votre parc)</small></span><input name="password" type="password" minlength="8" autocomplete="new-password" placeholder="8 caractères minimum" required></label>`
              : `<label class="field">E-mail<input name="email" type="email" autocomplete="email" required></label>
                 <label class="field">Mot de passe<input name="password" type="password" autocomplete="current-password" required></label>`
          }
        </div>
        <button type="button" class="link-btn quote-switch" data-a="switch">${mode === 'register' ? 'J’ai déjà un compte' : 'Créer un compte'}</button>`
          : `<div class="muted quote-who">Envoyé au nom de ${esc(account.user!.name || account.user!.email)} (${esc(account.user!.email)})</div>`
      }
      <label class="field" style="margin-top:12px"><span>Votre message <small class="muted">(facultatif)</small></span><textarea rows="${message ? 5 : 3}" name="msg" placeholder="Ouverture souhaitée en juin, accès camion par le parking nord…">${esc(msg)}</textarea></label>
      ${err ? `<div class="form-error">${esc(err)}</div>` : ''}
      ${guest && mode === 'register' ? `<p class="form-privacy">${PRIVACY}</p>` : ''}
    </div>
    <div class="dlg-foot"><button type="button" class="btn" data-a="cancel">Annuler</button><button type="submit" class="btn primary">Envoyer</button></div>
    </form>`;
    const form = dlg.querySelector('form')!;
    const emailIn = form.elements.namedItem('email') as HTMLInputElement | null;
    if (emailIn) emailIn.value = email;
    const google = form.querySelector<HTMLElement>('[data-google]');
    if (google)
      googleBox(google, {
        done: () => {
          msg = (form.elements.namedItem('msg') as HTMLTextAreaElement).value;
          refreshUserBtn();
          draw();
        },
      });
    dlg.querySelector<HTMLElement>('[data-a=cancel]')!.onclick = () => dlg.close();
    dlg.querySelector<HTMLElement>('[data-a=switch]')?.addEventListener('click', () => {
      msg = (form.elements.namedItem('msg') as HTMLTextAreaElement).value;
      email = (form.elements.namedItem('email') as HTMLInputElement).value;
      mode = mode === 'register' ? 'login' : 'register';
      draw();
    });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const v = (k: string) => String(fd.get(k) ?? '');
      msg = v('msg');
      email = v('email');
      const send = form.querySelector<HTMLButtonElement>('[type=submit]')!;
      send.disabled = true;
      try {
        if (!account.loggedIn) {
          await account.auth(mode, v('email'), v('password'), { name: v('name'), company: v('company'), phone: v('phone') });
          refreshUserBtn();
        }
        const id = await account.save(store.project, false, projectStats(), true);
        await account.quoteRequest(id, msg);
        dlg.close();
        quoted = true;
        refreshUI();
        refreshGuide();
        toast('C’est envoyé : un conseiller vous répond très vite. Votre parc est gardé dans votre espace.', 6000);
      } catch (er) {
        const m = (er as Error).message;
        if (/existe déjà/.test(m)) mode = 'login';
        draw(/existe déjà/.test(m) ? 'Un compte existe déjà avec cette adresse : saisissez votre mot de passe.' : m);
      }
    };
  };
  draw();
  dlg.showModal();
}

// ------------------------------------------------ assistant de conception

/** Demandes directes à l'assistant : retirer, remplacer, corriger, vues, exports, enregistrer, renommer, questions. */
function runCommand(cmd: Command): string[] {
  const before = store.derived.stats;
  const params = { ...genParams, audience: store.project.audience };
  const applyEdit = (r: EditResult, verb: string, label: string): string[] => {
    if (!r.done) return r.notes.length ? r.notes : [`Aucun ${label} à ${verb} dans le parc.`];
    store.update((p) => (p.modules = r.modules));
    const st = store.derived.stats;
    const errs = store.derived.issues.filter((i) => i.level === 'error').length;
    return [...r.notes, `Le parc passe à ${st.modules} modules, ${st.capacity} personnes, ${priceText(st.total)} HT${isMax() ? ` (${st.total >= before.total ? '+' : '−'}${eur(Math.abs(st.total - before.total))})` : ''}${errs ? ` · ${errs} erreur${errs > 1 ? 's' : ''} : « corrige les erreurs »` : ''}. Ctrl+Z pour annuler.`];
  };
  switch (cmd.kind) {
    case 'remove': {
      if (!cmd.target.what) return ['Sélectionnez d’abord le module dans la scène (clic dessus), puis redemandez.'];
      let match = matcher(cmd.target, store.selection);
      if (cmd.target.what === '$max' || cmd.target.what === '$min') {
        // le plus (ou le moins) cher des modules de jeu : ni jonction, ni accès, ni poste de surveillance
        const fun = store.project.modules.filter((m) => !['connector', 'entry', 'watch'].includes(spec(m.type).role)).sort((a, b) => spec(b.type).price - spec(a.type).price);
        const m = cmd.target.what === '$max' ? fun[0] : fun[fun.length - 1];
        if (!m) return ['Il n’y a pas de module à retirer.'];
        match = (x) => x.uid === m.uid;
        cmd.target.label = `module le ${cmd.target.what === '$max' ? 'plus' : 'moins'} cher (${spec(m.type).name})`;
      }
      const r = removeFromPark(store.project.site, store.project.modules, params, match, cmd.count);
      return [`J’ai retiré ${r.done} ${cmd.target.label}.`, ...applyEdit(r, 'retirer', cmd.target.label)].slice(r.done ? 0 : 1);
    }
    case 'replace': {
      if (!cmd.from.what) return ['Sélectionnez d’abord le module à remplacer, puis redemandez.'];
      const r = replaceInPark(store.project.site, store.project.modules, params, matcher(cmd.from, store.selection), cmd.to.what, cmd.count);
      return [`J’ai remplacé ${r.done} ${cmd.from.label} par ${cmd.to.label}.`, ...applyEdit(r, 'remplacer', cmd.from.label)].slice(r.done ? 0 : 1);
    }
    case 'fix': {
      if (!store.derived.issues.some((i) => i.level === 'error')) return ['Le parc n’a aucune erreur de règles.'];
      const r = fixErrors(store.project.site, store.project.modules, params, store.project.audience);
      return [`J’ai corrigé ${r.done} point${r.done > 1 ? 's' : ''}.`, ...applyEdit(r, 'corriger', 'erreur')].slice(r.done ? 0 : 1);
    }
    case 'steps': {
      const r = addSteps(store.project.site, store.project.modules, params);
      if (!r.done) return ['Vos marches sont déjà bien placées, ou aucun module ne peut être échangé sur place.', ...r.notes];
      return [`J’ai placé des marches de remontée à ${r.done} endroit${r.done > 1 ? 's' : ''}, sans toucher au reste du parc.`, ...applyEdit(r, 'placer', 'marche')];
    }
    case 'view':
      if (cmd.view === 'top') viewport.frameAll(true);
      else if (cmd.view === 'play') startPlay();
      else if (cmd.view === 'stop') play.stop();
      else viewport.frameAll();
      return [{ top: 'Vue de dessus.', '3d': 'Vue 3D.', play: 'La visite commence : Échap pour revenir.', stop: 'Visite terminée.', frame: 'Vue recentrée sur le parc.' }[cmd.view]];
    case 'export': {
      if (!store.project.modules.length) return ['Il n’y a pas encore de parc à exporter.'];
      if (closedAction(cmd.format)) return ['Je peux copier le lien de partage du parc, en télécharger une image ou le fichier à réimporter. Pour un document chiffré, un conseiller vous l’envoie : dites « parler à un conseiller ».'];
      const go = () => actions[cmd.format](document.body);
      if (!account.loggedIn) {
        askAccount('export', go);
        return ['Les exports demandent un compte gratuit : je vous ouvre la création de compte, l’export part juste après.'];
      }
      go();
      return [{ report: 'Dossier du parc ouvert dans un nouvel onglet : imprimez-le ou enregistrez-le en PDF.', csv: 'Liste Excel (.csv) téléchargée.', png: 'Capture d’écran téléchargée.', json: 'Fichier projet téléchargé.', share: 'Lien de partage copié.', 'anchors-gpx': 'Plan d’ancrage GPS (.gpx) téléchargé.', 'anchors-kml': 'Plan d’ancrage (.kml) téléchargé.', 'anchors-print': 'Plan d’ancrage imprimable ouvert.' }[cmd.format]];
    }
    case 'write': {
      const m = writeMessage(cmd.text, store.project.site, { guards: true, audience: store.project.audience });
      if (!cmd.text || m.error) {
        openWord(cmd.text);
        return [cmd.text ? m.error! : 'Quel message ? Tapez-le dans l’onglet « Un mot sur l’eau » : il se compose en modules au fur et à mesure.'];
      }
      putMessage(m, 'new', cmd.text);
      const st = store.derived.stats;
      return [`« ${m.lines.join(' ')} » est écrit sur l’eau, en vue du dessus : ${m.modules.filter((x) => funOf(x.type) === 'slide').length} glissades et ${m.modules.filter((x) => funOf(x.type) === 'game').length} jeux dans les lettres.`, `${st.modules} modules, ${st.capacity} places, ${priceText(st.total)} HT. Chaque lettre a sa marche pour remonter.${m.enlarged ? ' J’ai agrandi le plan d’eau pour le faire tenir.' : ''}`, ...(m.skipped.length ? [`Signes laissés de côté : ${m.skipped.join(' ')}`] : [])];
    }
    case 'save':
      void actions.save(document.body);
      return [account.loggedIn ? 'Parc enregistré dans votre compte.' : 'Pour enregistrer, créez votre compte gratuit : je vous ouvre la fenêtre.'];
    case 'rename':
      store.update((p) => (p.name = cmd.name.slice(0, 80)));
      nameInput.value = store.project.name;
      return [`Le parc s’appelle maintenant « ${store.project.name} ».`];
    case 'question':
      if (!isMax() && ['price', 'expensive', 'cheap'].includes(cmd.topic)) {
        if (!before.modules) return answer('price', store.project);
        const lead = `Votre parc se situe entre ${priceText(before.total).replace(' à ', ' et ')} HT, produits à prévoir inclus (ancrages, bouées, gilets).`;
        return cmd.topic === 'price' ? [lead, 'C’est une fourchette indicative : pour un prix ferme, dites « parler à un conseiller ».'] : [lead, 'Le prix de chaque module, c’est un conseiller qui vous le donne : dites « parler à un conseiller ».'];
      }
      if (!isMax() && cmd.topic === 'module') return answer(cmd.topic, store.project, cmd.module).map((l) => l.replace(/, [\d\s\u202f\u00a0]+€ HT\.$/, '.'));
      return answer(cmd.topic, store.project, cmd.module);
    case 'extend':
      return extendWithBudget(cmd.budget);
    case 'rearrange':
      return variantSameModules();
  }
}

const assistant = initAssistant({
  project: () => store.project,
  params: () => ({ ...genParams, audience: store.project.audience }),
  total: () => store.derived.stats.total,
  money: priceText,
  isMax,
  apply: (plan) => {
    genParams = { ...plan.params };
    queueMicrotask(rememberGeneration);
    const keepName = !/^(Nouveau parc|Parc [a-zé]+-\d+)$/.test(store.project.name);
    store.setProject({ ...store.project, name: keepName ? store.project.name : parkName(plan.params.seed), site: plan.site, audience: plan.params.audience, modules: plan.modules });
    viewport.frameAll();
    track('generate', { seed: plan.params.seed, capacity: plan.params.capacity, budget: plan.params.budget ?? 0, modules: plan.modules.length, via: 'assistant' });
  },
  openRealSite: () => void openRealSite(),
  requestQuote,
  track,
  selectedType: () => store.selected()[0]?.type ?? null,
  run: (cmd) => runCommand(cmd),
  loggedIn: () => account.loggedIn,
  listParks: async () => {
    const all = await account.list();
    const mode = modeOf(store.project);
    return all
      .filter((p) => (p.stats?.kind === 'pool' ? 'pool' : 'lake') === mode)
      .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at))
      .map((p) => ({ id: p.id, name: p.name, modules: p.modules }));
  },
  loadPark: async (id) => {
    const park = await account.load(id);
    account.currentParkId = park.id;
    store.setProject(park.project);
    viewport.frameAll();
    return park.project.name;
  },
  login: (then) =>
    openAuthDialog(() => {
      refreshUserBtn();
      toast(`Connecté : ${account.user!.email}`);
      then();
    }),
  newPark: () => randomPark(),
  addModules: (what, count) => {
    const before = store.derived.stats;
    const r = addToPark(store.project.site, store.project.modules, { ...genParams, audience: store.project.audience }, what, count);
    if (r.modules.length) {
      const fresh = r.modules.map((m) => ({ ...m, uid: store.newUid() }));
      const gone = new Set(r.removed);
      store.update((p) => (p.modules = [...p.modules.filter((m) => !gone.has(m.uid)), ...fresh]));
      store.select(fresh.map((m) => m.uid));
      viewport.focusSelection();
    }
    const st = store.derived.stats;
    const errs = store.derived.issues.filter((i) => i.level === 'error').length;
    return {
      added: r.added,
      note: r.note,
      summary: `Le parc passe à ${st.modules} modules, ${st.capacity} personnes, ${priceText(st.total)} HT${isMax() ? ` (+${eur(st.total - before.total)})` : ''}${errs ? ` · ${errs} erreur${errs > 1 ? 's' : ''} de règles à vérifier` : ''}. Les nouveaux modules sont sélectionnés : Ctrl+Z pour annuler.${genParams.budget && st.total > genParams.budget ? ` Attention, votre budget de ${eur(genParams.budget)} est dépassé.` : ''}`,
    };
  },
}, { body: write.ask, open: () => write.open('ask') });

// ------------------------------------------------ rafraîchissement

let saveTimer = 0;
let lastAudience = store.project.audience;
let lastKind = store.project.site.kind ?? 'lake';
/** Score du parc affiché, recalculé à chaque modification. */
let score: ParkScore = parkScore(store.project);
function refreshUI() {
  if (before && account.currentParkId === null && before.key === JSON.stringify(store.project.modules)) {
    account.currentParkId = before.id;
    quoted = before.quoted;
    before = null;
  }
  score = parkScore(store.project, store.derived.stats, store.derived.issues);
  if (document.activeElement !== nameInput) nameInput.value = store.project.name;
  renderInspector(store, { rotate: rotateSelection, duplicate: duplicateSelection, remove: deleteSelection, focus: () => viewport.focusSelection() });
  renderHud(store, score, {
    pick: (uids) => {
      store.select(uids);
      viewport.focusSelection();
    },
    quote: requestQuote,
    report: () => actions.report(document.body),
    sent: quoted,
    business: showBusiness,
    publish: () => void publishPark(),
    fix: fixPark,
    steps: () => toast(runCommand({ kind: 'steps' } as Command).join('\n'), 7000),
    toggled: refreshGuide,
  });
  $<HTMLButtonElement>('[data-action=undo]').disabled = !store.canUndo();
  $<HTMLButtonElement>('[data-action=redo]').disabled = !store.canRedo();
  if ((store.project.site.kind ?? 'lake') !== lastKind) {
    lastKind = store.project.site.kind ?? 'lake';
    refreshRail();
  }
  if (store.project.audience !== lastAudience) {
    lastAudience = store.project.audience;
    catalog.redraw();
  }
  refreshHotbar();
  if (write.isOpen()) word.refresh();
  refreshGuide();
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => autosave(store.project), 600);
}
store.on(refreshUI);
store.on(() => atelier.sync(store.project));

viewport.onDropModule = (type, x, z) => addModule(type, { x, z });
viewport.onLandClick = () => {
  if (store.project.site.kind !== 'pool' && isMax()) setTool('shore');
};
/** Drapeau posé : le départ est enregistré, puis le parc est recalé autour (ou régénéré depuis ce point). */
viewport.onFlag = (x, z) => {
  const site = store.project.site;
  // en pleine eau : le drapeau reste où l'on a cliqué ; sur la plage ou contre la berge : calé sur le bord de l'eau
  const offshore = isOffshore(site, { x, z });
  const at = offshore ? { x, z } : snapToShore(site, { x, z });
  const start = { x: Math.round(at.x * 100) / 100, z: Math.round(at.z * 100) / 100 };
  setTool('select');
  track('flag');
  const mods = store.project.modules;
  if (!mods.length) {
    store.update((p) => (p.site = { ...p.site, start }));
    return toast('Départ du parc fixé : « Parc surprise » le construira à partir de ce point.');
  }
  const moved = moveParkToStart(site, mods, start);
  const outside = (m: Placed[]) => validate({ ...store.project, site: { ...site, start }, modules: m }).filter((i) => i.rule === 'R02').length;
  if (moved && outside(moved) <= outside(mods)) {
    store.update((p) => {
      p.site = { ...p.site, start };
      p.modules = moved;
    });
    viewport.frameAll();
    toast('Parc recalé autour du drapeau de départ — Ctrl+Z pour annuler.');
  } else {
    // le parc ne tient pas tel quel à cet endroit : on en génère un nouveau qui part du drapeau
    store.update((p) => (p.site = { ...p.site, start }));
    genParams = { ...genParams, audience: store.project.audience, seed: randomSeed() };
    runGenerator(genParams);
    toast('Le parc ne tenait pas tel quel à cet endroit : nouveau parc construit depuis le drapeau — Ctrl+Z pour revenir.', 5500);
  }
};
viewport.onDecorSelect = (uid) => {
  const d = uid ? store.project.decor?.find((x) => x.uid === uid) : null;
  if (d) toast(`${DECOR[d.type].name} : glissez pour déplacer · R pour pivoter · Suppr pour retirer`, 4000);
};
viewport.onStroke = (pts) => {
  const params = { ...genParams, audience: store.project.audience, seed: randomSeed() };
  const res = followStroke(store.project.site, store.project.modules, pts, params);
  if (!res || !res.modules.length) {
    toast('Aucun module ne peut suivre ce tracé ici : trop court, trop près du bord ou d’autres modules.');
    return;
  }
  const added = res.modules.map((m) => ({ ...m, uid: store.newUid() }));
  const had = store.project.modules.length > 0;
  const swap = res.replaced;
  const old = swap && store.project.modules.find((m) => m.uid === swap.uid)?.type;
  store.update((p) => {
    if (swap) p.modules = p.modules.map((m) => (m.uid === swap.uid ? { ...m, type: swap.type } : m));
    p.modules.push(...added);
  });
  store.select(added.map((m) => m.uid));
  track('pen', { modules: added.length, length: Math.round(res.length) });
  const pct = Math.round(res.coverage * 100);
  const shape = { droit: 'ligne droite', segments: 'segments droits et virages', boucle: 'boucle' }[res.shape];
  toast(`${added.length} modules en ${shape}${res.extended ? `, reliés au parc${old ? ` (${spec(old).name} devient une Junction)` : ''}` : had ? ', à côté du parc : rapprochez-les pour les relier' : ''}${pct < 90 ? ` (${pct} % du tracé)` : ''} — Ctrl+Z pour annuler`);
};
const tip = $('#tooltip');
viewport.onHover = (m, x, y) => {
  if (!m) {
    tip.hidden = true;
    return;
  }
  const s = spec(m.type);
  tip.innerHTML = `<b>${esc(s.name)}</b> <span>${s.displaySize ?? `${num(s.L)} × ${num(s.W)} m`} · ${num(s.H)} m</span>`;
  tip.style.left = `${x + 14}px`;
  tip.style.top = `${y + 14}px`;
  tip.hidden = false;
};

// ------------------------------------------------ actions

const fileInput = $<HTMLInputElement>('#file-input');
fileInput.onchange = async () => {
  const f = fileInput.files?.[0];
  if (!f) return;
  try {
    store.setProject(parseProject(await f.text()));
    account.currentParkId = null;
    viewport.frameAll();
    toast(`« ${store.project.name} » importé`);
  } catch (e) {
    toast(`Impossible d'ouvrir ce fichier : ${(e as Error).message}`);
  }
  fileInput.value = '';
};

const actions: Record<string, (btn: HTMLElement) => void> = {
  new: () => {
    // le parc affiché reste en place tant qu'aucun terrain n'est choisi
    closeFlyout();
    openStartDialog();
  },
  open: () => fileInput.click(),
  'my-parks': () => {
    parksTab = 'projects';
    flyout = null;
    openFlyout('parks');
  },
  save: async () => {
    autosave(store.project);
    if (account.loggedIn) {
      try {
        await account.save(store.project, false, projectStats());
        refreshGuide();
        toast('Parc enregistré dans votre compte');
        if (flyout === 'parks') (flyout = null), openFlyout('parks');
      } catch (e) {
        if ((e as { code?: string }).code === 'parks_limit') return toast(`${(e as Error).message}`, 6000);
        toast(`Enregistrement en ligne impossible : ${(e as Error).message}`);
      }
      return;
    }
    askAccount('save');
  },
  account: (btn) => (account.loggedIn ? toggleAccountMenu(btn) : openAuthDialog(afterLogin)),
  'export-menu': (btn) => {
    const r = btn.getBoundingClientRect();
    exportMenu.style.top = `${$('.topbar').getBoundingClientRect().bottom + 8}px`;
    exportMenu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 270))}px`;
    accountMenu.hidden = true;
    exportMenu.hidden = !exportMenu.hidden;
  },
  report: () => {
    track('export_pdf', { total: store.derived.stats.total });
    if (!printReport(store.project, store.derived.stats, store.derived.issues, viewport.screenshot())) toast('Autorisez les fenêtres pop-up pour ouvrir le dossier du parc');
  },
  csv: () => {
    track('export_csv');
    downloadCSV(store.project, store.derived.stats);
  },
  json: () => downloadJSON(store.project),
  png: () => downloadPNG(viewport.screenshot(), store.project.name),
  publish: () => void publishPark(),
  share: async () => {
    track('share');
    const link = shareLink(store.project);
    history.replaceState(null, '', link);
    try {
      await navigator.clipboard.writeText(link);
      toast('Lien de partage copié');
    } catch {
      toast('Lien de partage placé dans la barre d’adresse');
    }
  },
  'anchors-gpx': () => withGeo((g) => exportAnchors(store.project, g, 'gpx')),
  'anchors-kml': () => withGeo((g) => exportAnchors(store.project, g, 'kml')),
  'anchors-csv': () => withGeo((g) => exportAnchors(store.project, g, 'csv')),
  'anchors-print': () => withGeo((g) => !printAnchorPlan(store.project, g) && toast('Autorisez les fenêtres pop-up pour imprimer le plan')),
  undo: () => rewind('undo'),
  redo: () => rewind('redo'),
  random: surprise,
  play: startPlay,
  'gen-settings': openGeneratorDialog,
  write: () => write.toggle(),
  word: () => write.open('word'),
};
/** Exports réservés aux comptes : le visiteur crée son compte (le projet y est sauvegardé), puis l'export part. */
const EXPORT_ACTIONS = new Set(['report', 'csv', 'png', 'json', 'share', 'anchors-gpx', 'anchors-kml', 'anchors-csv', 'anchors-print']);
document.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (btn && actions[btn.dataset.action!]) {
    e.stopPropagation();
    const a = btn.dataset.action!;
    if (a !== 'export-menu') exportMenu.hidden = true;
    if (closedAction(a)) return;
    if (a === 'open' && !account.loggedIn) return askAccount('import', () => actions.open(btn));
    if (EXPORT_ACTIONS.has(a) && !account.loggedIn) {
      askAccount('export', () => actions[a](btn));
      return;
    }
    actions[a](btn);
    return;
  }
  exportMenu.hidden = true;
});

// ------------------------------------------------ clavier

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.querySelector('dialog[open]')) return;
  if (play.active) {
    if (e.key === 'Escape' || e.key === ' ') play.stop();
    return;
  }
  if (e.key === ' ') return e.preventDefault(), startPlay();
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (ctrl && k === 'z' && !e.shiftKey) return e.preventDefault(), rewind('undo');
  if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) return e.preventDefault(), rewind('redo');
  if (ctrl && k === 'd') return e.preventDefault(), duplicateSelection();
  if (ctrl && k === 's') return e.preventDefault(), actions.save(document.body);
  if (ctrl && k === 'a') return e.preventDefault(), store.select(store.project.modules.map((m) => m.uid));
  if (ctrl) return;
  // aménagement sélectionné (gradins, transats…) : R pivote, Suppr retire, Échap désélectionne
  const deco = viewport.decorSelected;
  if (deco && (k === 'r' || k === 'delete' || k === 'backspace' || k === 'escape')) {
    e.preventDefault();
    if (k === 'escape') return viewport.selectDecor(null);
    store.update((p) => {
      if (k === 'r') {
        const d = p.decor?.find((x) => x.uid === deco);
        if (d) d.rot = (d.rot + (e.shiftKey ? Math.PI / 12 : Math.PI / 2)) % (Math.PI * 2);
      } else p.decor = (p.decor ?? []).filter((x) => x.uid !== deco);
    });
    return;
  }
  if (k === 'delete' || k === 'backspace') return e.preventDefault(), deleteSelection();
  if (/^[1-9]$/.test(k) && recent[Number(k) - 1]) return addModule(recent[Number(k) - 1]);
  if (k === 'c') return closeFlyout(), write.close(), catalog.toggle();
  if (k === 'v') return setTool('select');
  if (k === 'h') return setTool(tool === 'hand' ? 'select' : 'hand');
  if (k === 'p') return setTool(tool === 'pen' ? 'select' : 'pen');
  if (k === 'b') return setTool(tool === 'shore' ? 'select' : 'shore');
  if (k === 'd') return setTool(tool === 'flag' ? 'select' : 'flag');
  if (k === 'r') return rotateSelection(e.shiftKey ? 15 : 90);
  if (k === 'g') return surprise();
  if (k === 'f') return viewport.focusSelection();
  if (k === '?') return openFlyout('help');
  if (k === 'escape') {
    if (catalog.isOpen()) return catalog.close();
    if (flyout) return closeFlyout();
    if (tool !== 'select') return setTool('select');
    return store.select([]);
  }
  const step = e.shiftKey ? 0.1 : 0.5;
  if (e.key === 'ArrowLeft') return e.preventDefault(), nudge(-step, 0);
  if (e.key === 'ArrowRight') return e.preventDefault(), nudge(step, 0);
  if (e.key === 'ArrowUp') return e.preventDefault(), nudge(0, -step);
  if (e.key === 'ArrowDown') return e.preventDefault(), nudge(0, step);
});

// ------------------------------------------------ guidage : conseils, vues, visite, aide

function fixPark() {
  const lines = runCommand({ kind: 'fix' } as Command);
  toast(lines.join('\n'), 7000);
}

/** Conseil du moment et état d'enregistrement : à jour après chaque action. */
function refreshGuide() {
  const { site, modules } = store.project;
  // le parc proposé a été modifié : sa carte n'a plus lieu d'être
  if (foundPark && foundPark !== JSON.stringify(modules)) (foundPark = null), hideFound();
  const errors = store.derived.issues.filter((i) => i.level === 'error').length;
  const sel = store.selected();
  const alone = sel.length === 1 && modules.length > 1 && spec(sel[0].type).role !== 'watch' && spec(sel[0].type).ports.length > 0 && !store.derived.graph.usedPorts.get(sel[0].uid)?.size;
  const busy = catalog.isOpen() || flyout === 'help' || flyout === 'templates' || play.active;
  renderHint($('#hint'), busy ? null : hintFor({ tool, pool: site.kind === 'pool', modules: modules.length, selected: sel.length, alone, decor: viewport.decorEditing, errors }), hintDo);
  const cloud = account.loggedIn && account.currentParkId !== null && account.savedProject === JSON.stringify(store.project);
  const save = $('#save-state');
  const label = !modules.length ? '' : cloud ? 'Enregistré dans votre compte' : account.loggedIn ? 'Modifications à enregistrer' : 'Brouillon sur cet appareil';
  if (save.dataset.label !== label) {
    save.dataset.label = label;
    save.innerHTML = label ? `${icon(cloud ? 'check' : account.loggedIn ? 'cloud' : 'pen', 12)}<span>${label}</span>` : '';
    save.classList.toggle('todo', account.loggedIn && !cloud);
    Object.assign(save.dataset, { tip: 'Enregistrer', tipText: account.loggedIn ? 'Garde la dernière version du parc dans votre compte.' : 'Avec un compte gratuit, retrouvez ce parc sur tous vos appareils.', tipKey: 'Ctrl+S' });
  }
  // bouton de la barre du haut : « Enregistré » tant que rien n'a changé depuis
  const state = cloud ? 'done' : 'todo';
  if (saveBtn.dataset.state !== state) {
    saveBtn.dataset.state = state;
    saveBtn.innerHTML = `${icon(cloud ? 'check' : 'save', 16)}<span>${cloud ? 'Enregistré' : 'Enregistrer'}</span>`;
    saveBtn.setAttribute('aria-label', cloud ? 'Parc enregistré dans votre compte' : 'Enregistrer le parc');
  }
  Object.assign(saveBtn.dataset, { tip: 'Enregistrer', tipText: account.loggedIn ? 'Garde la dernière version du parc dans votre compte.' : 'Avec un compte gratuit, retrouvez ce parc sur tous vos appareils.', tipKey: 'Ctrl+S' });
}

/** Bilan ouvert sur les points à corriger. */
function showCheck() {
  closeFlyout();
  catalog.close();
  openCheck();
  refreshUI();
}
const hintDo = (d: HintDo) => {
  if (d === 'exit') setTool('select');
  else if (d === 'random') surprise();
  else if (d === 'fix') fixPark();
  else showCheck();
};

{
  const bar = $('#viewbar');
  const views: [string, string, string, () => void][] = [
    ['minus', 'Éloigner', '', () => viewport.zoom(1.3)],
    ['plus', 'Rapprocher', '', () => viewport.zoom(1 / 1.3)],
    ['cube', 'Vue 3D', '3D', () => viewport.frameAll(false)],
    ['top', 'Vue du dessus', 'Dessus', () => viewport.frameAll(true)],
  ];
  const TIP: Record<string, string> = { minus: 'La molette fait la même chose.', plus: 'La molette fait la même chose.', cube: 'Recadre tout le parc en perspective.', top: 'Le parc en plan, comme sur une carte.' };
  for (const [ic, name, label, fn] of views) {
    const b = h(`<button ${tipAttrs(name, TIP[ic], '', 'top')}>${icon(ic, 17)}${label ? `<span>${label}</span>` : ''}</button>`);
    b.onclick = fn;
    bar.appendChild(b);
  }
}

const TOUR = (): Stop[] => [
  { target: '#hotbar', title: 'Composer le parc', text: '« Parc surprise » en invente un en un clic, « Sur mesure » suit vos réglages, « Écrivez votre parc » répond à vos demandes, et « Ajouter un module » ouvre le catalogue.' },
  { target: '#toolrail', title: 'Choisir son terrain', text: 'Plan d’eau règle les dimensions ou retrouve votre vrai lac sur la carte. Modèles propose des parcs prêts à l’emploi.' },
  { target: '#viewbar', title: 'Regarder sous tous les angles', text: 'Zoomez, passez en 3D ou en vue du dessus. Avec la souris : clic molette pour tourner, clic droit pour décaler.' },
  { target: '#hud', title: 'Le bilan du parc', text: 'Score, prix et capacité, à jour à chaque modification. Dépliez-le pour les conseils.' + (isMax() ? ' Le dossier du parc s’imprime depuis cette carte.' : ' Un conseiller peut aussi regarder votre parc avec vous.') },
  { target: '[data-action=play]', title: 'Voir le parc vivre', text: '« Visiter » lance un film de votre parc, avec le public sur les modules. Échap pour revenir à la conception.' },
  { target: innerWidth > 760 ? '[data-action=write]' : '.tool.write', title: 'Écrire ce que vous voulez', text: 'Une demande : « ajoute un toboggan », « 200 personnes pour 300 000 € », ou une question. Ou un mot sur l’eau, composé en modules et lisible vu du ciel.' },
];
function startTour() {
  closeFlyout();
  catalog.close();
  if (hudOpen()) (foldHud(), refreshUI());
  setTool('select');
  store.select([]);
  track('tour');
  runTour(TOUR());
}

const KEYS = (): [string, string][] => [
  ['Clic', 'Sélectionner, glisser pour déplacer'],
  ['Glisser sur l’eau', 'Sélectionner une zone (Maj : ajouter)'],
  ['Double-clic', 'Recentrer la vue sur ce point'],
  ['Clic molette', 'Tourner la vue, avec n’importe quel outil'],
  ['Clic droit', 'Décaler la vue'],
  ['Molette', 'Zoomer'],
  ['V / H', 'Sélection / Main'],
  ['C', 'Catalogue'],
  ['1 – 9', 'Poser un module récent'],
  ['G', 'Parc surprise'],
  ...(isMax() ? ([['P / B / D', 'Stylo / berges / drapeau de départ']] as [string, string][]) : []),
  ['R / Maj+R', 'Pivoter de 90° / 15°'],
  ['Flèches', 'Déplacer de 50 cm (Maj : 10 cm)'],
  ['Alt', 'Déplacer sans accroche automatique'],
  ['Ctrl+D / Suppr', 'Dupliquer / supprimer'],
  ['Ctrl+Z / Ctrl+Y', 'Annuler / rétablir'],
  ['Espace', 'Visiter le parc'],
];
const HELP = (): HelpTopic[] => [
  { q: 'Ajouter un module', a: 'Cliquez « Ajouter un module », choisissez dans le catalogue, puis ajoutez-le depuis sa fiche. Vous pouvez aussi glisser la vignette directement sur l’eau.', show: '.slot-catalog' },
  { q: 'Relier deux modules', a: 'Approchez un module d’un autre : il s’accroche tout seul au point de connexion le plus proche. Si un module est sélectionné, le suivant se pose à sa suite.' },
  { q: 'Déplacer ou pivoter', a: 'Glissez le module pour le déplacer. La touche R, ou les boutons de sa fiche en bas à droite, le font pivoter.' },
  { q: 'Changer de plan d’eau', a: '« Plan d’eau », dans la colonne de gauche, règle les dimensions et la profondeur. Pour repartir d’un autre terrain, passez par Fichier, puis « Nouveau parc ».', show: '#toolrail' },
  { q: 'Demander un parc ou une retouche', a: '« Écrivez votre parc », puis « Une demande » : décrivez votre projet, demandez un changement (« ajoute un toboggan », « enlève les tours ») ou posez une question.', show: '[data-action=write]' },
  { q: 'Écrire un mot vu du ciel', a: '« Écrivez votre parc », puis « Un mot sur l’eau » : lettres, chiffres, ponctuation simple et cœur se composent en modules. Le mot remplace le parc ou se pose à côté, et la vue passe au-dessus pour le lire.', show: '[data-action=write]' },
  { q: 'Corriger une erreur', a: 'Le bilan, en haut à droite, liste les points à corriger. Cliquez un point pour voir le module concerné, ou laissez faire « Corriger automatiquement ».', show: '#hud' },
  { q: 'Remonter quand on tombe à l’eau', a: `Les repères turquoise montrent les marches, qui sont sous l’eau. ${isMax() ? '« Nage », dans la barre de gauche,' : 'Affichage, puis « Distance à la nage jusqu’à une marche »,'} colorie l’eau : vert à côté d’une marche, orange au loin, rouge là où l’on ne peut pas remonter. « Placer les marches », à l’étape 3, corrige sur place.`, show: '#hud' },
  { q: 'Tourner autour du parc', a: 'Clic molette et glisser pour tourner, clic droit pour décaler, molette pour zoomer. Sans molette : prenez l’outil Main.', show: '#viewbar' },
  ...(isMax() ? [{ q: 'Réaménager un parc existant', a: '« Atelier », dans la barre de gauche : choisissez un parc de votre compte ou glissez son fichier. Vous voyez les agencements possibles avec les mêmes modules, avec un budget en plus ou avec des modules choisis, ce que chacun fait gagner ou perdre, et les ancres à reprendre.', show: '#toolrail' }] : []),
  { q: 'Enregistrer et retrouver mon parc', a: 'Le parc est gardé sur cet appareil au fur et à mesure. Avec un compte gratuit, il se retrouve partout, dans Fichier puis « Mes parcs ».', show: '[data-action=export-menu]' },
  { q: 'Obtenir un prix', a: `${isMax() ? 'Le prix HT estimé' : 'La fourchette de prix'} s’affiche en haut à droite et suit vos modifications. ${isMax() ? '« Détail du prix » donne chaque poste, et « Dossier du parc » imprime le tout avec une image et la liste des modules.' : 'Pour un prix ferme, montrez votre parc à un conseiller depuis cette même carte.'}`, show: '#hud' },
];

initTips();
// Aide et étapes suivent le compte (enregistrement, édition)
account.onChange(refreshGuide);

// ------------------------------------------------ simulateur, galerie, fonctions du compte

function showBusiness() {
  if (!store.project.modules.length) return toast('Construisez d’abord votre parc.');
  const st = store.derived.stats;
  track('simulate', { capacity: st.capacity });
  openBusiness({ name: store.project.name, capacity: st.capacity, total: st.total, watchPosts: st.watchPosts }, {
    quote: (message) => openQuote({ title: 'Demander un devis', message }),
    ask: () => openQuote({ title: 'Poser une question' }),
    sent: quoted,
    report: () => actions.report(document.body),
  });
}

async function publishPark() {
  if (!store.project.modules.length) return toast('Construisez d’abord votre parc.');
  if (store.derived.issues.some((i) => i.level === 'error')) {
    toast('Corrigez d’abord les erreurs du parc : tapez « corrige les erreurs » dans « Écrivez votre parc », ou ouvrez le bilan.', 5000);
    return;
  }
  // photo prise sans sélection ni repères
  store.select([]);
  const opts = { ...viewport.opts };
  Object.assign(viewport.opts, { grid: false, ports: false, zones: false, steps: false, swim: false, anchors: false, buoys: false, watch: false });
  viewport.refreshOverlays();
  viewport.frameAll();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const thumb = await thumbnail(viewport.screenshot(), 720, 405);
  Object.assign(viewport.opts, opts);
  viewport.refreshOverlays();
  openPublish({ project: store.project, stats: store.derived.stats, summary: projectStats(), score, thumb, remixOf, toast, needAccount: (then) => askAccount('publish', then) });
}

/** Applique l'édition du compte à toute l'interface. */
let shownEdition = '';
function refreshEdition() {
  refreshBrand();
  refreshUserBtn();
  refreshExportMenu();
  viewport.watchZones = isMax();
  if (!isMax()) viewport.opts.watch = viewport.opts.anchors = false;
  const key = `${isMax()}${account.loggedIn}`;
  if (key !== shownEdition) {
    // le quadrillage sert à implanter : distrayant tant que le dessin n'est pas ouvert
    if (!shownEdition.startsWith(String(isMax()))) viewport.opts.grid = isMax();
    if (!isMax()) Object.assign(viewport.opts, { watch: false, anchors: false });
    shownEdition = key;
    if (!isMax() && DRAW_TOOLS.has(tool)) setTool('select');
    if (flyout && flyout !== 'parks') closeFlyout();
    viewport.refreshOverlays();
    catalog.redraw();
    refreshRail();
    refreshUI();
  }
}
account.onChange(refreshEdition);

/** /?gallery=ID : part d'un parc de la galerie. */
async function openGalleryFromUrl(): Promise<boolean> {
  const id = Number(new URLSearchParams(location.search).get('gallery'));
  if (!id) return false;
  try {
    const { item } = await account.call<{ item: { id: number; title: string; author: string; project: Project } }>('GET', `/gallery/${id}`);
    const known = item.project.modules.filter((m) => MODULES.some((s) => s.id === m.type));
    account.currentParkId = null;
    quoted = false;
    store.setProject({ ...item.project, name: `${item.title} (ma version)`, modules: known }, false);
    remixOf = item.id;
    history.replaceState(null, '', '/');
    viewport.frameAll();
    track('gallery_open', { id });
    toast(`Vous partez du parc « ${item.title} », signé ${item.author}. À vous de le transformer.`, 6000);
    return true;
  } catch (e) {
    toast((e as Error).message);
    return false;
  }
}

// ------------------------------------------------ démarrage

refreshEdition();
refreshRail();
initTracking();

/** Ouverture normale : projet partagé, projet en cours, ou fenêtre « Nouveau parc ». */
function openWorkspace() {
  const fromHash = projectFromHash(location.hash);
  const saved = fromHash ?? loadAutosave();
  // un projet vide sauvegardé automatiquement ne remplace pas la fenêtre « Nouveau parc »
  if (saved && (fromHash || saved.modules.length)) {
    store.setProject(saved, false);
    viewport.frameAll();
    if (fromHash) toast(`Projet partagé « ${saved.name} » chargé`);
  } else {
    refreshUI();
    viewport.frameAll();
    openStartDialog();
  }
}

/** Lien d'administration : /?park=ID ouvre un projet enregistré (le sien, ou n'importe lequel pour un administrateur). */
async function openParkFromUrl(): Promise<boolean> {
  const id = Number(new URLSearchParams(location.search).get('park'));
  if (!id || !account.loggedIn) return false;
  try {
    const park = await account.load(id);
    account.currentParkId = park.id;
    store.setProject(park.project, false);
    viewport.frameAll();
    toast(`Projet « ${park.project.name} » ouvert${account.isAdmin ? ' (administration)' : ''} — Ctrl+S pour enregistrer`);
    return true;
  } catch (e) {
    toast((e as Error).message);
    return false;
  }
}

// réglages du catalogue définis par l'administrateur (prix, capacités, modules masqués)
fetch('/api/catalog')
  .then((r) => (r.ok ? r.json() : null))
  .then((r) => {
    if (r?.overrides) {
      applyOverrides(r.overrides);
      store.update(() => {}, false);
      catalog.redraw();
    }
  })
  .catch(() => {});


refreshUI();
{
  const splash = $('#splash');
  splash.classList.add('out');
  setTimeout(() => splash.remove(), 400);
}
(async () => {
  // aperçu hors ligne lancé en Max (scripts/preview, option --max)
  if (import.meta.env.VITE_APERCU === 'max' && !account.loggedIn) await account.auth('login', '', '');
  await account.refresh();
  refreshUserBtn();
  if (await openParkFromUrl()) return;
  if (await openGalleryFromUrl()) return;
  openWorkspace();
  // depuis l'espace client : /?panel=fleet ouvre les propositions d'agencement avec mes modules
  if (new URLSearchParams(location.search).get('panel') === 'fleet' && account.loggedIn) {
    const dlg = document.getElementById('start-dialog') as HTMLDialogElement | null;
    if (dlg?.open) dlg.close();
    parksTab = 'fleet';
    flyout = null;
    openFlyout('fleet');
  }
})();
