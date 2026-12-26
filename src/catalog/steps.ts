import type { PortSpec, StepSpec } from '../core/types';

/*
 * Marches de remontée (Step-Up System) : une échelle en sangle, sous l'eau, entre deux lobes jaunes.
 * Côtés et nombre relevés sur les rendus officiels de chaque module (src/catalog/references.json).
 * Une seule source pour la 3D, le repère affiché, les règles, le générateur et la visite.
 *
 * (x, z) = attache sur le bord du module, a = direction vers l'eau (0 = +x, π/2 = +z), w = largeur, out = saillie.
 */
const PI = Math.PI;
const S = (x: number, z: number, a: number, w = 1.7, out = 0.6): StepSpec => ({ x, z, a, w, out });

/** Marche sur un virage à 90° : `t` le long de l'arc (0 = port a, 1 = port b), côté extérieur (1) ou intérieur (−1). */
function onTurn(L: number, W: number, ports: PortSpec[], t: number, side: 1 | -1): StepSpec {
  const cx = -L / 2,
    cz = -W / 2;
  const u = Math.sin((t * PI) / 2),
    v = Math.cos((t * PI) / 2);
  const rx = ports[1].x - cx + side * 0.98,
    rz = ports[0].z - cz + side * 0.98;
  return S(cx + rx * u, cz + rz * v, Math.atan2(side * v, side * u), 1.45, 0.5);
}

export function stepsOf(d: { id: string; L: number; W: number; ports: PortSpec[] }): StepSpec[] {
  const turn = (...at: [number, 1 | -1][]) => at.map(([t, side]) => onTurn(d.L, d.W, d.ports, t, side));
  switch (d.id) {
    case 'base-sus':
      return [S(0, -0.86, -PI / 2, 1.8, 0.64), S(0, 0.86, PI / 2, 1.8, 0.64)];
    case 't-connect-sus':
      return [S(0.95, 0, 0, 1.75, 0.58)];
    case 'l-connect-sus':
      return turn([0.76, 1], [0.72, -1]);
    case 'r-connect-sus':
      return turn([0.24, 1], [0.28, -1]);
    case 'turn-sus':
      return turn([0.76, 1]);
    case 'comeback-sus':
      return [S(0, -1.82, -PI / 2, 1.9), S(0, 1.82, PI / 2, 1.9)];
    case 'startgate-sus':
      return [0, 1, 2, 3, 4].map((i) => S(-0.95, -2.2 + i * 1.1, PI, 1.06, 0.62));
    case 'step':
      return [S(-0.35, 0, PI, 1.5, 0.6)];
    case 'step6':
      return [0, 1, 2, 3, 4, 5].map((i) => {
        const z = -2.55 + i * 1.02;
        return S(-0.93 - 0.45 * Math.cos(((z / 3.15) * PI) / 2), z, PI, 1, 0.6);
      });
    case 'watchraft':
      return [S(1.9, 0, 0), S(0, 1.9, PI / 2)];
    case 'matchballarena':
      return [S(-3.6, 0, PI, 1.9)];
    case 'multiclimb':
      return [S(-3.35, 0, PI, 1.7)];
    case 'rodeosplash':
      return [S(0, 1.75, PI / 2, 1.3, 0.45)];
    case 'speedslide':
      return [S(-5.6, 1.32, PI / 2, 1.5, 0.45)];
    case 'stepslide':
      return [S(-1.2, 0, PI, 1.95, 0.76)];
  }
  return [];
}
