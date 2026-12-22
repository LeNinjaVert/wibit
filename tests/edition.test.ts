import { describe, expect, it } from 'vitest';
import { MODULES, spec } from '../src/catalog/modules';
import { LITTLE_LIMITS, LITTLE_MODULES, MAX_LIMITS, allowsModule, priceRange, rangeText } from '../src/core/edition';
import { profitability, revenue, DEFAULT_BUSINESS, DEFAULT_COSTS } from '../src/core/business';
import { MISSIONS, challengeOf, meetsChallenge } from '../src/core/missions';
import { parkScore } from '../src/core/score';
import { parseCommand } from '../src/assistant/commands';
import { parseRequest } from '../src/assistant/intent';
import { briefFrom } from '../src/assistant/planner';
import { DEFAULT_PARAMS, generatePark } from '../src/generator/generator';
import { projectFromHash } from '../src/io/export';
import type { Project } from '../src/core/types';
// @ts-expect-error module JS du serveur
import { LIMITS, MISSION_IDS, TRIAL_DAYS, addMissions, editionOf, publicAccess } from '../server/editions.js';

const ref = Date.parse('2026-12-22T12:00:00Z');
const lake = { length: 260, width: 160, depth: 3.5 } as Project['site'];
const park = (over: object, site = lake): Project => {
  const p = { ...DEFAULT_PARAMS, ...over } as typeof DEFAULT_PARAMS;
  return { version: 1, name: 't', site, audience: p.audience, modules: generatePark(site, p).modules };
};

describe('éditions', () => {
  it('Little permet de composer un parc complet', () => {
    for (const id of LITTLE_MODULES) expect(MODULES.some((m) => m.id === id), id).toBe(true);
    const roles = new Set([...LITTLE_MODULES].map((id) => spec(id).role));
    for (const r of ['entry', 'connector', 'obstacle', 'tower', 'terminal', 'watch', 'standalone']) expect(roles.has(r as never), r).toBe(true);
    expect(allowsModule('little', 'mountain')).toBe(false);
    expect(allowsModule('max', 'mountain')).toBe(true);
  });
  it('la fourchette encadre toujours le prix', () => {
    for (const n of [4200, 48999, 50000, 151000, 200655, 612345]) {
      const [a, b] = priceRange(n);
      expect(a).toBeLessThan(n);
      expect(b).toBeGreaterThan(n);
    }
    expect(rangeText(0)).toBe('0 €');
  });
  it('le serveur et le navigateur partagent les mêmes limites et missions', () => {
    expect(LIMITS.little).toEqual(LITTLE_LIMITS);
    expect(LIMITS.max.gallery).toBe(MAX_LIMITS.gallery);
    expect(MISSIONS.map((m) => m.id)).toEqual(MISSION_IDS);
  });
  it('édition d’un compte', () => {
    expect(editionOf(null)).toBe('little');
    expect(editionOf({ role: 'user', access: {} })).toBe('little');
    expect(editionOf({ role: 'admin' })).toBe('max');
    expect(editionOf({ role: 'user', access: { plan: 'max' } })).toBe('max');
    expect(editionOf({ access: { trial_until: '2026-12-25T00:00:00Z' } }, ref)).toBe('max');
    expect(editionOf({ access: { trial_until: '2026-12-20T00:00:00Z' } }, ref)).toBe('little');
  });
  it('les six missions ouvrent un essai, une seule fois', () => {
    let u: any = { role: 'user', access: {} };
    let r = addMissions(u, ['site', 'compose', 'score', 'play', 'business', 'inconnue'], ref);
    expect(r.trial).toBe(false);
    expect(Object.keys(r.access.missions)).toHaveLength(5);
    u = { ...u, access: r.access };
    r = addMissions(u, ['publish'], ref);
    expect(r.trial).toBe(true);
    expect(Date.parse(r.access.trial_until) - ref).toBe(TRIAL_DAYS * 864e5);
    // essai terminé : refaire une mission ne le rouvre pas
    u = { ...u, access: r.access };
    const later = ref + 30 * 864e5;
    expect(editionOf(u, later)).toBe('little');
    expect(addMissions(u, ['publish'], later).trial).toBe(false);
    expect(publicAccess({ role: 'user', access: { plan: 'max' } }).trialUntil).toBeNull();
  });
});

describe('score du parc', () => {
  it('reste entre 0 et 100 et laisse une marge de progression', () => {
    const totals: number[] = [];
    for (let k = 0; k < 10; k++) {
      const s = parkScore(park({ capacity: 80, loop: false, bigSlide: false, seed: `score-${k}` }));
      expect(s.total).toBeGreaterThan(0);
      expect(s.total).toBeLessThanOrEqual(100);
      expect(s.total).toBe(s.axes.thrill + s.axes.variety + s.axes.flow + s.axes.safety);
      totals.push(s.total);
    }
    console.log('scores', totals.join(' '));
    expect(Math.min(...totals)).toBeLessThan(95);
  });
  it('un parc vide vaut 0, un parc minuscule ne peut pas être une légende', () => {
    expect(parkScore({ version: 1, name: '', site: lake, audience: 'mixed', modules: [] }).total).toBe(0);
    expect(parkScore({ version: 1, name: '', site: lake, audience: 'mixed', modules: [{ uid: 'm1', type: 'base-sus', x: 0, z: 40, rot: 0 }] }).total).toBeLessThan(30);
  });
  it('une erreur de règles fait baisser la sécurité', () => {
    const p = park({ capacity: 80, seed: 'score-err' });
    const bad = { ...p, modules: [...p.modules, { ...p.modules[3], uid: 'dup', x: p.modules[3].x + 0.5 }] };
    expect(parkScore(bad).axes.safety).toBeLessThan(parkScore(p).axes.safety);
  });
});

describe('rentabilité', () => {
  it('recettes = places × remplissage × heures × jours × billet', () => {
    expect(revenue({ capacity: 100, fill: 0.5, hours: 6, days: 80, ticket: 10 })).toEqual({ visitors: 24000, perDay: 300, revenue: 240000 });
  });
  it('au remplissage d’équilibre, la marge est nulle', () => {
    const i = { capacity: 80, ...DEFAULT_BUSINESS };
    const c = { ...DEFAULT_COSTS, investment: 200000, staff: 4 };
    const p = profitability(i, c);
    expect(Math.abs(profitability({ ...i, fill: p.breakEven! }, c).margin)).toBeLessThan(200);
    expect(p.payback).toBeCloseTo(200000 / p.margin, 6);
    expect(profitability({ ...i, fill: 0.02 }, c).payback).toBeNull();
  });
});

describe('défi du mois et assistant', () => {
  it('un défi par mois, le même pour tous', () => {
    expect(challengeOf(new Date('2026-12-01T00:00:00Z'))).toEqual(challengeOf(new Date('2026-12-31T23:00:00Z')));
    expect(challengeOf(new Date('2027-01-05T00:00:00Z')).title).not.toBe(challengeOf(new Date('2026-12-05T00:00:00Z')).title);
    const s = { capacity: 160, total: 4e5, modules: 45, loops: 1, kinds: 10, kind: 'lake' as const };
    expect(meetsChallenge('2026-12', s)).toBe(true);
    expect(meetsChallenge('2026-12', { ...s, capacity: 90 })).toBe(false);
  });
  it('questions mal comprises auparavant', () => {
    const topic = (t: string) => {
      const c = parseCommand(t, null);
      return c?.kind === 'question' ? c.topic : c?.kind;
    };
    expect(topic('est-ce que les enfants de 6 ans peuvent y aller ?')).toBe('audience');
    expect(topic('c’est livré quand ?')).toBe('time');
    expect(topic('enlève le module le plus cher')).toBe('remove');
    expect(topic('lance la vidéo')).toBe('view');
    expect(parseCommand('un parc pour des enfants, 60 personnes', null)).toBeNull();
    const b = briefFrom({ ...DEFAULT_PARAMS, capacity: 60 });
    expect(parseRequest('je veux un toboggan plus grand', b).brief.capacity).toBe(60);
    expect(parseRequest('plus grand', b).brief.capacity).toBe(75);
  });
});

describe('lien de partage', () => {
  it('un ancien lien reste lisible', () => {
    const c = { n: 'Lac', s: [200, 100, 3], a: 'mixed', m: [['hop', 1, 2, 0]] };
    const p = projectFromHash(`#p=${btoa(JSON.stringify(c))}`)!;
    expect(p.modules).toHaveLength(1);
    expect(p.site.kind).toBeUndefined();
  });
});
