import { levelOf } from '../core/score';
import { planSvg } from '../gallery/plan';
import { icon } from '../ui/icons';
import { openUser } from './crm';
import { api, date, esc, h, nav, toast } from './util';

// ---------------------------------------------------------------- galerie

interface GalleryRow {
  id: number;
  title: string;
  author: string;
  stats: { capacity?: number; modules?: number; score?: number };
  likes: number;
  thumb: boolean;
  hidden: boolean;
  created_at: string;
  plan: [string, number, number, number][];
  owner: { id: number; email: string; name: string };
}

export async function renderGallery(main: HTMLElement) {
  const { items } = await api<{ items: GalleryRow[] }>('GET', '/admin/gallery');
  const shown = items.filter((i) => !i.hidden).length;
  main.innerHTML = `<h1>Galerie</h1><p class="sub">${shown} parc${shown > 1 ? 's' : ''} en vitrine. Un parc masqué disparaît de la galerie sans être supprimé ; son auteur le voit toujours par son lien.</p>
    <div class="toolbar"><a class="btn" href="/galerie" target="_blank" rel="noopener">${icon('external', 15)} Voir la galerie publique</a></div>`;
  if (!items.length) return void main.appendChild(h('<div class="empty">Aucun parc publié pour le moment.</div>'));
  const t = h('<table><thead><tr><th>Parc</th><th>Auteur du compte</th><th class="r">Coups de cœur</th><th class="r">Score</th><th>Publié le</th><th></th></tr></thead><tbody></tbody></table>');
  for (const i of items) {
    const tr = h(`<tr class="${i.hidden ? 'gal-hidden' : ''}"><td><div class="gal"><span class="gal-pic">${i.thumb && !i.hidden ? `<img src="/api/gallery/${i.id}/thumb" alt="">` : planSvg(i.plan)}</span><span><b>${esc(i.title)}</b><br><span class="muted">signé ${esc(i.author)} · ${i.stats.capacity ?? 0} places</span></span></div></td>
      <td>${esc(i.owner.name)}<br><span class="muted">${esc(i.owner.email)}</span></td><td class="r num">${i.likes}</td><td class="r num" title="${esc(levelOf(i.stats.score ?? 0))}">${i.stats.score ?? 0}</td><td>${date(i.created_at)}</td>
      <td><div class="actions"><button class="btn sm" data-a="see">Client</button><button class="btn sm" data-a="hide">${i.hidden ? 'Remettre' : 'Masquer'}</button><button class="btn sm danger" data-a="del">Supprimer</button></div></td></tr>`);
    tr.querySelector<HTMLElement>('[data-a=see]')!.onclick = () => openUser(i.owner.id, () => nav.go('gallery'));
    tr.querySelector<HTMLElement>('[data-a=hide]')!.onclick = async () => {
      await api('PATCH', `/admin/gallery/${i.id}`, { hidden: !i.hidden }).catch((e) => toast((e as Error).message));
      nav.go('gallery');
    };
    tr.querySelector<HTMLElement>('[data-a=del]')!.onclick = async () => {
      if (!confirm(`Supprimer « ${i.title} » de la galerie ?`)) return;
      await api('DELETE', `/gallery/${i.id}`).catch((e) => toast((e as Error).message));
      nav.go('gallery');
    };
    t.querySelector('tbody')!.appendChild(tr);
  }
  main.appendChild(t);
}
