import './crm.css';
import { APP_NAME } from '../brand';
import { MODULES, applyOverrides } from '../catalog/modules';
import { eur } from '../io/export';
import { account } from '../ui/account';
import { LOGO, icon } from '../ui/icons';
import { renderCatalog } from './catalog';
import { loadUsers, people, renderPros, renderProspects, renderToday, renderUsers } from './crm';
import { renderGallery } from './gallery';
import { renderInstalled } from './installed';
import { renderParks } from './sales';
import { STAGE_LABELS, api, app, barChart, esc, h, hbars, nav, type Overview, type Stage, type View } from './util';

/*
 * Administration, réservée aux comptes « admin » : le suivi des prospects et des clients professionnels d'abord,
 * puis l'activité et les réglages. Ce fichier tient le cadre, la vue d'ensemble et la connexion.
 */

const VIEWS: [string, [View, string, string][]][] = [
  ['Suivi', [['today', 'calendar', 'Aujourd’hui'], ['prospects', 'users', 'Prospects'], ['pros', 'user', 'Clients pro']]],
  ['Activité', [['dashboard', 'chart', 'Vue d’ensemble'], ['parks', 'layers', 'Projets'], ['installed', 'package', 'Parc installé'], ['gallery', 'heart', 'Galerie']]],
  ['Réglages', [['catalog', 'grid', 'Catalogue'], ['users', 'settings', 'Comptes']]],
];
const RENDER: Record<View, (main: HTMLElement) => Promise<void>> = {
  today: renderToday,
  prospects: renderProspects,
  pros: renderPros,
  dashboard: renderDashboard,
  parks: renderParks,
  installed: renderInstalled,
  gallery: renderGallery,
  catalog: renderCatalog,
  users: renderUsers,
};
const isView = (v: string): v is View => v in RENDER;
let view: View = 'today';

function shell() {
  app.innerHTML = `
    <header class="top">
      <div class="mark"><span class="logo">${LOGO}</span><div>${APP_NAME}<br><small>Administration</small></div></div>
      <div class="spacer"></div>
      <span class="who">${esc(account.user?.email)}</span>
      <a class="btn" href="/">${icon('external', 16)} <span>Ouvrir l’outil</span></a>
      <button class="btn" data-a="logout">${icon('logout', 16)} <span>Déconnexion</span></button>
    </header>
    <nav class="side" aria-label="Administration"></nav>
    <main id="main"></main>`;
  app.querySelector<HTMLElement>('[data-a=logout]')!.onclick = () => {
    account.logout();
    location.reload();
  };
  renderNav();
}

function renderNav() {
  const side = app.querySelector<HTMLElement>('.side')!;
  const late = people().filter((u) => u.todo && u.todo.level !== 'soon').length;
  side.innerHTML = '';
  for (const [title, items] of VIEWS) {
    side.appendChild(h(`<span class="side-title">${title}</span>`));
    for (const [id, ic, label] of items) {
      const b = h(`<button class="${view === id ? 'on' : ''}" ${view === id ? 'aria-current="page"' : ''}>${icon(ic, 18)}<span>${label}</span>${id === 'today' && late ? `<span class="badge">${late}</span>` : ''}</button>`);
      b.onclick = () => {
        location.hash = id;
        if (view === id) go(id);
      };
      side.appendChild(b);
    }
  }
}

let ticket = 0;
async function go(v: View) {
  const same = view === v;
  view = v;
  const mine = ++ticket;
  renderNav();
  const main = document.getElementById('main')!;
  // la même vue se recharge sur place : on garde l'écran et la position de lecture
  const next = document.createElement('main');
  if (!same || !main.childElementCount) main.innerHTML = '<div class="muted">Chargement…</div>';
  const y = same ? scrollY : 0;
  try {
    await RENDER[v](next);
  } catch (e) {
    next.innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`;
  }
  if (mine !== ticket) return; // une autre vue a été demandée entre-temps
  next.id = 'main';
  document.getElementById('main')!.replaceWith(next);
  scrollTo(0, y);
  renderNav();
}
nav.go = go;
addEventListener('hashchange', () => {
  const v = location.hash.slice(1);
  if (app.querySelector('.side') && isView(v)) {
    document.querySelectorAll('.drawer, .drawer-back').forEach((x) => x.remove());
    go(v);
  }
});

// ---------------------------------------------------------------- tableau de bord

async function renderDashboard(main: HTMLElement) {
  const [ov] = await Promise.all([api<Overview>('GET', '/admin/overview'), loadUsers()]);
  const t = ov.totals;
  main.innerHTML = `
    <h1>Vue d’ensemble</h1><p class="sub">Activité des 30 derniers jours et résultats commerciaux.</p>
    <div class="kpis">
      <div class="kpi"><span>Prospects en cours</span><b class="num">${t.prospects}</b><small>${t.quotesRequested} demande${t.quotesRequested > 1 ? 's' : ''} d’échange · ${t.quotesSent} proposition${t.quotesSent > 1 ? 's' : ''}</small></div>
      <div class="kpi accent"><span>En discussion</span><b class="num">${eur(t.pipeline)}</b><small>dont ${eur(t.sentValue)} de propositions envoyées</small></div>
      <div class="kpi"><span>Ventes conclues</span><b class="num">${eur(t.wonValue)}</b><small>${t.won} client${t.won > 1 ? 's' : ''}</small></div>
      <div class="kpi"><span>Clients pro</span><b class="num">${t.max}</b><small>${t.trials ? `${t.trials} en essai` : 'aucun essai en cours'}${t.wantsMax ? ` · ${t.wantsMax} demande${t.wantsMax > 1 ? 's' : ''} d’accès` : ''}</small></div>
    </div>
    <div class="two">
      <div class="card"><h2>Personnes actives par jour</h2><div data-chart="active"></div></div>
      <div class="card"><h2>Projets créés par jour</h2><div data-chart="parks"></div></div>
      <div class="card"><h2>Parcours des prospects</h2><div data-funnel></div></div>
      <div class="card"><h2>Modules les plus utilisés</h2><div data-top></div></div>
    </div>`;
  const label = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  main.querySelector('[data-chart=active]')!.appendChild(barChart(ov.series.map((s) => ({ label: label(s.day), value: s.active, tip: `${label(s.day)} : ${s.active} personne${s.active > 1 ? 's' : ''} active${s.active > 1 ? 's' : ''} · ${s.minutes} min` }))));
  main.querySelector('[data-chart=parks]')!.appendChild(barChart(ov.series.map((s) => ({ label: label(s.day), value: s.parks, tip: `${label(s.day)} : ${s.parks} projet${s.parks > 1 ? 's' : ''} · ${s.signups} inscription${s.signups > 1 ? 's' : ''}` }))));
  const stages: Stage[] = ['inscrit', 'projet', 'devis_demande', 'devis_envoye', 'gagne', 'perdu'];
  // entonnoir cumulé : chaque étape compte aussi ceux qui sont allés plus loin
  const reached = (i: number) => stages.slice(i, 5).reduce((a, s) => a + ov.funnel[s], 0);
  const base = Math.max(1, reached(0));
  main.querySelector('[data-funnel]')!.innerHTML =
    hbars(stages.slice(0, 5).map((s, i) => ({ label: STAGE_LABELS[s], value: reached(i), text: `${reached(i)} · ${Math.round((reached(i) / base) * 100)} %` }))) +
    `<p class="muted" style="margin:8px 0 0;font-size:12.5px">${ov.funnel.perdu} projet${ov.funnel.perdu > 1 ? 's' : ''} perdu${ov.funnel.perdu > 1 ? 's' : ''}. Chaque étape inclut les prospects allés plus loin.</p>`;
  main.querySelector('[data-top]')!.innerHTML = ov.topModules.length ? hbars(ov.topModules.map(([id, n]) => ({ label: MODULES.find((m) => m.id === id)?.name ?? id, value: n }))) : '<p class="muted">Pas encore de projet enregistré.</p>';
}

// ------------------------------------------------------------ connexion

function loginScreen(err = '') {
  app.innerHTML = `<div class="login"><form>
    <div style="display:flex;align-items:center;gap:10px"><span style="width:40px;height:40px;display:grid;place-items:center;background:#c8d400;color:#003865;border-radius:13px">${LOGO.replace('<svg', '<svg width="28" height="28"')}</span><div><b>${APP_NAME}</b><br><span class="muted">Administration</span></div></div>
    <h1>Connexion</h1>
    <label class="field">E-mail<input name="email" type="email" required autocomplete="email"></label>
    <label class="field">Mot de passe<input name="password" type="password" required autocomplete="current-password"></label>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
    <button class="btn primary" type="submit" style="height:40px;justify-content:center">Se connecter</button>
    <a href="/" style="text-align:center;font-weight:700">Retour à l'outil</a>
  </form></div>`;
  const form = app.querySelector('form')!;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await account.auth('login', String(fd.get('email')), String(fd.get('password')));
      start();
    } catch (er) {
      loginScreen((er as Error).message);
    }
  };
}

async function start() {
  await account.refresh();
  if (!account.loggedIn) return loginScreen();
  if (!account.isAdmin) {
    account.logout();
    return loginScreen('Ce compte n’a pas les droits d’administration.');
  }
  try {
    const r = await fetch('/api/catalog').then((x) => x.json());
    if (r?.overrides) applyOverrides(r.overrides);
  } catch {
    /* catalogue par défaut */
  }
  shell();
  const v = location.hash.slice(1);
  go(isView(v) ? v : 'today');
}

document.title = `${APP_NAME} — Administration`;
start();
