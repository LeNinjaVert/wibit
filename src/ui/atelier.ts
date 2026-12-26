import { MODULES, spec } from '../catalog/modules';
import { footprint, obbCorners } from '../core/geometry';
import type { Placed, Project, Vec2 } from '../core/types';
import { changes, fitting, reworks, sum, type Ask, type Counts, type Rework } from '../generator/rework';
import type { Job } from '../generator/rework.worker';
import { eur, num, parseProject } from '../io/export';
import { track } from '../io/track';
import { account } from './account';
import './atelier.css';
import { seasonRevenue } from './business';
import { icon } from './icons';
import { esc, h, moduleArt, sizeOf } from './panels';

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
const TABS: [Ask['kind'], string, string][] = [
  ['same', 'shuffle', 'Mêmes modules'],
  ['budget', 'euro', 'Budget en plus'],
  ['modules', 'plus', 'Modules choisis'],
];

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
  return parts.length ? `${parts.join(', ')}. ${a.kept} rest${a.kept > 1 ? 'ent' : 'e'} en place.` : 'Aucune ancre à toucher.';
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
  let stop: () => void = () => {};
  /** Modules de la proposition montrée en 3D : la barre s'efface quand un autre parc prend sa place. */
  let shown: Set<string> | null = null;
  const q = <T extends HTMLElement>(sel: string) => dlg.querySelector<T>(sel)!;

  const head = (title: string, text: string, extra = '') => `<div class="dlg-head at-head"><div><h2>${title}</h2><p>${text}</p></div>${extra}<button class="icon-btn dlg-x" data-a="close" aria-label="Fermer">${icon('x', 18)}</button></div>`;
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
    dlg.innerHTML = `${head('L’atelier', 'Partez d’un parc existant et découvrez tout ce qu’il peut devenir.')}
      <div class="dlg-body at-pick">
        <div class="at-left">
          ${cur.modules.length ? `<button class="at-current" data-a="current"><span class="at-map">${plan(cur.modules)}</span><span><small>Le parc affiché</small><b>${esc(cur.name)}</b><em>${cur.modules.length} module${pl(cur.modules.length)}</em></span>${icon('chevron', 18)}</button>` : ''}
          <label class="at-drop">${icon('download', 30)}<b>Glissez un fichier de parc ici</b><span>ou <u>choisissez-le</u> sur votre ordinateur (.json)</span><input type="file" accept=".json,application/json"></label>
          <p class="at-err" role="alert"></p>
        </div>
        <div class="at-right"><h3>Vos parcs enregistrés</h3><div class="at-parks"><div class="empty">${account.loggedIn ? 'Chargement…' : 'Connectez-vous pour retrouver vos parcs.'}</div></div></div>
      </div>`;
    q('[data-a=close]').onclick = close;
    dlg.querySelector<HTMLElement>('[data-a=current]')?.addEventListener('click', () => take(structuredClone(host.project()), host.parkId()));
    q<HTMLInputElement>('input[type=file]').onchange = (e) => void read((e.target as HTMLInputElement).files?.[0]);
    if (!account.loggedIn) return;
    const box = q('.at-parks');
    account
      .list()
      .then((parks) => {
        box.innerHTML = parks.length ? '' : '<div class="empty">Aucun parc enregistré pour l’instant.</div>';
        for (const p of parks) {
          const b = h(`<button class="recent saved"><span class="ico">${icon('folder', 18)}</span><span><b>${esc(p.name)}</b><small>${p.modules} module${pl(p.modules)} · ${new Date(p.updated_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</small></span></button>`) as HTMLButtonElement;
          b.disabled = !p.modules;
          b.onclick = async () => {
            try {
              // lecture directe : le parc affiché derrière la fenêtre ne change pas
              const { park } = await account.call<{ park: { id: number; project: Project } }>('GET', `/parks/${p.id}`);
              take(park.project, park.id);
            } catch (e) {
              const err = dlg.querySelector('.at-err');
              if (err) err.textContent = (e as Error).message;
            }
          };
          box.appendChild(b);
        }
      })
      .catch((e) => (box.innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`));
  }

  function take(project: Project, id: number | null) {
    source = { project, id };
    tab = 'same';
    picks = {};
    hideBar();
    drawBench();
    run();
  }

  // ---------------------------------------------------------- 2. l'établi

  function drawBench() {
    const { project } = source!;
    const ok = new Set(fitting(project).map((s) => s.id));
    dlg.innerHTML = `${head('L’atelier', 'Chaque proposition se compare à votre parc de départ.', `<button class="btn" data-a="other">${icon('folder', 16)}Changer de parc</button>`)}
      <div class="dlg-body at-bench">
        <aside>
          <div class="at-source"><span class="at-map">${plan(project.modules)}</span><b>${esc(project.name)}</b><div class="at-figs"></div></div>
          <div class="seg at-tabs" role="tablist">${TABS.map(([k, ic, t]) => `<button role="tab" data-t="${k}">${icon(ic, 16)}<span>${t}</span></button>`).join('')}</div>
          <div class="at-ask"></div>
        </aside>
        <section><div class="at-legend"><span><i class="kept"></i>En place</span><span><i class="moved"></i>Déplacé</span><span><i class="new"></i>Nouveau</span><span><i class="redo"></i>Ancre à reprendre</span></div><div class="at-list" aria-live="polite"></div></section>
      </div>`;
    q('[data-a=close]').onclick = close;
    q('[data-a=other]').onclick = () => {
      stop();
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
          drawAsk(ok);
          if (tab === 'same') run();
          else drawList();
        }),
    );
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
      box.innerHTML = `<p>Vos modules, agencés autrement. Aucun achat.</p><button class="btn primary" data-a="go">${icon('shuffle', 16)}<span>D’autres idées</span></button>`;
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
    if (tab === 'budget' && budget < 3000) return void (q('.at-list').innerHTML = '<div class="empty">Indiquez au moins 3 000 € HT : c’est le prix des premiers modules.</div>');
    if (tab === 'modules' && !sum(picks)) return;
    stop();
    const ask: Ask = tab === 'same' ? { kind: 'same' } : tab === 'budget' ? { kind: 'budget', budget } : { kind: 'modules', modules: { ...picks } };
    results = [];
    busy = true;
    drawList();
    // téléphone : les propositions sont sous les réglages
    if (innerWidth <= 900 && tab !== 'same') q('.at-list').scrollIntoView({ behavior: 'smooth' });
    track('atelier', { kind: ask.kind, ...(ask.kind === 'budget' ? { budget } : ask.kind === 'modules' ? { picks: sum(picks) } : {}) });
    stop = compute(source.project, ask, (r) => {
      if (r) results.push(r);
      else busy = false;
      drawList();
    });
  }

  function drawList() {
    const box = dlg.querySelector<HTMLElement>('.at-list');
    if (!box) return;
    if (results[0]) {
      const { before: b, anchors } = results[0];
      q('.at-figs').innerHTML = `<span><b>${b.capacity}</b>places</span><span><b>${b.modules}</b>modules</span><span><b>${anchors.before}</b>ancres</span><span><b>${b.score}</b>sur 100</span>`;
    }
    dlg.querySelectorAll<HTMLElement>('.at-legend').forEach((e) => (e.hidden = !results.length));
    const top = box.scrollTop;
    box.innerHTML = '';
    // repères : la proposition la plus légère, et celle qui accueille le plus de monde
    const light = results.length > 1 && !busy ? results.reduce((a, r) => (r.anchors.rework < a.anchors.rework ? r : a)) : null;
    const most = results.length > 1 && !busy ? results.reduce((a, r) => (r.after.capacity > a.after.capacity ? r : a)) : null;
    results.forEach((r) => {
      const all = changes(r, seasonRevenue, eur);
      const col = (good: boolean, title: string, none: string) => {
        const l = all.filter((c) => c.good === good);
        return `<div class="${good ? 'win' : 'lose'}"><h4>${title}</h4>${l.length ? `<ul>${l.map((c) => `<li>${icon(good ? 'check' : 'minus', 14)}<span>${esc(c.text)}</span></li>`).join('')}</ul>` : `<p>${none}</p>`}</div>`;
      };
      const d = r.after.capacity - r.before.capacity;
      const card = h(`<article class="at-card">
        <div class="at-map">${plan(source!.project.modules, r)}</div>
        <div class="at-main">
          <header><h3>${esc(r.title)}</h3>${r === light ? '<i>Le moins de travaux</i>' : ''}${r === most && r.after.capacity > r.before.capacity ? '<i class="sun">Le plus de places</i>' : ''}</header>
          <p>${esc(r.why)}</p>
          <div class="at-keys">
            <div><small>Capacité</small><b>${r.after.capacity} places</b><em class="${d < 0 ? 'down' : d ? 'up' : ''}">${d ? `${d > 0 ? '+' : '−'}${Math.abs(d)}` : 'inchangée'}</em></div>
            <div><small>Ancres à reprendre</small><b>${r.anchors.rework} sur ${Math.max(r.anchors.before, r.anchors.after)}</b><em>${anchorText(r)}</em></div>
            <div><small>Achat estimé HT</small><b>${r.cost ? eur(r.cost) : 'Aucun'}</b><em>${r.cost ? 'produits à prévoir compris' : 'vos modules seulement'}</em></div>
          </div>
          <div class="at-diff">${col(true, 'Vous gagnez', 'Rien de plus que le parc actuel.')}${col(false, 'Vous perdez', 'Rien.')}</div>
          ${sum(r.bought) ? `<div class="at-buy"><small>À acheter</small>${Object.entries(r.bought).map(([id, n]) => `<span>${n} × ${esc(spec(id).name)}</span>`).join('')}</div>` : ''}
          <button class="btn primary" data-a="show">${icon('cube', 16)}<span>Voir en 3D</span></button>
        </div>
      </article>`);
      card.querySelector<HTMLElement>('[data-a=show]')!.onclick = () => show(r);
      box.appendChild(card);
    });
    if (busy) box.appendChild(h(`<div class="at-wait"><span></span>${results.length ? 'Je cherche encore…' : 'Je compare les agencements possibles…'}</div>`));
    else if (results.length) box.appendChild(h('<p class="note at-note">Une ancre est comptée à reprendre si le nouveau parc en demande une à plus de 1,5 m. Recettes calculées avec les hypothèses de votre calculateur de rentabilité. Nombre d’ancres et achats à confirmer avant commande.</p>'));
    else
      box.appendChild(
        h(`<div class="empty at-empty">${tab === 'same' ? 'Aucun autre agencement valable avec exactement ces modules sur ce plan d’eau. Essayez avec un budget ou des modules en plus.' : dlg.dataset.asked === tab ? 'Rien ne rentre sans enfreindre une règle (place, profondeur, public). Changez le budget ou les modules.' : tab === 'budget' ? 'Indiquez un budget : je vous montre plusieurs façons de le dépenser.' : 'Choisissez des modules à gauche : je vous montre où ils peuvent prendre place.'}</div>`),
      );
    dlg.dataset.asked = busy || results.length ? tab : '';
    box.scrollTop = top;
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
