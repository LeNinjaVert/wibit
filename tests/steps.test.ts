import { describe, expect, it } from 'vitest';
import { hintFor, projectSteps, type HintInput, type StepInput } from '../src/core/steps';

const base: StepInput = { pool: false, size: '120 × 70 m', modules: 0, capacity: 0, errors: 0, warnings: 0, price: '50–65 k€', quoted: false };
const states = (i: Partial<StepInput>) => projectSteps({ ...base, ...i }).map((s) => s.state);
const idle: HintInput = { tool: 'select', pool: false, modules: 8, selected: 0, alone: false, decor: false, errors: 0 };

describe('étapes du projet', () => {
  it('commence par le plan d’eau', () => expect(states({})).toEqual(['next', 'todo', 'todo', 'todo']));
  it('mène au devis quand le parc est conforme', () => expect(states({ modules: 12 })).toEqual(['done', 'done', 'done', 'next']));
  it('signale les erreurs et ne pousse pas au devis', () => {
    expect(states({ modules: 12, errors: 2 })).toEqual(['done', 'done', 'warn', 'todo']);
    expect(projectSteps({ ...base, modules: 12, errors: 2 })[2].sub).toBe('2 à corriger');
  });
  it('se termine une fois la demande envoyée', () => expect(states({ modules: 12, quoted: true })[3]).toBe('done'));
});

describe('conseils', () => {
  it('suit l’outil actif avant tout le reste', () => {
    expect(hintFor({ ...idle, tool: 'pen', errors: 3, selected: 1 })?.id).toBe('pen');
    expect(hintFor({ ...idle, tool: 'hand' })?.mode).toBe(true);
    expect(hintFor({ ...idle, tool: 'shore' })).toBeNull();
  });
  it('signale un module isolé, puis les erreurs', () => {
    expect(hintFor({ ...idle, selected: 1, alone: true })?.id).toBe('alone');
    expect(hintFor({ ...idle, errors: 1 })?.text).toMatch(/^1 point à corriger/);
  });
  it('propose un départ sur un plan d’eau vide', () => expect(hintFor({ ...idle, modules: 0 })?.action?.do).toBe('random'));
});
