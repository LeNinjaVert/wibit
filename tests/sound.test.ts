import { describe, expect, it } from 'vitest';
import { falloff, soundNames } from '../src/scene/film/sound';

describe('sons de la visite', () => {
  it('chaque son demandé existe, et aucun fichier ne traîne', () => {
    const files = Object.keys(import.meta.glob('../public/sounds/*.mp3', { query: '?url' })).map((f) => f.replace(/^.*\/|\.mp3$/g, ''));
    expect(files.sort()).toEqual(soundNames().sort());
  });
  it('le volume décroît avec la distance, sans saut', () => {
    expect(falloff(2)).toBe(1);
    expect(falloff(5.01)).toBeGreaterThan(0.99);
    expect(falloff(20)).toBeLessThan(falloff(10));
    expect(falloff(60)).toBeGreaterThan(0);
  });
});
