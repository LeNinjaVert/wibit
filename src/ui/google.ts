import { account } from './account';
import { esc } from './panels';
import './google.css';

/*
 * « Continuer avec Google » dans les fenêtres de connexion. Le bouton est dessiné par Google (sa charte l'impose) ;
 * son script n'est chargé qu'à l'ouverture d'une de ces fenêtres. Sans identifiant client côté serveur, rien ne s'affiche.
 */

interface GoogleId {
  initialize(o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup' }): void;
  renderButton(el: HTMLElement, o: Record<string, string | number>): void;
}
const gis = () => (window as unknown as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id;

interface Host {
  done: () => void;
  /** Case « accepte d'être contacté », si le formulaire en a une. */
  optin?: () => boolean;
  /** Case « demande l'accès complet ». */
  pro?: () => boolean;
}

let clientId: Promise<string | null> | null = null;
let ready: Promise<GoogleId> | null = null;
/** Destinataire de la réponse : la dernière fenêtre affichée. */
let receive: (credential: string) => void = () => {};

const getClientId = () =>
  (clientId ??= fetch('/api/config')
    .then((r) => r.json())
    .then((c: { google?: string | null }) => c.google ?? null)
    .catch(() => ((clientId = null), null)));

function load(id: string): Promise<GoogleId> {
  return (ready ??= new Promise<GoogleId>((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => {
      const g = gis();
      if (!g) return ko(new Error('Google indisponible'));
      g.initialize({ client_id: id, callback: (r) => receive(r.credential), ux_mode: 'popup' });
      ok(g);
    };
    s.onerror = () => ko(new Error('Google indisponible'));
    document.head.appendChild(s);
  }).catch((e) => {
    ready = null; // nouvel essai à la prochaine ouverture
    throw e;
  }));
}

export async function googleBox(box: HTMLElement, host: Host) {
  box.hidden = true;
  const id = await getClientId();
  if (!id || !box.isConnected) return;
  box.className = 'google-box';
  box.innerHTML = '<div class="google-btn"></div><p class="google-err" role="alert" hidden></p><div class="google-or"><span>ou avec votre e-mail</span></div>';
  box.hidden = false;
  const say = (m: string) => {
    const p = box.querySelector<HTMLElement>('.google-err')!;
    p.textContent = m;
    p.hidden = !m;
  };
  const enter = async (credential: string, password?: string) => {
    say('');
    try {
      await account.google(credential, { optin: host.optin?.() ?? false, pro: host.pro?.() ?? false, password });
      host.done();
    } catch (e) {
      const { message, code } = e as Error & { code?: string };
      if (code === 'link') askPassword(credential, message, !!password);
      else say(message);
    }
  };
  /** Un compte existe déjà avec cette adresse : son mot de passe, une seule fois. */
  const askPassword = (credential: string, message: string, again: boolean) => {
    if (again) {
      say(message);
      return box.querySelector<HTMLInputElement>('.google-link input')?.select();
    }
    box.querySelector('.google-btn')!.outerHTML = `<div class="google-link"><p><b>${esc(message)}</b> Saisissez son mot de passe une seule fois : ensuite, Google suffira.</p>
      <label class="field">Mot de passe<input type="password" autocomplete="current-password"></label><button type="button" class="btn primary">Relier à Google</button></div>`;
    const input = box.querySelector<HTMLInputElement>('.google-link input')!;
    const go = () => (input.value ? void enter(credential, input.value) : input.focus());
    box.querySelector<HTMLElement>('.google-link button')!.onclick = go;
    input.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // ne pas envoyer le formulaire voisin
      go();
    };
    input.focus();
  };
  try {
    const g = await load(id);
    if (!box.isConnected) return;
    receive = (c) => void enter(c);
    const btn = box.querySelector<HTMLElement>('.google-btn')!;
    g.renderButton(btn, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'center', locale: 'fr', width: Math.round(Math.min(400, Math.max(200, btn.clientWidth))) });
  } catch {
    box.hidden = true; // bloqueur ou réseau : l'e-mail reste possible
  }
}
