import { HORIZON_LABELS, horizonOf, nextSeason, wearOf, type Horizon, type Unit } from '../core/fleet';
import { eur, num } from '../io/export';
import { icon } from '../ui/icons';
import { openUser } from './crm';
import { api, csvDownload, date, esc, h, modName, modPrice, nav, type ParkStatus } from './util';

// ---------------------------------------------------------------- parc installé

interface FleetOwner {
  id: number;
  name: string;
  company: string;
  email: string;
  phone: string;
}
export interface InstalledResp {
  fleets: { user: FleetOwner; units: Unit[] }[];
  sales: { id: number; user_id: number; status: ParkStatus; updated_at: string; types: Record<string, number>; total: number }[];
}
const HZ: Horizon[] = ['now', 'next', 'soon'];

/**
 * Parc installé chez les clients (passeports) : usure, remplacements à prévoir par saison pour
 * anticiper le stock, clients à contacter, et modules les plus achetés.
 */
export async function renderInstalled(main: HTMLElement) {
  const r = await api<InstalledResp>('GET', '/admin/fleet');
  const season = nextSeason();
  const seasonOf: Record<Horizon, string> = { now: `Saison ${season}`, next: `Saison ${season + 1}`, soon: `Saison ${season + 2}`, later: 'Plus tard' };
  interface Row { type: string; installed: number; inService: number; wearSum: number; repairs: number; hz: Record<Horizon, number>; clients: Record<Horizon, Set<number>> }
  const byType = new Map<string, Row>();
  const clientsDue: { user: FleetOwner; units: { u: Unit; hz: Horizon; wear: number; year: number | null }[]; value: number }[] = [];
  let installed = 0;
  let value = 0;
  let hoursTotal = 0;
  for (const f of r.fleets) {
    const due: (typeof clientsDue)[number]['units'] = [];
    for (const u of f.units) {
      if (u.status === 'retired') continue;
      const w = wearOf(u);
      const hz = horizonOf(w);
      installed++;
      value += modPrice(u.type);
      hoursTotal += w.hours;
      const row = byType.get(u.type) ?? { type: u.type, installed: 0, inService: 0, wearSum: 0, repairs: 0, hz: { now: 0, next: 0, soon: 0, later: 0 }, clients: { now: new Set(), next: new Set(), soon: new Set(), later: new Set() } };
      row.installed++;
      if (u.status === 'service') row.inService++;
      row.wearSum += Math.min(1, w.wear);
      row.repairs += u.log.filter((e) => e.kind === 'repair').length;
      row.hz[hz]++;
      row.clients[hz].add(f.user.id);
      byType.set(u.type, row);
      if (hz === 'now' || hz === 'next') due.push({ u, hz, wear: w.wear, year: w.replaceYear });
    }
    if (due.length) clientsDue.push({ user: f.user, units: due.sort((a, b) => b.wear - a.wear), value: due.reduce((a, d) => a + modPrice(d.u.type), 0) });
  }
  clientsDue.sort((a, b) => b.units.filter((d) => d.hz === 'now').length - a.units.filter((d) => d.hz === 'now').length || b.value - a.value);
  const rows = [...byType.values()].sort((a, b) => b.hz.now - a.hz.now || b.hz.next - a.hz.next || b.installed - a.installed);
  const sum = (hz: Horizon) => rows.reduce((a, x) => a + x.hz[hz], 0);
  const ca = (hz: Horizon) => rows.reduce((a, x) => a + x.hz[hz] * modPrice(x.type), 0);

  // modules les plus achetés : projets gagnés, propositions en cours, et parc déclaré par les clients
  const sold = new Map<string, { won: number; quoted: number; installed: number; revenue: number }>();
  const get = (id: string) => sold.get(id) ?? (sold.set(id, { won: 0, quoted: 0, installed: 0, revenue: 0 }), sold.get(id)!);
  for (const p of r.sales)
    for (const [id, n] of Object.entries(p.types)) {
      const g = get(id);
      if (p.status === 'won') {
        g.won += n;
        g.revenue += n * modPrice(id);
      } else if (p.status === 'quote_requested' || p.status === 'quote_sent') g.quoted += n;
    }
  for (const x of rows) get(x.type).installed += x.installed;
  const top = [...sold.entries()].sort((a, b) => b[1].won - a[1].won || b[1].installed - a[1].installed || b[1].quoted - a[1].quoted).slice(0, 15);
  const wonProjects = r.sales.filter((p) => p.status === 'won').length;

  main.innerHTML = `
    <h1>Parc installé</h1>
    <p class="sub">Modules déclarés par les clients dans « Mes modules ». L'usure est estimée d'après l'ancienneté, l'utilisation (jours, heures, fréquentation ou saisons relevées) et les réparations, pour anticiper le stock de la saison ${season}.</p>
    <div class="kpis">
      <div class="kpi"><span>Modules installés</span><b class="num">${installed}</b><small>chez ${r.fleets.length} client${r.fleets.length > 1 ? 's' : ''} · ${eur(value)} à neuf</small></div>
      <div class="kpi accent"><span>À remplacer pour ${season}</span><b class="num">${sum('now')}</b><small>${eur(ca('now'))} de renouvellement</small></div>
      <div class="kpi"><span>À remplacer pour ${season + 1}</span><b class="num">${sum('next')}</b><small>${eur(ca('next'))}</small></div>
      <div class="kpi"><span>Heures d'exploitation</span><b class="num">${num(hoursTotal)}</b><small>${sum('soon')} module${sum('soon') > 1 ? 's' : ''} à remplacer pour ${season + 2}</small></div>
    </div>
    <div class="card" style="margin-top:16px">
      <div class="card-head"><h2>Prévision de renouvellement — stock à prévoir</h2><button class="btn sm" data-a="csv-stock">${icon('download', 14)} CSV</button></div>
      <div data-stock></div>
    </div>
    <div class="two" style="margin-top:16px">
      <div class="card"><div class="card-head"><h2>Clients à contacter pour un renouvellement</h2></div><div data-clients></div></div>
      <div class="card"><div class="card-head"><h2>Modules les plus achetés</h2><button class="btn sm" data-a="csv-top">${icon('download', 14)} CSV</button></div><p class="muted" style="margin:0 0 8px;font-size:12.5px">${wonProjects} projet${wonProjects > 1 ? 's' : ''} gagné${wonProjects > 1 ? 's' : ''} · propositions en cours · parc déclaré par les clients</p><div data-top></div></div>
    </div>`;

  const stock = main.querySelector<HTMLElement>('[data-stock]')!;
  if (!rows.length) stock.innerHTML = '<div class="empty">Aucun client n\'a encore renseigné ses modules.</div>';
  else {
    const wearCell = (w: number) => `<span class="wear-bar" style="display:inline-block;width:60px;vertical-align:middle;margin:0 6px 0 0"><i class="${w >= 0.85 ? 'hi' : w >= 0.6 ? 'mid' : ''}" style="width:${Math.round(w * 100)}%"></i></span>${Math.round(w * 100)} %`;
    stock.innerHTML = `<table class="compact"><thead><tr><th>Module</th><th class="r">Installés</th><th>Usure moyenne</th><th class="r">Réparations</th>${HZ.map((hz) => `<th class="r" title="${HORIZON_LABELS[hz]}">${seasonOf[hz]}</th>`).join('')}<th class="r">Renouvellement ${season}–${season + 1}</th></tr></thead><tbody>${rows
      .map(
        (x) => `<tr><td><b>${esc(modName(x.type))}</b></td><td class="r num">${x.installed}</td><td>${wearCell(x.wearSum / x.installed)}</td><td class="r num">${x.repairs || '—'}</td>${HZ.map((hz) => `<td class="r num">${x.hz[hz] ? `<b${hz === 'now' ? ' class="warn"' : ''}>${x.hz[hz]}</b> <span class="muted">· ${x.clients[hz].size} client${x.clients[hz].size > 1 ? 's' : ''}</span>` : '—'}</td>`).join('')}<td class="r num">${x.hz.now + x.hz.next ? eur((x.hz.now + x.hz.next) * modPrice(x.type)) : '—'}</td></tr>`,
      )
      .join('')}</tbody><tfoot><tr><th>Total</th><th class="r num">${installed}</th><th></th><th></th>${HZ.map((hz) => `<th class="r num">${sum(hz)}</th>`).join('')}<th class="r num">${eur(ca('now') + ca('next'))}</th></tr></tfoot></table>`;
  }
  main.querySelector<HTMLElement>('[data-a=csv-stock]')!.onclick = () =>
    csvDownload(`renouvellement-${season}.csv`, [
      ['Module', 'Installés', 'En service', 'Usure moyenne (%)', 'Réparations', ...HZ.map((hz) => seasonOf[hz]), ...HZ.map((hz) => `Clients ${seasonOf[hz]}`), `Montant ${season}–${season + 1} (€ HT)`],
      ...rows.map((x) => [modName(x.type), x.installed, x.inService, Math.round((x.wearSum / x.installed) * 100), x.repairs, ...HZ.map((hz) => x.hz[hz]), ...HZ.map((hz) => x.clients[hz].size), (x.hz.now + x.hz.next) * modPrice(x.type)]),
    ]);

  const cl = main.querySelector<HTMLElement>('[data-clients]')!;
  if (!clientsDue.length) cl.innerHTML = `<div class="empty">Aucun module à remplacer pour ${season} ou ${season + 1}.</div>`;
  else {
    const t = h(`<table class="compact"><thead><tr><th>Client</th><th>Modules à remplacer</th><th class="r">Montant</th><th></th></tr></thead><tbody></tbody></table>`);
    for (const c of clientsDue.slice(0, 30)) {
      const counts = new Map<string, { n: number; now: boolean }>();
      for (const d of c.units) {
        const k = counts.get(d.u.type) ?? { n: 0, now: false };
        k.n++;
        k.now ||= d.hz === 'now';
        counts.set(d.u.type, k);
      }
      const tr = h(`<tr><td class="who"><b>${esc(c.user.name)}</b><span>${esc(c.user.company || c.user.email)}</span></td><td>${[...counts]
        .map(([id, k]) => `<span class="${k.now ? 'warn' : ''}">${k.n} × ${esc(modName(id))}</span>`)
        .join('<br>')}<br><span class="muted" style="font-size:12px">${c.units.filter((d) => d.hz === 'now').length} pour ${season} · ${c.units.filter((d) => d.hz === 'next').length} pour ${season + 1}</span></td><td class="r num">${eur(c.value)}</td><td><button class="btn sm" data-a="see">Fiche</button></td></tr>`);
      tr.querySelector<HTMLElement>('[data-a=see]')!.onclick = () => openUser(c.user.id, () => nav.go('installed'));
      t.querySelector('tbody')!.appendChild(tr);
    }
    cl.appendChild(t);
  }

  const tp = main.querySelector<HTMLElement>('[data-top]')!;
  if (!top.length) tp.innerHTML = '<div class="empty">Pas encore de vente ni de module déclaré.</div>';
  else {
    const max = Math.max(1, ...top.map(([, g]) => g.won + g.installed));
    tp.innerHTML = `<table class="compact"><thead><tr><th>Module</th><th class="r">Vendus</th><th class="r">En devis</th><th class="r">Installés</th><th class="r">CA vendu</th></tr></thead><tbody>${top
      .map(([id, g]) => `<tr><td><b>${esc(modName(id))}</b><span class="wear-bar" style="max-width:160px"><i style="width:${Math.round(((g.won + g.installed) / max) * 100)}%;background:var(--blue)"></i></span></td><td class="r num">${g.won || '—'}</td><td class="r num">${g.quoted || '—'}</td><td class="r num">${g.installed || '—'}</td><td class="r num">${g.revenue ? eur(g.revenue) : '—'}</td></tr>`)
      .join('')}</tbody></table>`;
  }
  main.querySelector<HTMLElement>('[data-a=csv-top]')!.onclick = () =>
    csvDownload('modules-les-plus-achetes.csv', [['Module', 'Vendus (projets gagnés)', 'En devis', 'Installés chez les clients', 'CA vendu (€ HT)'], ...[...sold.entries()].sort((a, b) => b[1].won - a[1].won || b[1].installed - a[1].installed).map(([id, g]) => [modName(id), g.won, g.quoted, g.installed, g.revenue])]);
}

const FLEET_STATUS: Record<Unit['status'], string> = { service: 'En service', repair: 'En réparation', stored: 'En stock', retired: 'Réformé' };

/** Modules possédés par le client (passeports) : base de propositions d'extension, d'entretien et de renouvellement. */
export function fleetSection(units: Unit[]): string {
  if (!units.length) return '<section><h2>Modules possédés</h2><div class="empty">Le client n\'a pas encore renseigné ses modules.</div></section>';
  const soon = Date.now() + 30 * 864e5;
  const due = units.filter((u) => u.status !== 'retired' && u.nextCheck && Date.parse(u.nextCheck) < soon).length;
  const repair = units.filter((u) => u.status === 'repair').length;
  const value = units.filter((u) => u.status !== 'retired').reduce((a, u) => a + modPrice(u.type), 0);
  const season = nextSeason();
  const replace = units.filter((u) => u.status !== 'retired' && ['now', 'next'].includes(horizonOf(wearOf(u)))).length;
  const rows = units
    .map((u) => {
      const w = wearOf(u);
      const hz = horizonOf(w);
      return `<tr><td>${esc(modName(u.type))}</td><td>${esc(u.serial || '—')}</td><td>${u.commissioned ? date(u.commissioned) : '—'}</td><td>${FLEET_STATUS[u.status]}</td><td>${u.nextCheck ? date(u.nextCheck) : '—'}</td><td class="r num">${u.log.filter((e) => e.kind === 'repair').length}</td><td class="r num">${u.status === 'retired' ? '—' : `${Math.min(100, Math.round(w.wear * 100))} %`}</td><td class="${hz === 'now' ? 'warn' : ''}">${u.status === 'retired' || !w.replaceYear ? '—' : w.replaceYear}</td><td>${esc(u.location || '')}</td></tr>`;
    })
    .join('');
  return `<section><h2>Modules possédés</h2>
    <p class="sub">${units.length} modules · ${eur(value)} à neuf · ${repair} en réparation · ${due} contrôle${due > 1 ? 's' : ''} à prévoir · <b class="${replace ? 'warn' : ''}">${replace} à remplacer pour ${season} ou ${season + 1}</b></p>
    <table class="compact"><thead><tr><th>Module</th><th>N° de série</th><th>Mise en service</th><th>Statut</th><th>Prochain contrôle</th><th class="r">Réparations</th><th class="r">Usure</th><th>Neuf pour</th><th>Emplacement</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}
