import { MODULES, spec } from '../catalog/modules';
import { footprint, obbCorners } from '../core/geometry';
import type { Placed, Project, Vec2 } from '../core/types';
import { changes, fitting, merit, reworks, sum, type Ask, type Counts, type Rework, type Topic } from '../generator/rework';
import type { Job } from '../generator/rework.worker';
import { eur, num, parseProject } from '../io/export';
import { track } from '../io/track';
import { bestAngle, closeStudio, parkShot, type ShotExtra } from '../scene/parkshot';
import { account } from './account';
import './atelier.css';
import { seasonRevenue } from './business';
import { icon } from './icons';
import { BLOCKS, esc, h, moduleArt, sizeOf } from './panels';
import { parkArt } from './shell';

/*
 * L'atelier : repartir d'un parc existant (affiché, enregistré ou reçu en fichier) et voir ce qu'il peut devenir.
 * Les mêmes modules autrement, avec un budget en plus, ou avec des modules choisis. Chaque proposition dit ce
 * que l'on gagne, ce que l'on perd, et combien d'ancres sont à reprendre.
 */

export interface AtelierHost {
  project: () => Project;
  parkId: () => number | null;
  /** Montre un parc en 3D (`id` : son numéro dans le compte, s'il en vient). */
  show: (project: Project, id: number | null) => void;
  uid: () => string;
  toast: (t: string, ms?: number) => void;
}

const pl = (n: number) => (n > 1 ? 's' : '');
/** Trois envies : icône, nom court, promesse, explication et image. */
const GOALS: [Ask['kind'], string, string, string, string, string][] = [
  ['same', 'shuffle', 'Mêmes modules', 'Le renouveler', 'Vos modules, agencés autrement. Aucun achat.', 'roundabout'],
  ['budget', 'euro', 'Budget en plus', 'L’agrandir', 'Un budget, plusieurs façons de le dépenser.', 'tower'],
  ['modules', 'plus', 'Modules choisis', 'Y ajouter mes envies', 'Vous choisissez les modules, je leur trouve une place.', 'slope'],
];
const TOPIC: Record<Topic, string> = { places: 'users', money: 'euro', modules: 'package', score: 'chart', loops: 'rotr', steps: 'waves', watch: 'blind', check: 'alert', stock: 'folder' };
/** Ce que fait vraiment le calcul, dit pendant qu'on attend. */
const WAITS = ['J’essaie d’autres tracés…', 'Je vérifie les zones de glisse…', 'Je compte les ancres à reprendre…', 'Je compare les places et les recettes…', 'Je cherche les angles morts…'];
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

/** Plan vu de dessus : ce qui reste, ce qui bouge, ce qui arrive, et les ancres à reprendre. */
function plan(from: Placed[], r?: Rework): string {
  const poly = (m: Placed, cls: string) => footprint(m, spec(m.type)).map((o) => `<polygon class="${cls}" points="${obbCorners(o).map((c) => `${c.x.toFixed(2)},${c.z.toFixed(2)}`).join(' ')}"/>`).join('');
  const to = r?.modules ?? from;
  const pts: Vec2[] = [...from, ...to].flatMap((m) => footprint(m, spec(m.type)).flatMap(obbCorners)).concat(r?.anchors.redo ?? []);
  const [x0, x1] = [Math.min(...pts.map((p) => p.x)) - 2, Math.max(...pts.map((p) => p.x)) + 2];
  const [z0, z1] = [Math.min(...pts.map((p) => p.z)) - 2, Math.max(...pts.map((p) => p.z)) + 2];
  const dot = Math.max(0.55, (x1 - x0) / 170);
  const ghosts = r && r.count.kept < from.length ? from.map((m) => poly(m, 'was')).join('') : '';
  return `<svg viewBox="${x0} ${z0} ${x1 - x0} ${z1 - z0}" role="img" aria-label="Plan du parc vu de dessus">${ghosts}${to.map((m) => poly(m, r?.state.get(m.uid) ?? 'kept')).join('')}${(r?.anchors.redo ?? []).map((a) => `<circle class="redo" cx="${a.x.toFixed(2)}" cy="${a.z.toFixed(2)}" r="${dot.toFixed(2)}"/>`).join('')}</svg>`;
}

const anchorText = ({ anchors: a }: Rework) => {
  const parts = [a.moved && `${a.moved} à déplacer`, a.added && `${a.added} à ajouter`, a.removed && `${a.removed} à retirer`].filter(Boolean);
  return parts.length ? `${parts.join(', ')}, ${a.kept} en place` : `Les ${a.before} ancres restent en place`;
};

export function initAtelier(host: AtelierHost) {
  const dlg = document.body.appendChild(h('<dialog class="dialog atelier" aria-label="Atelier de réaménagement"></dialog>')) as HTMLDialogElement;
  const bar = document.body.appendChild(h('<div class="found glass at-bar" role="status" hidden></div>'));
  let source: { project: Project; id: number | null } | null = null;
  let tab: Ask['kind'] = 'same';
  let budget = 30000;
  let picks: Counts = {};
  let results: Rework[] = [];
  let busy = false;
  /** Même point de vue pour toutes les photos d'un parc : on compare d'un coup d'œil. */
  let angle = 0;
  let flat = false;
  /** Dernier onglet pour lequel un calcul a été lancé. */
  let asked: Ask['kind'] | null = null;
  let talk = 0;
  let stop: () => void = () => {};
  /** Modules de la proposition montrée en 3D : la barre s'efface quand un autre parc prend sa place. */
  let shown: Set<string> | null = null;
  const q = <T extends HTMLElement>(sel: string) => dlg.querySelector<T>(sel)!;

  const head = (title: string, text: string, extra = '', art = '') => `<div class="dlg-head at-head ${art ? 'big' : ''}">${art}<div><h2>${title}</h2><p>${text}</p></div>${extra}<button class="icon-btn dlg-x" data-a="close" aria-label="Fermer">${icon('x', 18)}</button></div>`;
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
      if (!source) q('.at-err').textContent = m;
      else host.toast(m);
    }
  }

  function drawPick() {
    const cur = host.project();
    dlg.innerHTML = `${head('L’atelier', 'Votre parc a encore plein de choses à vous montrer.', '', parkArt)}
      <div class="dlg-body at-pick">
        <h3>Qu’aimeriez-vous faire de votre parc ?</h3>
        <div class="at-goals" role="radiogroup">${GOALS.map(([k, , , t, d, img]) => `<button role="radio" data-g="${k}"><span class="at-sea"><img src="/modules/${img}.webp" alt=""></span><b>${t}</b><small>${d}</small></button>`).join('')}</div>
        <h3>On part de quel parc ?</h3>
        <div class="at-from">
          ${cur.modules.length ? `<button class="at-park now" data-a="current"><span class="at-map at-sea">${plan(cur.modules)}</span><span><small>Le parc affiché</small><b>${esc(cur.name)}</b><em>${cur.modules.length} module${pl(cur.modules.length)}</em></span></button>` : ''}
          <label class="at-drop"><span class="at-drop-ico">${icon('download', 26)}</span><b>Glissez un fichier de parc</b><span>ou <u>choisissez-le</u> (.json)</span><input type="file" accept=".json,application/json"></label>
        </div>
        <p class="at-err" role="alert"></p>
        <div class="at-saved" hidden><h3>Vos parcs enregistrés</h3><div class="at-parks"></div></div>
      </div>`;
    q('[data-a=close]').onclick = close;
    const goals = dlg.querySelectorAll<HTMLElement>('[data-g]');
    const mark = () =>
      goals.forEach((g) => {
        g.classList.toggle('on', g.dataset.g === tab);
        g.setAttribute('aria-checked', String(g.dataset.g === tab));
      });
    goals.forEach((g) => (g.onclick = () => ((tab = g.dataset.g as Ask['kind']), mark())));
    mark();
    dlg.querySelector<HTMLElement>('[data-a=current]')?.addEventListener('click', () => take(structuredClone(host.project()), host.parkId()));
    if (cur.modules.length) photo(q('.now .at-map'), keyOf(cur.modules), cur.modules, angleOf(cur.modules));
    q<HTMLInputElement>('input[type=file]').onchange = (e) => void read((e.target as HTMLInputElement).files?.[0]);
    if (account.loggedIn) void drawSaved(q('.at-saved'));
  }

  /** Parcs du compte, avec leur photo dès qu'ils sont lus (le parc affiché derrière la fenêtre ne change pas). */
  async function drawSaved(box: HTMLElement) {
    try {
      const parks = (await account.list()).filter((p) => p.modules);
      box.hidden = !parks.length;
      const grid = box.querySelector<HTMLElement>('.at-parks')!;
      const load = (id: number) => account.call<{ park: { id: number; project: Project } }>('GET', `/parks/${id}`).then((r) => r.park.project);
      const cards = parks.map((p) => {
        const b = h(`<button class="at-park"><span class="at-map at-sea"></span><span><b>${esc(p.name)}</b><em>${p.modules} module${pl(p.modules)}, ${new Date(p.updated_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</em></span></button>`);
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
    if (tab === 'same') run();
  }

  // ---------------------------------------------------------- 2. l'établi

  function drawBench() {
    const { project } = source!;
    const ok = new Set(fitting(project).map((s) => s.id));
    dlg.innerHTML = `${head('L’atelier', `Voyons ce que « ${esc(project.name)} » peut devenir.`, `<button class="btn" data-a="other">${icon('folder', 16)}Changer de parc</button>`)}
      <div class="dlg-body at-bench">
        <aside>
          <div class="at-source"><span class="at-map at-sea">${plan(project.modules)}<i>Aujourd’hui</i></span><div class="at-figs"></div></div>
          <div class="seg at-tabs" role="tablist">${GOALS.map(([k, ic, t]) => `<button role="tab" data-t="${k}">${icon(ic, 16)}<span>${t}</span></button>`).join('')}</div>
          <div class="at-ask"></div>
        </aside>
        <section><div class="at-legend"><span><i class="new"></i>Nouveau</span><span><i class="moved"></i>Déplacé</span><span><i class="was"></i>Avant</span><span><i class="redo"></i>Ancre à poser</span><div class="seg at-view"><button data-v="3d">3D</button><button data-v="plan">Plan</button></div></div><div class="at-list" aria-live="polite"></div></section>
      </div>`;
    q('[data-a=close]').onclick = close;
    q('[data-a=other]').onclick = () => {
      stop();
      busy = false;
      source = null;
      results = [];
      drawPick();
    };
    dlg.querySelectorAll<HTMLElement>('[data-t]').forEach(
      (b) =>
        (b.onclick = () => {
          if (tab === b.dataset.t) return;
          stop();
          tab = b.dataset.t as Ask['kind'];
          results = [];
          busy = false;
          asked = null;
          drawAsk(ok);
          if (tab === 'same') run();
          else drawList();
        }),
    );
    const views = dlg.querySelectorAll<HTMLElement>('.at-view button');
    const see = () => {
      views.forEach((v) => v.classList.toggle('on', (v.dataset.v === 'plan') === flat));
      q('.at-bench').classList.toggle('flat', flat);
    };
    views.forEach((v) => (v.onclick = () => ((flat = v.dataset.v === 'plan'), see())));
    see();
    photo(q('.at-source .at-map'), keyOf(project.modules), project.modules, angle);
    drawAsk(ok);
    drawList();
  }

  function drawAsk(ok: Set<string>) {
    dlg.querySelectorAll<HTMLElement>('[data-t]').forEach((b) => {
      b.classList.toggle('on', b.dataset.t === tab);
      b.setAttribute('aria-selected', String(b.dataset.t === tab));
    });
    const box = q('.at-ask');
    if (tab === 'same') {
      box.innerHTML = `<p>${GOALS[0][4]}</p><button class="btn primary" data-a="go">${icon('shuffle', 16)}<span>D’autres idées</span></button>`;
    } else if (tab === 'budget') {
      box.innerHTML = `<label class="field">Budget en plus (€ HT, produits à prévoir compris)<input type="number" min="3000" step="1000" inputmode="numeric" value="${budget}"></label>
        <div class="at-chips">${[15000, 30000, 60000, 100000].map((v) => `<button class="chip" data-v="${v}">${num(v / 1000)} k€</button>`).join('')}</div>
        <button class="btn primary" data-a="go">${icon('bulb', 16)}<span>Voir les combinaisons</span></button>`;
      const input = box.querySelector('input')!;
      const mark = () => box.querySelectorAll<HTMLElement>('.chip').forEach((c) => c.classList.toggle('on', Number(c.dataset.v) === budget));
      input.oninput = () => ((budget = Math.max(0, Math.round(Number(input.value) || 0))), mark());
      input.onkeydown = (e) => e.key === 'Enter' && run();
      box.querySelectorAll<HTMLElement>('.chip').forEach((c) => (c.onclick = () => ((budget = Number(c.dataset.v)), (input.value = String(budget)), mark(), run())));
      mark();
    } else {
      box.innerHTML = `<div class="search-wrap">${icon('search', 16)}<input type="search" placeholder="Chercher un module" aria-label="Chercher un module"></div>
        <div class="at-mods"></div><div class="at-total"></div>
        <button class="btn primary" data-a="go">${icon('bulb', 16)}<span>Voir comment les intégrer</span></button>`;
      const input = box.querySelector('input')!;
      const drawTotal = () => {
        const n = sum(picks);
        box.querySelector('.at-total')!.innerHTML = n ? `<b>${Object.entries(picks).map(([id, k]) => `${k} × ${esc(spec(id).name)}`).join(', ')}</b><span>${eur(Object.entries(picks).reduce((a, [id, k]) => a + k * spec(id).price, 0))} HT hors produits à prévoir</span>` : '<span>Choisissez un ou plusieurs modules.</span>';
        box.querySelector<HTMLButtonElement>('[data-a=go]')!.disabled = !n;
      };
      const drawMods = () => {
        const s = input.value.trim().toLowerCase();
        const list = MODULES.filter((m) => ok.has(m.id) && (!s || m.name.toLowerCase().includes(s) || m.desc.toLowerCase().includes(s))).sort((a, b) => (picks[b.id] ? 1 : 0) - (picks[a.id] ? 1 : 0));
        const el = box.querySelector('.at-mods')!;
        el.innerHTML = list.length ? '' : '<div class="empty">Aucun module adapté à ce plan d’eau et à ce public.</div>';
        for (const m of list) {
          const row = h(`<div class="at-mod ${picks[m.id] ? 'on' : ''}">${moduleArt(m.id)}<span><b>${esc(m.name)}</b><small>${sizeOf(m)} · ${eur(m.price)}</small></span><div class="at-step"><button data-d="-1" aria-label="Retirer ${esc(m.name)}">${icon('minus', 14)}</button><output>${picks[m.id] ?? 0}</output><button data-d="1" aria-label="Ajouter ${esc(m.name)}">${icon('plus', 14)}</button></div></div>`);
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
    if (busy) {
      let i = 0;
      const wait = box.appendChild(h(`<div class="at-wait">${BLOCKS}<span>${WAITS[0]}</span></div>`));
      talk = window.setInterval(() => (wait.isConnected ? (wait.querySelector('span:last-child')!.textContent = WAITS[++i % WAITS.length]) : clearInterval(talk)), 2200);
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
    if (r === results[0]) {
      const { before: b, anchors } = r;
      q('.at-figs').innerHTML = `<span><b>${b.capacity}</b>places</span><span><b>${b.modules}</b>modules</span><span><b>${anchors.before}</b>ancres</span><span><b>${b.score}</b>sur 100</span>`;
      q('.at-legend').hidden = false;
    }
    const all = changes(r, seasonRevenue, eur);
    const col = (good: boolean, title: string) => {
      const l = all.filter((c) => c.good === good);
      if (!l.length) return good ? '' : `<div class="none">${icon('heart', 16)}<span>Rien à perdre&nbsp;: tout ce que votre parc offre aujourd’hui reste là.</span></div>`;
      return `<div class="${good ? 'win' : 'lose'}"><h4>${title}</h4><ul>${l.map((c) => `<li>${icon(TOPIC[c.topic], 15)}<span>${esc(c.text)}</span></li>`).join('')}</ul></div>`;
    };
    const d = r.after.capacity - r.before.capacity;
    const { kept, rework } = r.anchors;
    const card = h(`<article class="at-card">
      <button class="at-map at-sea" data-a="show" aria-label="Voir « ${esc(r.title)} » en 3D">${plan(source.project.modules, r)}<span class="at-go">${icon('cube', 16)}Entrer dans ce parc</span></button>
      <div class="at-title"><div><header><h3>${esc(r.title)}</h3></header><p>${esc(r.why)}</p></div><button class="btn primary" data-a="show">${icon('cube', 16)}<span>Voir en 3D</span></button></div>
      <div class="at-main">
        <div class="at-keys">
          <div class="big"><b><span data-n>${r.before.capacity}</span>${d ? `<em class="${d < 0 ? 'down' : 'up'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</em>` : ''}</b><small>places${d ? '' : ', comme aujourd’hui'}</small></div>
          <div class="big"><b>${r.cost ? eur(r.cost) : '0 €'}</b><small>${r.cost ? 'd’achats HT, estimés' : 'd’achats'}</small></div>
          <div class="at-anchors"><span><b>${rework ? `${rework} ancre${pl(rework)} à reprendre` : 'Aucune ancre à reprendre'}</b></span><span class="at-gauge"><i style="flex:${kept}"></i><u style="flex:${rework}"></u></span><small>${anchorText(r)}</small></div>
        </div>
        <div class="at-diff">${col(true, 'Vous gagnez')}${col(false, 'Vous perdez')}</div>
      </div>
      ${sum(r.bought) ? `<div class="at-buy"><em>À acheter</em>${Object.entries(r.bought).map(([id, n]) => `<span>${moduleArt(id)}<b>${esc(spec(id).name)}</b><small>× ${n}</small></span>`).join('')}</div>` : ''}
    </article>`);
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
    if (results.length > 1) {
      const top = (f: (r: Rework) => number) => results.reduce((a, r) => (f(r) > f(a) ? r : a));
      const say = (r: Rework, text: string, cls = '') => cards[results.indexOf(r)]?.querySelector('header')!.insertAdjacentHTML('beforeend', `<i class="${cls}">${text}</i>`);
      const best = top(merit);
      cards[results.indexOf(best)]?.classList.add('best');
      say(best, `${icon('heart', 14)}Le meilleur équilibre`, 'sun');
      const light = top((r) => -r.anchors.rework);
      say(light, 'Le moins de travaux');
      const most = top((r) => r.after.capacity);
      if (most.after.capacity > most.before.capacity) say(most, 'Le plus de places');
    }
    if (results.length) return void box.appendChild(h('<p class="note at-note">Une ancre est comptée à reprendre si le nouveau parc en demande une à plus de 1,5 m. Recettes calculées avec les hypothèses de votre calculateur de rentabilité. Achats produits à prévoir compris. Nombre d’ancres et achats à confirmer avant commande.</p>'));
    const goal = GOALS.find(([k]) => k === tab)!;
    box.appendChild(
      h(`<div class="at-empty"><span class="at-sea"><img src="/modules/${goal[5]}.webp" alt=""></span><p>${
        tab === 'same' && asked === tab
          ? 'Aucun autre agencement valable avec exactement ces modules sur ce plan d’eau. Essayez avec un budget ou des modules en plus.'
          : asked === tab
            ? 'Rien ne rentre sans enfreindre une règle (place, profondeur, public). Changez le budget ou les modules.'
            : tab === 'budget'
              ? 'Combien aimeriez-vous investir ? Je vous montre plusieurs façons de le faire.'
              : 'Choisissez vos modules à gauche : je leur cherche une place dans votre parc.'
      }</p></div>`),
    );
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
    bar.innerHTML = `<div class="found-txt"><b>${esc(r.title)}</b><span>${r.after.capacity} places${d ? ` (${d > 0 ? '+' : '−'}${Math.abs(d)})` : ''}, ${r.anchors.rework} ancre${pl(r.anchors.rework)} à reprendre</span></div>
      <div class="found-act"><button class="btn" data-a="back">${icon('wrench', 16)}<span>Propositions</span></button><button class="btn" data-a="undo">${icon('undo', 16)}<span>Parc de départ</span></button><button class="btn keep" data-a="keep">${icon('check', 16)}<span>Garder ce parc</span></button></div>`;
    const on = (a: string, fn: () => void) => (bar.querySelector<HTMLElement>(`[data-a=${a}]`)!.onclick = fn);
    on('back', open);
    on('undo', () => {
      hideBar();
      host.show(structuredClone(project), id);
    });
    on('keep', () => {
      hideBar();
      source = null;
      results = [];
      host.toast('Parc gardé. « Enregistrer » l’ajoute à votre compte ; votre parc de départ n’est pas modifié.', 6000);
    });
    bar.hidden = false;
  }

  function open() {
    // en revenant aux propositions, on retrouve l'établi tel quel
    if (!source) drawPick();
    if (!dlg.open) dlg.showModal();
  }

  dlg.addEventListener('close', () => setTimeout(() => dlg.open || shooting || closeStudio(), 400));
  dlg.addEventListener('dragover', (e) => {
    e.preventDefault();
    dlg.classList.add('drag');
  });
  dlg.addEventListener('dragleave', (e) => !dlg.contains(e.relatedTarget as Node) && dlg.classList.remove('drag'));
  dlg.addEventListener('drop', (e) => {
    e.preventDefault();
    dlg.classList.remove('drag');
    void read(e.dataTransfer?.files[0]);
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
