import { spec } from '../catalog/modules';
import type { Project } from '../core/types';
import { billOfMaterials, eur, num } from '../io/export';
import { icon } from '../ui/icons';
import { PRO_STATUS, STATUS_LABELS, api, date, drawer, editorLink, esc, h, nav, statusPill, toast, type ParkRow, type ParkStatus, type Quote, type QuoteLine, type UserRow } from './util';

// ---------------------------------------------------------------- projets & devis

export function parksTable(rows: ParkRow[], refresh: () => void, compact = false): HTMLElement {
  if (!rows.length) return h('<div class="empty">Aucun projet.</div>');
  const table = h(`<table class="${compact ? 'compact' : ''}"><thead><tr><th>Projet</th><th class="c-owner">Client</th><th class="r">Modules</th><th class="r c-cap">Capacité</th><th class="r">Estimation</th><th class="r">Proposition</th><th>Statut</th><th>Modifié</th><th></th></tr></thead><tbody></tbody></table>`);
  const tb = table.querySelector('tbody')!;
  const label = (p: ParkRow, st: ParkStatus) => (p.owner?.kind === 'pro' && !p.quote ? PRO_STATUS[st] : STATUS_LABELS[st]);
  for (const p of rows.sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))) {
    const tr = h(`<tr>
      <td class="who"><b>${esc(p.name)}</b>${p.stats?.errors ? `<span style="color:var(--red)">${p.stats.errors} erreur${p.stats.errors > 1 ? 's' : ''} de règles</span>` : ''}</td>
      <td class="who c-owner"><b>${esc(p.owner?.name ?? '—')}</b><span>${esc(p.owner?.company || p.owner?.email || '')}</span></td>
      <td class="r num">${p.stats?.modules ?? p.modules}</td>
      <td class="r num c-cap">${p.stats?.capacity ?? '—'}</td>
      <td class="r num">${p.stats?.total ? eur(p.stats.total) : '—'}</td>
      <td class="r num">${p.quote?.total ? eur(p.quote.total) : '—'}</td>
      <td><select data-a="status">${(Object.keys(STATUS_LABELS) as ParkStatus[]).filter((s) => label(p, s)).map((s) => `<option value="${s}" ${s === p.status ? 'selected' : ''}>${label(p, s)}</option>`).join('')}</select></td>
      <td>${date(p.updated_at)}</td>
      <td><div class="actions"><a class="btn sm" href="${editorLink(p.id)}" target="_blank" rel="noopener">${icon('external', 14)} Éditer</a>${p.owner?.kind === 'pro' && !p.quote ? '' : `<button class="btn sm primary" data-a="quote">${icon('euro', 14)} Proposition</button>`}</div></td>
    </tr>`);
    tr.querySelector<HTMLSelectElement>('[data-a=status]')!.onchange = async (e) => {
      const next = (e.target as HTMLSelectElement).value as ParkStatus;
      try {
        await api('PUT', `/admin/parks/${p.id}`, { status: next });
        p.status = next;
        toast(`« ${p.name} » : ${label(p, next)}`);
      } catch (er) {
        toast((er as Error).message);
      }
    };
    tr.querySelector<HTMLElement>('[data-a=quote]')?.addEventListener('click', () => openQuote(p.id, refresh));
    tb.appendChild(tr);
  }
  return table;
}

let parkFilter: ParkStatus | 'all' = 'all';
let parkKind: 'prospect' | 'pro' = 'prospect';
export async function renderParks(main: HTMLElement) {
  const { parks } = await api<{ parks: ParkRow[] }>('GET', '/admin/parks');
  const draw = () => {
    const mine = parks.filter((p) => (p.owner?.kind === 'pro' ? 'pro' : 'prospect') === parkKind);
    const rows = mine.filter((p) => parkFilter === 'all' || p.status === parkFilter);
    const value = rows.reduce((a, p) => a + (p.quote?.total ?? p.stats?.total ?? 0), 0);
    const s = rows.length > 1 ? 's' : '';
    main.innerHTML = `<h1>Projets</h1><p class="sub">${rows.length} projet${s} · ${eur(value)} HT. ${
      parkKind === 'pro' ? 'Les clients professionnels gèrent eux-mêmes leurs projets : ici, vous les consultez et pouvez les aider.' : '« Proposition » prépare le chiffrage à envoyer au prospect ; « Éditer » ouvre le parc dans l’outil.'
    }</p>`;
    const seg = h(`<div class="seg" role="tablist"></div>`);
    for (const [k, l] of [
      ['prospect', 'Prospects'],
      ['pro', 'Clients pro'],
    ] as const) {
      const b = h(`<button role="tab" aria-selected="${k === parkKind}" class="${k === parkKind ? 'on' : ''}">${l} <i>${parks.filter((p) => (p.owner?.kind === 'pro' ? 'pro' : 'prospect') === k).length}</i></button>`);
      b.onclick = () => {
        parkKind = k;
        parkFilter = 'all';
        draw();
      };
      seg.appendChild(b);
    }
    const bar = h(`<div class="toolbar"></div>`);
    bar.appendChild(seg);
    for (const [k, l] of [['all', 'Tous'], ...Object.entries(parkKind === 'pro' ? PRO_STATUS : STATUS_LABELS)] as [ParkStatus | 'all', string][]) {
      const n = k === 'all' ? mine.length : mine.filter((p) => p.status === k).length;
      const c = h(`<button class="chip ${parkFilter === k ? 'on' : ''}">${l} · ${n}</button>`);
      c.onclick = () => {
        parkFilter = k;
        draw();
      };
      bar.appendChild(c);
    }
    main.appendChild(bar);
    const box = h('<div class="scroll-x"></div>');
    box.appendChild(parksTable(rows, () => nav.go('parks')));
    main.appendChild(box);
  };
  draw();
}

export async function openQuote(id: number, refresh: () => void) {
  const { el, close } = drawer();
  el.innerHTML = '<div class="muted">Chargement…</div>';
  const { park } = await api<{ park: ParkRow & { data: Project; owner: UserRow | null } }>('GET', `/admin/parks/${id}`);
  const project = park.data;
  const q: Quote = park.quote ?? {};
  let lines: QuoteLine[] =
    q.lines && q.lines.length
      ? q.lines
      : [
          ...billOfMaterials(project).map((r) => ({ label: `${r.name} (${r.size})`, qty: r.qty, unit: r.unit })),
          { label: 'Ancrages (lest + chaîne)', qty: (project.modules ?? []).reduce((a, m) => a + spec(m.type).anchors, 0), unit: 190 },
          { label: 'Transport et installation', qty: 1, unit: 0 },
        ];
  let discount = q.discount ?? 0;
  const totalOf = () => {
    const sub = lines.reduce((a, l) => a + l.qty * l.unit, 0);
    return { sub, disc: Math.round((sub * discount) / 100), total: Math.round(sub * (1 - discount / 100)) };
  };
  const draw = () => {
    const t = totalOf();
    el.innerHTML = `
      <div class="actions" style="justify-content:space-between;align-items:flex-start">
        <div><h1>Proposition — ${esc(project.name)}</h1><p class="sub">${esc(park.owner?.name ?? '')} · ${esc(park.owner?.company || park.owner?.email || '')} · ${statusPill(park.status)}</p></div>
        <button class="btn" data-a="close">Fermer</button>
      </div>
      ${q.message ? `<div class="card" style="margin-bottom:14px"><b>Message du prospect</b><p style="margin:6px 0 0;white-space:pre-line">${esc(q.message)}</p></div>` : ''}
      <table class="quote-lines"><thead><tr><th>Désignation</th><th class="r" style="width:80px">Qté</th><th class="r" style="width:130px">P.U. HT</th><th class="r" style="width:120px">Total</th><th style="width:40px"></th></tr></thead><tbody>${lines
        .map(
          (l, i) => `<tr data-i="${i}"><td><input data-f="label" value="${esc(l.label)}"></td><td><input data-f="qty" type="number" min="0" value="${l.qty}" style="text-align:right"></td><td><input data-f="unit" type="number" min="0" step="50" value="${l.unit}" style="text-align:right"></td><td class="r num">${eur(l.qty * l.unit)}</td><td><button class="btn sm danger" data-del="${i}" title="Retirer">×</button></td></tr>`,
        )
        .join('')}</tbody></table>
      <div class="actions" style="margin-top:8px"><button class="btn sm" data-a="add">+ Ajouter une ligne</button></div>
      <div class="fields" style="margin-top:14px">
        <label class="field">Remise (%)<input type="number" min="0" max="50" step="0.5" data-k="discount" value="${discount}"></label>
        <label class="field">Validité (jours)<input type="number" min="7" max="180" data-k="validity" value="${q.validity ?? 30}"></label>
        <label class="field full">Conditions / notes<textarea rows="3" data-k="notes">${esc(q.notes ?? 'Acompte de 30 % à la commande. Livraison et installation selon planning convenu.')}</textarea></label>
      </div>
      <div class="quote-total"><span>Sous-total <b class="num" style="font-size:15px">${eur(t.sub)}</b></span>${discount ? `<span>Remise <b class="num" style="font-size:15px">−${eur(t.disc)}</b></span>` : ''}<span>Total HT <b class="num">${eur(t.total)}</b></span></div>
      <div class="actions" style="margin-top:16px;justify-content:flex-end">
        <a class="btn" href="${editorLink(id)}" target="_blank" rel="noopener">${icon('external', 16)} Ouvrir le projet</a>
        <button class="btn" data-a="print">${icon('file', 16)} Imprimer / PDF</button>
        <button class="btn" data-a="save">Enregistrer</button>
        <button class="btn primary" data-a="send">Marquer comme envoyé</button>
      </div>`;
    el.querySelector<HTMLElement>('[data-a=close]')!.onclick = close;
    el.querySelectorAll<HTMLInputElement>('tr[data-i] input').forEach((inp) => {
      inp.onchange = () => {
        const i = Number(inp.closest<HTMLElement>('tr')!.dataset.i);
        const f = inp.dataset.f as keyof QuoteLine;
        (lines[i] as any)[f] = f === 'label' ? inp.value : Math.max(0, Number(inp.value) || 0);
        draw();
      };
    });
    el.querySelectorAll<HTMLElement>('[data-del]').forEach((b) => {
      b.onclick = () => {
        lines = lines.filter((_, i) => i !== Number(b.dataset.del));
        draw();
      };
    });
    el.querySelector<HTMLElement>('[data-a=add]')!.onclick = () => {
      lines.push({ label: 'Nouvelle ligne', qty: 1, unit: 0 });
      draw();
    };
    const dIn = el.querySelector<HTMLInputElement>('[data-k=discount]')!;
    dIn.onchange = () => {
      discount = Math.max(0, Math.min(50, Number(dIn.value) || 0));
      draw();
    };
    const collect = (): Quote => ({
      ...q,
      lines,
      discount,
      validity: Number(el.querySelector<HTMLInputElement>('[data-k=validity]')!.value) || 30,
      notes: el.querySelector<HTMLTextAreaElement>('[data-k=notes]')!.value,
      total: totalOf().total,
    });
    el.querySelector<HTMLElement>('[data-a=save]')!.onclick = async () => {
      await api('PUT', `/admin/parks/${id}`, { quote: collect() });
      toast('Proposition enregistrée');
      refresh();
    };
    el.querySelector<HTMLElement>('[data-a=send]')!.onclick = async () => {
      await api('PUT', `/admin/parks/${id}`, { quote: { ...collect(), sent_at: new Date().toISOString() }, status: 'quote_sent' });
      toast('Proposition marquée comme envoyée');
      close();
      refresh();
    };
    el.querySelector<HTMLElement>('[data-a=print]')!.onclick = () => printQuote(project, park.owner, collect());
  };
  draw();
}

function printQuote(project: Project, owner: { name?: string; company?: string; email?: string; phone?: string } | null, q: Quote) {
  const w = window.open('', '_blank');
  if (!w) return toast('Autorisez les fenêtres pop-up pour imprimer le devis');
  const sub = (q.lines ?? []).reduce((a, l) => a + l.qty * l.unit, 0);
  const total = q.total ?? sub;
  const ref = `D-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 9000) + 1000)}`;
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Devis ${esc(project.name)}</title>
  <style>body{font:12.5px/1.5 Karla,Inter,system-ui,sans-serif;color:#0f172a;margin:32px}h1{margin:0;color:#003865;font-size:24px}
  .head{display:flex;justify-content:space-between;border-bottom:4px solid #ffd21f;padding-bottom:12px;margin-bottom:18px}
  table{width:100%;border-collapse:collapse;margin-top:14px}th,td{padding:7px 8px;border-bottom:1px solid #e6ecf2;text-align:left}th{background:#f4f7fa;font-size:11px;text-transform:uppercase;color:#5f6f85}
  .r{text-align:right}.tot td{font-weight:700}.big td{font-size:16px;color:#003865;border-top:2px solid #003865}.muted{color:#5f6f85}@media print{body{margin:12mm}}</style></head><body>
  <div class="head"><div><h1>Devis</h1><div class="muted">${ref} · ${new Date().toLocaleDateString('fr-FR')} · valable ${q.validity ?? 30} jours</div></div>
  <div style="text-align:right"><b>${esc(owner?.company || owner?.name || '')}</b><br>${esc(owner?.name ?? '')}<br>${esc(owner?.email ?? '')}<br>${esc(owner?.phone ?? '')}</div></div>
  <b>Projet : ${esc(project.name)}</b> <span class="muted">· plan d'eau ${project.site.length} × ${project.site.width} m, profondeur ${project.site.depth} m · ${project.modules.length} modules</span>
  <table><thead><tr><th>Désignation</th><th class="r">Qté</th><th class="r">P.U. HT</th><th class="r">Total HT</th></tr></thead><tbody>
  ${(q.lines ?? []).map((l) => `<tr><td>${esc(l.label)}</td><td class="r">${l.qty}</td><td class="r">${eur(l.unit)}</td><td class="r">${eur(l.qty * l.unit)}</td></tr>`).join('')}
  <tr class="tot"><td colspan="3" class="r">Sous-total HT</td><td class="r">${eur(sub)}</td></tr>
  ${q.discount ? `<tr class="tot"><td colspan="3" class="r">Remise ${num(q.discount)} %</td><td class="r">−${eur(sub - total)}</td></tr>` : ''}
  <tr class="tot big"><td colspan="3" class="r">Total HT</td><td class="r">${eur(total)}</td></tr>
  <tr><td colspan="3" class="r muted">TVA 20 %</td><td class="r muted">${eur(total * 0.2)}</td></tr>
  <tr class="tot"><td colspan="3" class="r">Total TTC</td><td class="r">${eur(total * 1.2)}</td></tr></tbody></table>
  ${q.notes ? `<p style="margin-top:18px;white-space:pre-line">${esc(q.notes)}</p>` : ''}
  <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`);
  w.document.close();
}
