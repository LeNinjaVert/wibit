import * as THREE from 'three';
import type { Look } from './crowd';
import type { PeopleData } from './data';

/* Tirage de personnes crédibles : âge, corpulence, carnation, coiffure, tenue et gilet. */

export type Kind = 'homme' | 'femme' | 'ado' | 'adote' | 'garcon' | 'fille';
const C = (h: number) => new THREE.Color(h);

// carnations d'été, de claire à foncée, et cheveux qui vont avec (couleurs naturelles)
const SKINS = [0xe6b392, 0xdda680, 0xd59a70, 0xc98c62, 0xb97c52, 0xa86c48, 0x8a5538, 0x6b3f2a, 0x4f2e20].map(C);
const HAIRS = { clair: [0xb8925e, 0x9a7240, 0x7a5230, 0x5c3a22, 0x3c2818, 0xa85a30], moyen: [0x3c2818, 0x2a1c12, 0x1c130e, 0x5c3a22], fonce: [0x120d0b, 0x1a120e, 0x0d0a09] };
const IRIS = { clair: [0x4a7a9a, 0x5a8a6a, 0x6a5a3a, 0x3c2a1a], fonce: [0x2a1a10, 0x3a2414] };
const SUITS = [0x14324f, 0x0f5c74, 0xc8432f, 0x1d1f24, 0x2f6b4f, 0xe08a2c, 0x7a2f4a, 0x3a6ea5, 0xd9c7a0, 0x4b4f58, 0xd45a7a, 0x1f8a8a].map(C);
const LIGHT = [0xf2efe6, 0xe8b23a, 0x9ad0d8, 0xe86a4a, 0xd7dde2, 0x25282e].map(C);
// gilets de location : quelques modèles seulement, comme sur un vrai parc
const VESTS = [0xd8401c, 0xd8401c, 0x1a4f9c, 0xe8b400, 0x1a4f9c, 0xc81e2a, 0x2a2e36].map(C);

export function makeLook(d: PeopleData, kind: Kind, rnd: () => number): Look {
  const at = <T>(a: T[]) => a[Math.min(a.length - 1, Math.floor(rnd() * a.length))];
  const id = (n: string) => d.bodies.findIndex((b) => b.id === n);
  const p = d.parts;
  const tone = Math.min(SKINS.length - 1, Math.floor(Math.pow(rnd(), 1.35) * SKINS.length));
  const skin = SKINS[tone].clone().lerp(SKINS[Math.min(SKINS.length - 1, tone + 1)], rnd());
  const dark = tone >= 5,
    mid = tone >= 3;
  const hair = C(at(dark ? HAIRS.fonce : mid ? HAIRS.moyen : HAIRS.clair));
  if (rnd() < 0.08 && !dark && (kind === 'homme' || kind === 'femme')) hair.lerp(C(0x8f8d8a), 0.7); // cheveux grisonnants
  const male = kind === 'homme' || kind === 'ado' || kind === 'garcon';
  let bodyA = id(kind),
    bodyB = bodyA,
    mix = 0;
  const t = rnd();
  if (kind === 'homme') {
    bodyB = dark ? id('hommeFin') : t < 0.5 ? id('hommeFort') : id('hommeFin');
    mix = dark ? 0.5 + rnd() * 0.5 : t < 0.5 ? rnd() : rnd() * 0.5;
  } else if (kind === 'femme') {
    bodyB = t < 0.5 ? id('femmeForte') : id('femmeFine');
    mix = rnd() * (t < 0.5 ? 1 : 0.9);
  } else if (kind === 'ado') {
    bodyB = t < 0.5 ? id('garcon') : id('homme');
    mix = rnd() * 0.45;
  } else if (kind === 'adote') {
    bodyB = t < 0.5 ? id('fille') : id('femme');
    mix = rnd() * 0.45;
  } else {
    bodyB = kind === 'garcon' ? id('ado') : id('adote');
    mix = rnd() * 0.5;
  }
  const suit = at(SUITS).clone(),
    suit2 = (rnd() < 0.5 ? at(LIGHT) : at(SUITS)).clone();
  const o = rnd();
  const child = kind === 'garcon' || kind === 'fille';
  // enfants plus souvent en lycra anti-UV ou en shorty
  const outfit = male ? (o < (child ? 0.45 : 0.68) ? 0 : o < (child ? 0.75 : 0.76) ? 2 : o < 0.9 ? 3 : 5) : o < (child ? 0.45 : 0.66) ? 1 : o < 0.84 ? 2 : 3;
  const parts = [p.skin, p.eye, p.vest, p.trim];
  if (outfit === 0 || (outfit === 2 && male && rnd() < 0.7)) parts.push(p.shorts);
  const h = rnd();
  if (male) {
    if (kind === 'homme' && h < 0.03) void 0; // crâne rasé
    else parts.push(dark && h < 0.4 ? p.curly : h > 0.9 ? p.curly : p.hair);
  } else if (dark && h < 0.35) parts.push(p.curly);
  else if (h < 0.42) parts.push(p.hair, p.pony);
  else if (h < 0.6) parts.push(p.hair, p.bun);
  else if (h < 0.94) parts.push(p.long);
  else parts.push(p.hair);
  return {
    bodyA, bodyB, mix, skin, hair, suit, suit2,
    vest: at(VESTS).clone(),
    trim: C(0xd9dee2),
    iris: C(at(dark || mid ? IRIS.fonce : IRIS.clair)),
    outfit, parts,
    beard: kind === 'homme' ? (rnd() < 0.45 ? (0.2 + rnd() * 0.55) * (dark || mid ? 1 : 0.45) : 0.08) : 0,
    seed: rnd() * 10,
    brow: male ? 0.95 : 0.75,
  };
}

/** Surveillant : tee-shirt jaune, short rouge, casquette, souvent des lunettes de soleil. */
export function guardLook(d: PeopleData, rnd: () => number): Look {
  const l = makeLook(d, rnd() < 0.55 ? 'homme' : 'femme', rnd);
  const p = d.parts;
  const female = d.bodies[l.bodyA].id.startsWith('femme');
  l.outfit = 4;
  l.suit = C(0xf2c200);
  l.suit2 = C(0xc21a22);
  l.parts = [p.skin, p.eye, p.tee, p.shorts, p.cap, ...(rnd() < 0.75 ? [p.glasses] : []), ...(female ? [p.hair, p.pony] : [p.hair])];
  l.mix *= 0.5;
  l.seed = 6.02; // short uni
  return l;
}
