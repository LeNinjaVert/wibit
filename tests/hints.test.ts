import { describe, expect, it } from 'vitest';
import { hintFor, type HintInput } from '../src/core/hints';

const idle: HintInput = { tool: 'select', pool: false, modules: 8, selected: 0, alone: false, decor: false, errors: 0 };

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
