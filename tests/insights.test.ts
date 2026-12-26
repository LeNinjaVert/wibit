import { describe, expect, it } from 'vitest';
// @ts-expect-error module JS du serveur
import { overview, userInsights } from '../server/insights.js';

const DAY = 864e5;
const ref = Date.parse('2026-11-01T12:00:00Z');
const iso = (daysAgo: number) => new Date(ref - daysAgo * DAY).toISOString();

describe('analyse des relances', () => {
  const users = [
    { id: 1, email: 'a@x.fr', name: 'Actif bloqué', role: 'user', created_at: iso(20), last_seen: iso(6), followup: {}, optin_at: iso(20) },
    { id: 2, email: 'b@x.fr', name: 'Devis', role: 'user', created_at: iso(10), last_seen: iso(1), followup: {} },
    { id: 3, email: 'c@x.fr', name: 'Curieux', role: 'user', created_at: iso(2), last_seen: iso(2), followup: {} },
    { id: 4, email: 'd@x.fr', name: 'Déjà relancé', role: 'user', created_at: iso(30), last_seen: iso(10), followup: { next_date: iso(-5) } },
    { id: 5, email: 'admin@x.fr', name: 'Admin', role: 'admin', created_at: iso(30), last_seen: iso(0), followup: {} },
  ];
  const parks = [
    { id: 1, user_id: 1, name: 'Lac', status: 'draft', stats: { errors: 2, total: 120000, types: { slide: 3 } }, created_at: iso(8), updated_at: iso(6) },
    { id: 2, user_id: 2, name: 'Plage', status: 'quote_requested', stats: { total: 200000 }, created_at: iso(5), updated_at: iso(1) },
    { id: 3, user_id: 4, name: 'Étang', status: 'draft', stats: { total: 80000 }, created_at: iso(12), updated_at: iso(10) },
  ];
  const events = [
    ...Array.from({ length: 30 }, (_, i) => ({ user_id: 1, type: 'heartbeat', created_at: iso(6 + i / 1000) })),
    { user_id: 3, type: 'heartbeat', created_at: iso(2) },
    { user_id: 1, type: 'followup', created_at: iso(0) }, // une relance ne compte pas comme activité du client
  ];
  const ins = userInsights(users, parks, events, ref);
  const by = (id: number) => ins.find((u: { id: number }) => u.id === id);

  it('détecte les blocages et la priorité', () => {
    expect(by(1).toFollowUp).toBe(true);
    expect(by(1).inactiveDays).toBe(6);
    expect(by(1).blockers.join(' ')).toMatch(/2 erreurs de règles/);
    expect(by(1).blockers.join(' ')).toMatch(/30 min passées sur l’outil sans contacter un conseiller/);
    expect(by(2).stage).toBe('devis_demande');
    expect(by(2).toFollowUp).toBe(true);
    expect(by(3).toFollowUp).toBe(false); // pas assez engagé
    expect(by(4).toFollowUp).toBe(false); // prochaine relance planifiée dans le futur
    expect(by(5).toFollowUp).toBe(false); // administrateur
    expect(by(2).score).toBeGreaterThan(by(4).score);
  });

  it('calcule les totaux du tableau de bord', () => {
    const ov = overview(users, parks, events, ins, ref);
    expect(ov.totals.users).toBe(4);
    expect(ov.totals.pipeline).toBe(200000);
    expect(ov.series).toHaveLength(30);
    expect(ov.topModules[0]).toEqual(['slide', 3]);
  });

  const one = (u: object, ps: object[] = [], ev: object[] = []) => userInsights([{ id: 9, email: 'z@x.fr', role: 'user', created_at: iso(20), last_seen: iso(5), followup: {}, ...u }], ps, ev, ref)[0];
  const asked = { id: 7, user_id: 9, name: 'Lac', status: 'quote_requested', stats: { total: 100000 }, quote: { requested_at: iso(3) }, updated_at: iso(3) };

  it('ne propose jamais de contacter une personne qui ne l’a pas accepté', () => {
    const lac = { id: 7, user_id: 9, name: 'Lac', status: 'draft', stats: {}, updated_at: iso(5) };
    expect(one({}, [lac]).todo).toBe(null);
    expect(one({ optin_at: iso(20) }, [lac]).todo.label).toMatch(/Lac/);
    expect(one({}, [asked]).todo).toMatchObject({ label: 'Répondre à sa demande', level: 'late' }); // il l'a demandé lui-même
  });

  it('sépare les clients professionnels du parcours commercial', () => {
    const pro = one({ access: { plan: 'max' } }, [asked]);
    expect(pro.kind).toBe('pro');
    expect(pro.todo).toBe(null);
    expect(pro.blockers.join(' ')).not.toMatch(/devis|conseiller/);
    const t = overview([], [], [], [pro], ref).totals;
    expect(t).toMatchObject({ users: 1, max: 1, pipeline: 0, quotesRequested: 0 });
    expect(one({ access: { plan: 'little', trial_until: iso(-2), trial_used: true } }).todo.label).toMatch(/fin de l’essai/);
  });

  it('suit l’étape et la prochaine action fixées par l’équipe', () => {
    expect(one({ followup: { stage: 'devis_envoye', stage_at: iso(1), last_contact: iso(1) } }, [asked]).stage).toBe('devis_envoye');
    expect(one({ followup: { stage: 'perdu', stage_at: iso(9) } }, [asked]).stage).toBe('devis_demande'); // nouvelle demande depuis
    const later = { next_date: iso(-4).slice(0, 10), next_action: 'Rappeler', planned_at: iso(1) };
    expect(one({ followup: later }, [asked])).toMatchObject({ todo: null, planned: { label: 'Rappeler' } });
    expect(one({ followup: { ...later, planned_at: iso(6) } }, [asked]).todo.label).toBe('Répondre à sa demande');
    expect(one({ followup: { next_date: iso(2).slice(0, 10), next_action: 'Rappeler' } }).todo).toMatchObject({ label: 'Rappeler', level: 'late' });
  });
});
