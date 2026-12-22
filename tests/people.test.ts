// @ts-expect-error module Node, absent des types du projet
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeRng } from '../src/generator/rng';
import { Actor, type Act, type Cue } from '../src/people/actor';
import { parsePeople } from '../src/people/data';
import { guardLook, makeLook, type Kind } from '../src/people/look';
import { B, NB, world } from '../src/people/rig';

const b = readFileSync('public/people/people.bin');
const d = parsePeople(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
const KINDS: Kind[] = ['homme', 'femme', 'ado', 'adote', 'garcon', 'fille'];
const cue = (act: Act, o: Partial<Cue> = {}): Cue => ({ act, x: 0, y: 0, z: 0, yaw: 0, v: 1.1, k: 0.5, slope: 0, look: null, water: 0, near: false, ...o });

describe('personnes de la visite', () => {
  it('chaque triangle reste dans une seule partie du corps (sinon il s’étire quand on en masque une)', () => {
    for (const l of d.lods) for (let i = 0; i < l.index.length; i += 3) expect(new Set([0, 1, 2].map((k) => l.info[l.index[i + k] * 4])).size).toBe(1);
  });

  it('tous les baigneurs portent un gilet, quel que soit le tirage', () => {
    const r = makeRng(5);
    for (let i = 0; i < 600; i++) expect(makeLook(d, KINDS[i % 6], () => r.next()).parts).toContain(d.parts.vest);
    expect(guardLook(d, () => r.next()).parts).not.toContain(d.parts.vest);
  });

  it('toutes les attitudes donnent une pose valide et le corps reste entier', () => {
    const r = makeRng(9);
    const acts: Act[] = ['walk', 'climb', 'stairs', 'down', 'stand', 'talk', 'laugh', 'wave', 'cheer', 'sit', 'rest', 'crawl', 'slide', 'bounce', 'ready', 'jump', 'tuck', 'star', 'slipin', 'tumble', 'wobble', 'tread', 'swim', 'back', 'climbout', 'signal'];
    for (const kind of KINDS) {
      const a = new Actor(d, makeLook(d, kind, () => r.next()), 1, kind === 'garcon', r.next() * 50);
      for (const act of acts)
        for (let i = 0; i < 40; i++) {
          a.update(cue(act, { k: i / 40, look: { x: 3, y: 1, z: 4 } }), 0.05);
          for (let j = 0; j < NB * 3; j++) expect(Number.isFinite(world[j])).toBe(true);
          expect(Math.hypot(world[B.head * 3] - world[B.hips * 3], world[B.head * 3 + 1] - world[B.hips * 3 + 1], world[B.head * 3 + 2] - world[B.hips * 3 + 2])).toBeLessThan(a.body.height * 0.62);
        }
    }
  });

  it('un nageur garde la tête hors de l’eau, enfant comme adulte', () => {
    const r = makeRng(3);
    for (const kind of KINDS)
      for (const act of ['tread', 'swim', 'back'] as Act[]) {
        const a = new Actor(d, makeLook(d, kind, () => r.next()), 1, false, 4);
        for (let i = 0; i < 160; i++) a.update(cue(act, { y: -1.25, v: 0 }), 0.05);
        expect(a.head.y).toBeGreaterThan(0.02);
        expect(world[B.hips * 3 + 1]).toBeLessThan(0.02);
      }
  });

  it('en marchant, un pied au moins touche le sol et aucun ne s’enfonce', () => {
    const r = makeRng(7);
    const a = new Actor(d, makeLook(d, 'femme', () => r.next()), 1, false, 1);
    const low: number[] = [];
    for (let i = 0; i < 100; i++) {
      a.update(cue('walk'), 0.05);
      if (i > 20) low.push(Math.min(...[B.footL, B.footR, B.toeL, B.toeR].map((j) => world[j * 3 + 1] - a.body.rest[j * 3 + 1])));
    }
    low.sort((x, y) => x - y);
    expect(low[0]).toBeGreaterThan(-0.045);
    expect(Math.abs(low[low.length >> 1])).toBeLessThan(0.02);
    expect(low[low.length - 1]).toBeLessThan(0.05);
  });
});
