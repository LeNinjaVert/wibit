import { describe, expect, it } from 'vitest';
import { spec } from '../src/catalog/modules';
import { parseCommand } from '../src/assistant/commands';
import { buildGraph, components } from '../src/core/graph';
import { reboard } from '../src/core/reboard';
import { moduleOBB, obbCorners, obbOverlap, zoneOBB } from '../src/core/geometry';
import type { Placed, Project, Site } from '../src/core/types';
import { ALPHABET, LETTER_HEIGHT, cleanMessage, glyphs, writeMessage, type Style } from '../src/generator/letters';
import { validate } from '../src/rules/validate';

const lake: Site = { length: 220, width: 140, depth: 4 };
const project = (modules: Placed[], site = lake): Project => ({ version: 1, name: 'Message', audience: 'mixed', site, modules });
const problems = (p: Project) => validate(p).filter((i) => i.level !== 'info').map((i) => `${i.rule} ${i.message}`);
const styles: Style[] = ['play', 'grand', 'plain'];
const letter = (c: string, style: Style = 'play', v = 0): Placed[] => glyphs(c, style)[v].pieces.map((p, i) => ({ uid: `m${i}`, type: p.type, x: p.x, z: -p.y, rot: p.rot }));

describe('alphabet en modules', () => {
  it('couvre les lettres, les chiffres et la ponctuation courante', () => {
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?.-+♥') expect(ALPHABET, c).toContain(c);
  });
  it.each(ALPHABET)('« %s » : pièces reliées, sans chevauchement, et sans alerte, dans toutes ses versions', (c) => {
    for (const style of styles)
      glyphs(c, style).forEach((g, v) => {
        const mods = letter(c, style, v);
        const parts = mods.filter((m) => spec(m.type).role !== 'watch');
        expect(problems(project(mods)).filter((x) => !/^R11/.test(x)), `${style} ${v}`).toEqual([]);
        if (!parts.length) return;
        expect(components(parts, buildGraph(parts))).toHaveLength(1);
        // chaque lettre a sa marche, et aucune eau fermée sans sortie
        const r = reboard(mods, lake);
        expect(r.closed.filter((x) => x.falls > 1)).toEqual([]);
        expect(r.steps.some((s) => s.open && s.public)).toBe(true);
        if (/[A-Z0-9]/.test(c)) {
          expect(g.maxY - g.minY).toBeGreaterThan(LETTER_HEIGHT - 3.1);
          expect(g.maxY - g.minY).toBeLessThan(LETTER_HEIGHT + 3);
        }
      });
  });
  it('fait de chaque lettre un jeu : une glissade partout, et presque jamais de Base toute simple', () => {
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')
      for (let v = 0; v < glyphs(c, 'play').length; v++) {
        const types = letter(c, 'play', v).map((m) => m.type);
        expect(types.some((t) => ['slide', 'slope', 'quarterpipe', 'actiontower-xl'].includes(t)), `${c} ${types}`).toBe(true);
        expect(types.filter((t) => t === 'base'), c).toEqual([]);
        expect(types.filter((t) => t === 'base-sus').length, c).toBeLessThan(3);
      }
  });
  it('donne à chaque signe un dessin que l’on ne confond pas avec un autre', () => {
    // silhouette ramenée à une grille de 12 × 12 ; le zéro et la lettre O sont volontairement identiques
    const N = 12;
    const mask = (c: string) => {
      const g = glyphs(c, 'play')[0];
      const boxes = letter(c).map((m) => moduleOBB(m, spec(m.type), -0.2));
      const h = Math.max(g.maxX - g.minX, g.maxY - g.minY);
      return Array.from({ length: N * N }, (_, k) => {
        const x = g.minX + ((k % N) + 0.5) * (h / N),
          z = -g.maxY + (Math.floor(k / N) + 0.5) * (h / N);
        return boxes.some((b) => obbOverlap(b, { cx: x, cz: z, hx: 0.4, hz: 0.4, rot: 0 }, 0));
      });
    };
    const all = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789'];
    const masks = all.map(mask);
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const diff = masks[i].reduce((n, v, k) => n + (v !== masks[j][k] ? 1 : 0), 0);
        expect(diff, `${all[i]} / ${all[j]}`).toBeGreaterThanOrEqual(4);
      }
  });
});

describe('message sur le plan d’eau', () => {
  it('nettoie le texte', () => {
    expect(cleanMessage('Été à la plage, cœur <3')).toEqual({ lines: ['ETE A LA PLAGE COEUR ♥'], skipped: [] });
    expect(cleanMessage('50 % @').skipped).toEqual(['%', '@']);
  });
  it.each(['BONJOUR', 'I ♥ LAC', 'JOYEUX NOËL !', 'VIVE\nL’ÉTÉ', 'MERCI 2027'])('« %s » se pose sans aucune alerte', (t) => {
    for (const style of styles) {
      const m = writeMessage(t, lake, { guards: true, style });
      expect(m.error).toBeUndefined();
      expect(problems(project(m.modules, m.site)), `${t} ${style}`).toEqual([]);
    }
  });
  it('s’adapte au public et à une eau peu profonde', () => {
    for (const [audience, depth] of [['kids', 4], ['family', 4], ['mixed', 1.6], ['mixed', 1.3]] as const) {
      const site = { ...lake, depth };
      const m = writeMessage('MERCI 2027', site, { guards: true, audience });
      expect(m.error).toBeUndefined();
      expect(problems({ ...project(m.modules, m.site), audience }), `${audience} ${depth}`).toEqual([]);
    }
  });
  it('laisse à chaque toboggan son eau, d’une lettre à l’autre et d’une ligne à l’autre', () => {
    const m = writeMessage('LES CLES\nZEST', lake, { guards: true });
    const zones = m.modules.flatMap((p) => spec(p.type).zones.map((z) => zoneOBB(p, z)));
    expect(zones.length).toBeGreaterThan(15);
    for (let i = 0; i < zones.length; i++) for (let j = i + 1; j < zones.length; j++) expect(obbOverlap(zones[i], zones[j], 0.05)).toBe(false);
  });
  it('ne répète pas la même lettre à l’identique', () => {
    const m = writeMessage('HH', lake);
    const half = m.modules.length / 2;
    expect(m.modules.slice(0, half).map((x) => x.type)).not.toEqual(m.modules.slice(half).map((x) => x.type));
  });
  it('va à la ligne plutôt que d’agrandir le plan d’eau, puis l’agrandit s’il le faut', () => {
    const small: Site = { length: 90, width: 70, depth: 3 };
    const two = writeMessage('VIVE LAC', small);
    expect(two.lines).toHaveLength(2);
    expect(two.enlarged).toBe(false);
    const big = writeMessage('BIENVENUE', small);
    expect(big.enlarged).toBe(true);
    expect(big.site.length).toBeGreaterThan(90);
    expect(problems(project(big.modules, big.site)).filter((x) => /^R0/.test(x))).toEqual([]);
  });
  it('se pose à côté d’un parc existant sans le toucher', () => {
    const keep = letter('H').map((m) => ({ ...m, uid: `k${m.uid}`, z: m.z + 50 }));
    const m = writeMessage('ICI', lake, { keep });
    expect(m.error).toBeUndefined();
    const b = keep.flatMap((x) => obbCorners(moduleOBB(x, spec(x.type))));
    expect(b.length).toBeGreaterThan(0);
    expect(problems(project([...keep, ...m.modules])).filter((x) => /^R0/.test(x))).toEqual([]);
  });
  it('refuse clairement ce qui ne peut pas s’écrire', () => {
    expect(writeMessage('', lake).error).toBeTruthy();
    expect(writeMessage('@@', lake).error).toBeTruthy();
    expect(writeMessage('A'.repeat(40), lake).error).toMatch(/24/);
    expect(writeMessage('BONJOUR', { length: 25, width: 12.5, depth: 2, kind: 'pool' }).error).toMatch(/bassin/);
    expect(writeMessage('BIENVENUE', { length: 60, width: 60, depth: 3, geo: { lat: 1, lon: 1, bearing: 0 } }).error).toMatch(/plusieurs lignes/);
  });
  it('se demande à l’assistant', () => {
    for (const [t, w] of [
      ['écris BONJOUR', 'BONJOUR'],
      ['Écris-moi le mot « Merci » avec des modules', 'Merci'],
      ['je veux écrire VIVE L’ÉTÉ vu du ciel', 'VIVE L’ÉTÉ'],
      ['dessine les lettres SOS', 'SOS'],
      ['écris un message', ''],
    ])
      expect(parseCommand(t, null), t).toEqual({ kind: 'write', text: w });
    for (const t of ['dessine un parc pour 80 personnes', 'dessine un parc en forme de cercle', 'trace une boucle']) expect(parseCommand(t, null)?.kind, t).not.toBe('write');
  });
});
