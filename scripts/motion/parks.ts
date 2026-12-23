import { MODULES, spec } from '../../src/catalog/modules';
import { rotate, snapTransform } from '../../src/core/geometry';
import type { Placed, Project } from '../../src/core/types';

/** Petits îlots passant par chaque module du catalogue : marche, plateforme, module, plateforme, marche. */
export function benchParks(perPark = 8, only?: string[]): Project[] {
  const out: Project[] = [];
  const list = MODULES.filter((s) => !only || only.includes(s.id));
  for (let i = 0; i < list.length; i += perPark) {
    const modules: Placed[] = [];
    let n = 0;
    const add = (type: string, x: number, z: number, rot: number): Placed => {
      const p = { uid: `b${i}-${n++}`, type, x, z, rot } as Placed;
      modules.push(p);
      return p;
    };
    /** Colle le premier port de `type` au port `k` de `to`. */
    const join = (to: Placed, k: number, type: string): Placed => {
      const w = spec(to.type).ports[k];
      const pos = rotate(w.x, w.z, to.rot),
        dir = rotate(w.dx, w.dz, to.rot);
      const t = snapTransform(spec(type).ports[0], { x: to.x + pos.x, z: to.z + pos.z, dx: dir.x, dz: dir.z });
      return add(type, t.x, t.z, t.rot);
    };
    list.slice(i, i + perPark).forEach((s, k) => {
      const m = add(s.id, (k % 3) * 38 - 38, Math.floor(k / 3) * 38 - 38, ((i + k) * 37 * Math.PI) / 180);
      s.ports.forEach((_, q) => {
        const j = join(m, q, 'junction');
        const free = spec('junction').ports.map((_, a) => a).filter((a) => a !== 0);
        join(j, free[0], 'step');
      });
    });
    out.push({ version: 1, name: `Banc ${out.length + 1}`, site: { length: 160, width: 160, depth: 4 }, audience: 'mixed', modules } as unknown as Project);
  }
  return out;
}
