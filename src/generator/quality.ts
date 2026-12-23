import { spec } from '../catalog/modules';
import { buildGraph, type ParkGraph } from '../core/graph';
import { moduleOBB, obbCorners, obbDistance } from '../core/geometry';
import { reboard } from '../core/reboard';
import type { Issue, Placed, Project, Vec2 } from '../core/types';
import { RULES, computeStats, validate, type Stats } from '../rules/validate';
import { ZONES, readPatterns } from './patterns';

/*
 * Note de conception d'un parc, 0 à 100, telle qu'un professionnel la donnerait en regardant le plan.
 * Sert à entraîner le générateur (scripts/train) et à choisir entre ses tentatives. Le score montré au
 * client (core/score.ts) reste un jeu, plus indulgent.
 */

export interface Quality {
  total: number;
  parts: {
    /** Règles de conception respectées (20). */
    rules: number;
    /** On circule sans retomber à l'eau ni rebrousser chemin (22). */
    flow: number;
    /** Obstacles et repos alternent, sans répétition (14). */
    rhythm: number;
    /** Secteurs de niveau, ligne de vitesse et grand carrefour (12). */
    sectors: number;
    /** Modules différents (14). */
    variety: number;
    /** Parc ramassé, rien d'isolé (8). */
    shape: number;
    /** Sorties à l'eau, et marches pour remonter partout où l'on tombe (10). */
    water: number;
  };
}

/** Modules placés sur au moins une boucle : ceux que l'on atteint encore si l'on coupe l'un de leurs liens. */
export function onLoops(graph: ParkGraph, modules: Placed[]): Set<string> {
  const { adj } = graph;
  const num = new Map<string, number>(),
    low = new Map<string, number>();
  const on = new Set<string>();
  let n = 0;
  for (const m of modules) {
    if (num.has(m.uid)) continue;
    const st: { u: string; p: string | null; it: string[]; i: number }[] = [{ u: m.uid, p: null, it: [...(adj.get(m.uid) ?? [])], i: 0 }];
    num.set(m.uid, ++n);
    low.set(m.uid, n);
    while (st.length) {
      const f = st[st.length - 1];
      if (f.i < f.it.length) {
        const v = f.it[f.i++];
        if (v === f.p) continue;
        if (num.has(v)) low.set(f.u, Math.min(low.get(f.u)!, num.get(v)!));
        else {
          num.set(v, ++n);
          low.set(v, n);
          st.push({ u: v, p: f.u, it: [...(adj.get(v) ?? [])], i: 0 });
        }
        continue;
      }
      st.pop();
      if (f.p !== null) {
        low.set(f.p, Math.min(low.get(f.p)!, low.get(f.u)!));
        // le lien p–u n'est pas un pont : ses deux bouts sont sur une boucle
        if (low.get(f.u)! <= num.get(f.p)!) on.add(f.u).add(f.p);
      }
    }
  }
  return on;
}

function hullArea(pts: Vec2[]): number {
  const p = [...pts].sort((a, b) => a.x - b.x || a.z - b.z);
  const half = (list: Vec2[]) => {
    const h: Vec2[] = [];
    for (const q of list) {
      while (h.length > 1 && (h[h.length - 1].x - h[h.length - 2].x) * (q.z - h[h.length - 2].z) - (h[h.length - 1].z - h[h.length - 2].z) * (q.x - h[h.length - 2].x) <= 0) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  const h = [...half(p), ...half([...p].reverse())];
  return Math.abs(h.reduce((a, q, i) => a + q.x * h[(i + 1) % h.length].z - h[(i + 1) % h.length].x * q.z, 0)) / 2;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function parkQuality(project: Project, graph = buildGraph(project.modules), issues: Issue[] = validate(project, graph), stats: Stats = computeStats(project, graph)): Quality {
  const mods = project.modules;
  const zero = { rules: 0, flow: 0, rhythm: 0, sectors: 0, variety: 0, shape: 0, water: 0 };
  if (mods.length < 4) return { total: 0, parts: zero };
  const pool = project.site.kind === 'pool';
  const small = stats.capacity < 45;
  const walk = mods.filter((m) => ['obstacle', 'tower', 'connector'].includes(spec(m.type).role));
  const nb = (m: Placed) => [...(graph.adj.get(m.uid) ?? [])].map((u) => mods.find((q) => q.uid === u)!);
  const pat = readPatterns(mods);

  const swim = ['R16', 'R17', 'R18'];
  const errors = issues.filter((i) => i.level === 'error').length,
    warnings = issues.filter((i) => i.level === 'warning' && !swim.includes(i.rule)).length;
  const rules = errors ? 0 : Math.max(0, 20 - warnings * 5);

  // circulation : part du parc où l'on peut tourner, nombre de chemins, culs-de-sac
  // (une Base ou une Base SUS a deux raccords : en bout de chemin, elle ne mène nulle part)
  const ends = issues.filter((i) => i.rule === 'R13').length + mods.filter((m) => ['base', 'base-sus'].includes(m.type) && (graph.adj.get(m.uid)?.size ?? 0) === 1).length;
  const share = onLoops(graph, mods).size / Math.max(1, walk.length);
  const want = pool || small ? 1 : stats.capacity < 110 ? 2 : 3;
  // en bassin, un long parcours d'un seul tenant fait le même travail qu'une boucle
  const tour = pool ? 1 : 0.6 * clamp01(share / 0.6) + 0.4 * clamp01(stats.loops / want);
  const access = clamp01(stats.accesses / Math.max(1, Math.ceil(stats.capacity / RULES.usersPerAccess)));
  const flow = 15 * tour + 4 * access + 3 * clamp01(1 - ends / 2);

  // rythme : 1 à 2 obstacles puis un repos, jamais deux fois le même module à la suite
  let twins = 0;
  for (const m of walk) for (const q of nb(m)) if (q.type === m.type && !['junction', 't-connect-sus'].includes(m.type)) twins += 0.5;
  const rhythm = 14 * clamp01(1 - Math.max(0, 1 - pat.meanRun) - Math.max(0, pat.meanRun - 1.9) / 1.5) * (pat.maxRun > 4 ? 0.5 : 1) * clamp01(1 - twins / 4);

  const zones = pool || small ? 2 : project.audience === 'kids' ? 3 : 4;
  // grand carrefour (RoundAbout, Trampoline 4) : le cœur des plans SportsPark, dès que la place le permet
  const hub = pat.hub || pool || stats.capacity < 80 ? 1 : 0;
  const sectors = 4 * clamp01(pat.speedLine.modules / (small ? 2 : 3)) + 4 * clamp01(pat.zones.length / zones) + 4 * hub;

  const fun = mods.filter((m) => !['connector', 'watch', 'entry'].includes(spec(m.type).role));
  const kinds = new Set(fun.map((m) => m.type)).size;
  const top = Math.max(0, ...[...new Set(fun.map((m) => m.type))].map((t) => fun.filter((m) => m.type === t).length));
  // au-delà d'un exemplaire sur six (et de deux), un module devient envahissant
  const variety = 14 * clamp01(kinds / Math.min(22, Math.max(5, fun.length * 0.72))) * clamp01(1 - Math.max(0, top - Math.max(2, fun.length / 6)) * 0.12);

  // compacité : emprise des modules rapportée à leur enveloppe, et distance du module le plus isolé
  const obbs = mods.map((m) => moduleOBB(m, spec(m.type)));
  const fill = mods.reduce((a, m) => a + spec(m.type).L * spec(m.type).W, 0) / Math.max(1, hullArea(obbs.flatMap((o) => obbCorners(o))));
  let lone = 0;
  mods.forEach((m, i) => {
    if (graph.adj.get(m.uid)?.size) return;
    lone = Math.max(lone, Math.min(...obbs.map((o, j) => (i === j ? Infinity : obbDistance(obbs[i], o)))));
  });
  const shape = 8 * clamp01(fill / (pool ? 0.35 : 0.24)) * clamp01(1 - Math.max(0, lone - 10) / 15);

  const slides = mods.some((m) => spec(m.type).zones.some((z) => z.kind === 'slide'));
  // remonter à bord : jamais d'eau fermée sans marche, et une marche à quelques brasses partout
  const r = reboard(mods, project.site);
  const back = clamp01(1 - r.trapped * 5) * (0.6 * clamp01(1 - (r.mean - 7) / 10) + 0.4 * clamp01(1 - (r.worst - 15) / 20));
  const water = 2.5 * clamp01(pat.exits / Math.max(1, Math.min(4, stats.capacity / 40))) + 1.5 * (slides ? 1 : 0) + 6 * back;

  const parts = { rules, flow, rhythm, sectors, variety, shape, water };
  const total = errors ? 0 : Object.values(parts).reduce((a, v) => a + v, 0);
  return { total: Math.round(total * 10) / 10, parts };
}

/** Secteurs couverts, pour les fiches de la base. */
export const zoneNames = (modules: Placed[]) => readPatterns(modules).zones.map((z) => ZONES[z].label);
