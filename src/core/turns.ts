import type { ModuleSpec } from './types';

/** Arc d'un virage dans le repère du module, en tracé SVG (null : module droit). */
export function turnPath(s: ModuleSpec): string | null {
  if (s.model.kind !== 'turn' || s.ports.length !== 2) return null;
  const [a, b] = s.ports;
  const x0 = -s.L / 2,
    z0 = -s.W / 2;
  return `M${x0} ${a.z}A${b.x - x0} ${a.z - z0} 0 0 0 ${b.x} ${z0}`;
}
