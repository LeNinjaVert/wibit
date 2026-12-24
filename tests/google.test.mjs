import { createSign, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { googleVerifier } from '../server/google.js';

const ID = 'test.apps.googleusercontent.com';
const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const real = pair();
const other = pair();
const jwk = { ...real.publicKey.export({ format: 'jwk' }), kid: 'k1' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);

function token(claims = {}, head = {}, key = real.privateKey) {
  const body = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ iss: 'https://accounts.google.com', aud: ID, sub: '42', email: 'Lea@Gmail.com', email_verified: true, name: 'Léa', iat: now(), exp: now() + 3600, ...claims })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(key).toString('base64url')}`;
}
const check = googleVerifier(ID, async () => [jwk]);

describe('connexion Google', () => {
  it('n’existe pas sans identifiant client', () => expect(googleVerifier('')).toBeNull());
  it('accepte un jeton valide et normalise l’adresse', async () => expect(await check(token())).toEqual({ sub: '42', email: 'lea@gmail.com', name: 'Léa' }));
  it.each([
    ['signé par quelqu’un d’autre', () => token({}, {}, other.privateKey)],
    ['destiné à un autre site', () => token({ aud: 'autre' })],
    ['d’un autre émetteur', () => token({ iss: 'https://exemple.fr' })],
    ['expiré', () => token({ exp: now() - 600 })],
    ['de clé inconnue', () => token({}, { kid: 'k9' })],
    ['sans signature', () => token({}, { alg: 'none' }).replace(/[^.]+$/, '')],
    ['adresse non vérifiée', () => token({ email_verified: false })],
    ['illisible', () => 'a.b.c'],
    ['modifié après signature', () => { const [h, , s] = token().split('.'); return `${h}.${token({ email: 'pirate@gmail.com' }).split('.')[1]}.${s}`; }],
  ])('refuse un jeton %s', async (_n, make) => {
    await expect(check(make())).rejects.toThrow();
  });
  it('signale une panne de Google sans planter', async () => {
    const down = googleVerifier(ID, async () => { throw new Error('réseau'); });
    await expect(down(token())).rejects.toMatchObject({ status: 503 });
  });
});
