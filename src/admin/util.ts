import { MODULES } from '../catalog/modules';
import { account } from '../ui/account';

/* Types de l'API d'administration et petits outils d'affichage partagés par les vues. */

// ------------------------------------------------------------ types API

export type Stage = 'inscrit' | 'projet' | 'devis_demande' | 'devis_envoye' | 'gagne' | 'perdu';
export type ParkStatus = 'draft' | 'quote_requested' | 'quote_sent' | 'won' | 'lost';
export interface Stats {
  modules?: number;
  capacity?: number;
  total?: number;
  errors?: number;
  warnings?: number;
  types?: Record<string, number>;
}
export interface UserRow {
  id: number;
  email: string;
  name: string;
  company: string;
  phone: string;
  role: 'user' | 'admin';
  notes: string;
  disabled: boolean;
  followup: {
    last_contact?: string;
    last_channel?: string;
    last_outcome?: string;
    next_date?: string | null;
    next_action?: string;
    count?: number;
    stage?: Stage | null;
    lost_reason?: string;
    /** Fiche ouverte par l'équipe : la personne ne s'est pas encore inscrite. */
    manual?: boolean;
    source?: string;
  };
  created_at: string;
  last_seen: string;
  parks: number;
  minutes: number;
  sessions: number;
  counts: Record<string, number>;
  lastActivity: string;
  inactiveDays: number | null;
  stage: Stage;
  latestPark: { id: number; name: string; status: ParkStatus; stats: Stats; updated_at: string } | null;
  value: number;
  blockers: string[];
  /** Équipe, client professionnel (accès complet, essai compris) ou prospect. */
  kind: 'admin' | 'pro' | 'prospect';
  /** Accord donné, demande en cours, ou client professionnel. */
  contactable: boolean;
  /** Ce qu'il y a à faire maintenant. */
  todo: { label: string; due: string | null; level: 'late' | 'today' | 'soon' } | null;
  /** Action prévue plus tard. */
  planned: { date: string; label: string } | null;
  sold: number;
  toFollowUp: boolean;
  score: number;
  edition: 'little' | 'max';
  trialUntil: string | null;
  wantsMax: boolean;
  /** Date de l'accord pour être contacté (création du compte ou profil), vide sinon. */
  optin_at?: string | null;
  access?: { plan?: string; requested_at?: string | null; request?: string };
}
export interface ParkRow {
  id: number;
  user_id: number;
  name: string;
  status: ParkStatus;
  stats: Stats;
  quote: Quote | null;
  modules: number;
  created_at: string;
  updated_at: string;
  owner: { id: number; email: string; name: string; company: string; kind: UserRow['kind'] } | null;
}
export interface QuoteLine {
  label: string;
  qty: number;
  unit: number;
}
export interface Quote {
  lines?: QuoteLine[];
  discount?: number;
  notes?: string;
  validity?: number;
  total?: number;
  sent_at?: string;
  requested_at?: string;
  message?: string;
}
export interface Overview {
  totals: Record<string, number>;
  series: { day: string; signups: number; parks: number; active: number; minutes: number }[];
  funnel: Record<Stage, number>;
  topModules: [string, number][];
}
export interface EventRow {
  id: number;
  type: string;
  data: Record<string, unknown> | null;
  created_at: string;
  park_id: number | null;
}

export const STAGE_LABELS: Record<Stage, string> = {
  inscrit: 'Nouveau',
  projet: 'Projet en cours',
  devis_demande: 'Échange demandé',
  devis_envoye: 'Proposition envoyée',
  gagne: 'Gagné',
  perdu: 'Perdu',
};
export const STATUS_LABELS: Record<ParkStatus, string> = {
  draft: 'Brouillon',
  quote_requested: 'Échange demandé',
  quote_sent: 'Proposition envoyée',
  won: 'Gagné',
  lost: 'Perdu',
};
/** Un professionnel classe lui-même ses projets. */
export const PRO_STATUS: Partial<Record<ParkStatus, string>> = { draft: 'À l’étude', won: 'Retenu', lost: 'Abandonné' };
export const EVENT_LABELS: Record<string, string> = {
  max_request: 'Demande d’accès pro',
  gallery_publish: 'Parc publié dans la galerie',
  gallery_open: 'Galerie consultée',
  simulate: 'Simulateur de rentabilité',
  upgrade_view: 'Présentation de l’accès pro consultée',
  share: 'Lien partagé',
  variant_same: 'Nouvelle disposition',
  extend_budget: 'Budget supplémentaire',
  flag: 'Point de départ choisi',
  session: 'Connexion',
  account_prompt: 'Invitation à créer un compte',
  generate: 'Parc généré',
  template: 'Modèle de parc chargé',
  pen: 'Parcours dessiné au stylo',
  module_add: 'Module ajouté',
  save: 'Projet enregistré',
  export_pdf: 'Dossier du parc imprimé',
  export_csv: 'Liste Excel exportée',
  export_anchors: "Plan d'ancrage exporté",
  play: 'Mode Play',
  season_extend: 'Agrandissement saison prochaine',
  season_recompose: 'Recomposition avec le stock',
  atelier: 'Atelier : propositions demandées',
  atelier_show: 'Atelier : proposition vue en 3D',
  atelier_sheet: 'Atelier : fiche imprimée',
  quote_request: 'Demande d’échange avec un conseiller',
  message: 'Message écrit en modules',
  stage: 'Étape fixée',
  access: 'Accès modifié',
  shore_edit: 'Rivage remodelé',
  followup: 'Échange noté',
};

// ------------------------------------------------------------ utilitaires

export const app = document.getElementById('app')!;
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const h = (html: string) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};
export const date = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const dateTime = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const ago = (days: number | null) => (days === null ? '—' : days === 0 ? "aujourd'hui" : days === 1 ? 'hier' : `il y a ${days} j`);
export const duration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`);
export const api = <T>(method: string, path: string, body?: unknown) => account.call<T>(method, path, body);
let toastTimer = 0;
export function toast(msg: string) {
  const t = document.getElementById('toast')!;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 3200);
}
export const stagePill = (s: Stage) => `<span class="pill s-${s}"><i></i>${STAGE_LABELS[s]}</span>`;
export const statusPill = (s: ParkStatus) => `<span class="pill s-${s}"><i></i>${STATUS_LABELS[s]}</span>`;
export const editorLink = (id: number) => `/?park=${id}`;

// ------------------------------------------------------------ graphiques (une seule série, couleur marine)

export function barChart(data: { label: string; value: number; tip: string }[], height = 160): HTMLElement {
  const wrap = h(`<div class="chart"><div class="tip" hidden></div></div>`);
  const W = 600,
    H = height,
    pad = { l: 28, r: 4, t: 8, b: 22 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const nice = max <= 4 ? 4 : Math.ceil(max / 4) * 4;
  const bw = (W - pad.l - pad.r) / data.length;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / nice);
  const grid = [0, nice / 2, nice]
    .map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e6ecf2"/><text x="${pad.l - 6}" y="${y(v) + 4}" font-size="10" text-anchor="end" fill="#5f6f85">${v}</text>`)
    .join('');
  const bars = data
    .map((d, i) => {
      const x = pad.l + i * bw + 1;
      const w = Math.max(1, bw - 2); // 2 px d'espace entre les barres
      const top = y(d.value);
      const hgt = H - pad.b - top;
      const r = Math.min(4, w / 2, hgt);
      const path = hgt > 0 ? `M${x},${H - pad.b} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${H - pad.b} Z` : '';
      return `<g data-i="${i}"><rect x="${pad.l + i * bw}" y="${pad.t}" width="${bw}" height="${H - pad.t - pad.b}" fill="transparent"/>${path ? `<path d="${path}" fill="#003865"/>` : ''}</g>`;
    })
    .join('');
  const ticks = data
    .map((d, i) => (i % 5 === 0 || i === data.length - 1 ? `<text x="${pad.l + i * bw + bw / 2}" y="${H - 6}" font-size="10" text-anchor="middle" fill="#5f6f85">${esc(d.label)}</text>` : ''))
    .join('');
  wrap.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 ${W} ${H}" role="img">${grid}${bars}${ticks}<line x1="${pad.l}" x2="${W - pad.r}" y1="${H - pad.b}" y2="${H - pad.b}" stroke="#94a3b8"/></svg>`);
  const tip = wrap.querySelector<HTMLElement>('.tip')!;
  wrap.querySelectorAll<SVGGElement>('g[data-i]').forEach((g) => {
    g.addEventListener('mouseenter', () => {
      const d = data[Number(g.dataset.i)];
      const r = g.getBoundingClientRect(),
        wr = wrap.getBoundingClientRect();
      tip.textContent = d.tip;
      tip.style.left = `${r.left - wr.left + r.width / 2}px`;
      tip.style.top = `${r.top - wr.top + 10}px`;
      tip.hidden = false;
      g.querySelector('path')?.setAttribute('fill', '#0a4677');
    });
    g.addEventListener('mouseleave', () => {
      tip.hidden = true;
      g.querySelector('path')?.setAttribute('fill', '#003865');
    });
  });
  return wrap;
}

export function hbars(rows: { label: string; value: number; text?: string }[]): string {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return rows
    .map(
      (r) =>
        `<div class="hbar" title="${esc(r.label)} : ${esc(r.text ?? r.value)}"><span class="lbl">${esc(r.label)}</span><span class="track"><span class="fill" style="display:block;width:${(r.value / max) * 100}%"></span></span><span class="val">${esc(r.text ?? r.value)}</span></div>`,
    )
    .join('');
}

// ------------------------------------------------------------ outils partagés

export const modName = (id: string) => MODULES.find((m) => m.id === id)?.name ?? id;
export const modPrice = (id: string) => MODULES.find((m) => m.id === id)?.price ?? 0;

export function csvDownload(name: string, rows: (string | number)[][]) {
  // un texte saisi par un client ne doit pas être lu comme une formule par Excel (les numéros en +33 restent tels quels)
  const safe = (c: string | number) => (typeof c === 'string' && /^[=@\t\r+-]/.test(c) && !/^[+-][\d\s.()]+$/.test(c) ? `'${c}` : String(c));
  const csv = '\ufeff' + rows.map((r) => r.map((c) => `"${safe(c).replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
}

export function drawer(): { el: HTMLElement; close: () => void } {
  const back = h(`<div class="drawer-back"></div>`);
  const el = h(`<aside class="drawer"></aside>`);
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && close();
  const close = () => {
    removeEventListener('keydown', onKey);
    back.remove();
    el.remove();
  };
  back.onclick = close;
  addEventListener('keydown', onKey);
  document.body.append(back, el);
  return { el, close };
}

/** Changer de vue : renseigné par le cadre, pour que chaque vue puisse se recharger. */
export const nav: { go: (v: View) => void } = { go: () => {} };
export type View = 'today' | 'prospects' | 'pros' | 'dashboard' | 'parks' | 'installed' | 'gallery' | 'catalog' | 'users';
