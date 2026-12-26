import { MODULES, spec } from '../catalog/modules';
import { computeAnchors } from '../core/anchors';
import { footprint, obbCorners } from '../core/geometry';
import type { Placed, Project, Vec2 } from '../core/types';
import { changes, figures, fitting, merit, reworks, sum, type Ask, type Counts, type Rework, type Topic } from '../generator/rework';
import type { Job } from '../generator/rework.worker';
import { eur, num, parseProject } from '../io/export';
import { track } from '../io/track';
import { rangeText } from '../core/edition';
import { bestAngle, closeStudio, parkShot, type ShotExtra } from '../scene/parkshot';
import { isMax } from './access';
import { account } from './account';
import './atelier.css';
import { seasonRevenue } from './business';
import { icon } from './icons';
import { esc, h, moduleArt, sizeOf } from './panels';

/*
 * L'atelier : repartir d'un parc existant (affiché, enregistré ou reçu en fichier) et voir ce qu'il peut devenir.
 * Les mêmes modules autrement, avec un budget en plus, ou avec des modules choisis. Chaque proposition dit ce
 * que l'on gagne et ce que l'on perd.
 *
 * Tout le monde part du parc affiché, sans compte, avec des mots simples et des fourchettes de prix. Les
 * professionnels ont en plus les parcs du compte et les fichiers, le plan technique, le détail des ancres, les
 * achats chiffrés, le tri et les limites, le tableau comparatif et une fiche à imprimer par proposition.
 */

export interface AtelierHost {
  project: () => Project;
  parkId: () => number | null;
  /** Montre un parc en 3D (`id` : son numéro dans le compte, s'il en vient). */
  show: (project: Project, id: number | null) => void;
  uid: () => string;
  toast: (t: string, ms?: number) => void;
  /** Parler du parc affiché à un conseiller (visiteurs et comptes ordinaires). */
  quote: () => void;
}

const pl = (n: number) => (n > 1 ? 's' : '');
/** Trois demandes : verbe, explication et schéma. */
const mark = (d: string) => `<svg class="at-ico" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const GOALS: Record<Ask['kind'], { name: string; text: string; pro: string; proText: string; ico: string }> = {
  same: {
    name: 'Renouveler',
    text: 'Les mêmes modules, un nouveau parcours. Rien à acheter.',
    pro: 'Réagencer',
    proText: 'Les mêmes modules, disposés autrement. Aucun achat.',
    ico: mark('<rect x="6" y="6" width="14" height="14" rx="2.5"/><rect class="hot" x="28" y="28" width="14" height="14" rx="2.5"/><path d="M27 11h6.500a3.500 3.500 0 013.500 3.500V21M33.500 18l3.500 3.500 3.500-3.500M21 37h-6.500a3.500 3.500 0 01-3.500-3.500V27M7.500 30l3.500-3.500 3.500 3.500"/>'.replace(/500/g, '5')),
  },
  budget: {
    name: 'Agrandir',
    text: 'Donnez un budget, et voyez ce que votre parc peut devenir.',
    pro: 'Agrandir',
    proText: 'Un budget en plus, et les combinaisons d’achats qu’il permet.',
    ico: mark('<rect x="5" y="29" width="14" height="14" rx="2.5"/><rect x="5" y="15" width="14" height="14" rx="2.5"/><rect x="19" y="29" width="14" height="14" rx="2.5"/><path class="hot" stroke-dasharray="3 3.2" d="M19 15h14v14H19z"/><path d="M34 14l9-9M35.5 5H43v7.5"/>'),
  },
  modules: {
    name: 'Ajouter mes envies',
    text: 'Choisissez vos modules préférés, ils trouvent leur place.',
    pro: 'Ajouter des modules',
    proText: 'Vous choisissez les modules, l’outil cherche où les intégrer.',
    ico: mark('<rect x="3" y="30" width="13" height="13" rx="2.5"/><rect x="32" y="30" width="13" height="13" rx="2.5"/><path stroke-dasharray="3 3" d="M17.5 30h13v13h-13z"/><rect class="hot" x="16.5" y="4" width="15" height="15" rx="2.5"/><path d="M24 8v7M20.5 11.500h7M24 22v5M21.500 25l2.500 2.500 2.500-2.500"/>'.replace(/500/g, '5')),
  },
};
const TOPIC: Record<Topic, string> = { places: 'users', money: 'euro', modules: 'package', score: 'chart', loops: 'rotr', steps: 'waves', watch: 'blind', check: 'alert', stock: 'folder' };
/** Ce que fait vraiment le calcul, dit pendant qu'on attend. */
const WAITS = ['Recherche d’agencements…', 'Contrôle des zones de glisse…', 'Décompte des ancres à reprendre…', 'Comparaison des capacités et des recettes…', 'Contrôle des angles morts…'];
const WAITS_EASY = ['On essaie d’autres parcours…', 'On vérifie que tout le monde glisse en sécurité…', 'On compte les nouvelles places…'];
/** Tri des propositions (professionnels). */
const SORTS: Record<string, [string, (r: Rework) => number]> = {
  merit: ['Meilleur équilibre', (r) => -merit(r)],
  anchors: ['Moins d’ancres à reprendre', (r) => r.anchors.rework],
  places: ['Plus de places', (r) => -r.after.capacity],
  cost: ['Moins d’achats', (r) => r.cost],
};
const LIMITS: [number, string][] = [[Infinity, 'Toutes'], [20, '20 au plus'], [10, '10 au plus'], [5, '5 au plus'], [0, 'Aucune']];
const SHOT: [number, number] = [1080, 480];

/** Photos en 3D, prises l'une après l'autre pour ne pas figer la fenêtre. */
const shots = new Map<string, string>();
const queue: (() => void)[] = [];
let shooting = false;
function photo(el: HTMLElement, key: string, mods: Placed[], angle: number, extra?: ShotExtra) {
  const put = (url: string) => {
    const img = new Image();
    img.alt = '';
    img.src = url;
    el.querySelector('img')?.remove();
    el.prepend(img);
  };
  const ready = shots.get(key);
  if (ready) return put(ready);
  queue.push(() => {
    if (!el.isConnected) return;
    try {
      const url = shots.get(key) ?? parkShot(mods, ...SHOT, angle, extra);
      if (shots.size > 60) shots.delete(shots.keys().next().value!);
      shots.set(key, url);
      put(url);
    } catch {
      el.classList.add('flat'); // sans 3D disponible, le plan reste
    }
  });
  if (shooting) return;
  shooting = true;
  const next = () => {
    const job = queue.shift();
    if (!job) return void (shooting = false);
    job();
    setTimeout(next, 24);
  };
  setTimeout(next, 60);
}
const keyOf = (mods: Placed[]) => mods.map((m) => `${m.type}${m.x.toFixed(1)}${m.z.toFixed(1)}${m.rot.toFixed(1)}`).join();
const angleOf = (mods: Placed[]) => bestAngle(mods, SHOT[0] / SHOT[1]);

/** Repère de chaque type de module acheté : le même numéro sur le plan et dans la liste d'achats. */
const marksOf = (r?: Rework) => new Map(Object.keys(r?.bought ?? {}).map((id, i) => [id, i + 1]));

/** Plan technique vu de dessus, à l'échelle : quadrillage de 5 m, cotes, modules, ancres gardées et à poser. */
function plan(from: Placed[], r?: Rework, tech = true): string {
  const to = r?.modules ?? from;
  const span = (pts: Vec2[]) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), z0: Math.min(...pts.map((p) => p.z)), z1: Math.max(...pts.map((p) => p.z)) });
  // cadre en largeur : un parc plus haut que large est couché d'un quart de tour
  const raw = span([...from, ...to]);
  const lay = raw.z1 - raw.z0 > raw.x1 - raw.x0;
  const turn = (p: Vec2): Vec2 => (lay ? { x: -p.z, z: p.x } : p);
  const stay = (r?.anchors.stay ?? []).map(turn);
  const redo = (r?.anchors.redo ?? []).map(turn);
  const poly = (m: Placed, cls: string) => footprint(m, spec(m.type)).map((o) => `<polygon class="${cls}" points="${obbCorners(o).map(turn).map((c) => `${c.x.toFixed(2)},${c.z.toFixed(2)}`).join(' ')}"/>`).join('');
  const corners = (mods: Placed[]): Vec2[] => mods.flatMap((m) => footprint(m, spec(m.type)).flatMap(obbCorners).map(turn));
  const park = span(corners(to));
  const all = span([...corners(from), ...corners(to), ...(tech ? [...redo, ...stay] : [])]);
  // unité de texte : la même taille à l'écran pour un petit et un grand parc
  const u = Math.max((all.x1 - all.x0) / 2.1, all.z1 - all.z0) / 100;
  const box = { x: all.x0 - 12 * u, z: all.z0 - 5 * u, w: all.x1 - all.x0 + 18 * u, h: all.z1 - all.z0 + 17 * u };
  const shapes = to.map((m) => poly(m, r?.state.get(m.uid) ?? 'kept')).join('');
  if (!tech) return `<svg class="at-plan" viewBox="${box.x} ${box.z} ${box.w} ${box.h}" aria-hidden="true">${shapes}</svg>`;
  const moved = r ? from.filter((m) => !to.some((n) => n.type === m.type && r.state.get(n.uid) === 'kept' && Math.hypot(n.x - m.x, n.z - m.z) < 0.2)) : [];
  const marks = marksOf(r);
  const tags = r
    ? to
        .filter((m) => r.state.get(m.uid) === 'new')
        .map((m) => ({ type: m.type, ...turn({ x: m.x, z: m.z }) }))
        .map((m) => `<g class="tag" transform="translate(${m.x.toFixed(2)} ${m.z.toFixed(2)}) scale(${u.toFixed(3)})"><circle r="2.6"/><text y="1.25">${marks.get(m.type)}</text></g>`)
        .join('')
    : '';
  const dots = (pts: Vec2[], cls: string, k: number) => pts.map((a) => `<circle class="${cls}" cx="${a.x.toFixed(2)}" cy="${a.z.toFixed(2)}" r="${(k * u).toFixed(2)}"/>`).join('');
  const n = (v: number) => num(v, 1);
  const [zd, xd] = [all.z1 + 5 * u, all.x0 - 5 * u];
  // cotes hors tout du parc, comme sur un plan d'exécution
  const cotes = `<g class="cote" style="font-size:${(4.2 * u).toFixed(2)}px"><path d="M${park.x0} ${zd}H${park.x1}M${park.x0} ${zd - 1.5 * u}v${3 * u}M${park.x1} ${zd - 1.5 * u}v${3 * u}M${xd} ${park.z0}V${park.z1}M${xd - 1.5 * u} ${park.z0}h${3 * u}M${xd - 1.5 * u} ${park.z1}h${3 * u}"/><text x="${(park.x0 + park.x1) / 2}" y="${zd + 5 * u}">${n(park.x1 - park.x0)} m</text><text transform="translate(${xd - 2 * u} ${(park.z0 + park.z1) / 2}) rotate(-90)">${n(park.z1 - park.z0)} m</text></g>`;
  return `<svg class="at-plan" viewBox="${box.x} ${box.z} ${box.w} ${box.h}" role="img" aria-label="Plan du parc vu de dessus, quadrillage de 5 m"><defs><pattern id="at-grid" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5"/></pattern></defs><rect class="grid" x="-600" y="-600" width="1200" height="1200" fill="url(#at-grid)"/>${r?.anchors.rework ? moved.map((m) => poly(m, 'was')).join('') : ''}${shapes}${dots(stay, 'stay', 0.75)}${dots(redo, 'redo', 1.15)}${tags}${cotes}</svg>`;
}

const anchorText = ({ anchors: a }: Rework) => {
  const parts = [a.moved && `${a.moved} à déplacer`, a.added && `${a.added} à ajouter`, a.removed && `${a.removed} à retirer`].filter(Boolean);
  return parts.length ? `${parts.join(', ')}, ${a.kept} en place` : `Les ${a.before} ancres restent en place`;
};

/** Médaille : disque doré, ruban, et le sujet au centre. */
const medal = (ico: string) => `<svg viewBox="0 0 64 72" aria-hidden="true"><path d="M17 40 8 67l11-4 6 9 9-26z" fill="#0057d9"/><path d="M47 40l9 27-11-4-6 9-9-26z" fill="#003f9e"/><circle cx="32" cy="28" r="27" fill="#c98a00"/><circle cx="32" cy="26" r="26" fill="#ffd21f"/><circle cx="32" cy="26" r="20" fill="#ffe680"/><path d="M14 17a20 20 0 0114-10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><g transform="translate(19 13) scale(1.08)" color="#003865">${icon(ico, 24)}</g></svg>`;

/** Pour un visiteur, l'ampleur des travaux suffit. */
const works = ({ anchors: a }: Rework) => (!a.rework ? 'Aucun ancrage à reprendre' : a.rework <= a.before * 0.15 ? 'Mise en place légère' : a.rework <= a.before * 0.4 ? 'Mise en place moyenne' : 'Mise en place importante');

export function initAtelier(host: AtelierHost) {
  const dlg = document.body.appendChild(h('<dialog class="dialog atelier" aria-label="Atelier de réaménagement"></dialog>')) as HTMLDialogElement;
  const bar = document.body.appendChild(h('<div class="found glass at-bar" role="status" hidden></div>'));
  let source: { project: Project; id: number | null } | null = null;
  /** Demande choisie sur la première page ; « Retour » permet d'en changer. */
  let tab: Ask['kind'] = 'same';
  let step: 'pick' | 'bench' = 'pick';
  let budget = 30000;
  let picks: Counts = {};
  let results: Rework[] = [];
  let busy = false;
  /** Même point de vue pour toutes les photos d'un parc : on compare d'un coup d'œil. */
  let angle = 0;
  let view: '3d' | 'plan' | 'table' = '3d';
  /** Étendue professionnelle, relue à chaque ouverture. */
  let pro = false;
  let sort = 'merit';
  let limit = Infinity;
  /** Dernier onglet pour lequel un calcul a été lancé. */
  let asked: Ask['kind'] | null = null;
  let talk = 0;
  let stop: () => void = () => {};
  /** Modules de la proposition montrée en 3D : la barre s'efface quand un autre parc prend sa place. */
  let shown: Set<string> | null = null;
  const q = <T extends HTMLElement>(sel: string) => dlg.querySelector<T>(sel)!;

  const head = (title: string, text: string, back = false) => `<div class="dlg-head at-head">${back ? `<button class="btn at-back" data-a="back">${icon('chevron', 16)}<span>Retour</span></button>` : ''}<div><h2>${title}</h2><p>${text}</p></div><button class="icon-btn dlg-x" data-a="close" aria-label="Fermer">${icon('x', 18)}</button></div>`;
  const close = () => dlg.close();

  // ---------------------------------------------------------- 1. choisir le parc

  async function read(f: File | undefined) {
    if (!f) return;
    try {
      const project = parseProject(await f.text());
      if (!project.modules.length) throw new Error('Ce fichier ne contient aucun module.');
      take(project, null);
    } catch (e) {
      const m = e instanceof SyntaxError ? 'Ce fichier n’est pas un parc My Park.' : (e as Error).message;
      if (step === 'pick') q('.at-err').textContent = m;
      else host.toast(m);
    }
  }

  function drawPick() {
    step = 'pick';
    pro = isMax();
    if (!pro) return drawEasy();
    const cur = host.project();
    // revenu en arrière avec un parc importé ou lu dans le compte : il reste proposé, sans avoir à le reprendre
    const last = source && keyOf(source.project.modules) !== keyOf(cur.modules) ? source : null;
    const tile = (a: string, label: string, p: Project) => `<button class="at-park now" data-a="${a}"><span class="at-map">${plan(p.modules)}</span><span><small>${label}</small><b>${esc(p.name)}</b><em>${p.modules.length} module${pl(p.modules.length)}</em></span></button>`;
    dlg.innerHTML = `${head('Atelier de réaménagement', 'Partez d’un parc existant et comparez ses évolutions possibles.')}
      <div class="dlg-body at-pick">
        <h3>Votre projet</h3>
        <div class="at-goals" role="radiogroup" aria-label="Votre projet">${Object.entries(GOALS).map(([k, g]) => `<button role="radio" data-g="${k}">${g.ico}<span><b>${g.pro}</b><small>${g.proText}</small></span></button>`).join('')}</div>
        <h3>Le parc de départ</h3>
        <div class="at-from">
          ${last ? tile('last', 'Parc en cours', last.project) : ''}
          ${cur.modules.length ? tile('current', 'Parc affiché', cur) : ''}
          <label class="at-drop">${icon('file', 26)}<b>Glissez un fichier de parc</b><span>ou <u>choisissez-le</u> (.json)</span><input type="file" accept=".json,application/json"></label>
        </div>
        <p class="at-err" role="alert"></p>
        <div class="at-saved" hidden><h3>Parcs enregistrés</h3><div class="at-parks"></div></div>
      </div>`;
    q('[data-a=close]').onclick = close;
    const goals = dlg.querySelectorAll<HTMLElement>('[data-g]');
    const choose = () =>
      goals.forEach((g) => {
        g.classList.toggle('on', g.dataset.g === tab);
        g.setAttribute('aria-checked', String(g.dataset.g === tab));
      });
    goals.forEach((g) => (g.onclick = () => ((tab = g.dataset.g as Ask['kind']), choose())));
    choose();
    dlg.querySelector<HTMLElement>('[data-a=current]')?.addEventListener('click', () => take(structuredClone(host.project()), host.parkId()));
    dlg.querySelector<HTMLElement>('[data-a=last]')?.addEventListener('click', () => take(last!.project, last!.id));
    for (const [a, p] of [['last', last?.project], ['current', cur]] as const) if (p?.modules.length && (a === 'current' || last)) photo(q(`[data-a=${a}] .at-map`), keyOf(p.modules), p.modules, angleOf(p.modules));
    q<HTMLInputElement>('input[type=file]').onchange = (e) => void read((e.target as HTMLInputElement).files?.[0]);
    if (account.loggedIn) void drawSaved(q('.at-saved'));
  }

  /** Visiteurs et comptes ordinaires : on part du parc affiché, il n'y a qu'une envie à choisir. */
  function drawEasy() {
    const cur = host.project();
    const some = cur.modules.length > 0;
    dlg.innerHTML = `${head('L’atelier', 'Faites évoluer votre parc : choisissez une envie, comparez, gardez ce qui vous plaît.')}
      <div class="dlg-body at-pick at-easy">
        ${some ? `<div class="at-now"><span class="at-map">${plan(cur.modules, undefined, false)}</span><p><b>${esc(cur.name)}</b>, ${cur.modules.length} module${pl(cur.modules.length)}</p></div>` : '<p class="at-none">Il faut d’abord un parc sur l’eau : « Parc surprise » en crée un en un clic, puis revenez ici.</p>'}
        <h3>Que voulez-vous en faire&nbsp;?</h3>
        <div class="at-goals">${Object.entries(GOALS).map(([k, g]) => `<button data-g="${k}" ${some ? '' : 'disabled'}>${g.ico}<span><b>${g.name}</b><small>${g.text}</small></span></button>`).join('')}</div>
      </div>`;
    q('[data-a=close]').onclick = close;
    dlg.querySelectorAll<HTMLElement>('[data-g]').forEach(
      (g) =>
        (g.onclick = () => {
          tab = g.dataset.g as Ask['kind'];
          take(structuredClone(host.project()), host.parkId());
        }),
    );
    if (some) photo(q('.at-now .at-map'), keyOf(cur.modules), cur.modules, angleOf(cur.modules));
  }

  /** Parcs du compte, avec leur photo dès qu'ils sont lus (le parc affiché derrière la fenêtre ne change pas). */
  async function drawSaved(box: HTMLElement) {
    try {
      const parks = (await account.list()).filter((p) => p.modules);
      box.hidden = !parks.length;
      const grid = box.querySelector<HTMLElement>('.at-parks')!;
      const load = (id: number) => account.call<{ park: { id: number; project: Project } }>('GET', `/parks/${id}`).then((r) => r.park.project);
      const cards = parks.map((p) => {
        const b = h(`<button class="at-park"><span class="at-map"></span><span><b>${esc(p.name)}</b><em>${p.modules} module${pl(p.modules)}, ${new Date(p.updated_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</em></span></button>`);
        b.onclick = async () => {
          try {
            take(await load(p.id), p.id);
          } catch (e) {
            const err = dlg.querySelector('.at-err');
            if (err) err.textContent = (e as Error).message;
          }
        };
        return grid.appendChild(b);
      });
      for (const [i, p] of parks.slice(0, 12).entries()) {
        if (!box.isConnected) return;
        const mods = await load(p.id).then((x) => parseProject(JSON.stringify(x)).modules, () => []);
        if (!mods.length || !box.isConnected) continue;
        const map = cards[i].querySelector<HTMLElement>('.at-map')!;
        map.innerHTML = plan(mods);
        photo(map, keyOf(mods), mods, angleOf(mods));
      }
    } catch (e) {
      const err = dlg.querySelector('.at-err');
      if (err) err.textContent = (e as Error).message;
    }
  }

  function take(project: Project, id: number | null) {
    source = { project, id };
    angle = angleOf(project.modules);
    picks = {};
    results = [];
    hideBar();
    drawBench();
    // un budget est déjà proposé : on montre tout de suite ce qu'il permet
    if (tab !== 'modules') run();
  }

  // ---------------------------------------------------------- 2. l'établi

  function drawBench() {
    const { project } = source!;
    const ok = new Set(fitting(project).map((s) => s.id));
    step = 'bench';
    const now = figures(project);
    const goal = GOALS[tab];
    const title = pro ? `${goal.pro}${tab === 'modules' ? ' à' : ''}` : tab === 'modules' ? 'Ajouter mes envies à' : goal.name;
    const fig = (v: number, t: string) => `<span><b>${v}</b>${t}</span>`;
    view = pro ? view : '3d';
    const opts = (l: [string | number, string][], on: string | number) => l.map(([v, t]) => `<option value="${v}" ${v === on ? 'selected' : ''}>${t}</option>`).join('');
    dlg.innerHTML = `${head(`${title} «&nbsp;${esc(project.name)}&nbsp;»`, pro ? goal.proText : goal.text, true)}
      <div class="dlg-body at-bench ${pro ? '' : 'at-easy'}">
        <aside>
          <div class="at-source"><span class="at-map">${plan(project.modules, undefined, pro)}<i>${pro ? 'Parc actuel' : 'Aujourd’hui'}</i></span><div class="at-figs">${fig(now.capacity, 'places')}${fig(now.modules, 'modules')}${pro ? fig(computeAnchors(project.modules, project.site).length, 'ancres') + fig(now.score, 'sur 100') : ''}</div></div>
          <div class="at-ask"></div>
        </aside>
        <section>
          ${pro ? `<div class="at-tools" hidden><label>Trier par<select data-s="sort">${opts(Object.entries(SORTS).map(([k, [t]]) => [k, t]), sort)}</select></label><label>Ancres à reprendre<select data-s="limit">${opts(LIMITS, limit)}</select></label><div class="seg at-view"><button data-v="3d">3D</button><button data-v="plan">Plan</button><button data-v="table">Tableau</button></div></div>` : ''}
          <div class="at-legend" hidden><span><i class="new"></i>Nouveau</span><span><i class="moved"></i>Déplacé</span><span><i class="was"></i>Avant</span><span><i class="redo"></i>Ancre à poser</span>${pro ? '<span class="on-plan"><i class="stay"></i>Ancre en place</span>' : ''}</div>
          <div class="at-list" aria-live="polite"></div>
          <div class="at-table"></div>
        </section>
      </div>`;
    q('[data-a=close]').onclick = close;
    q('[data-a=back]').onclick = () => {
      stop();
      busy = false;
      results = [];
      drawPick();
    };
    const views = dlg.querySelectorAll<HTMLElement>('.at-view button');
    const see = () => {
      views.forEach((v) => v.classList.toggle('on', v.dataset.v === view));
      q('.at-bench').classList.toggle('flat', view === 'plan');
      q('.at-bench').classList.toggle('table', view === 'table');
    };
    views.forEach((v) => (v.onclick = () => ((view = v.dataset.v as typeof view), see())));
    dlg.querySelectorAll<HTMLSelectElement>('.at-tools select').forEach(
      (el) =>
        (el.onchange = () => {
          if (el.dataset.s === 'sort') sort = el.value;
          else limit = Number(el.value);
          arrange();
        }),
    );
    see();
    photo(q('.at-source .at-map'), keyOf(project.modules), project.modules, angle);
    drawAsk(ok);
    drawList();
  }

  function drawAsk(ok: Set<string>) {
    const box = q('.at-ask');
    if (tab === 'same') {
      box.innerHTML = `<button class="btn primary" data-a="go">${icon('shuffle', 16)}<span>Autres propositions</span></button>`;
    } else if (tab === 'budget') {
      box.innerHTML = `<label class="field">${pro ? 'Budget en plus (€ HT, produits à prévoir compris)' : 'Votre budget en plus (€ HT)'}<input type="number" min="3000" step="1000" inputmode="numeric" value="${budget}"></label>
        <div class="at-chips">${[15000, 30000, 60000, 100000].map((v) => `<button class="chip" data-v="${v}">${num(v / 1000)} k€</button>`).join('')}</div>
        <button class="btn primary" data-a="go">${icon('search', 16)}<span>${pro ? 'Voir les combinaisons' : 'Voir ce que ça donne'}</span></button>`;
      const input = box.querySelector('input')!;
      const mark = () => box.querySelectorAll<HTMLElement>('.chip').forEach((c) => c.classList.toggle('on', Number(c.dataset.v) === budget));
      input.oninput = () => ((budget = Math.max(0, Math.round(Number(input.value) || 0))), mark());
      input.onkeydown = (e) => e.key === 'Enter' && run();
      box.querySelectorAll<HTMLElement>('.chip').forEach((c) => (c.onclick = () => ((budget = Number(c.dataset.v)), (input.value = String(budget)), mark(), run())));
      mark();
    } else {
      box.innerHTML = `<div class="search-wrap">${icon('search', 16)}<input type="search" placeholder="Chercher un module" aria-label="Chercher un module"></div>
        <div class="at-mods"></div><div class="at-total"></div>
        <button class="btn primary" data-a="go">${icon('search', 16)}<span>${pro ? 'Voir comment les intégrer' : 'Leur trouver une place'}</span></button>`;
      const input = box.querySelector('input')!;
      const drawTotal = () => {
        const n = sum(picks);
        box.querySelector('.at-total')!.innerHTML = n ? `<b>${Object.entries(picks).map(([id, k]) => `${k} × ${esc(spec(id).name)}`).join(', ')}</b><span>${(pro ? eur : rangeText)(Object.entries(picks).reduce((a, [id, k]) => a + k * spec(id).price, 0))} HT hors produits à prévoir</span>` : '<span>Choisissez un ou plusieurs modules.</span>';
        box.querySelector<HTMLButtonElement>('[data-a=go]')!.disabled = !n;
      };
      const drawMods = () => {
        const s = input.value.trim().toLowerCase();
        const list = MODULES.filter((m) => ok.has(m.id) && (!s || m.name.toLowerCase().includes(s) || m.desc.toLowerCase().includes(s))).sort((a, b) => (picks[b.id] ? 1 : 0) - (picks[a.id] ? 1 : 0));
        const el = box.querySelector('.at-mods')!;
        el.innerHTML = list.length ? '' : '<div class="empty">Aucun module adapté à ce plan d’eau et à ce public.</div>';
        for (const m of list) {
          const row = h(`<div class="at-mod ${picks[m.id] ? 'on' : ''}">${moduleArt(m.id)}<span><b>${esc(m.name)}</b><small>${sizeOf(m)}${pro ? ` · ${eur(m.price)}` : ''}</small></span><div class="at-step"><button data-d="-1" aria-label="Retirer ${esc(m.name)}">${icon('minus', 14)}</button><output>${picks[m.id] ?? 0}</output><button data-d="1" aria-label="Ajouter ${esc(m.name)}">${icon('plus', 14)}</button></div></div>`);
          row.querySelectorAll<HTMLElement>('[data-d]').forEach(
            (b) =>
              (b.onclick = () => {
                const n = Math.max(0, Math.min(6, (picks[m.id] ?? 0) + Number(b.dataset.d)));
                if (n) picks[m.id] = n;
                else delete picks[m.id];
                row.querySelector('output')!.textContent = String(n);
                row.classList.toggle('on', n > 0);
                drawTotal();
              }),
          );
          el.appendChild(row);
        }
      };
      input.oninput = drawMods;
      drawMods();
      drawTotal();
    }
    box.querySelector<HTMLElement>('[data-a=go]')!.onclick = run;
  }

  // ---------------------------------------------------------- 3. les propositions

  function run() {
    if (!source) return;
    if (tab === 'budget' && budget < 3000) return void (q('.at-list').innerHTML = '<div class="at-empty"><p>Indiquez au moins 3 000 € HT : c’est le prix des premiers modules.</p></div>');
    if (tab === 'modules' && !sum(picks)) return;
    stop();
    const ask: Ask = tab === 'same' ? { kind: 'same' } : tab === 'budget' ? { kind: 'budget', budget } : { kind: 'modules', modules: { ...picks } };
    results = [];
    busy = true;
    asked = tab;
    drawList();
    // téléphone : les propositions sont sous les réglages
    if (innerWidth <= 900 && tab !== 'same') q('.at-list').scrollIntoView({ behavior: 'smooth' });
    track('atelier', { kind: ask.kind, ...(ask.kind === 'budget' ? { budget } : ask.kind === 'modules' ? { picks: sum(picks) } : {}) });
    stop = compute(source.project, ask, (r) => {
      if (r) {
        results.push(r);
        addCard(r);
      } else {
        busy = false;
        finish();
      }
    });
  }

  function drawList() {
    const box = dlg.querySelector<HTMLElement>('.at-list');
    if (!box) return;
    clearInterval(talk);
    box.innerHTML = '';
    box.scrollTop = 0;
    q('.at-legend').hidden = !results.length;
    dlg.querySelector<HTMLElement>('.at-tools')?.setAttribute('hidden', '');
    q('.at-table').innerHTML = '';
    if (busy) {
      let i = 0;
      const waits = pro ? WAITS : WAITS_EASY;
      const wait = box.appendChild(h(`<div class="at-wait"><u></u><span>${waits[0]}</span></div>`));
      talk = window.setInterval(() => (wait.isConnected ? (wait.querySelector('span:last-child')!.textContent = waits[++i % waits.length]) : clearInterval(talk)), 2200);
      return;
    }
    results.forEach(addCard);
    finish();
  }

  /** Le nombre monte doucement jusqu'à sa valeur : l'œil va au gain. */
  function countUp(el: HTMLElement, from: number, to: number) {
    if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) return void (el.textContent = String(to));
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 900));
      el.textContent = String(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function addCard(r: Rework) {
    const box = dlg.querySelector<HTMLElement>('.at-list');
    if (!box || !source) return;
    q('.at-legend').hidden = false;
    // au visiteur, l'essentiel des gains en chiffres ronds ; les pertes, elles, sont toujours toutes dites
    const all = changes(r, seasonRevenue, pro ? eur : (n) => `Environ ${eur(Math.round(n / 1000) * 1000)}`).filter((c) => pro || !c.good || ['places', 'money', 'modules', 'loops', 'steps'].includes(c.topic));
    const col = (good: boolean, title: string) => {
      const l = all.filter((c) => c.good === good);
      if (!l.length) return good ? '' : `<div class="none">${icon('check', 16)}<span>Aucune perte par rapport au parc actuel.</span></div>`;
      return `<div class="${good ? 'win' : 'lose'}"><h4>${title}</h4><ul>${l.map((c) => `<li>${icon(TOPIC[c.topic], 15)}<span>${esc(c.text)}</span></li>`).join('')}</ul></div>`;
    };
    const d = r.after.capacity - r.before.capacity;
    const { kept, rework } = r.anchors;
    const card = h(`<article class="at-card" data-id="${results.indexOf(r)}">
      <button class="at-map" data-a="show" aria-label="Voir « ${esc(r.title)} » en 3D">${plan(source.project.modules, r, pro)}<span class="at-go">${icon('cube', 16)}Ouvrir en 3D</span></button>
      <div class="at-title"><div><header><h3>${esc(r.title)}</h3></header><p>${esc(r.why)}</p></div>${pro ? `<button class="btn" data-a="sheet">${icon('file', 16)}<span>Fiche</span></button>` : ''}<button class="btn primary" data-a="show">${icon('cube', 16)}<span>Voir en 3D</span></button></div>
      <div class="at-main">
        <div class="at-keys">
          <div class="big"><b><span data-n>${r.before.capacity}</span>${d ? `<em class="${d < 0 ? 'down' : 'up'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</em>` : ''}</b><small>places${d ? '' : ', comme aujourd’hui'}</small></div>
          <div class="big"><b class="${pro ? '' : 'range'}">${r.cost ? (pro ? eur : rangeText)(r.cost) : '0 €'}</b><small>${r.cost ? 'd’achats HT, estimés' : 'd’achats'}</small></div>
          ${pro ? `<div class="at-anchors"><span><b>${rework ? `${rework} ancre${pl(rework)} à reprendre` : 'Aucune ancre à reprendre'}</b></span><span class="at-gauge"><i style="flex:${kept}"></i><u style="flex:${rework}"></u></span><small>${anchorText(r)}</small></div>` : `<div class="at-works">${icon('anchor', 16)}${works(r)}${rework ? ` (${rework} ancre${pl(rework)})` : ''}</div>`}
        </div>
        <div class="at-diff">${col(true, 'Vous gagnez')}${col(false, 'Vous perdez')}</div>
      </div>
      ${sum(r.bought) ? `<div class="at-buy"><em>${pro ? 'À acheter' : 'Les nouveautés'}</em>${Object.entries(r.bought).map(([id, n], i) => `<span>${pro ? `<u>${i + 1}</u>` : ''}${moduleArt(id)}<b>${esc(spec(id).name)}</b><small>× ${n}</small></span>`).join('')}</div>` : ''}
    </article>`);
    card.querySelector<HTMLElement>('[data-a=sheet]')?.addEventListener('click', () => sheet(r));
    card.querySelectorAll<HTMLElement>('[data-a=show]').forEach((b) => (b.onclick = () => show(r)));
    const wait = box.querySelector('.at-wait');
    box.insertBefore(card, wait);
    countUp(card.querySelector('[data-n]')!, r.before.capacity, r.after.capacity);
    const was = source.project.modules.filter((m) => !r.modules.some((n) => n.type === m.type && r.state.get(n.uid) === 'kept' && Math.hypot(n.x - m.x, n.z - m.z) < 0.2));
    // obstacles échangés : le tracé est le même, un pointillé n'apprendrait rien
    photo(card.querySelector('.at-map')!, `${keyOf(r.modules)}|${angle}`, r.modules, angle, { state: r.state, was: rework ? was : [], anchors: r.anchors.redo });
  }

  /** Tout est calculé : on distingue les propositions remarquables. */
  function finish() {
    const box = dlg.querySelector<HTMLElement>('.at-list');
    if (!box || busy) return;
    clearInterval(talk);
    box.querySelector('.at-wait')?.remove();
    const cards = [...box.querySelectorAll<HTMLElement>('.at-card')];
    drawTable();
    if (results.length > 1) {
      const top = (f: (r: Rework) => number) => results.reduce((a, r) => (f(r) > f(a) ? r : a));
      const say = (r: Rework, text: string, cls = '') => cards[results.indexOf(r)]?.querySelector('header')!.insertAdjacentHTML('beforeend', `<i class="${cls}">${text}</i>`);
      const best = top(merit);
      cards[results.indexOf(best)]?.classList.add('best');
      say(best, 'Le meilleur équilibre', 'sun');
      const light = top((r) => -r.anchors.rework);
      say(light, 'Le moins de travaux');
      award(cards);
    }
    if (results.length) {
      const say = pro
        ? 'Une ancre est comptée à reprendre si le nouveau parc en demande une à plus de 1,5 m. Recettes calculées avec les hypothèses de votre calculateur de rentabilité. Achats produits à prévoir compris. Nombre d’ancres et achats à confirmer avant commande.'
        : 'Prix indicatifs. Recettes estimées avec le calculateur de rentabilité. Un conseiller confirme le tout avant commande.';
      box.appendChild(h(`<p class="note at-note">${say}</p>`));
      arrange();
      return;
    }
    box.appendChild(
      h(`<div class="at-empty">${GOALS[tab].ico}<p>${
        tab === 'same' && asked === tab
          ? 'Aucun autre agencement valable avec exactement ces modules sur ce plan d’eau. Essayez avec un budget ou des modules en plus.'
          : asked === tab
            ? 'Rien ne rentre en respectant les règles de sécurité et la place sur l’eau. Changez le budget ou les modules.'
            : tab === 'budget'
              ? 'Indiquez un budget pour voir les combinaisons possibles.'
              : 'Choisissez les modules à intégrer dans la liste de gauche.'
      }</p></div>`),
    );
  }

  /** Trois médailles : le plus grand, le moins cher, le plus rentable. Rien si toutes les propositions se valent. */
  function award(cards: HTMLElement[]) {
    const more = (r: Rework) => seasonRevenue(r.after.capacity) - seasonRevenue(r.before.capacity);
    const price = (n: number) => (pro ? eur : rangeText)(n);
    const gain = (r: Rework) => `${pro ? '' : 'environ '}${num(r.cost / more(r), 1)} saison${pl(Math.floor(r.cost / more(r)))}`;
    const prizes: [string, string, (r: Rework) => number, (r: Rework) => string][] = [
      ['users', 'Le plus grand', (r) => (r.after.capacity > r.before.capacity ? r.after.capacity : NaN), (r) => `${r.after.capacity} places`],
      ['euro', 'Le moins cher', (r) => (r.cost ? -r.cost : NaN), (r) => price(r.cost)],
      ['chart', 'Le plus rentable', (r) => (r.cost && more(r) > 0 ? more(r) / r.cost : NaN), (r) => `Couvert en ${gain(r)} de recettes`],
    ];
    for (const [ico, name, of, detail] of prizes) {
      const vals = results.map(of);
      const ok = vals.filter((v) => !Number.isNaN(v));
      if (!ok.length || new Set(vals.map((v) => (Number.isNaN(v) ? '' : v))).size < 2) continue;
      // à égalité, chacune a sa médaille
      const top = Math.max(...ok);
      vals.forEach((v, i) => v === top && give(i, ico, name, detail(results[i])));
    }
    function give(i: number, ico: string, name: string, detail: string) {
      let row = cards[i].querySelector('.at-medals');
      if (!row) cards[i].querySelector('.at-map')!.after((row = h('<div class="at-medals"></div>')));
      row.appendChild(h(`<span class="at-medal">${medal(ico)}<span><b>${name}</b><small>${detail}</small></span></span>`));
      dlg.querySelector(`.at-table [data-id="${i}"] button`)?.insertAdjacentHTML('beforebegin', `<span class="at-mini" role="img" aria-label="${name}" title="${name}">${medal(ico)}</span>`);
    }
  }

  /** Tri et limite d'ancres, sur les cartes comme dans le tableau (professionnels). */
  function arrange() {
    const tools = dlg.querySelector<HTMLElement>('.at-tools');
    if (!tools || busy) return;
    tools.hidden = !results.length;
    const box = q('.at-list');
    const cards = new Map([...box.querySelectorAll<HTMLElement>('.at-card')].map((c) => [c.dataset.id, c]));
    const order = results.map((_, i) => i).sort((a, b) => SORTS[sort][1](results[a]) - SORTS[sort][1](results[b]));
    box.querySelector('.at-out')?.remove();
    const out = results.filter((r) => r.anchors.rework > limit).length;
    for (const i of order) {
      const c = cards.get(String(i))!;
      c.hidden = results[i].anchors.rework > limit;
      box.insertBefore(c, box.querySelector('.at-note'));
    }
    if (out) box.insertBefore(h(`<p class="at-out">${out} proposition${pl(out)} masquée${pl(out)} : plus de ${limit} ancre${pl(limit)} à reprendre.</p>`), box.querySelector('.at-note'));
    box.scrollTop = 0;
    for (const row of dlg.querySelectorAll('.at-table tr')) {
      const cells = new Map([...row.querySelectorAll<HTMLElement>('[data-id]')].map((c) => [c.dataset.id, c]));
      for (const i of order) {
        const c = cells.get(String(i))!;
        c.hidden = results[i].anchors.rework > limit;
        row.appendChild(c);
      }
    }
  }

  /** Lignes communes au tableau comparatif et à la fiche : intitulé, parc actuel, proposition, sens favorable (−1 : moins, 1 : plus). */
  function lines(r: Rework): [string, string, number, string, number][] {
    const [a, b] = [r.before, r.after];
    const more = seasonRevenue(b.capacity) - seasonRevenue(a.capacity);
    const d = b.capacity - a.capacity;
    return [
      ['Places', String(a.capacity), b.capacity, String(b.capacity), 1],
      ['Achats HT', '', r.cost, eur(r.cost), -1],
      ['Achats par place gagnée', '', d > 0 ? r.cost / d : NaN, d > 0 && r.cost ? eur(r.cost / d) : '–', -1],
      ['Recettes par saison', eur(seasonRevenue(a.capacity)), seasonRevenue(b.capacity), eur(seasonRevenue(b.capacity)), 1],
      ['Achats couverts par le surplus de recettes', '', more > 0 && r.cost ? r.cost / more : NaN, more > 0 && r.cost ? `${num(r.cost / more, 1)} saison${pl(Math.floor(r.cost / more))}` : '–', -1],
      ['Ancres à reprendre', '', r.anchors.rework, String(r.anchors.rework), -1],
      ['À déplacer / ajouter / retirer', '', NaN, `${r.anchors.moved} / ${r.anchors.added} / ${r.anchors.removed}`, 0],
      ['Modules déplacés', '', r.count.moved, String(r.count.moved), -1],
      ['Modules nouveaux', '', NaN, String(r.count.new), 0],
      ['Boucles', String(a.loops), b.loops, String(b.loops), 1],
      ['Marches de remontée', String(a.steps), b.steps, String(b.steps), 1],
      ['Visible depuis les postes', `${Math.round(a.watched * 100)} %`, Math.round(b.watched * 100), `${Math.round(b.watched * 100)} %`, 1],
      ['Points à revoir', String(a.issues), b.issues, String(b.issues), -1],
      ['Note du parc', `${a.score}`, b.score, `${b.score}`, 1],
    ];
  }

  /** Toutes les propositions côte à côte ; la meilleure valeur de chaque ligne est marquée. */
  function drawTable() {
    if (!pro || !results.length) return;
    const cols = results.map(lines);
    q('.at-table').innerHTML = `<table><thead><tr><th></th><th>Parc actuel</th>${results.map((r, i) => `<th data-id="${i}"><button data-show="${i}">${esc(r.title)}</button></th>`).join('')}</tr></thead><tbody>${cols[0]
      .map(([label, before, , , way], l) => {
        const vals = cols.map((c) => c[l][2] * way);
        const ok = vals.filter((v) => !Number.isNaN(v));
        const top = way && new Set(ok).size > 1 ? Math.max(...ok) : NaN;
        return `<tr><th scope="row">${label}</th><td>${before || '–'}</td>${cols.map((c, i) => `<td data-id="${i}" class="${vals[i] === top ? 'top' : ''}">${c[l][3]}</td>`).join('')}</tr>`;
      })
      .join('')}</tbody></table><p class="note">En vert, la meilleure valeur de chaque ligne. Cliquez un titre pour ouvrir la proposition en 3D.</p>`;
    dlg.querySelectorAll<HTMLElement>('[data-show]').forEach((b) => (b.onclick = () => show(results[Number(b.dataset.show)])));
  }

  /** Fiche imprimable d'une proposition : plan coté, comparaison, achats, ancres. */
  function sheet(r: Rework) {
    const w = window.open('', '_blank');
    if (!w) return host.toast('Autorisez les fenêtres pour ouvrir la fiche.');
    const { project } = source!;
    const loss = changes(r, seasonRevenue, eur).filter((c) => !c.good);
    const buy = Object.entries(r.bought);
    const mods = buy.reduce((a, [id, n]) => a + n * spec(id).price, 0);
    track('atelier_sheet', { title: r.title, cost: r.cost });
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(project.name)}, ${esc(r.title)}</title><style>
body{font:12px/1.45 Karla,Inter,system-ui,sans-serif;color:#14202e;margin:28px}h1{margin:0;font-size:21px;color:#003865}h2{margin:18px 0 6px;font-size:14px;color:#003865}p{margin:3px 0}.muted{color:#5b6878}
header{padding-bottom:10px;border-bottom:3px solid #ffd21f}.at-plan{display:block;width:100%;height:330px;margin-top:12px;border:1px solid #c9d5e0}
table{width:100%;border-collapse:collapse}th,td{padding:4px 8px;border-bottom:1px solid #dde3ea;text-align:right;font-weight:400}th:first-child,td:first-child{text-align:left}thead th,tfoot td{font-weight:700}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px}.key{display:flex;gap:18px;margin-top:6px}.key i{display:inline-block;width:11px;height:11px;margin-right:5px;border:1px solid #4b6580;vertical-align:-1px}
.at-plan pattern path{fill:none;stroke:#d9e4ed;stroke-width:.09}.at-plan polygon{stroke-width:1.2px;vector-effect:non-scaling-stroke}.kept{fill:#e9eff5;stroke:#4b6580}.moved{fill:#ffd9b0;stroke:#c25a00}.new{fill:#dcc6ff;stroke:#6a1fd0}.was{fill:none;stroke:#8fa6ba;stroke-dasharray:4 3}.stay{fill:#7d93a8}.redo{fill:#d92d20}.tag circle{fill:#003865}.tag text{font-size:3.6px;font-weight:800;text-anchor:middle;fill:#fff}.cote path{fill:none;stroke:#5f6f85;vector-effect:non-scaling-stroke}.cote text{font-weight:700;text-anchor:middle;fill:#364151}
@media print{body{margin:10mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body>
<header><h1>${esc(r.title)}</h1><p class="muted">Réaménagement de « ${esc(project.name)} », ${new Date().toLocaleDateString('fr-FR')}</p><p>${esc(r.why)}</p></header>
${plan(project.modules, r)}
<div class="key"><span><i style="background:#dcc6ff"></i>Nouveau</span><span><i style="background:#ffd9b0"></i>Déplacé</span><span><i style="background:#d92d20;border-radius:50%"></i>Ancre à poser</span><span><i style="background:#7d93a8;border-radius:50%"></i>Ancre en place</span><span>Quadrillage : 5 m</span></div>
<div class="cols"><div><h2>Comparaison</h2><table><thead><tr><th></th><th>Actuel</th><th>Proposé</th></tr></thead><tbody>${lines(r).map(([l, a, , b]) => `<tr><td>${l}</td><td>${a || '–'}</td><td>${b}</td></tr>`).join('')}</tbody></table></div>
<div>${buy.length ? `<h2>Achats</h2><table><thead><tr><th>Module</th><th>Qté</th><th>P.U. HT</th><th>Total HT</th></tr></thead><tbody>${buy.map(([id, n], i) => `<tr><td>${i + 1}. ${esc(spec(id).name)}</td><td>${n}</td><td>${eur(spec(id).price)}</td><td>${eur(n * spec(id).price)}</td></tr>`).join('')}${r.cost > mods ? `<tr><td colspan="3">Produits à prévoir (ancrage, fixations…)</td><td>${eur(r.cost - mods)}</td></tr>` : ''}</tbody><tfoot><tr><td colspan="3">Total HT estimé</td><td>${eur(r.cost)}</td></tr></tfoot></table>` : '<h2>Achats</h2><p>Aucun achat.</p>'}
<h2>Ce que le parc perd</h2>${loss.length ? `<ul>${loss.map((c) => `<li>${esc(c.text)}</li>`).join('')}</ul>` : '<p>Aucune perte par rapport au parc actuel.</p>'}</div></div>
<p class="muted">Simulation non contractuelle. Une ancre est comptée à reprendre si le nouveau parc en demande une à plus de 1,5 m. Ancrages, capacités et prix à confirmer après étude du site.</p>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`);
    w.document.close();
  }

  // ---------------------------------------------------------- 4. en 3D

  function hideBar() {
    bar.hidden = true;
    shown = null;
  }

  function show(r: Rework) {
    const { project, id } = source!;
    const modules = r.modules.map((m) => ({ ...m, uid: host.uid() }));
    shown = new Set(modules.map((m) => m.uid));
    close();
    host.show({ ...structuredClone(project), name: `${project.name.replace(/ \(atelier\)$/, '')} (atelier)`.slice(0, 80), modules }, null);
    track('atelier_show', { title: r.title, rework: r.anchors.rework, cost: r.cost });
    const d = r.after.capacity - r.before.capacity;
    bar.innerHTML = `<div class="found-txt"><b>${esc(r.title)}</b><span>${r.after.capacity} places${d ? ` (${d > 0 ? '+' : '−'}${Math.abs(d)})` : ''}${pro ? `, ${r.anchors.rework} ancre${pl(r.anchors.rework)} à reprendre` : ''}</span></div>
      <div class="found-act"><button class="btn" data-a="back">${icon('wrench', 16)}<span>Propositions</span></button><button class="btn" data-a="undo">${icon('undo', 16)}<span>${pro ? 'Parc de départ' : 'Revenir à mon parc'}</span></button><button class="btn keep" data-a="keep">${icon('check', 16)}<span>Garder ce parc</span></button></div>`;
    const on = (a: string, fn: () => void) => (bar.querySelector<HTMLElement>(`[data-a=${a}]`)!.onclick = fn);
    on('back', open);
    on('undo', () => {
      hideBar();
      host.show(structuredClone(project), id);
    });
    on('keep', () => {
      source = null;
      step = 'pick';
      results = [];
      if (pro) {
        hideBar();
        return host.toast('Parc gardé. « Enregistrer » l’ajoute à votre compte ; votre parc de départ n’est pas modifié.', 6000);
      }
      bar.innerHTML = `<div class="found-txt"><b>Ce parc est à vous</b><span>« Enregistrer », en haut, le garde dans votre compte.</span></div>
        <div class="found-act"><button class="btn" data-a="ok">Fermer</button><button class="btn keep" data-a="quote">${icon('chat', 16)}<span>En parler à un conseiller</span></button></div>`;
      on('ok', hideBar);
      on('quote', () => (hideBar(), host.quote()));
    });
    bar.hidden = false;
  }

  function open() {
    // en revenant aux propositions, on retrouve l'établi tel quel
    if (pro !== isMax()) step = 'pick';
    if (step === 'pick') drawPick();
    if (!dlg.open) dlg.showModal();
  }

  dlg.addEventListener('close', () => setTimeout(() => dlg.open || shooting || closeStudio(), 400));
  dlg.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (isMax()) dlg.classList.add('drag');
  });
  dlg.addEventListener('dragleave', (e) => !dlg.contains(e.relatedTarget as Node) && dlg.classList.remove('drag'));
  dlg.addEventListener('drop', (e) => {
    e.preventDefault();
    dlg.classList.remove('drag');
    if (isMax()) void read(e.dataTransfer?.files[0]);
  });
  dlg.addEventListener('click', (e) => e.target === dlg && close());

  return {
    open,
    /** À chaque changement du parc affiché. */
    sync: (project: Project) => shown && !project.modules.some((m) => shown!.has(m.uid)) && hideBar(),
  };
}

/** Calcule les propositions à part ; à défaut, dans la page, en laissant respirer l'écran. Renvoie l'arrêt. */
function compute(project: Project, ask: Ask, on: (r: Rework | null) => void): () => void {
  const seed = Math.random().toString(36).slice(2, 8);
  let live = true;
  const here = () => {
    const it = reworks(project, ask, seed);
    const step = () => {
      if (!live) return;
      const n = it.next();
      if (n.done) return on(null);
      if (n.value) on(n.value);
      setTimeout(step, 16);
    };
    setTimeout(step, 30);
  };
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('../generator/rework.worker.ts', import.meta.url), { type: 'module' });
    let started = false;
    worker.onmessage = (e: MessageEvent<Rework | null>) => {
      started = true;
      if (!live) return;
      on(e.data);
      if (!e.data) worker?.terminate();
    };
    worker.onerror = () => {
      worker?.terminate();
      if (live) started ? on(null) : here();
    };
    const job: Job = { project, ask, seed, catalog: Object.fromEntries(MODULES.map((s) => [s.id, { price: s.price, cap: s.cap, anchors: s.anchors, disabled: s.disabled }])) };
    worker.postMessage(job);
  } catch {
    here();
  }
  return () => {
    live = false;
    worker?.terminate();
  };
}
