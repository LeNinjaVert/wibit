import { APP_NAME } from '../brand';
import { challengeOf } from '../core/challenge';
import { levelOf } from '../core/score';
import { track, flush } from '../io/track';
import { account, openAuthDialog } from '../ui/account';
import { icon } from '../ui/icons';
import '../pages/pages.css';
import { pageHead, toast } from '../pages/frame';
import { planSvg } from './plan';

/*
 * Galerie (/galerie) : les parcs publiés par les créateurs. Ouverte à tous ; un compte suffit pour aimer.
 * « Partir de ce parc » l'ouvre dans l'outil (/?gallery=ID) ; #ID ouvre directement une fiche.
 */

interface Item {
  id: number;
  title: string;
  author: string;
  stats: { modules?: number; capacity?: number; score?: number; loops?: number; kind?: 'pool' | 'lake' };
  likes: number;
  liked: boolean;
  mine: boolean;
  thumb: boolean;
  challenge: string | null;
  remix_of: number | null;
  created_at: string;
  plan: [string, number, number, number][];
}

const app = document.getElementById('app')!;
const dlg = document.getElementById('item') as HTMLDialogElement;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const ch = challengeOf();
let items: Item[] = [];
let filter: 'all' | 'challenge' | 'lake' | 'pool' | 'mine' = 'all';
let sort: 'likes' | 'recent' = 'likes';

const picture = (i: Item) => (i.thumb ? `<img src="/api/gallery/${i.id}/thumb" alt="Parc « ${esc(i.title)} »" loading="lazy">` : planSvg(i.plan));
const likeBtn = (i: Item) => `<button class="g-like ${i.liked ? 'on' : ''}" data-like="${i.id}" aria-pressed="${i.liked}" title="${i.liked ? 'Retirer mon coup de cœur' : 'Coup de cœur'}">${icon('heart', 17)}<b>${i.likes}</b></button>`;
const facts = (i: Item) => [`${i.stats.capacity ?? 0} places`, `${i.stats.modules ?? 0} modules`, i.stats.kind === 'pool' ? 'piscine' : 'lac'].join(' · ');

function shell() {
  app.innerHTML = `
    ${pageHead('galerie')}
    <section class="g-top"><div class="wrap">
      <div><h1>La galerie des parcs</h1><p>Ouvrez un parc qui vous plaît, transformez-le à votre idée, puis publiez le vôtre.</p></div>
      <aside class="g-ch"><span>Défi de ${new Date(`${ch.id}-15`).toLocaleDateString('fr-FR', { month: 'long' })}</span><b>${esc(ch.title)}</b><p>${esc(ch.text)}</p><a class="pg-btn lime" href="/">Relever le défi</a></aside>
    </div></section>
    <main class="wrap">
      <div class="g-bar"><div class="g-filters" role="group" aria-label="Filtrer"></div>
        <label>Trier <select><option value="likes">par coups de cœur</option><option value="recent">par date</option></select></label></div>
      <div class="g-grid" aria-live="polite"><p class="g-empty">Chargement des parcs…</p></div>
    </main>`;
  const sel = app.querySelector('select')!;
  sel.value = sort;
  sel.onchange = () => ((sort = sel.value as typeof sort), draw());
}

function draw() {
  const count = { all: items.length, challenge: items.filter((i) => i.challenge === ch.id).length, lake: items.filter((i) => i.stats.kind !== 'pool').length, pool: items.filter((i) => i.stats.kind === 'pool').length, mine: items.filter((i) => i.mine).length };
  const names = { all: 'Tous', challenge: 'Défi du mois', lake: 'Lacs', pool: 'Piscines', mine: 'Les miens' };
  const bar = app.querySelector<HTMLElement>('.g-filters')!;
  bar.innerHTML = (Object.keys(names) as (keyof typeof names)[])
    .filter((k) => k === 'all' || count[k])
    .map((k) => `<button class="${filter === k ? 'on' : ''}" data-f="${k}">${names[k]} <small>${count[k]}</small></button>`)
    .join('');
  bar.querySelectorAll<HTMLElement>('[data-f]').forEach((b) => (b.onclick = () => ((filter = b.dataset.f as typeof filter), draw())));
  const rows = items
    .filter((i) => filter === 'all' || (filter === 'mine' ? i.mine : filter === 'challenge' ? i.challenge === ch.id : (i.stats.kind === 'pool') === (filter === 'pool')))
    .sort((a, b) => (sort === 'likes' ? b.likes - a.likes : 0) || b.created_at.localeCompare(a.created_at));
  const grid = app.querySelector<HTMLElement>('.g-grid')!;
  if (!rows.length) {
    grid.innerHTML = `<div class="g-empty"><b>La galerie attend son premier parc.</b><p>Créez le vôtre, puis choisissez « Publier » dans le tableau de bord.</p><a class="pg-btn" href="/">Créer un parc</a></div>`;
    return;
  }
  grid.innerHTML = rows
    .map(
      (i) => `<article class="g-card" data-id="${i.id}">
        <button class="g-pic" aria-label="Voir « ${esc(i.title)} »">${picture(i)}${i.challenge === ch.id ? '<span class="g-tag">Défi du mois</span>' : ''}</button>
        <div class="g-txt"><h2>${esc(i.title)}</h2><p>${esc(i.author)}</p><div class="g-line"><span>${facts(i)}</span>${likeBtn(i)}</div></div>
      </article>`,
    )
    .join('');
  grid.querySelectorAll<HTMLElement>('.g-card').forEach((c) => (c.querySelector<HTMLElement>('.g-pic')!.onclick = () => open(Number(c.dataset.id))));
  bindLikes(grid);
}

function bindLikes(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[data-like]').forEach((b) => (b.onclick = () => like(Number(b.dataset.like))));
}

function needAccount(then: () => void) {
  if (account.loggedIn) return then();
  openAuthDialog(
    async () => {
      await load();
      then();
    },
    { mode: 'register', title: 'Rejoignez la galerie', reason: 'Un compte gratuit suffit pour donner des coups de cœur et publier vos parcs.' },
  );
}

function like(id: number) {
  needAccount(async () => {
    try {
      const { item } = await account.call<{ item: Item }>('POST', `/gallery/${id}/like`);
      items = items.map((i) => (i.id === id ? item : i));
      draw();
      if (dlg.open) dlg.querySelector('.g-like')?.replaceWith(Object.assign(document.createElement('template'), { innerHTML: likeBtn(item) }).content.firstElementChild!), bindLikes(dlg);
    } catch (e) {
      toast((e as Error).message);
    }
  });
}

function open(id: number) {
  const i = items.find((x) => x.id === id);
  if (!i) return;
  const from = i.remix_of ? items.find((x) => x.id === i.remix_of) : null;
  const score = i.stats.score ?? 0;
  history.replaceState(null, '', `#${id}`);
  dlg.innerHTML = `
    <button class="pg-close" aria-label="Fermer">${icon('x', 18)}</button>
    <div class="g-big">${picture(i)}</div>
    <div class="g-sheet">
      <div><h2>${esc(i.title)}</h2><p>${esc(i.author)}, le ${new Date(i.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}${from ? `. Inspiré de « ${esc(from.title)} »` : ''}</p>
        <dl><div><dt>Places</dt><dd>${i.stats.capacity ?? 0}</dd></div><div><dt>Modules</dt><dd>${i.stats.modules ?? 0}</dd></div><div><dt>Boucles</dt><dd>${i.stats.loops ?? 0}</dd></div><div><dt>${esc(levelOf(score))}</dt><dd>${score}<small>/100</small></dd></div></dl></div>
      <div class="g-act"><a class="pg-btn lime" href="/?gallery=${i.id}">Partir de ce parc</a>${likeBtn(i)}<button class="pg-btn ghost" data-a="copy">Copier le lien</button>${i.mine || account.isAdmin ? '<button class="pg-link danger" data-a="del">Retirer de la galerie</button>' : ''}</div>
    </div>`;
  dlg.querySelector<HTMLElement>('.pg-close')!.onclick = () => dlg.close();
  dlg.querySelector<HTMLElement>('[data-a=copy]')!.onclick = async () => {
    const link = `${location.origin}/galerie#${id}`;
    try {
      await navigator.clipboard.writeText(link);
      toast('Lien copié');
    } catch {
      prompt('Copiez ce lien', link);
    }
    track('share', { gallery: id });
  };
  dlg.querySelector<HTMLElement>('[data-a=del]')?.addEventListener('click', async () => {
    if (!confirm(`Retirer « ${i.title} » de la galerie ? Votre projet enregistré n’est pas supprimé.`)) return;
    try {
      await account.call('DELETE', `/gallery/${id}`);
      items = items.filter((x) => x.id !== id);
      dlg.close();
      draw();
      toast('Parc retiré de la galerie');
    } catch (e) {
      toast((e as Error).message);
    }
  });
  bindLikes(dlg);
  if (!dlg.open) dlg.showModal();
}
dlg.addEventListener('click', (e) => e.target === dlg && dlg.close());
dlg.addEventListener('close', () => history.replaceState(null, '', location.pathname));

async function load() {
  items = (await account.call<{ items: Item[] }>('GET', '/gallery')).items;
}

document.title = `Galerie des parcs · ${APP_NAME}`;
shell();
account.onChange(() => (document.querySelector('.pg-head')!.outerHTML = pageHead('galerie')));
addEventListener('pagehide', () => void flush());
void (async () => {
  await account.refresh();
  try {
    await load();
    draw();
    const id = Number(location.hash.slice(1));
    if (id) items.some((i) => i.id === id) ? open(id) : toast('Ce parc n’est plus dans la galerie.');
  } catch (e) {
    app.querySelector('.g-grid')!.innerHTML = `<p class="g-empty">${esc((e as Error).message)} Rechargez la page dans un instant.</p>`;
  }
})();
