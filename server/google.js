// Connexion avec Google : vérification du jeton d'identité remis au navigateur par Google.
// Signature, destinataire, émetteur, validité et adresse vérifiée sont contrôlés ici ; rien n'est cru sur parole.
import { createPublicKey, verify } from 'node:crypto';

const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const SKEW = 120; // s : horloges légèrement décalées

const refuse = (message, status = 401) => Object.assign(new Error(message), { status });
const part = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

/** Clés publiques de Google, gardées une heure ; relues si une clé inconnue apparaît (au plus une fois par minute). */
function keyring(load) {
  let keys = new Map();
  let at = 0;
  return async (kid) => {
    const age = Date.now() - at;
    if (age > 36e5 || (!keys.has(kid) && age > 6e4)) {
      try {
        keys = new Map((await load()).map((k) => [k.kid, createPublicKey({ key: k, format: 'jwk' })]));
        at = Date.now();
      } catch {
        if (!keys.size) throw refuse('Google ne répond pas. Réessayez, ou utilisez votre e-mail.', 503);
      }
    }
    return keys.get(kid);
  };
}

const fetchKeys = async () => {
  const r = await fetch(CERTS, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`certificats Google : ${r.status}`);
  return (await r.json()).keys;
};

/** Renvoie une fonction `credential → { sub, email, name }`, ou null si la connexion Google n'est pas configurée. */
export function googleVerifier(clientId, load = fetchKeys) {
  if (!clientId) return null;
  const keyFor = keyring(load);
  return async (credential) => {
    const bad = refuse('Connexion Google refusée. Réessayez.');
    const bits = String(credential ?? '').split('.');
    if (bits.length !== 3) throw bad;
    let head, claims;
    try {
      head = part(bits[0]);
      claims = part(bits[1]);
    } catch {
      throw bad;
    }
    if (head?.alg !== 'RS256' || !claims) throw bad;
    const key = await keyFor(head.kid);
    if (!key || !verify('RSA-SHA256', Buffer.from(`${bits[0]}.${bits[1]}`), key, Buffer.from(bits[2], 'base64url'))) throw bad;
    const t = Date.now() / 1000;
    if (claims.aud !== clientId || !ISSUERS.has(claims.iss) || !(claims.exp > t - SKEW) || claims.iat > t + SKEW || !claims.sub) throw bad;
    if (claims.email_verified !== true || !claims.email) throw refuse('Cette adresse Google n’est pas vérifiée.', 403);
    return { sub: String(claims.sub), email: String(claims.email).toLowerCase(), name: String(claims.name ?? '') };
  };
}
