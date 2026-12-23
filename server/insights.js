import { editionOf, onTrial } from './editions.js';

// Analyse de l'activité des comptes pour le tableau de bord administrateur :
// étape atteinte dans le parcours, temps passé, blocages probables, priorité de relance.

const DAY = 864e5;
export const STAGES = ['inscrit', 'projet', 'devis_demande', 'devis_envoye', 'gagne', 'perdu'];
export const STAGE_LABELS = {
  inscrit: 'Nouveau',
  projet: 'Projet en cours',
  devis_demande: 'Échange demandé',
  devis_envoye: 'Proposition envoyée',
  gagne: 'Gagné',
  perdu: 'Perdu',
};

const days = (iso, ref) => (iso ? Math.floor((ref - Date.parse(iso)) / DAY) : Infinity);

const max = (...dates) => dates.filter(Boolean).sort().pop() ?? null;
/** Ce que l'équipe saisit : ne compte jamais comme une activité du client. */
export const TEAM_EVENTS = new Set(['followup', 'stage', 'note', 'access']);

/**
 * Trois sortes de comptes : l'équipe (admin), les clients professionnels (My Park Max, essai compris)
 * et les prospects (tous les autres). On ne suit pas les uns comme les autres.
 */
export const kindOf = (u, ref = Date.now()) => (u.role === 'admin' ? 'admin' : editionOf(u, ref) === 'max' ? 'pro' : 'prospect');

export function userInsights(users, parks, events, ref = Date.now()) {
  const byUserParks = new Map();
  for (const p of parks) {
    if (!byUserParks.has(p.user_id)) byUserParks.set(p.user_id, []);
    byUserParks.get(p.user_id).push(p);
  }
  const byUserEvents = new Map();
  for (const e of events) {
    if (!byUserEvents.has(e.user_id)) byUserEvents.set(e.user_id, []);
    byUserEvents.get(e.user_id).push(e);
  }
  const today = new Date(ref).toISOString().slice(0, 10);
  return users.map((u) => {
    const kind = kindOf(u, ref);
    const pro = kind === 'pro';
    const ps = (byUserParks.get(u.id) ?? []).sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
    const ev = (byUserEvents.get(u.id) ?? []).filter((e) => !TEAM_EVENTS.has(e.type));
    const count = {};
    for (const e of ev) count[e.type] = (count[e.type] ?? 0) + 1;
    const minutes = count.heartbeat ?? 0;
    const lastEvent = ev.length ? ev[ev.length - 1].created_at : null;
    // un compte créé par l'équipe n'a pas encore d'activité : on part de sa date de création
    // (la date d'un parc n'entre pas en compte : l'équipe peut l'avoir modifié elle-même)
    const lastActivity = max(u.last_seen, lastEvent) ?? ps[0]?.updated_at ?? u.created_at;
    const inactive = days(lastActivity, ref);
    const latest = ps[0];
    const stats = latest?.stats ?? {};
    const followup = u.followup ?? {};
    const access = u.access ?? {};

    // ---- étape du prospect : déduite de son activité, sauf si l'équipe l'a fixée depuis
    const statuses = new Set(ps.map((p) => p.status));
    const request = max(...ps.map((p) => p.quote?.requested_at), ...ev.filter((e) => e.type === 'quote_request').map((e) => e.created_at));
    const askedAt = request ?? (statuses.has('quote_requested') ? latest?.updated_at : null);
    const sentAt = max(...ps.filter((p) => p.status === 'quote_sent').map((p) => p.quote?.sent_at ?? p.updated_at));
    const lost = ps.length > 0 && ps.every((p) => p.status === 'lost');
    const auto = lost ? 'perdu' : statuses.has('won') ? 'gagne' : statuses.has('quote_sent') ? 'devis_envoye' : askedAt ? 'devis_demande' : ps.length ? 'projet' : 'inscrit';
    // une nouvelle demande du prospect rouvre l'étape fixée à la main
    const fixed = STAGES.includes(followup.stage) && !(request && followup.stage_at && request > followup.stage_at);
    const stage = fixed ? followup.stage : auto;
    const value = Math.max(0, ...ps.filter((p) => p.status !== 'lost').map((p) => p.quote?.total ?? p.stats?.total ?? 0));

    // ---- accès professionnel
    const edition = editionOf(u, ref);
    const trial = onTrial(u, ref) && access.plan !== 'max';
    const trialLeft = trial ? Math.max(1, Math.ceil((Date.parse(access.trial_until) - ref) / DAY)) : 0;
    const trialOver = !trial && !!access.trial_used && access.plan !== 'max';
    const wantsMax = !!access.requested_at && access.plan !== 'max';

    // ---- ce que l'on peut faire : contacter un prospect demande son accord ou une demande de sa part
    const waiting = !pro && stage === 'devis_demande';
    const contactable = kind !== 'admin' && (pro || trialOver || !!u.optin_at || waiting || wantsMax || (!pro && stage === 'devis_envoye'));

    // ---- points relevés
    const blockers = [];
    const s = (n) => (n > 1 ? 's' : '');
    if (latest && stats.errors > 0) blockers.push(`« ${latest.name} » a ${stats.errors} erreur${s(stats.errors)} de règles non résolue${s(stats.errors)}`);
    if (trial) blockers.push(`Essai en cours, encore ${trialLeft} j`);
    if (pro) {
      if (inactive >= 30) blockers.push(`Pas revenu depuis ${inactive} jours : l’outil lui sert-il toujours ?`);
      if (!ps.length) blockers.push('Accès ouvert, mais aucun parc enregistré : proposer une prise en main');
      if ((count.export_pdf ?? 0) > 0) blockers.push(`${count.export_pdf} dossier${s(count.export_pdf)} de parc imprimé${s(count.export_pdf)}`);
    } else if (kind === 'prospect') {
      if (wantsMax) blockers.unshift(`Demande l’accès pro${access.request ? ` : « ${String(access.request).slice(0, 120)} »` : ''}`);
      if (trialOver) blockers.push('Essai terminé : à recontacter');
      if ((count.generate ?? 0) >= 5 && !ps.length) blockers.push(`${count.generate} parcs générés sans en enregistrer : hésite entre les variantes`);
      if (minutes >= 20 && !askedAt && stage !== 'gagne') blockers.push(`${minutes} min passées sur l’outil sans contacter un conseiller`);
      if (!ps.length && minutes >= 5) blockers.push('Inscrit et actif, mais aucun parc enregistré');
      if ((count.export_anchors ?? 0) > 0 && !askedAt) blockers.push('A préparé le plan d’ancrage : projet avancé, à transformer');
      if (stats.total && !askedAt && stats.total > 250000) blockers.push('Budget élevé : accompagnement commercial conseillé');
      if ((count.simulate ?? 0) > 0 && !askedAt) blockers.push('A chiffré la rentabilité de son parc');
    }
    if ((count.season_extend ?? 0) > 0) blockers.push('Prépare un agrandissement pour la saison prochaine');
    if ((count.gallery_publish ?? 0) > 0) blockers.push('A publié un parc dans la galerie');

    // ---- la prochaine chose à faire pour ce compte, s'il y en a une
    const contacted = followup.last_contact ?? null;
    const since = (iso) => !contacted || contacted < iso;
    const planned = followup.next_date ? String(followup.next_date).slice(0, 10) : null;
    const open = kind !== 'admin' && !u.disabled && (pro || (stage !== 'gagne' && stage !== 'perdu'));
    const engaged = minutes >= 5 || ps.length > 0;
    // reporté par l'équipe : on se tait jusqu'à la date, sauf nouvelle demande arrivée entre-temps
    const lastAsk = max(waiting ? askedAt : null, wantsMax ? access.requested_at : null);
    const held = !!planned && planned > today && !(lastAsk && (followup.planned_at ?? contacted ?? '') < lastAsk);
    let todo = null;
    if (open && !held) {
      if (waiting && askedAt && since(askedAt)) todo = { label: 'Répondre à sa demande', due: askedAt, level: days(askedAt, ref) >= 2 ? 'late' : 'today' };
      else if (wantsMax && since(access.requested_at)) todo = { label: 'Répondre à sa demande d’accès pro', due: access.requested_at, level: days(access.requested_at, ref) >= 2 ? 'late' : 'today' };
      else if (planned && planned <= today) todo = { label: followup.next_action || 'Reprendre contact', due: planned, level: planned < today ? 'late' : 'today' };
      else if (trial && trialLeft <= 3) todo = { label: 'Faire le point avant la fin de l’essai', due: access.trial_until, level: 'today' };
      else if (trialOver && since(access.trial_until ?? '')) todo = { label: 'Essai terminé : proposer la suite', due: access.trial_until, level: 'soon' };
      else if (!pro && stage === 'devis_envoye' && days(max(sentAt, followup.stage === 'devis_envoye' ? followup.stage_at : null, contacted), ref) >= 7) todo = { label: 'Prendre des nouvelles de la proposition', due: sentAt, level: 'soon' };
      else if (!pro && contactable && engaged && inactive >= 3 && days(contacted, ref) >= 14) todo = { label: latest ? `Proposer de l’aide sur « ${latest.name} »` : 'Proposer de l’aide', due: lastActivity, level: 'soon' };
    }
    const score = Math.round(
      Math.min(minutes, 120) * 0.6 + ps.length * 8 + (askedAt && !pro ? 40 : 0) + (count.export_pdf ?? 0) * 6 + (count.export_anchors ?? 0) * 10 + (wantsMax ? 45 : 0) + (count.simulate ? 8 : 0) + value / 15000 - Math.max(0, inactive - 14) * 1.5,
    );
    return {
      ...u,
      kind,
      edition,
      trialUntil: trial ? access.trial_until : null,
      wantsMax,
      contactable,
      parks: ps.length,
      minutes,
      sessions: count.session ?? 0,
      counts: count,
      lastActivity,
      inactiveDays: inactive === Infinity ? null : inactive,
      stage,
      latestPark: latest ? { id: latest.id, name: latest.name, status: latest.status, stats, updated_at: latest.updated_at } : null,
      value,
      // ventes conclues par une proposition : restent acquises quand le prospect devient client professionnel
      sold: ps.filter((p) => p.status === 'won' && (p.quote || !pro)).reduce((a, p) => a + (p.quote?.total ?? p.stats?.total ?? 0), 0),
      blockers,
      todo,
      planned: open && held ? { date: planned, label: followup.next_action || 'Reprendre contact' } : null,
      toFollowUp: !!todo,
      score,
    };
  });
}

export function overview(users, parks, events, insights, ref = Date.now()) {
  const dayKey = (iso) => iso.slice(0, 10);
  const series = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(ref - i * DAY).toISOString().slice(0, 10);
    series.push({ day: d, signups: 0, parks: 0, active: new Set(), minutes: 0 });
  }
  const idx = new Map(series.map((s, i) => [s.day, i]));
  for (const u of users) {
    const i = idx.get(dayKey(u.created_at));
    if (i !== undefined) series[i].signups++;
  }
  for (const p of parks) {
    const i = idx.get(dayKey(p.created_at ?? p.updated_at));
    if (i !== undefined) series[i].parks++;
  }
  const team = new Set(insights.filter((i) => i.kind === 'admin').map((i) => i.id));
  for (const e of events) {
    const i = idx.get(dayKey(e.created_at));
    if (i === undefined || team.has(e.user_id) || TEAM_EVENTS.has(e.type)) continue;
    series[i].active.add(e.user_id);
    if (e.type === 'heartbeat') series[i].minutes++;
  }
  const funnel = Object.fromEntries(['inscrit', 'projet', 'devis_demande', 'devis_envoye', 'gagne', 'perdu'].map((s) => [s, 0]));
  // le parcours commercial ne concerne que les prospects : un professionnel gère ses propres projets
  const prospects = insights.filter((i) => i.kind === 'prospect');
  const pros = insights.filter((i) => i.kind === 'pro');
  for (const ins of prospects) funnel[ins.stage]++;
  const types = {};
  for (const p of parks) for (const [t, n] of Object.entries(p.stats?.types ?? {})) types[t] = (types[t] ?? 0) + n;
  const clients = [...prospects, ...pros];
  const at = (...stages) => prospects.filter((i) => stages.includes(i.stage));
  const sum = (rows) => rows.reduce((a, i) => a + i.value, 0);
  return {
    totals: {
      users: clients.length,
      active7: clients.filter((i) => i.inactiveDays !== null && i.inactiveDays < 7).length,
      parks: parks.length,
      prospects: at('inscrit', 'projet', 'devis_demande', 'devis_envoye').length,
      quotesRequested: at('devis_demande').length,
      quotesSent: at('devis_envoye').length,
      sentValue: sum(at('devis_envoye')),
      won: at('gagne').length + pros.filter((i) => i.sold > 0).length,
      pipeline: sum(at('devis_demande', 'devis_envoye')),
      wonValue: sum(at('gagne')) + pros.reduce((a, i) => a + i.sold, 0),
      toFollowUp: clients.filter((i) => i.toFollowUp).length,
      minutes: clients.reduce((a, i) => a + i.minutes, 0),
      little: prospects.length,
      max: pros.filter((i) => !i.trialUntil).length,
      trials: pros.filter((i) => i.trialUntil).length,
      wantsMax: clients.filter((i) => i.wantsMax).length,
    },
    series: series.map((s) => ({ day: s.day, signups: s.signups, parks: s.parks, active: s.active.size, minutes: s.minutes })),
    funnel,
    topModules: Object.entries(types)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12),
  };
}
