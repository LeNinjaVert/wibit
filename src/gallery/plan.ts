import { MODULES } from '../catalog/modules';

/** Plan vu de dessus d'un parc publié sans image : emprises des modules, colorées selon leur rôle. */
export function planSvg(plan: [string, number, number, number][]): string {
  const byId = new Map(MODULES.map((s) => [s.id, s]));
  const COLOR: Record<string, string> = { connector: '#4c97d6', entry: '#8bc34a', tower: '#f2c230', terminal: '#f2c230', obstacle: '#f6d765', watch: '#dc2626', standalone: '#7bc86c' };
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  const rects: string[] = [];
  for (const [type, x, z, rot] of plan) {
    const s = byId.get(type);
    if (!s || ![x, z, rot].every(Number.isFinite)) continue;
    const r = Math.hypot(s.L, s.W) / 2;
    minX = Math.min(minX, x - r);
    maxX = Math.max(maxX, x + r);
    minZ = Math.min(minZ, z - r);
    maxZ = Math.max(maxZ, z + r);
    // three.js tourne en sens trigonométrique vu du dessus, le SVG en sens horaire
    rects.push(`<rect x="${-s.L / 2}" y="${-s.W / 2}" width="${s.L}" height="${s.W}" rx="0.6" fill="${COLOR[s.role] ?? '#f6d765'}" stroke="#00447a" stroke-width="0.25" transform="translate(${x} ${z}) rotate(${(-rot * 180) / Math.PI})"/>`);
  }
  if (!rects.length) return '';
  const w = maxX - minX,
    h = maxZ - minZ;
  // marge et format 16:9
  const W = Math.max(w + 6, ((h + 6) * 16) / 9),
    H = (W * 9) / 16;
  return `<svg viewBox="${(minX + maxX - W) / 2} ${(minZ + maxZ - H) / 2} ${W} ${H}" role="img" aria-label="Plan du parc vu de dessus">${rects.join('')}</svg>`;
}
