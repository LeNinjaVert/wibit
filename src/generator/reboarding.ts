import { spec } from '../catalog/modules';
import { moduleOBB, obbDistance, obbOverlap, zoneOBB } from '../core/geometry';
import { buildGraph } from '../core/graph';
import { reboard, type Reboard } from '../core/reboard';
import { obbInsideSite } from '../core/region';
import type { Placed } from '../core/types';
import { RULES, edgeMarginOf } from '../rules/validate';
import type { Builder } from './generator';
import { ZONES, readPatterns } from './patterns';

/*
 * Marches de remontée bien placées. Une fois le parc construit, on cherche où l'on resterait coincé dans
 * l'eau (boucle fermée sans marche à l'intérieur) ou trop loin d'une marche, et l'on corrige comme dans les
 * SportsPark : Base SUS au milieu d'un côté, T-Connect SUS tourné vers l'intérieur, Turn SUS, Step.
 */

/** Gêne totale : une chute sans issue pèse autant que 50 m de nage. */
const cost = (r: Reboard) => r.falls.reduce((a, f) => a + (f.d === Infinity ? 50 : Math.max(0, f.d - 9)), 0);

/** Remplace un module sur place, sans perdre une seule connexion ni toucher un voisin. */
function swap(b: Builder, i: number, type: string, turn = 0): (() => void) | null {
  const old = b.mods[i];
  if (i < b.lockCount || !b.allowed.some((s) => s.id === type) || !b.canUse(type)) return null;
  const s = spec(type);
  const next: Placed = { ...old, type, rot: old.rot + (turn * Math.PI) / 2 };
  const o = moduleOBB(next, s);
  if (!obbInsideSite(o, b.outline, edgeMarginOf(b.site))) return null;
  const mods = [...b.mods];
  mods[i] = next;
  const before = b.adj.get(old.uid)!,
    after = buildGraph(mods).adj.get(old.uid)!;
  if (after.size !== before.size || [...before].some((u) => !after.has(u))) return null;
  const near = new Set([...before].flatMap((u) => [u, ...b.adj.get(u)!]));
  for (const m of b.mods) {
    if (m.uid === old.uid) continue;
    const om = b.obbs.get(m.uid)!;
    if (obbOverlap(o, om, 0.05) || (!near.has(m.uid) && obbDistance(o, om) < RULES.minGap)) return null;
  }
  if (b.zones.some((z) => z.owner !== old.uid && obbOverlap(o, z.o, 0.05))) return null;
  if (s.zones.some((z) => b.mods.some((m) => m.uid !== old.uid && obbOverlap(zoneOBB(next, z), b.obbs.get(m.uid)!, 0.05)))) return null;
  const keep = b.mods;
  b.mods = mods;
  b.rebuild();
  return () => {
    b.mods = keep;
    b.rebuild();
  };
}

/** Coupe un obstacle droit de 6 m en une Base SUS et un obstacle de 3 m, sans perdre une connexion. */
function split(b: Builder, i: number, type: string, side: 1 | -1): (() => void) | null {
  const old = b.mods[i];
  if (i < b.lockCount || !['base-sus', type].every((t) => b.allowed.some((s) => s.id === t) && b.canUse(t))) return null;
  const at = (d: number) => ({ x: old.x + Math.cos(old.rot) * d, z: old.z - Math.sin(old.rot) * d, rot: old.rot });
  const links = [...b.adj.get(old.uid)!];
  const keep = b.mods;
  const undo = () => {
    b.mods = keep;
    b.rebuild();
  };
  b.mods = keep.filter((m) => m !== old);
  b.rebuild();
  if (b.fits(spec('base-sus'), at(1.5 * side), null)) {
    const base = b.place('base-sus', at(1.5 * side));
    if (b.fits(spec(type), at(-1.5 * side), base.uid)) {
      const other = b.place(type, at(-1.5 * side));
      if (b.adj.get(base.uid)!.has(other.uid) && links.every((u) => b.adj.get(base.uid)!.has(u) || b.adj.get(other.uid)!.has(u))) return undo;
    }
  }
  undo();
  return null;
}

/** Une vraie ligne de vitesse (3 modules bas à la suite) : on remplace sur place les obstacles hauts d'un même côté. */
export function speedLine(b: Builder) {
  const lines = () => readPatterns(b.mods).speedLine.modules;
  let now = lines();
  const fast = (L: number) => ZONES.vitesse.ids.filter((t) => spec(t).L === L && b.allowed.some((s) => s.id === t)).sort((p, q) => (b.used.get(p) ?? 0) - (b.used.get(q) ?? 0));
  for (let r = 0; r < 2 && now > 0 && now < 3; r++) {
    let best: { v: number; run: () => (() => void) | null } | null = null;
    b.mods.forEach((m, i) => {
      const s = spec(m.type);
      if (i < b.lockCount || s.role !== 'obstacle' || s.ports.length !== 2 || ZONES.vitesse.ids.includes(m.type)) return;
      const type = fast(s.L)[0];
      if (!type) return;
      const undo = swap(b, i, type);
      if (!undo) return;
      const v = lines() * 10 - (b.used.get(m.type) ? 0 : 4);
      undo();
      if (v > Math.max(best?.v ?? 0, now * 10)) best = { v, run: () => swap(b, i, type) };
    });
    if (!best || !(best as { run: () => unknown }).run()) break;
    now = lines();
  }
  if (now !== 2) return;
  // côtés trop courts : on prolonge la ligne au-delà d'une jonction, jusqu'à une sortie à l'eau
  const exits = b.allowed.filter((s) => s.role === 'terminal' && s.ports.length === 1 && s.L <= 6).sort((p, q) => (b.used.get(p.id) ?? 0) - (b.used.get(q.id) ?? 0));
  const n = b.mods.length;
  for (const f of [...b.free]) {
    if (spec(b.mods.find((m) => m.uid === f.uid)!.type).role !== 'connector') continue;
    for (const type of [...fast(3).slice(0, 2), ...fast(6).slice(0, 1)]) {
      const m = b.attach(type, f);
      if (!m) continue;
      if (lines() >= 3 && b.portsOf(m.uid).some((q) => exits.slice(0, 6).some((e) => !!b.attach(e.id, q)))) return;
      b.truncate(n);
    }
  }
}

export function placeSteps(b: Builder, rounds = 24) {
  let cur = reboard(b.mods, b.site);
  let now = cost(cur);
  let added = 0;
  // une ligne de vitesse ne se coupe pas pour une marche
  const line = Math.min(4, readPatterns(b.mods).speedLine.modules);
  /** Endroits où rien n'a aidé : on passe au suivant. */
  const given: { x: number; z: number }[] = [];
  const hope = (q: { x: number; z: number }) => !given.some((g) => Math.hypot(g.x - q.x, g.z - q.z) < 8);
  for (let r = 0; r < rounds; r++) {
    // l'endroit le plus gênant : la plus grande eau fermée, sinon la chute la plus éloignée d'une marche
    const pond = cur.closed.filter(hope).sort((p, q) => q.falls - p.falls)[0];
    const far = cur.falls.reduce((a, f) => (f.d < Infinity && f.d > a.d && hope(f) ? f : a), { uid: '', x: 0, z: 0, d: 0 });
    if (!pond && far.d < 14) break;
    const at = pond ?? far;
    const reach = pond ? 0 : 12;
    const near = b.mods
      .map((m, i) => ({ m, i, d: pond?.uids.includes(m.uid) ? 0 : pond && ![...(b.adj.get(m.uid) ?? [])].some((u) => pond.uids.includes(u)) ? Infinity : Math.hypot(m.x - at.x, m.z - at.z) }))
      .filter((c) => c.d <= (pond ? 99 : reach))
      .sort((p, q) => p.d - q.d);
    const tries: { w: number; run: () => (() => void) | null }[] = [];
    for (const { m, i } of near) {
      const s = spec(m.type);
      const links = b.adj.get(m.uid)!.size;
      if (m.type === 'junction' || m.type === 't-connect-sus') {
        if (links < 4) for (const t of [0, 1, 2, 3]) if (m.type === 'junction' || t) tries.push({ w: 3, run: () => swap(b, i, 't-connect-sus', t) });
      } else if (m.type === 'bend') tries.push({ w: 3, run: () => swap(b, i, 'turn-sus') });
      else if (s.L === 3 && s.ports.length === 2 && links === 2 && ['obstacle', 'entry', 'connector'].includes(s.role) && m.type !== 'base-sus' && m.type !== 'comeback-sus') {
        // on garde de préférence les modules uniques et les lignes de vitesse
        const rare = b.used.get(m.type) === 1 ? 12 : 0;
        tries.push({ w: (s.role === 'obstacle' ? 14 : 2) + rare, run: () => swap(b, i, 'base-sus') });
      }
      else if ((m.type === 'curve' || m.type === 'cornerswing') && links === 2) tries.push({ w: 14 + (b.used.get(m.type) === 1 ? 12 : 0), run: () => swap(b, i, 'turn-sus') });
      else if (s.L === 6 && s.role === 'obstacle' && s.ports.length === 2 && links === 2) {
        // un obstacle court du même public, peu employé dans ce parc
        const short = ['hop', 'sidekick', 'slope', 'bridge', 'balancebar-s'].filter((t) => b.allowed.some((q) => q.id === t)).sort((p, q) => (b.used.get(p) ?? 0) - (b.used.get(q) ?? 0))[0];
        if (short) for (const side of [1, -1] as const) tries.push({ w: 20 + (b.used.get(m.type) === 1 ? 12 : 0), run: () => split(b, i, short, side) });
      }
      if (s.role === 'connector')
        for (const f of b.portsOf(m.uid))
          tries.push({
            w: 6,
            run: () => {
              const n = b.mods.length;
              return b.attach('step', f) ? () => b.truncate(n) : null;
            },
          });
    }
    let best: { gain: number; run: () => (() => void) | null } | null = null;
    for (const t of tries.slice(0, 26)) {
      const undo = t.run();
      if (!undo) continue;
      let gain = now - cost(reboard(b.mods, b.site)) - t.w;
      if (gain > (best?.gain ?? 0) && readPatterns(b.mods).speedLine.modules < line) gain -= pond ? 25 : 60;
      undo();
      if (gain > (best?.gain ?? 0)) best = { gain, run: t.run };
    }
    if (!best || !best.run()) {
      given.push({ x: at.x, z: at.z });
      continue;
    }
    added++;
    cur = reboard(b.mods, b.site);
    now = cost(cur);
  }
  if (added) b.log.push(`${added} marche${added > 1 ? 's' : ''} de remontée ajoutée${added > 1 ? 's' : ''} là où l'on tombe à l'eau.`);
  return cur;
}
