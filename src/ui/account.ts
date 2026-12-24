import type { Project } from '../core/types';
import { parseProject } from '../io/export';
import { esc, h, headArt } from './panels';
import { LOGO, icon } from './icons';
import { googleBox } from './google';

/*
 * Compte utilisateur : connexion / inscription et « Mes parcs » enregistrés sur le serveur.
 * Le jeton de session est conservé dans le navigateur (localStorage).
 */

const TOKEN_KEY = 'parkcraft:token';
const USER_KEY = 'parkcraft:user';

export interface User {
  id: number;
  email: string;
  name: string;
  company?: string;
  phone?: string;
  role?: 'user' | 'admin';
  /** Accepte d'être contacté par un conseiller. */
  optin?: boolean;
  /** Faux pour un compte ouvert avec Google qui n'a pas encore de mot de passe. */
  has_password?: boolean;
  access?: Access;
}

/** Fonctions ouvertes au compte (calculées par le serveur). */
export interface Access {
  full: boolean;
}

/** Résumé chiffré du projet envoyé avec chaque enregistrement (tableau de bord administrateur). */
export interface ProjectStats {
  modules: number;
  capacity: number;
  total: number;
  errors: number;
  warnings: number;
  types: Record<string, number>;
  /** Type de plan d'eau du projet (les projets piscine et lac sont listés séparément). */
  kind?: 'pool' | 'lake';
}
export interface ParkSummary {
  id: number;
  name: string;
  updated_at: string;
  modules: number;
  stats?: { kind?: 'pool' | 'lake' };
}

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  } catch {
    /* stockage indisponible */
  }
}

/** Prévenus quand le compte change (connexion, déconnexion, profil, édition). */
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

export const account = {
  onChange(fn: () => void) {
    listeners.add(fn);
  },
  /** Profil renvoyé par le serveur : mémorisé, et l'interface est prévenue. */
  setUser(u: User) {
    this.user = u;
    write(USER_KEY, JSON.stringify(u));
    changed();
  },

  token: read(TOKEN_KEY),
  user: ((): User | null => {
    try {
      return JSON.parse(read(USER_KEY) ?? 'null');
    } catch {
      return null;
    }
  })(),
  /** Identifiant serveur du parc affiché (null = jamais enregistré). */
  currentParkId: null as number | null,
  /** Dernière version enregistrée dans le compte, pour savoir s'il reste des modifications. */
  savedProject: '',

  get loggedIn() {
    return !!this.token && !!this.user;
  },

  get isAdmin() {
    return this.user?.role === 'admin';
  },

  /** Revalide le jeton et rafraîchit le profil (rôle…). */
  async refresh() {
    if (!this.token) return;
    try {
      const r = await this.call<{ user: User }>('GET', '/me');
      this.setUser(r.user);
    } catch {
      /* jeton expiré : déjà déconnecté par call() */
    }
  },

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data: any = {};
    try {
      data = await res.json();
    } catch {
      throw new Error('Serveur indisponible.');
    }
    if (res.status === 401 && this.token && !path.startsWith('/auth')) this.logout();
    if (!res.ok) throw Object.assign(new Error(data.error ?? `Erreur ${res.status}`), { code: data.code as string | undefined });
    return data as T;
  },

  async auth(mode: 'login' | 'register', email: string, password: string, extra: { name?: string; company?: string; phone?: string; optin?: boolean } = {}) {
    const r = await this.call<{ token: string; user: User }>('POST', `/auth/${mode}`, { email, password, ...extra });
    this.token = r.token;
    write(TOKEN_KEY, r.token);
    this.setUser(r.user);
  },

  /** Jeton remis par Google ; `password` relie un compte déjà ouvert avec la même adresse. */
  async google(credential: string, extra: { optin?: boolean; password?: string } = {}) {
    const r = await this.call<{ token: string; user: User }>('POST', '/auth/google', { credential, ...extra });
    this.token = r.token;
    write(TOKEN_KEY, r.token);
    this.setUser(r.user);
  },

  async updateProfile(patch: { name?: string; company?: string; phone?: string; optin?: boolean; password?: string; newPassword?: string }) {
    const r = await this.call<{ user: User }>('PUT', '/me', patch);
    this.setUser(r.user);
  },

  logout() {
    this.token = null;
    this.user = null;
    this.currentParkId = null;
    write(TOKEN_KEY, null);
    write(USER_KEY, null);
    changed();
  },

  list: () => account.call<{ parks: ParkSummary[] }>('GET', '/parks').then((r) => r.parks),
  load: (id: number) =>
    account.call<{ park: { id: number; project: Project } }>('GET', `/parks/${id}`).then((r) => {
      account.savedProject = JSON.stringify(r.park.project);
      return r.park;
    }),
  remove: (id: number) => account.call('DELETE', `/parks/${id}`),

  async save(project: Project, asNew = false, stats?: ProjectStats, forQuote = false): Promise<number> {
    const id = asNew ? null : this.currentParkId;
    const r = id ? await this.call<{ park: { id: number } }>('PUT', `/parks/${id}`, { project, stats }) : await this.call<{ park: { id: number } }>('POST', '/parks', { project, stats, for_quote: forQuote });
    this.currentParkId = r.park.id;
    this.savedProject = JSON.stringify(project);
    return r.park.id;
  },

  quoteRequest: (id: number, message: string) => account.call('POST', `/parks/${id}/quote-request`, { message }),
};

/** Accord pour être contacté : jamais coché d'avance, modifiable dans le profil. */
/** `pro` : un compte professionnel est déjà client, on ne lui propose pas de « concrétiser » un projet. */
export const optinField = (on = false, pro = false) => `<label class="optin full"><input type="checkbox" name="optin" ${on ? 'checked' : ''}><span>${pro ? 'Je veux bien être contacté au sujet de mon matériel et des nouveautés.' : 'Je veux bien qu’un conseiller me contacte pour m’aider à concrétiser mes parcs.'}</span></label>`;

/** Mention sous les formulaires qui recueillent des coordonnées. */
export const PRIVACY = 'Vos coordonnées sont enregistrées par CDLD pour gérer votre compte et répondre à vos demandes. Vous pouvez demander leur suppression à tout moment.';

/**
 * Fenêtre de connexion / création de compte. En mode « accueil » (à l'ouverture de l'outil),
 * elle propose aussi de continuer sans compte.
 */
export function openAuthDialog(onDone: () => void, opts: { welcome?: boolean; onSkip?: () => void; onCancel?: () => void; reason?: string; title?: string; mode?: 'login' | 'register' } = {}) {
  // aperçu hors ligne (scripts/preview) : le compte de démonstration s'ouvre sans rien demander
  if (import.meta.env.VITE_APERCU) return void account.auth('login', '', '').then(onDone);
  const dlg = document.getElementById('auth-dialog') as HTMLDialogElement;
  let mode: 'login' | 'register' = opts.mode ?? 'login';
  const draw = (err = '') => {
    dlg.innerHTML = `
      <div class="auth">
        <aside class="auth-side">
          <div class="auth-logo">${LOGO}</div>
          <h2>${esc(opts.title ?? (opts.welcome ? 'Bienvenue' : mode === 'login' ? 'Connexion' : 'Créer un compte'))}</h2>
          <p>${esc(opts.reason ?? 'Concevez votre parc aquatique en 3D, et retrouvez-le sur tous vos appareils.')}</p>
          <ul>
            <li>${icon('check', 16)} Vos parcs gardés en ligne</li>
            <li>${icon('check', 16)} Un conseiller pour en parler, si vous voulez</li>
            <li>${icon('check', 16)} Une place dans la galerie, avec ses coups de cœur</li>
          </ul>
          ${headArt('slope', 'dome')}
        </aside>
        <form class="auth-form" method="dialog">
          <div class="auth-tabs">
            <button type="button" data-m="login" class="${mode === 'login' ? 'on' : ''}">Se connecter</button>
            <button type="button" data-m="register" class="${mode === 'register' ? 'on' : ''}">Créer un compte</button>
          </div>
          <div data-google></div>
          <div class="fields" style="grid-template-columns:1fr 1fr">
            ${
              mode === 'register'
                ? `<label class="field">Nom<input name="name" autocomplete="name" required></label>
                   <label class="field"><span>Société / site <small class="muted">(facultatif)</small></span><input name="company" autocomplete="organization" placeholder="Base nautique, camping…"></label>`
                : ''
            }
            <label class="field full">E-mail<input name="email" type="email" required autocomplete="email"></label>
            <label class="field full">Mot de passe<input name="password" type="password" required minlength="8" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" ${mode === 'register' ? 'placeholder="8 caractères minimum"' : ''}></label>
          </div>
          ${mode === 'register' ? `${optinField()}<p class="form-privacy">${PRIVACY}</p>` : ''}
          ${err ? `<div class="form-error">${esc(err)}</div>` : ''}
          <button type="submit" class="btn primary auth-submit">${mode === 'login' ? 'Se connecter' : 'Créer mon compte'}</button>
          ${opts.welcome ? '<button type="button" class="link-btn auth-skip" data-a="skip">Continuer sans compte</button>' : '<button type="button" class="link-btn auth-skip" data-a="cancel">Annuler</button>'}
        </form>
      </div>`;
    dlg.querySelectorAll<HTMLElement>('[data-m]').forEach((b) => {
      b.onclick = () => {
        mode = b.dataset.m as 'login' | 'register';
        draw();
      };
    });
    dlg.querySelector<HTMLElement>('[data-a=cancel]')?.addEventListener('click', () => {
      dlg.close();
      opts.onCancel?.();
    });
    dlg.querySelector<HTMLElement>('[data-a=skip]')?.addEventListener('click', () => {
      dlg.close();
      opts.onSkip?.();
    });
    const form = dlg.querySelector('form')!;
    googleBox(form.querySelector('[data-google]')!, {
      optin: () => form.querySelector<HTMLInputElement>('[name=optin]')?.checked ?? false,
      done: () => {
        dlg.close();
        onDone();
      },
    });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const v = (k: string) => String(fd.get(k) ?? '');
      try {
        await account.auth(mode, v('email'), v('password'), { name: v('name'), company: v('company'), optin: fd.has('optin') });
        dlg.close();
        onDone();
      } catch (er) {
        draw((er as Error).message);
      }
    };
    dlg.querySelector<HTMLInputElement>('input')?.focus();
  };
  draw();
  if (!dlg.open) dlg.showModal();
}

export interface ParksHost {
  current: () => Project;
  stats: () => ProjectStats;
  open: (p: Project) => void;
  toast: (m: string) => void;
  login: () => void;
  /** Mode affiché : seuls les projets de ce mode sont listés. */
  mode: () => 'pool' | 'lake';
}

/** Panneau « Mes parcs » (comptes). */
export function parksFlyout(host: ParksHost, rerender: () => void): HTMLElement {
  if (!account.loggedIn) {
    const el = h(`<div>
      <div class="empty">Connectez-vous pour enregistrer vos parcs en ligne, les retrouver partout et importer un parc existant.</div>
      <div class="btn-row"><button class="btn primary" data-a="login">Se connecter / créer un compte</button></div></div>`);
    el.querySelector<HTMLElement>('[data-a=login]')!.onclick = host.login;
    return el;
  }
  const el = h(`<div>
    <h3>${host.mode() === "pool" ? "Mes projets de piscine" : "Mes projets de parc"} <span class="muted-inline">${esc(account.user!.email)}</span></h3>
    <div class="btn-row park-actions" style="margin:0 0 12px">
      <button class="btn primary" data-a="save">${icon('cloud', 15)} Enregistrer le parc affiché</button>
      <button class="btn" data-a="import">Importer un parc…</button>
    </div>
    <div class="park-list"><div class="empty">Chargement…</div></div>
    <div class="btn-row">${account.isAdmin ? '<a class="btn" href="/admin">Administration</a>' : ''}<button class="btn" data-a="logout">Se déconnecter</button></div>
  </div>`);
  const list = el.querySelector<HTMLElement>('.park-list')!;
  el.querySelector<HTMLElement>('[data-a=logout]')!.onclick = () => {
    account.logout();
    host.toast('Déconnecté');
    rerender();
  };
  el.querySelector<HTMLElement>('[data-a=save]')!.onclick = async () => {
    try {
      await account.save(host.current(), false, host.stats());
      host.toast('Parc enregistré dans votre compte');
      rerender();
    } catch (e) {
      host.toast((e as Error).message);
    }
  };
  el.querySelector<HTMLElement>('[data-a=import]')!.onclick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const p = parseProject(await f.text());
        await account.save(p, true);
        host.open(p);
        host.toast(`« ${p.name} » importé dans votre compte`);
        rerender();
      } catch (e) {
        host.toast(`Import impossible : ${(e as Error).message}`);
      }
    };
    input.click();
  };
  account
    .list()
    .then((all) => {
      // modes séparés : projets piscine en mode piscine, projets de lac sinon
      const mode = host.mode();
      const parks = all.filter((p) => (p.stats?.kind === 'pool' ? 'pool' : 'lake') === mode);
      list.innerHTML = '';
      if (!parks.length) list.appendChild(h(`<div class="empty">${mode === 'pool' ? 'Aucun projet de piscine' : 'Aucun projet de lac'} enregistré pour l'instant.${all.length > parks.length ? ` Vos ${all.length - parks.length} autre(s) projet(s) s'affichent dans ${mode === 'pool' ? 'les modes lac' : 'le mode piscine'}.` : ''}</div>`));
      for (const p of parks) {
        const row = h(`<div class="park-row ${p.id === account.currentParkId ? 'current' : ''}">
          <button class="grow" data-a="open"><b>${esc(p.name)}</b><span>${p.modules} modules · ${new Date(p.updated_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</span></button>
          <button class="icon-btn danger" data-a="del" title="Supprimer">${icon('trash', 16)}</button></div>`);
        row.querySelector<HTMLElement>('[data-a=open]')!.onclick = async () => {
          try {
            const park = await account.load(p.id);
            account.currentParkId = park.id;
            host.open(park.project);
            rerender();
          } catch (e) {
            host.toast((e as Error).message);
          }
        };
        row.querySelector<HTMLElement>('[data-a=del]')!.onclick = async () => {
          if (!confirm(`Supprimer « ${p.name} » de votre compte ?`)) return;
          await account.remove(p.id).catch((e) => host.toast(e.message));
          if (account.currentParkId === p.id) account.currentParkId = null;
          rerender();
        };
        list.appendChild(row);
      }
    })
    .catch((e) => {
      list.innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`;
    });
  return el;
}
