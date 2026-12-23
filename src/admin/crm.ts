import { horizonOf, wearOf, type Unit } from '../core/fleet';
import { eur } from '../io/export';
import { account } from '../ui/account';
import { icon } from '../ui/icons';
import { fleetSection, type InstalledResp } from './installed';
import { parksTable } from './sales';
import { EVENT_LABELS, STAGE_LABELS, ago, api, csvDownload, date, dateTime, drawer, duration, esc, h, nav, stagePill, toast, type EventRow, type ParkRow, type Stage, type UserRow } from './util';

/*
 * Suivi commercial. Deux publics, deux façons de les suivre :
 *  - les prospects avancent dans un parcours, de l'inscription à la vente ;
 *  - les clients professionnels ont l'accès complet : on veille à ce que l'outil leur serve, à leurs modules
 *    et à la fin des essais. On ne leur parle jamais de devis.
 * « Aujourd'hui » réunit ce qu'il y a à faire pour les uns et les autres.
 */

let users: UserRow[] = [];
export const people = () => users;
export async function loadUsers() {
  users = (await api<{ users: UserRow[] }>('GET', '/admin/users')).users;
  return users;
}

const DAY = 864e5;
const s = (n: number) => (n > 1 ? 's' : '');
const isoDay = (inDays: number) => {
  const d = new Date(Date.now() + inDays * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const short = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00` : iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const daysLeft = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / DAY));
const initials = (u: { name: string }) =>
  u.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase();
const avatar = (u: UserRow) => `<span class="ava ${u.kind}" aria-hidden="true">${esc(initials(u))}</span>`;
const who = (u: UserRow) => `<span class="who-line">${avatar(u)}<span class="who"><b>${esc(u.name)}</b><span>${esc(u.company || u.email)}</span></span></span>`;

const OUTCOMES: [string, string][] = [
  ['reached', 'Échange fait'],
  ['meeting', 'Rendez-vous pris'],
  ['message', 'Message laissé'],
  ['noanswer', 'Sans réponse'],
];
const CHANNELS: [string, string, string][] = [
  ['phone', 'phone', 'Téléphone'],
  ['email', 'mail', 'E-mail'],
  ['visit', 'users', 'Rencontre'],
  ['other', 'chat', 'Autre'],
];
const LOST = ['Budget', 'Projet abandonné', 'Projet reporté', 'Autre fournisseur', 'Sans réponse', 'Autre'];

/** Accès du compte : « Prospect » ou « Client pro », essai et demande compris. */
export const kindPill = (u: UserRow) =>
  u.kind === 'admin'
    ? '<span class="pill">Équipe</span>'
    : `${u.kind === 'pro' ? `<span class="pill ed max">${u.trialUntil ? `Essai pro · ${daysLeft(u.trialUntil)} j` : 'Client pro'}</span>` : '<span class="pill ed little">Prospect</span>'}${u.wantsMax ? ' <span class="pill ed ask">Demande l’accès pro</span>' : ''}${u.followup?.manual ? ' <span class="pill">Pas encore inscrit</span>' : ''}`;

const contactPill = (u: UserRow) =>
  u.kind === 'admin' ? '' : u.contactable ? `<span class="pill s-gagne"><i></i>${u.optin_at ? 'Accepte d’être contacté' : u.kind === 'pro' ? 'Client' : 'Attend une réponse'}</span>` : '<span class="pill" title="La personne n’a pas coché la case de contact et n’a rien demandé.">Ne pas démarcher</span>';

const contactButtons = (u: UserRow, small = false) =>
  `${u.phone ? `<a class="btn ${small ? 'sm' : ''}" href="tel:${esc(u.phone.replace(/\s/g, ''))}" title="Appeler ${esc(u.name)}">${icon('phone', small ? 14 : 16)} ${esc(small ? 'Appeler' : u.phone)}</a>` : ''}<button class="btn ${small ? 'sm' : ''}" data-a="mail" title="Écrire à ${esc(u.email)}">${icon('mail', small ? 14 : 16)} Écrire</button>`;

function bindContact(el: HTMLElement, u: UserRow, refresh: () => void) {
  el.querySelector<HTMLElement>('[data-a=mail]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openMail(u, refresh);
  });
  el.querySelectorAll<HTMLElement>('a[href^="tel:"]').forEach((a) => a.addEventListener('click', (e) => e.stopPropagation()));
}

const attempt = async (work: () => Promise<unknown>, msg: string, done: () => void) => {
  try {
    await work();
    toast(msg);
    done();
  } catch (e) {
    toast((e as Error).message);
  }
};

// ------------------------------------------------------------ fenêtres

const dialog = (html: string) => {
  const dlg = document.getElementById('dlg') as HTMLDialogElement;
  dlg.innerHTML = html;
  dlg.querySelectorAll<HTMLElement>('[data-a=cancel]').forEach((b) => (b.onclick = () => dlg.close()));
  dlg.showModal();
  return dlg;
};
const pick = (name: string, items: [string, string][], on: string) =>
  `<div class="picks" role="radiogroup">${items.map(([k, l]) => `<label class="pick"><input type="radio" name="${name}" value="${k}" ${k === on ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
const nextFields = (action: string, day: string) => `
  <label class="field full">Prochaine action<input data-k="next_action" value="${esc(action)}" placeholder="Rappeler, envoyer les photos, visiter le site…"></label>
  <div class="field full"><span>Pour quand ?</span><div class="when"><input type="date" data-k="next_date" value="${day}" min="${isoDay(0)}">${[
    [1, 'Demain'],
    [3, 'Dans 3 j'],
    [7, 'Dans 1 sem.'],
    [30, 'Dans 1 mois'],
  ]
    .map(([n, l]) => `<button type="button" class="chip" data-in="${n}">${l}</button>`)
    .join('')}<button type="button" class="chip" data-in="">Rien de prévu</button></div></div>`;
function bindWhen(dlg: HTMLElement) {
  const day = dlg.querySelector<HTMLInputElement>('[data-k=next_date]')!;
  const mark = () => dlg.querySelectorAll<HTMLElement>('[data-in]').forEach((b) => b.classList.toggle('on', day.value === (b.dataset.in ? isoDay(Number(b.dataset.in)) : '')));
  dlg.querySelectorAll<HTMLElement>('[data-in]').forEach(
    (b) =>
      (b.onclick = () => {
        day.value = b.dataset.in ? isoDay(Number(b.dataset.in)) : '';
        mark();
      }),
  );
  day.oninput = mark;
  mark();
}
const value = (el: HTMLElement, k: string) => el.querySelector<HTMLInputElement>(`[data-k=${k}]`)!.value;

/** Noter un échange et prévoir la suite. */
function openContact(u: UserRow, refresh: () => void, channel = 'phone', note = '') {
  const next = u.kind === 'pro' ? '' : u.stage === 'devis_envoye' ? 'Prendre des nouvelles de la proposition' : 'Reprendre contact';
  const dlg = dialog(`
    <div class="dlg-head"><h2>Noter un échange</h2><p>${esc(u.name)}${u.company ? ` · ${esc(u.company)}` : ''}</p></div>
    <div class="dlg-body"><div class="fields">
      <div class="field full"><span>Par quel moyen ?</span>${pick('channel', CHANNELS.map(([k, ic, l]) => [k, `${icon(ic, 15)} ${l}`]), channel)}</div>
      <div class="field full"><span>Résultat</span>${pick('outcome', OUTCOMES, channel === 'email' ? 'message' : 'reached')}</div>
      <label class="field full">Ce qui s’est dit<textarea rows="4" data-k="note" placeholder="Besoins, budget, dates, personne à rappeler…">${esc(note)}</textarea></label>
      ${nextFields(next, next ? isoDay(7) : '')}
    </div></div>
    <div class="dlg-foot"><button class="btn" data-a="cancel">Annuler</button><button class="btn primary" data-a="ok">Enregistrer</button></div>`);
  bindWhen(dlg);
  const radio = (n: string) => dlg.querySelector<HTMLInputElement>(`[name=${n}]:checked`)!.value;
  dlg.querySelector<HTMLElement>('[data-a=ok]')!.onclick = () =>
    attempt(
      () => api('POST', `/admin/users/${u.id}/followup`, { channel: radio('channel'), outcome: radio('outcome'), note: value(dlg, 'note'), next_date: value(dlg, 'next_date') || null, next_action: value(dlg, 'next_action') }),
      `Échange noté pour ${u.name}`,
      () => {
        dlg.close();
        refresh();
      },
    );
}

/** Prévoir ou déplacer la prochaine action, sans noter d'échange. */
function openPlan(u: UserRow, refresh: () => void) {
  const dlg = dialog(`
    <div class="dlg-head"><h2>Prochaine action</h2><p>${esc(u.name)}${u.company ? ` · ${esc(u.company)}` : ''}</p></div>
    <div class="dlg-body"><div class="fields">${nextFields(u.planned?.label ?? u.todo?.label ?? 'Reprendre contact', u.planned?.date ?? isoDay(3))}</div></div>
    <div class="dlg-foot"><button class="btn" data-a="cancel">Annuler</button><button class="btn primary" data-a="ok">Enregistrer</button></div>`);
  bindWhen(dlg);
  dlg.querySelector<HTMLElement>('[data-a=ok]')!.onclick = () => {
    const day = value(dlg, 'next_date');
    attempt(
      () => api('PATCH', `/admin/users/${u.id}`, { followup: { next_date: day || null, next_action: value(dlg, 'next_action') } }),
      day ? `Prévu ${short(day)} pour ${u.name}` : 'Plus rien de prévu',
      () => {
        dlg.close();
        refresh();
      },
    );
  };
}

function mailDraft(u: UserRow): { subject: string; body: string } {
  const park = u.latestPark;
  const first = (u.name || '').split(' ')[0];
  const hello = first ? `Bonjour ${first},` : 'Bonjour,';
  const sign = `Bien cordialement,\n${account.user?.name ?? ''}`;
  if (u.kind === 'pro') {
    const why = u.trialUntil
      ? `Votre période d’essai se termine le ${date(u.trialUntil)}. Je vous propose un court échange pour faire le point : ce qui vous est utile, ce qui vous manque, et la suite que vous souhaitez.`
      : !u.parks
        ? 'Votre accès est ouvert et je ne vois pas encore de parc enregistré. Je peux vous montrer l’outil en un quart d’heure, sur un de vos projets.'
        : 'Je prends de vos nouvelles : l’outil répond-il à vos besoins, et puis-je vous aider sur un projet en cours ?';
    return { subject: 'My Park : faisons le point', body: `${hello}\n\n${why}\n\nQuel créneau vous conviendrait ?\n\n${sign}` };
  }
  let hook = 'Avez-vous pu avancer sur votre projet ?';
  if (u.stage === 'devis_demande') hook = 'Merci pour votre demande : je reviens vers vous pour en préciser les détails (dates, accès au site, profondeur).';
  else if (u.stage === 'devis_envoye') hook = 'Avez-vous pu consulter notre proposition ? Je reste disponible pour l’ajuster à votre budget.';
  else if (park?.stats?.errors) hook = 'Il reste quelques points de sécurité à ajuster sur votre implantation : je peux vous aider à les résoudre en quelques minutes.';
  else if ((u.counts.generate ?? 0) >= 5 && !u.parks) hook = 'Vous avez comparé plusieurs parcs : je peux vous aider à choisir celui qui convient le mieux à votre site.';
  const desc = park ? `votre projet « ${park.name} »${park.stats?.modules ? ` (${park.stats.modules} modules, environ ${park.stats.capacity} personnes)` : ''}` : 'votre projet de parc aquatique';
  return { subject: park ? `Votre projet « ${park.name} »` : 'Votre projet de parc aquatique', body: `${hello}\n\nJe reviens vers vous au sujet de ${desc}.\n${hook}\n\nJe vous propose un court échange téléphonique cette semaine : quel créneau vous conviendrait ?\n\n${sign}` };
}

function openMail(u: UserRow, refresh: () => void) {
  const m = mailDraft(u);
  const dlg = dialog(`
    <div class="dlg-head"><h2>Écrire à ${esc(u.name)}</h2><p>${esc(u.email)}</p></div>
    <div class="dlg-body">${u.contactable ? '' : '<p class="notice">Cette personne n’a pas accepté d’être contactée et n’a rien demandé. N’envoyez pas de message commercial.</p>'}<div class="fields">
      <label class="field full">Objet<input data-k="subject" value="${esc(m.subject)}"></label>
      <label class="field full">Message<textarea rows="11" data-k="body">${esc(m.body)}</textarea></label>
    </div><p class="muted" style="margin:10px 0 0;font-size:12.5px">Le message s’ouvre dans votre messagerie : rien ne part d’ici.</p></div>
    <div class="dlg-foot"><button class="btn" data-a="cancel">Annuler</button><button class="btn primary" data-a="ok">${icon('mail', 16)} Ouvrir dans ma messagerie</button></div>`);
  dlg.querySelector<HTMLElement>('[data-a=ok]')!.onclick = () => {
    const subject = value(dlg, 'subject');
    location.href = `mailto:${encodeURIComponent(u.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(value(dlg, 'body'))}`;
    dlg.close();
    openContact(u, refresh, 'email', `E-mail : ${subject}`); // aussitôt envoyé, aussitôt noté
  };
}

/** Prospect rencontré hors ligne : salon, téléphone, recommandation. */
function openNewProspect(refresh: () => void) {
  const dlg = dialog(`
    <form method="dialog"><div class="dlg-head"><h2>Ajouter un prospect</h2><p>Rencontré sur un salon, au téléphone… Il retrouvera sa fiche en s’inscrivant avec le même e-mail.</p></div>
    <div class="dlg-body"><div class="fields">
      <label class="field">Nom<input data-k="name" required></label>
      <label class="field">Société<input data-k="company"></label>
      <label class="field">E-mail<input data-k="email" type="email" required></label>
      <label class="field">Téléphone<input data-k="phone" type="tel"></label>
      <label class="field full">Origine<select data-k="source"><option>Salon</option><option>Appel reçu</option><option>Recommandation</option><option>Visite de site</option><option>Autre</option></select></label>
      <label class="field full">Notes<textarea rows="2" data-k="notes" placeholder="Son projet, son plan d’eau, son budget…"></textarea></label>
      ${nextFields('Reprendre contact', isoDay(3))}
      <label class="check full"><input type="checkbox" data-k="optin"> Cette personne a accepté d’être recontactée</label>
    </div></div>
    <div class="dlg-foot"><button type="button" class="btn" data-a="cancel">Annuler</button><button class="btn primary" type="submit">Ajouter</button></div></form>`);
  bindWhen(dlg);
  dlg.querySelector('form')!.onsubmit = (e) => {
    e.preventDefault();
    const b = Object.fromEntries(['name', 'company', 'email', 'phone', 'source', 'notes', 'next_date', 'next_action'].map((k) => [k, value(dlg, k)]));
    attempt(
      () => api('POST', '/admin/users', { ...b, optin: dlg.querySelector<HTMLInputElement>('[data-k=optin]')!.checked }),
      `${b.name} est ajouté aux prospects`,
      () => {
        dlg.close();
        refresh();
      },
    );
  };
}

/** Fixer l'étape d'un prospect. Une vente ouvre la porte de l'espace professionnel, une perte demande sa raison. */
function setStage(u: UserRow, stage: Stage | 'auto', refresh: () => void) {
  if (stage === u.stage) return;
  const save = (reason = '') => api('POST', `/admin/users/${u.id}/stage`, { stage, reason });
  if (stage === 'perdu') {
    const dlg = dialog(`
      <div class="dlg-head"><h2>Projet perdu</h2><p>${esc(u.name)} · la raison aide à comprendre ce qui bloque.</p></div>
      <div class="dlg-body">${pick('reason', LOST.map((l) => [l, l]), LOST[0])}</div>
      <div class="dlg-foot"><button class="btn" data-a="cancel">Annuler</button><button class="btn primary" data-a="ok">Classer en perdu</button></div>`);
    dlg.querySelector<HTMLElement>('[data-a=ok]')!.onclick = () =>
      attempt(() => save(dlg.querySelector<HTMLInputElement>('[name=reason]:checked')!.value), `${u.name} : perdu`, () => {
        dlg.close();
        refresh();
      });
    return;
  }
  if (stage === 'gagne') {
    const dlg = dialog(`
      <div class="dlg-head"><h2>Vente conclue</h2><p>${esc(u.name)}${u.value ? ` · ${eur(u.value)} HT` : ''}</p></div>
      <div class="dlg-body"><p style="margin:0">Voulez-vous lui ouvrir l’accès professionnel ? Il y suivra ses modules, ses contrôles et ses prochaines saisons. Il passera alors dans « Clients pro ».</p></div>
      <div class="dlg-foot"><button class="btn" data-a="cancel">Annuler</button><button class="btn" data-a="no">Gagné, sans accès pro</button><button class="btn primary" data-a="ok">Gagné, avec accès pro</button></div>`);
    const done = () => {
      dlg.close();
      refresh();
    };
    dlg.querySelector<HTMLElement>('[data-a=no]')!.onclick = () => attempt(() => save(), `${u.name} : gagné`, done);
    dlg.querySelector<HTMLElement>('[data-a=ok]')!.onclick = () => attempt(() => save().then(() => api('PATCH', `/admin/users/${u.id}`, { plan: 'max' })), `${u.name} devient client pro`, done);
    return;
  }
  attempt(() => save(), stage === 'auto' ? 'Étape déduite de son activité' : `${u.name} : ${STAGE_LABELS[stage]}`, refresh);
}

// ------------------------------------------------------------ aujourd'hui

const LEVELS = [
  ['late', 'En retard'],
  ['today', 'Aujourd’hui'],
  ['soon', 'À proposer'],
] as const;

function taskRow(u: UserRow, refresh: () => void): HTMLElement {
  const t = u.todo!;
  const el = h(`<li class="task ${t.level}">
    ${who(u)}
    <div class="task-what"><b>${esc(t.label)}</b><span>${[t.level !== 'soon' && t.due ? `${t.level === 'late' ? 'depuis le' : 'le'} ${short(t.due)}` : `actif ${ago(u.inactiveDays)}`, u.kind === 'pro' ? kindPill(u) : STAGE_LABELS[u.stage], u.value && u.kind === 'prospect' ? eur(u.value) : ''].filter(Boolean).join(' · ')}</span></div>
    <div class="actions">${contactButtons(u, true)}<button class="btn sm" data-a="later" title="Déplacer cette action">${icon('calendar', 14)} Reporter</button><button class="btn sm primary" data-a="log">${icon('check', 14)} Fait</button></div>
  </li>`);
  bindContact(el, u, refresh);
  el.querySelector<HTMLElement>('.who-line')!.onclick = () => openUser(u.id, refresh);
  el.querySelector<HTMLElement>('[data-a=later]')!.onclick = () => openPlan(u, refresh);
  el.querySelector<HTMLElement>('[data-a=log]')!.onclick = () => openContact(u, refresh);
  return el;
}

const byUrgency = (a: UserRow, b: UserRow) => (b.todo!.level === 'soon' ? b.score - a.score : (a.todo!.due ?? '').localeCompare(b.todo!.due ?? ''));

export async function renderToday(main: HTMLElement) {
  await loadUsers();
  const reload = () => nav.go('today');
  const due = users.filter((u) => u.todo);
  const later = users.filter((u) => u.planned).sort((a, b) => a.planned!.date.localeCompare(b.planned!.date));
  const trials = users.filter((u) => u.kind === 'pro' && u.trialUntil).sort((a, b) => a.trialUntil!.localeCompare(b.trialUntil!));
  const fresh = users.filter((u) => u.kind === 'prospect' && Date.now() - Date.parse(u.created_at) < 7 * DAY).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const n = (l: string) => due.filter((u) => u.todo!.level === l).length;
  const first = (account.user?.name ?? '').split(' ')[0];
  const urgent = n('late') + n('today');
  main.innerHTML = `
    <div class="page-head"><div><h1>Bonjour${first && first !== 'Administrateur' && !first.includes('@') ? ` ${esc(first)}` : ''}</h1><p class="sub">${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} · ${urgent ? `${urgent} personne${s(urgent)} attend${urgent > 1 ? 'ent' : ''} une action de votre part` : 'rien d’urgent, profitez-en pour avancer sur les propositions ci-dessous'}</p></div>
    <button class="btn primary" data-a="new">${icon('plus', 16)} Ajouter un prospect</button></div>
    <div class="today-grid"><div data-tasks></div><aside class="today-side"></aside></div>`;
  main.querySelector<HTMLElement>('[data-a=new]')!.onclick = () => openNewProspect(reload);
  const box = main.querySelector<HTMLElement>('[data-tasks]')!;
  for (const [level, label] of LEVELS) {
    const rows = due.filter((u) => u.todo!.level === level).sort(byUrgency);
    if (!rows.length) continue;
    const sec = h(`<section class="task-group"><h2>${label} <i>${rows.length}</i></h2><ul></ul></section>`);
    rows.forEach((u) => sec.querySelector('ul')!.appendChild(taskRow(u, reload)));
    box.appendChild(sec);
  }
  if (!due.length) box.appendChild(h(`<div class="empty big">${icon('check', 28)}<b>Tout est à jour</b><span>Les demandes, relances prévues et fins d’essai s’afficheront ici.</span></div>`));
  const side = main.querySelector<HTMLElement>('.today-side')!;
  const list = (title: string, rows: UserRow[], text: (u: UserRow) => string, empty: string) => {
    const c = h(`<div class="card"><h2>${title}</h2>${rows.length ? '<ul class="mini"></ul>' : `<p class="muted" style="margin:0">${empty}</p>`}</div>`);
    for (const u of rows.slice(0, 6)) {
      const li = h(`<li><button>${avatar(u)}<span><b>${esc(u.name)}</b><small>${text(u)}</small></span></button></li>`);
      li.querySelector('button')!.onclick = () => openUser(u.id, reload);
      c.querySelector('ul')!.appendChild(li);
    }
    side.appendChild(c);
  };
  list('Prévu ensuite', later, (u) => `${short(u.planned!.date)} · ${esc(u.planned!.label)}`, 'Aucune action planifiée.');
  list('Essais en cours', trials, (u) => `encore ${daysLeft(u.trialUntil!)} j · ${duration(u.minutes)} d’utilisation`, 'Aucun essai en cours.');
  list('Nouveaux cette semaine', fresh, (u) => `${ago(Math.floor((Date.now() - Date.parse(u.created_at)) / DAY))}${u.company ? ` · ${esc(u.company)}` : ''}`, 'Pas de nouvelle inscription.');
}

// ------------------------------------------------------------ prospects

const OPEN: Stage[] = ['inscrit', 'projet', 'devis_demande', 'devis_envoye'];
const HINT: Partial<Record<Stage, string>> = {
  inscrit: 'Compte ouvert, pas encore de parc',
  projet: 'Un parc enregistré',
  devis_demande: 'Veut parler à un conseiller',
  devis_envoye: 'Attend sa décision',
};
let board = true;
let find = '';
let only: 'all' | 'todo' | 'contact' | 'ask' = 'all';
const matches = (u: UserRow) => !find || `${u.name} ${u.email} ${u.company} ${u.latestPark?.name ?? ''}`.toLowerCase().includes(find);

const nextLine = (u: UserRow) =>
  u.todo ? `<span class="next ${u.todo.level}">${icon('bell', 13)} ${esc(u.todo.label)}</span>` : u.planned ? `<span class="next plan">${icon('calendar', 13)} ${short(u.planned.date)} · ${esc(u.planned.label)}</span>` : '';

export async function renderProspects(main: HTMLElement) {
  await loadUsers();
  const reload = () => nav.go('prospects');
  const all = users.filter((u) => u.kind === 'prospect' && !u.disabled);
  const total = (rows: UserRow[]) => rows.reduce((a, u) => a + u.value, 0);
  const active = all.filter((u) => OPEN.includes(u.stage));
  main.innerHTML = `
    <div class="page-head"><div><h1>Prospects</h1><p class="sub">${active.length} en cours · ${eur(total(active.filter((u) => u.stage === 'devis_demande' || u.stage === 'devis_envoye')))} HT en discussion. L’étape suit leur activité ; glissez une fiche pour la fixer vous-même.</p></div>
    <button class="btn primary" data-a="new">${icon('plus', 16)} Ajouter un prospect</button></div>
    <div class="toolbar"><input type="search" placeholder="Nom, société, projet…" value="${esc(find)}" aria-label="Rechercher un prospect"><span class="ed-chips"></span><span style="flex:1"></span><div class="seg"><button data-b="1" title="Vue par étapes">${icon('layout', 15)} Étapes</button><button data-b="" title="Vue en liste">${icon('table', 15)} Liste</button></div></div>
    <div data-body></div>`;
  const body = main.querySelector<HTMLElement>('[data-body]')!;
  const shown = () => all.filter((u) => matches(u) && (only === 'all' || (only === 'todo' ? !!u.todo : only === 'contact' ? u.contactable : u.wantsMax)));

  const card = (u: UserRow) => {
    const el = h(`<article class="lead" draggable="true" tabindex="0" aria-label="${esc(u.name)}, ${STAGE_LABELS[u.stage]}">
      <div class="lead-top">${who(u)}</div>
      ${u.latestPark ? `<p>${esc(u.latestPark.name)}</p>` : ''}
      <div class="lead-meta">${u.value ? `<b class="num">${eur(u.value)}</b>` : ''}${u.latestPark?.stats?.capacity ? `<span>${u.latestPark.stats.capacity} places</span>` : ''}<span>${u.followup?.manual ? 'pas encore inscrit' : ago(u.inactiveDays)}</span></div>
      ${nextLine(u)}
      ${u.contactable ? '' : '<span class="next off">Ne pas démarcher</span>'}${u.wantsMax ? '<span class="next today">Demande l’accès pro</span>' : ''}
    </article>`);
    el.onclick = () => openUser(u.id, reload);
    el.onkeydown = (e) => e.key === 'Enter' && openUser(u.id, reload);
    el.ondragstart = (e) => {
      e.dataTransfer!.setData('text/plain', String(u.id));
      e.dataTransfer!.effectAllowed = 'move';
      body.classList.add('dragging');
    };
    el.ondragend = () => body.classList.remove('dragging');
    return el;
  };
  const dropOn = (el: HTMLElement, stage: Stage) => {
    el.ondragover = (e) => {
      e.preventDefault();
      el.classList.add('over');
    };
    el.ondragleave = (e) => !el.contains(e.relatedTarget as Node) && el.classList.remove('over');
    el.ondrop = (e) => {
      e.preventDefault();
      el.classList.remove('over');
      const u = all.find((x) => x.id === Number(e.dataTransfer!.getData('text/plain')));
      if (u) setStage(u, stage, reload);
    };
  };
  const draw = () => {
    const rows = shown();
    body.innerHTML = '';
    main.querySelectorAll<HTMLElement>('[data-b]').forEach((b) => b.classList.toggle('on', !!b.dataset.b === board));
    if (!board) return void body.appendChild(peopleTable(rows, reload));
    const cols = h('<div class="board"></div>');
    for (const st of OPEN) {
      const inCol = rows.filter((u) => u.stage === st).sort((a, b) => Number(!!b.todo) - Number(!!a.todo) || b.score - a.score);
      const col = h(`<section class="col s-${st}"><header><b>${STAGE_LABELS[st]}</b><i>${inCol.length}</i><small>${total(inCol) ? eur(total(inCol)) : HINT[st]}</small></header></section>`);
      inCol.forEach((u) => col.appendChild(card(u)));
      if (!inCol.length) col.appendChild(h(`<p class="col-empty">${HINT[st]}</p>`));
      dropOn(col, st);
      cols.appendChild(col);
    }
    body.appendChild(cols);
    const ends = h('<div class="ends"></div>');
    for (const st of ['gagne', 'perdu'] as const) {
      const inEnd = rows.filter((u) => u.stage === st);
      const el = h(`<section class="end s-${st}"><header>${icon(st === 'gagne' ? 'check' : 'x', 16)}<b>${STAGE_LABELS[st]}</b><i>${inEnd.length}</i>${total(inEnd) && st === 'gagne' ? `<small>${eur(total(inEnd))}</small>` : ''}</header><div></div></section>`);
      for (const u of inEnd) {
        const c = h(`<button class="chip" title="${esc(u.company)}">${esc(u.name)}${st === 'perdu' && u.followup?.lost_reason ? ` <small>· ${esc(u.followup.lost_reason)}</small>` : ''}</button>`);
        c.onclick = () => openUser(u.id, reload);
        el.querySelector('div')!.appendChild(c);
      }
      if (!inEnd.length) el.querySelector('div')!.innerHTML = '<span class="muted">Déposez une fiche ici.</span>';
      dropOn(el, st);
      ends.appendChild(el);
    }
    body.appendChild(ends);
  };
  const asks = all.filter((u) => u.wantsMax).length;
  chipBar(
    main.querySelector('.ed-chips')!,
    [
      ['all', 'Tous'],
      ['todo', `À faire · ${all.filter((u) => u.todo).length}`],
      ['contact', 'Peuvent être contactés'],
      ...(asks ? [['ask', `Demandent l’accès pro · ${asks}`] as [string, string]] : []),
    ],
    only,
    (k) => {
      only = k as typeof only;
      draw();
    },
  );
  main.querySelector<HTMLElement>('[data-a=new]')!.onclick = () => openNewProspect(reload);
  main.querySelector<HTMLInputElement>('input[type=search]')!.oninput = (e) => {
    find = (e.target as HTMLInputElement).value.trim().toLowerCase();
    draw();
  };
  main.querySelectorAll<HTMLElement>('[data-b]').forEach(
    (b) =>
      (b.onclick = () => {
        board = !!b.dataset.b;
        draw();
      }),
  );
  draw();
}

function chipBar(box: HTMLElement, items: [string, string][], on: string, pickOne: (k: string) => void) {
  for (const [k, l] of items) {
    const c = h(`<button class="chip ${k === on ? 'on' : ''}">${l}</button>`);
    c.onclick = () => {
      box.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === c));
      pickOne(k);
    };
    box.appendChild(c);
  }
}

// ------------------------------------------------------------ clients professionnels

let proFilter: 'all' | 'trial' | 'quiet' | 'modules' = 'all';
export async function renderPros(main: HTMLElement) {
  const [, inst] = await Promise.all([loadUsers(), api<InstalledResp>('GET', '/admin/fleet')]);
  const reload = () => nav.go('pros');
  const pros = users.filter((u) => u.kind === 'pro');
  const units = new Map(inst.fleets.map((f) => [f.user.id, f.units.filter((x) => x.status !== 'retired')]));
  const state = (u: UserRow) => {
    const mine = units.get(u.id) ?? [];
    return { all: mine.length, check: mine.filter((x) => x.nextCheck && Date.parse(x.nextCheck) < Date.now() + 30 * DAY).length, replace: mine.filter((x: Unit) => ['now', 'next'].includes(horizonOf(wearOf(x)))).length };
  };
  const trials = pros.filter((u) => u.trialUntil);
  const quiet = pros.filter((u) => (u.inactiveDays ?? 0) >= 30);
  const care = pros.filter((u) => state(u).check || state(u).replace);
  main.innerHTML = `
    <div class="page-head"><div><h1>Clients pro</h1><p class="sub">Ils ont l’accès complet et gèrent eux-mêmes leurs projets. Ici, on veille à ce que l’outil leur serve et que leurs modules restent en état.</p></div></div>
    <div class="kpis">
      <div class="kpi"><span>Clients pro</span><b class="num">${pros.length - trials.length}</b><small>${pros.filter((u) => (u.inactiveDays ?? 99) < 7).length} actif${s(pros.filter((u) => (u.inactiveDays ?? 99) < 7).length)} cette semaine, essais compris</small></div>
      <div class="kpi"><span>En essai</span><b class="num">${trials.length}</b><small>${trials.length ? `prochaine fin le ${date([...trials].sort((a, b) => a.trialUntil!.localeCompare(b.trialUntil!))[0].trialUntil)}` : 'aucun essai en cours'}</small></div>
      <div class="kpi"><span>Sans activité depuis 30 j</span><b class="num">${quiet.length}</b><small>à qui proposer de l’aide</small></div>
      <div class="kpi accent"><span>Modules à suivre</span><b class="num">${care.length}</b><small>client${s(care.length)} avec contrôle ou remplacement à prévoir</small></div>
    </div>
    <div class="toolbar"><input type="search" placeholder="Nom, société…" aria-label="Rechercher un client"><span class="ed-chips"></span></div><div class="scroll-x" data-body></div>`;
  const body = main.querySelector<HTMLElement>('[data-body]')!;
  let q = '';
  const draw = () => {
    const rows = pros
      .filter((u) => `${u.name} ${u.email} ${u.company}`.toLowerCase().includes(q) && (proFilter === 'all' || { trial: trials, quiet, modules: care }[proFilter].includes(u)))
      .sort((a, b) => Number(!!b.todo) - Number(!!a.todo) || (a.inactiveDays ?? 999) - (b.inactiveDays ?? 999));
    body.innerHTML = '';
    if (!rows.length) return void body.appendChild(h('<div class="empty">Aucun client dans cette catégorie.</div>'));
    const t = h('<table class="rows"><thead><tr><th>Client</th><th>Accès</th><th>Utilisation</th><th>Parcs</th><th>Modules possédés</th><th>Prochaine action</th></tr></thead><tbody></tbody></table>');
    for (const u of rows) {
      const m = state(u);
      const left = u.trialUntil ? daysLeft(u.trialUntil) : 0;
      const tr = h(`<tr tabindex="0">
        <td>${who(u)}</td>
        <td>${u.trialUntil ? `<b class="${left <= 3 ? 'warn' : ''}">Essai, encore ${left} j</b><br><span class="muted">fin le ${date(u.trialUntil)}</span>` : 'Permanent'}${u.disabled ? '<br><span class="pill s-perdu"><i></i>Désactivé</span>' : ''}</td>
        <td><b>${duration(u.minutes)}</b><br><span class="muted ${(u.inactiveDays ?? 0) >= 30 ? 'warn' : ''}">vu ${ago(u.inactiveDays)}</span></td>
        <td><b class="num">${u.parks}</b>${u.latestPark ? `<br><span class="muted">${esc(u.latestPark.name)}</span>` : ''}${u.latestPark?.stats?.errors ? `<br><span class="warn">${u.latestPark.stats.errors} point${s(u.latestPark.stats.errors)} à corriger</span>` : ''}</td>
        <td>${m.all ? `<b class="num">${m.all}</b>${m.check ? `<br><span class="warn">${m.check} contrôle${s(m.check)} à faire</span>` : ''}${m.replace ? `<br><span class="muted">${m.replace} à remplacer bientôt</span>` : ''}` : '<span class="muted">Non renseignés</span>'}</td>
        <td>${nextLine(u) || '<span class="muted">—</span>'}</td></tr>`);
      tr.onclick = () => openUser(u.id, reload);
      tr.onkeydown = (e) => e.key === 'Enter' && openUser(u.id, reload);
      t.querySelector('tbody')!.appendChild(tr);
    }
    body.appendChild(t);
  };
  chipBar(
    main.querySelector('.ed-chips')!,
    [
      ['all', 'Tous'],
      ['trial', `En essai · ${trials.length}`],
      ['quiet', `Sans activité · ${quiet.length}`],
      ['modules', `Modules à suivre · ${care.length}`],
    ],
    proFilter,
    (k) => {
      proFilter = k as typeof proFilter;
      draw();
    },
  );
  main.querySelector<HTMLInputElement>('input')!.oninput = (e) => {
    q = (e.target as HTMLInputElement).value.trim().toLowerCase();
    draw();
  };
  draw();
}

// ------------------------------------------------------------ tous les comptes

function peopleTable(rows: UserRow[], refresh: () => void): HTMLElement {
  if (!rows.length) return h('<div class="empty">Personne ne correspond.</div>');
  const box = h('<div class="scroll-x"><table class="rows"><thead><tr><th>Personne</th><th>Contact</th><th>Étape</th><th class="r">Valeur</th><th class="r">Temps passé</th><th>Dernière activité</th><th>Prochaine action</th></tr></thead><tbody></tbody></table></div>');
  for (const u of [...rows].sort((a, b) => Number(!!b.todo) - Number(!!a.todo) || b.score - a.score)) {
    const tr = h(`<tr tabindex="0"><td>${who(u)}</td><td>${esc(u.email)}${u.phone ? `<br><span class="muted">${esc(u.phone)}</span>` : ''}<br>${contactPill(u)}</td><td>${u.kind === 'prospect' ? stagePill(u.stage) : kindPill(u)}${u.disabled ? ' <span class="pill s-perdu"><i></i>Désactivé</span>' : ''}</td><td class="r num">${u.value && u.kind === 'prospect' ? eur(u.value) : '—'}</td><td class="r num">${duration(u.minutes)}</td><td>${u.followup?.manual ? 'Pas encore inscrit' : ago(u.inactiveDays)}</td><td>${nextLine(u) || '<span class="muted">—</span>'}</td></tr>`);
    tr.onclick = () => openUser(u.id, refresh);
    tr.onkeydown = (e) => e.key === 'Enter' && openUser(u.id, refresh);
    box.querySelector('tbody')!.appendChild(tr);
  }
  return box;
}

export async function renderUsers(main: HTMLElement) {
  await loadUsers();
  let q = '';
  let ed = 'all';
  const shown = () => users.filter((u) => `${u.name} ${u.email} ${u.company}`.toLowerCase().includes(q) && (ed === 'all' || (ed === 'contact' ? u.contactable : u.kind === ed)));
  main.innerHTML = `<h1>Comptes</h1><p class="sub">${users.length} compte${s(users.length)}, équipe comprise. La liste exportée est celle affichée.</p>
    <div class="toolbar"><input type="search" placeholder="Nom, e-mail, société…" aria-label="Rechercher un compte"><span class="ed-chips"></span><button class="btn sm" data-a="csv">${icon('download', 14)} Exporter</button></div><div data-body></div>`;
  const body = main.querySelector<HTMLElement>('[data-body]')!;
  const draw = () => body.replaceChildren(peopleTable(shown(), () => nav.go('users')));
  chipBar(main.querySelector('.ed-chips')!, [['all', 'Tous'], ['prospect', 'Prospects'], ['pro', 'Clients pro'], ['admin', 'Équipe'], ['contact', 'Peuvent être contactés']], ed, (k) => {
    ed = k;
    draw();
  });
  main.querySelector<HTMLInputElement>('input')!.oninput = (e) => {
    q = (e.target as HTMLInputElement).value.trim().toLowerCase();
    draw();
  };
  main.querySelector<HTMLElement>('[data-a=csv]')!.onclick = () =>
    csvDownload('contacts.csv', [
      ['Nom', 'Société', 'E-mail', 'Téléphone', 'Type', 'Accepte d’être contacté depuis le', 'Étape', 'Projets', 'Valeur estimée (€ HT)', 'Dernier parc', 'Prochaine action', 'Inscrit le', 'Dernière activité'],
      ...shown()
        .filter((u) => u.kind !== 'admin')
        .map((u) => [u.name, u.company, u.email, u.phone, u.kind === 'pro' ? 'Client pro' : 'Prospect', u.optin_at ? date(u.optin_at) : '', u.kind === 'pro' ? '' : STAGE_LABELS[u.stage], u.parks, u.value, u.latestPark?.name ?? '', u.todo?.label ?? (u.planned ? `${date(u.planned.date)} ${u.planned.label}` : ''), date(u.created_at), date(u.lastActivity)]),
    ]);
  draw();
}

// ------------------------------------------------------------ fiche

const TEAM = ['followup', 'stage', 'access'];
const KEY = [...TEAM, 'quote_request', 'max_request', 'save', 'gallery_publish', 'export_pdf', 'export_anchors', 'simulate', 'season_extend'];

function eventDetail(e: EventRow): string {
  const d = e.data ?? {};
  const by = d.by ? ` par ${esc(d.by)}` : '';
  if (e.type === 'followup') {
    const ch = CHANNELS.find(([k]) => k === d.channel)?.[2];
    const out = OUTCOMES.find(([k]) => k === d.outcome)?.[1];
    return ` <span class="muted">· ${[ch, out].filter(Boolean).join(', ')}${by}</span>${d.note ? `<p>${esc(String(d.note).slice(0, 600))}</p>` : ''}${d.next_date ? `<span class="next plan">${icon('calendar', 13)} ${short(String(d.next_date))}${d.next_action ? ` · ${esc(d.next_action)}` : ''}</span>` : ''}`;
  }
  if (e.type === 'stage') return ` <span class="muted">· ${esc(STAGE_LABELS[d.stage as Stage] ?? 'déduite de son activité')}${d.reason ? ` (${esc(d.reason)})` : ''}${by}</span>`;
  if (e.type === 'access') return ` <span class="muted">· ${d.plan === 'max' ? 'accès pro ouvert' : d.trial_until ? `essai jusqu’au ${date(String(d.trial_until))}` : 'accès pro retiré'}${by}</span>`;
  if (e.type === 'quote_request' && d.message) return `<p>« ${esc(d.message)} »</p>`;
  if (e.type === 'generate') return ` <span class="muted">· ${esc(d.modules)} modules${d.budget ? `, budget ${eur(Number(d.budget))}` : ''}</span>`;
  if (e.type === 'export_pdf' && d.total) return ` <span class="muted">· ${eur(Number(d.total))}</span>`;
  return '';
}

/** Les mêmes gestes répétés dans la journée tiennent sur une ligne. */
function timeline(events: EventRow[]): string {
  const rows: { e: EventRow; n: number }[] = [];
  for (const e of events) {
    const last = rows[rows.length - 1];
    if (last && !TEAM.includes(e.type) && e.type !== 'quote_request' && last.e.type === e.type && last.e.created_at.slice(0, 10) === e.created_at.slice(0, 10)) last.n++;
    else rows.push({ e, n: 1 });
  }
  return `<ul class="timeline">${rows
    .slice(0, 80)
    .map(({ e, n }) => `<li class="${TEAM.includes(e.type) ? 'fu' : ''}"><time>${dateTime(e.created_at)}</time><b>${esc(EVENT_LABELS[e.type] ?? e.type)}</b>${n > 1 ? ` <span class="muted">× ${n}</span>` : eventDetail(e)}</li>`)
    .join('')}</ul>`;
}

type Tab = 'suivi' | 'projets' | 'modules' | 'activite' | 'fiche';
let tab: Tab = 'suivi';

export async function openUser(id: number, refresh: () => void, keep?: ReturnType<typeof drawer>) {
  const box = keep ?? drawer();
  const { el, close } = box;
  if (!keep) {
    tab = 'suivi';
    el.innerHTML = '<div class="muted">Chargement…</div>';
  }
  let r: { user: UserRow; parks: ParkRow[]; events: EventRow[]; fleet?: Unit[] };
  try {
    r = await api('GET', `/admin/users/${id}`);
  } catch (e) {
    toast((e as Error).message);
    return close();
  }
  const u = r.user;
  const pro = u.kind === 'pro';
  const admin = u.kind === 'admin';
  /** Après un geste : la fiche reste ouverte et la vue derrière elle se met à jour. */
  const again = () => {
    refresh();
    openUser(id, refresh, box);
  };
  const events = r.events.filter((e) => e.type !== 'heartbeat');
  const story = events.filter((e) => KEY.includes(e.type));
  const asked = events.find((e) => e.type === 'quote_request' && e.data?.message);
  const tabs: [Tab, string][] = [['suivi', 'Suivi'], ['projets', `Projets · ${r.parks.length}`], ...(pro || r.fleet?.length ? [['modules', `Modules · ${r.fleet?.length ?? 0}`] as [Tab, string]] : []), ['activite', 'Activité'], ['fiche', 'Fiche']];
  if (!tabs.some(([k]) => k === tab)) tab = 'suivi';

  el.innerHTML = `
    <header class="sheet">
      ${avatar(u)}<div><h1>${esc(u.name)}</h1><p>${esc(u.company || 'Société non renseignée')}</p><div class="pills">${kindPill(u)} ${contactPill(u)}</div></div>
      <button class="btn sm" data-a="close" aria-label="Fermer la fiche">${icon('x', 16)}</button>
    </header>
    <div class="actions" style="margin-top:14px"><button class="btn primary" data-a="log">${icon('check', 16)} Noter un échange</button>${contactButtons(u)}</div>
    ${
      admin
        ? ''
        : `<div class="next-box ${u.todo?.level ?? (u.planned ? 'plan' : '')}"><div><small>${u.todo ? (u.todo.level === 'soon' ? 'À proposer' : u.todo.level === 'late' ? 'En retard' : 'Aujourd’hui') : u.planned ? `Prévu ${short(u.planned.date)}` : 'Prochaine action'}</small><b>${esc(u.todo?.label ?? u.planned?.label ?? 'Rien de prévu')}</b></div><button class="btn sm" data-a="plan">${icon('calendar', 14)} ${u.todo || u.planned ? 'Reporter' : 'Planifier'}</button></div>`
    }
    ${
      u.kind === 'prospect'
        ? `<div class="steps" role="group" aria-label="Étape du prospect">${([...OPEN, 'gagne', 'perdu'] as Stage[]).map((st) => `<button data-stage="${st}" class="${st === u.stage ? 'on' : ''} s-${st}" aria-pressed="${st === u.stage}">${STAGE_LABELS[st]}</button>`).join('')}</div>${
            u.followup?.stage === u.stage ? `<p class="hint">Étape fixée par l’équipe${u.followup.lost_reason ? ` (${esc(u.followup.lost_reason)})` : ''}. <button class="link" data-stage="auto">Suivre de nouveau son activité</button></p>` : ''
          }`
        : ''
    }
    <nav class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</nav>
    <div data-tab-body></div>`;

  const body = el.querySelector<HTMLElement>('[data-tab-body]')!;
  const access = (payload: object, msg: string) => attempt(() => api('PATCH', `/admin/users/${id}`, payload), msg, again);

  const draw = () => {
    el.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    if (tab === 'suivi') {
      body.innerHTML = `
        ${asked && !pro ? `<blockquote><small>Son message, le ${date(asked.created_at)}</small>${esc(asked.data!.message)}</blockquote>` : ''}
        <div class="facts"><div><span>Temps passé</span><b>${duration(u.minutes)}</b></div><div><span>Vu</span><b>${u.followup?.manual ? 'jamais' : ago(u.inactiveDays)}</b></div><div><span>Échanges notés</span><b>${u.followup?.count ?? 0}</b></div>${u.kind === 'prospect' ? `<div><span>Valeur du projet</span><b>${u.value ? eur(u.value) : '—'}</b></div>` : `<div><span>Parcs</span><b>${u.parks}</b></div>`}</div>
        ${u.blockers.length ? `<section><h2>Bon à savoir</h2><ul class="blockers">${u.blockers.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></section>` : ''}
        <section><h2>Notes internes</h2><textarea class="notes" rows="3" data-k="notes" placeholder="Visible de l’équipe seulement. Enregistré tout seul.">${esc(u.notes)}</textarea></section>
        ${
          admin
            ? ''
            : `<section class="access"><h2>Accès à l’outil</h2><p>${
                pro && !u.trialUntil ? 'Accès pro permanent : tous les modules, le stylo, les ancrages et le registre des modules.' : u.trialUntil ? `Essai pro jusqu’au ${date(u.trialUntil)}.` : `Accès découverte.${u.wantsMax ? ' Accès pro demandé.' : ''}`
              }</p><div class="actions">${pro && !u.trialUntil ? '<button class="btn" data-plan="little">Retirer l’accès pro</button>' : `<button class="btn ${u.wantsMax ? 'primary' : ''}" data-plan="max">Ouvrir l’accès pro</button><button class="btn" data-trial="14">${u.trialUntil ? 'Prolonger de 14 jours' : 'Offrir 14 jours d’essai'}</button>${u.trialUntil ? '<button class="btn" data-plan="little">Arrêter l’essai</button>' : ''}`}</div></section>`
        }
        <section><h2>Historique</h2>${story.length ? timeline(story) : '<p class="muted">Aucun échange noté pour l’instant.</p>'}</section>`;
      body.querySelector<HTMLTextAreaElement>('[data-k=notes]')!.onchange = (e) => {
        u.notes = (e.target as HTMLTextAreaElement).value;
        attempt(() => api('PATCH', `/admin/users/${id}`, { notes: u.notes }), 'Notes enregistrées', () => {});
      };
      body.querySelectorAll<HTMLElement>('[data-plan]').forEach(
        (b) =>
          (b.onclick = () => {
            const on = b.dataset.plan === 'max';
            if (!on && !confirm(`Retirer l’accès pro de ${u.name} ? Ses parcs et ses modules sont conservés.`)) return;
            access({ plan: b.dataset.plan }, on ? `${u.name} a maintenant l’accès pro` : `${u.name} revient à l’accès découverte`);
          }),
      );
      // prolonger ajoute les jours à ceux qui restent
      body.querySelector<HTMLElement>('[data-trial]')?.addEventListener('click', () => access({ trialDays: 14 + (u.trialUntil ? daysLeft(u.trialUntil) : 0) }, u.trialUntil ? 'Essai prolongé de 14 jours' : `Essai de 14 jours ouvert pour ${u.name}`));
    }
    if (tab === 'projets') {
      body.innerHTML = '<div class="scroll-x"></div>';
      body.firstElementChild!.appendChild(parksTable(r.parks.map((p) => ({ ...p, owner: { id: u.id, email: u.email, name: u.name, company: u.company, kind: u.kind } })), again, true));
    }
    if (tab === 'modules') body.innerHTML = `<div class="scroll-x">${fleetSection(r.fleet ?? [])}</div>`;
    if (tab === 'activite') body.innerHTML = events.length ? timeline(events) : '<p class="muted">Aucune activité enregistrée.</p>';
    if (tab === 'fiche') {
      body.innerHTML = `<div class="fields">
          <label class="field">Nom<input data-k="name" value="${esc(u.name)}"></label>
          <label class="field">Société<input data-k="company" value="${esc(u.company)}"></label>
          <label class="field">Téléphone<input data-k="phone" value="${esc(u.phone)}"></label>
          <label class="field">Rôle<select data-k="role"><option value="user" ${admin ? '' : 'selected'}>Client ou prospect</option><option value="admin" ${admin ? 'selected' : ''}>Équipe (administration)</option></select></label>
        </div>
        <p class="hint">${esc(u.email)} · ${u.followup?.source ? `ajouté par l’équipe (${esc(u.followup.source)})` : 'inscrit en ligne'} le ${date(u.created_at)}${u.optin_at ? ` · accepte d’être contacté depuis le ${date(u.optin_at)}` : ''}</p>
        <div class="actions" style="margin-top:14px"><button class="btn primary" data-a="save">Enregistrer</button><button class="btn" data-a="disable">${u.disabled ? 'Réactiver le compte' : 'Désactiver le compte'}</button><button class="btn danger" data-a="delete">Supprimer le compte</button></div>`;
      body.querySelector<HTMLElement>('[data-a=save]')!.onclick = () => access({ name: value(body, 'name'), company: value(body, 'company'), phone: value(body, 'phone'), role: value(body, 'role') }, 'Fiche enregistrée');
      body.querySelector<HTMLElement>('[data-a=disable]')!.onclick = () => access({ disabled: !u.disabled }, u.disabled ? 'Compte réactivé' : 'Compte désactivé');
      body.querySelector<HTMLElement>('[data-a=delete]')!.onclick = () => {
        if (!confirm(`Supprimer définitivement le compte ${u.email} et tous ses projets ?`)) return;
        attempt(() => api('DELETE', `/admin/users/${id}`), 'Compte supprimé', () => {
          close();
          refresh();
        });
      };
    }
  };
  el.querySelectorAll<HTMLElement>('[data-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        tab = b.dataset.tab as Tab;
        draw();
      }),
  );
  el.querySelector<HTMLElement>('[data-a=close]')!.onclick = close;
  el.querySelector<HTMLElement>('[data-a=log]')!.onclick = () => openContact(u, again);
  el.querySelector<HTMLElement>('[data-a=plan]')?.addEventListener('click', () => openPlan(u, again));
  el.querySelectorAll<HTMLElement>('[data-stage]').forEach((b) => (b.onclick = () => setStage(u, b.dataset.stage as Stage | 'auto', again)));
  bindContact(el, u, again);
  draw();
}
