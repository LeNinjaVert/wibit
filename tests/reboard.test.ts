import '../scripts/motion/node';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MODULES, spec } from '../src/catalog/modules';
import { moduleOBB, pointInOBB } from '../src/core/geometry';
import { buildGraph } from '../src/core/graph';
import { parkSteps, reboard, swimRoute } from '../src/core/reboard';
import type { Placed, Project } from '../src/core/types';
import { parseCommand } from '../src/assistant/commands';
import { addSteps } from '../src/generator/edit';
import { DEFAULT_PARAMS, generatePark } from '../src/generator/generator';
import { buildModel } from '../src/models/builders';
import { RULES, validate } from '../src/rules/validate';

const site = { length: 160, width: 110, depth: 3.5 } as Project['site'];
const project = (modules: Placed[]): Project => ({ version: 1, name: '', site, audience: 'mixed', modules });
const rules = (modules: Placed[]) => validate(project(modules)).map((i) => i.rule);

/** Boucle carrée : quatre virages sans marche intérieure et quatre côtés. */
const ring = (side = 'bridge'): Placed[] => {
  const mods: Placed[] = [];
  // virage : port a en (−2,75 ; 1,75), port b en (1,75 ; −2,75) ; les côtés de 3 m les relient
  const c = 1.5 + 2.75;
  for (const [k, x, z] of [[0, c, c], [1, c, -c], [2, -c, -c], [3, -c, c]] as const) mods.push({ uid: `v${k}`, type: 'turn-sus', x, z, rot: (k * Math.PI) / 2 });
  const d = c + 1.75;
  for (const [k, x, z, r] of [[0, 0, d, 0], [1, d, 0, 1], [2, 0, -d, 0], [3, -d, 0, 1]] as const) mods.push({ uid: `s${k}`, type: k ? 'bridge' : side, x, z, rot: (r * Math.PI) / 2 });
  return mods;
};

describe('marches de remontée', () => {
  it('chaque module SUS a ses marches, au bord et tournées vers l’eau', () => {
    for (const s of MODULES) {
      if (/-sus$|^step/.test(s.id)) expect(s.steps.length, s.id).toBeGreaterThan(0);
      for (const st of s.steps) {
        const o = moduleOBB({ x: 0, z: 0, rot: 0 }, s, 0.05);
        expect(pointInOBB({ x: st.x, z: st.z }, o), s.id).toBe(true);
      }
    }
    expect(spec('launchgate').stepUp).toBeFalsy();
    expect(spec('base-sus').steps).toHaveLength(2);
    expect(spec('step6').steps).toHaveLength(6);
  });

  it('le modèle 3D a une échelle sous l’eau à l’endroit de chaque marche', () => {
    for (const s of MODULES.filter((m) => m.steps.length)) {
      const g = buildModel(s);
      g.updateMatrixWorld(true);
      const deep: THREE.Vector3[] = [];
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const q = m.geometry.getAttribute('position');
        for (let i = 0; i < q.count; i++) {
          const v = new THREE.Vector3().fromBufferAttribute(q, i).applyMatrix4(m.matrixWorld);
          if (v.y < -0.5) deep.push(v);
        }
      });
      for (const st of s.steps) expect(Math.min(...deep.map((p) => Math.hypot(p.x - st.x, p.z - st.z))), s.id).toBeLessThan(0.9);
    }
  });

  it('signale l’eau fermée par une boucle sans marche intérieure, et la Base SUS la règle', () => {
    const closed = ring();
    expect(reboard(closed, site).closed.length).toBe(1);
    expect(rules(closed)).toContain('R16');
    const open = ring('base-sus');
    expect(reboard(open, site).closed).toEqual([]);
    expect(rules(open)).not.toContain('R16');
  });

  it('signale une marche bouchée', () => {
    const mods: Placed[] = [{ uid: 'a', type: 'base-sus', x: 0, z: 0, rot: 0 }, { uid: 'b', type: 'base', x: 2.95, z: 0, rot: 0 }, { uid: 'c', type: 'base', x: -2.95, z: 0, rot: 0 }, { uid: 'd', type: 'bridge', x: 0, z: 3.4, rot: 0 }];
    expect(parkSteps(mods, site).filter((s) => !s.open)).toHaveLength(1);
    expect(rules(mods)).toContain('R18');
  });

  it('le trajet à la nage contourne les modules et finit à une marche', () => {
    const mods = ring('base-sus');
    const r = reboard(mods, site);
    const way = swimRoute(r, 0, 0)!;
    expect(way.step.uid).toBe('s0');
    const far = swimRoute(r, 0, -14)!;
    for (const p of far.path) for (const m of mods) if (m.uid !== far.step.uid) expect(pointInOBB(p, moduleOBB(m, spec(m.type), -0.3))).toBe(false);
    const end = far.path[far.path.length - 1];
    expect(Math.hypot(end.x - far.step.x, end.z - far.step.z)).toBeLessThan(0.8);
  });

  it('« Placer les marches » règle un parc dessiné à la main sans rien déplacer', () => {
    const mods = ring();
    const r = addSteps(site, mods, DEFAULT_PARAMS);
    expect(r.done).toBeGreaterThan(0);
    expect(reboard(r.modules, site).closed).toEqual([]);
    for (const m of mods) expect(r.modules.find((q) => q.uid === m.uid)).toMatchObject({ x: m.x, z: m.z });
    expect(rules(r.modules).filter((x) => ['R01', 'R05', 'R06', 'R07'].includes(x))).toEqual([]);
  });

  it('les parcs générés ont une marche partout où l’on tombe', () => {
    let trapped = 0,
      far = 0;
    for (let k = 0; k < 8; k++) {
      const r = reboard(generatePark(site, { ...DEFAULT_PARAMS, capacity: 90 + k * 12, seed: `marches-${k}` }).modules, site);
      trapped += r.closed.filter((c) => c.falls > 1).length;
      if (r.worst > RULES.maxSwim) far++;
    }
    expect(trapped).toBe(0);
    expect(far).toBeLessThanOrEqual(2);
  }, 30000);

  it('TripleJump, TargetJump et Flip finissent dans l’eau : une seule accroche, un saut au bout', () => {
    for (const id of ['triplejump', 'targetjump', 'flip']) {
      const s = spec(id);
      expect(s.role, id).toBe('terminal');
      expect(s.ports, id).toHaveLength(1);
      expect(s.zones.some((z) => z.kind === 'jump'), id).toBe(true);
    }
  });

  it('un parc généré ne commence pas par une Base au bout d’une impasse', () => {
    for (let k = 0; k < 8; k++) {
      const { modules } = generatePark(site, { ...DEFAULT_PARAMS, capacity: 60 + k * 15, audience: (['family', 'mixed', 'sport', 'kids'] as const)[k % 4], seed: `entree-${k}` });
      const { usedPorts } = buildGraph(modules);
      const stubs = modules.filter((m) => ['base', 'base-sus'].includes(m.type) && (usedPorts.get(m.uid)?.size ?? 0) < 2);
      expect(stubs, `parc ${k}`).toEqual([]);
    }
  }, 30000);

  it('l’assistant comprend les demandes sur les marches', () => {
    expect(parseCommand('ajoute des marches pour remonter', null)).toEqual({ kind: 'steps' });
    expect(parseCommand('où sont les marches ?', null)).toEqual({ kind: 'question', topic: 'steps' });
    expect(parseCommand('peut-on remonter quand on tombe à l’eau ?', null)).toEqual({ kind: 'question', topic: 'steps' });
  });
});
