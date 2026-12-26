import { MODULES, spec } from '../catalog/modules';
import { computeAnchors, type Anchor } from '../core/anchors';
import { buildGraph } from '../core/graph';
import { makeRng, hashSeed } from './rng';
import { parkScore } from '../core/score';
import { coverage } from '../core/surveillance';
import type { ModuleSpec, Placed, Project, Vec2 } from '../core/types';
import { AUDIENCE_LIMITS, computeStats, validate } from '../rules/validate';
import { ACCESSORY_FACTOR, addToPark, DEFAULT_PARAMS, extendPark, generatePark, type GenParams } from './generator';

/*
 * Atelier : réaménager un parc existant. Trois demandes possibles : les mêmes modules autrement, un budget en
 * plus, ou des modules précis à intégrer. Chaque proposition garde une part plus ou moins grande du parc en
 * place (moins on déplace, moins il y a d'ancres à reprendre), et se compare au parc de départ.
 */

export type Counts = Record<string, number>;
export type Ask = { kind: 'same' } | { kind: 'budget'; budget: number } | { kind: 'modules'; modules: Counts };

export interface AnchorWork {
  before: number;
  after: number;
  /** Ancres qui restent où elles sont. */
  kept: number;
  moved: number;
  added: number;
  removed: number;
  /** Interventions sous l'eau : déplacées, ajoutées et retirées. */
  rework: number;
  /** Où poser les ancres déplacées et ajoutées. */
  redo: Vec2[];
  /** Ancres du nouveau parc qui restent où elles sont. */
  stay: Vec2[];
}

/** Ce qui compte pour comparer deux parcs. */
export interface Figures {
  modules: number;
  capacity: number;
  score: number;
  loops: number;
  steps: number;
  /** Part du parc visible depuis les postes de surveillance (0 à 1). */
  watched: number;
  issues: number;
  errors: number;
}

export type State = 'kept' | 'moved' | 'new';

export interface Rework {
  title: string;
  why: string;
  modules: Placed[];
  /** Sort de chaque module du nouveau parc, par identifiant. */
  state: Map<string, State>;
  count: Record<State, number>;
  /** Modules nouveaux posés à part, sans connexion au parc. */
  apart: number;
  /** Modules achetés, et modules du parc de départ qui restent au stock. */
  bought: Counts;
  spare: Counts;
  /** Modules demandés qui n'ont pas trouvé leur place. */
  missing: Counts;
  /** Achat HT, produits à prévoir compris. */
  cost: number;
  anchors: AnchorWork;
  before: Figures;
  after: Figures;
}

type Draft = Omit<Rework, 'title' | 'why'>;

export const countTypes = (mods: Placed[]): Counts => mods.reduce<Counts>((a, m) => ((a[m.type] = (a[m.type] ?? 0) + 1), a), {});
export const sum = (c: Counts) => Object.values(c).reduce((a, n) => a + n, 0);
const add = (a: Counts, b: Counts): Counts => {
  const out = { ...a };
  for (const [k, n] of Object.entries(b)) out[k] = (out[k] ?? 0) + n;
  return out;
};
const minus = (a: Counts, b: Counts): Counts => Object.fromEntries(Object.entries(a).flatMap(([k, n]) => (n > (b[k] ?? 0) ? [[k, n - (b[k] ?? 0)]] : [])));

export function figures(project: Project): Figures {
  const graph = buildGraph(project.modules);
  const st = computeStats(project, graph);
  const issues = validate(project, graph);
  return {
    modules: st.modules,
    capacity: st.capacity,
    score: parkScore(project, st, issues).total,
    loops: st.loops,
    steps: st.steps,
    watched: coverage(project.modules).ratio,
    issues: issues.filter((i) => i.level !== 'info').length,
    errors: issues.filter((i) => i.level === 'error').length,
  };
}

/** Une ancre posée à moins de cette distance du nouveau point convient encore : le câble se règle. */
export const ANCHOR_SLACK = 1.5;

/** Ancres à reprendre pour passer d'un parc à l'autre : appariées à la plus proche, une seule fois chacune. */
export function anchorWork(before: Pick<Anchor, 'x' | 'z'>[], after: Pick<Anchor, 'x' | 'z'>[]): AnchorWork {
  const pairs = before
    .flatMap((a, i) => after.map((b, j) => ({ i, j, d: Math.hypot(a.x - b.x, a.z - b.z) })))
    .filter((p) => p.d <= ANCHOR_SLACK)
    .sort((p, q) => p.d - q.d);
  const A = new Set<number>(),
    B = new Set<number>();
  for (const { i, j } of pairs) if (!A.has(i) && !B.has(j)) A.add(i), B.add(j);
  const kept = A.size;
  const moved = Math.min(before.length, after.length) - kept;
  const added = Math.max(0, after.length - before.length);
  const removed = Math.max(0, before.length - after.length);
  return { before: before.length, after: after.length, kept, moved, added, removed, rework: moved + added + removed, redo: after.filter((_, j) => !B.has(j)).map(({ x, z }) => ({ x, z })), stay: after.filter((_, j) => B.has(j)).map(({ x, z }) => ({ x, z })) };
}

/** Modules que l'on peut intégrer à ce parc : assez de fond, adaptés à son public. */
export function fitting(project: Project): ModuleSpec[] {
  const { site, audience } = project;
  const lim = AUDIENCE_LIMITS[audience];
  return MODULES.filter((s) => !s.disabled && s.depth <= site.depth && !(site.kind === 'pool' && s.category === 'watch') && (s.role === 'watch' || (s.H <= lim.maxH && s.diff <= lim.maxDiff)));
}

/** De quoi parle un changement (sert à choisir son image). */
export type Topic = 'places' | 'money' | 'modules' | 'score' | 'loops' | 'steps' | 'watch' | 'check' | 'stock';
export interface Change {
  topic: Topic;
  good: boolean;
  text: string;
}
const pl = (n: number) => (n > 1 ? 's' : '');
const list = (c: Counts) => Object.entries(c).map(([id, n]) => (n > 1 ? `${n} × ${spec(id).name}` : spec(id).name)).join(', ');

/** Ce que l'on gagne et ce que l'on perd, en clair. `season` : recettes d'une saison pour un nombre de places. */
export function changes(r: Rework, season: (capacity: number) => number, eur: (n: number) => string): Change[] {
  const { before: a, after: b } = r;
  const out: Change[] = [];
  const line = (topic: Topic, d: number, text: (n: number, more: boolean) => string) => d && out.push({ topic, good: d > 0, text: text(Math.abs(d), d > 0) });
  line('places', b.capacity - a.capacity, (n, more) => `${n} place${pl(n)} ${more ? 'de plus' : 'de moins'} (${a.capacity} → ${b.capacity})`);
  line('money', season(b.capacity) - season(a.capacity), (n, more) => `${eur(n)} de recettes ${more ? 'en plus' : 'en moins'} par saison`);
  if (r.count.new) out.push({ topic: 'modules', good: true, text: `${r.count.new} module${pl(r.count.new)} à découvrir pour vos habitués` });
  else if (r.count.moved) out.push({ topic: 'modules', good: true, text: `Un parcours renouvelé : ${r.count.moved} module${pl(r.count.moved)} change${r.count.moved > 1 ? 'nt' : ''} de place` });
  line('score', b.score - a.score, (n, more) => `Note du parc : ${more ? '+' : '−'}${n} point${pl(n)} (${a.score} → ${b.score} sur 100)`);
  line('loops', b.loops - a.loops, (n, more) => `${n} boucle${pl(n)} ${more ? 'de plus' : 'de moins'} pour circuler`);
  line('steps', b.steps - a.steps, (n, more) => `${n} marche${pl(n)} de remontée ${more ? 'de plus' : 'de moins'}`);
  const [p, q] = [Math.round(a.watched * 100), Math.round(b.watched * 100)];
  if (Math.abs(q - p) >= 2) out.push({ topic: 'watch', good: q > p, text: `Surveillance : ${p} % → ${q} % du parc visible depuis les postes` });
  line('check', a.issues - b.issues, (n, more) => `${n} point${pl(n)} à revoir ${more ? 'de moins' : 'de plus'} au bilan`);
  if (sum(r.missing)) out.push({ topic: 'stock', good: false, text: `Sans place ici : ${list(r.missing)}` });
  if (sum(r.spare)) out.push({ topic: 'stock', good: false, text: `${sum(r.spare)} module${pl(sum(r.spare))} reste${sum(r.spare) > 1 ? 'nt' : ''} au stock : ${list(r.spare)}` });
  return out;
}

/** Compare un parc proposé au parc de départ. */
export function compare(from: Project, to: Placed[], base: { figures: Figures; anchors: Anchor[] }, wanted: Counts = {}): Draft {
  const had = countTypes(from.modules);
  const has = countTypes(to);
  const free = [...from.modules];
  const state = new Map<string, State>();
  // un module n'a pas bougé si le même type est au même endroit, dans le même sens
  for (const m of to) {
    const i = free.findIndex((o) => o.type === m.type && Math.hypot(o.x - m.x, o.z - m.z) < 0.2 && Math.cos(o.rot - m.rot) > 0.99);
    if (i < 0) continue;
    free.splice(i, 1);
    state.set(m.uid, 'kept');
  }
  const left = countTypes(free);
  for (const m of to) {
    if (state.has(m.uid)) continue;
    const own = (left[m.type] ?? 0) > 0;
    if (own) left[m.type]--;
    state.set(m.uid, own ? 'moved' : 'new');
  }
  const count = { kept: 0, moved: 0, new: 0 };
  for (const s of state.values()) count[s]++;
  const bought = minus(has, had);
  const project = { ...from, modules: to };
  const { adj } = buildGraph(to);
  return {
    apart: to.filter((m) => state.get(m.uid) === 'new' && !adj.get(m.uid)?.size).length,
    modules: to,
    state,
    count,
    bought,
    spare: minus(had, has),
    missing: minus(wanted, bought),
    cost: Math.round(Object.entries(bought).reduce((a, [id, n]) => a + n * spec(id).price, 0) * ACCESSORY_FACTOR),
    anchors: anchorWork(base.anchors, computeAnchors(to, from.site)),
    before: base.figures,
    after: figures(project),
  };
}

/** Cœur du parc : la part `keep` des modules la plus proche de l'accès, d'un seul tenant. Le reste est à reposer. */
export function coreOf(mods: Placed[], keep: number, seed: string): Placed[] {
  const rng = makeRng(hashSeed(seed));
  const { adj } = buildGraph(mods);
  const byUid = new Map(mods.map((m) => [m.uid, m]));
  const joined = mods.filter((m) => adj.get(m.uid)?.size);
  const start = joined.filter((m) => spec(m.type).role === 'entry').sort((a, b) => b.z - a.z)[0] ?? joined[0];
  if (!start) return mods;
  const seen = new Set([start.uid]);
  const edge = [start.uid];
  const want = Math.max(1, Math.round(joined.length * keep));
  while (edge.length && seen.size < want) {
    // de proche en proche, avec un peu de hasard : deux tirages n'ouvrent pas les mêmes branches
    const u = edge.splice(rng.next() < 0.7 ? 0 : rng.int(0, edge.length - 1), 1)[0];
    for (const v of adj.get(u) ?? []) if (!seen.has(v) && seen.size < want) seen.add(v), edge.push(v);
  }
  // les postes de surveillance et les modules posés à part ne bougent pas
  return mods.filter((m) => seen.has(m.uid) || !adj.get(m.uid)?.size || spec(byUid.get(m.uid)!.type).role === 'watch');
}

/** Gabarit d'un module : deux modules de même gabarit se remplacent sans rien déplacer autour. */
const gauge = (id: string) => {
  const s = spec(id);
  return ['obstacle', 'tower'].includes(s.role) && s.ports.length >= 2 ? `${s.L}|${s.W}|${s.anchors}|${s.ports.map((p) => [p.x, p.z, p.dx, p.dz].map((v) => v.toFixed(2))).sort().join(';')}` : '';
};

/** Le tracé ne change pas : les obstacles de même gabarit échangent leurs places. */
export function swapPlaces(mods: Placed[], seed: string): Placed[] | null {
  const rng = makeRng(hashSeed(seed));
  const groups = new Map<string, number[]>();
  mods.forEach((m, i) => {
    const g = gauge(m.type);
    if (g) groups.set(g, [...(groups.get(g) ?? []), i]);
  });
  const out = [...mods];
  let changed = 0;
  for (const at of groups.values()) {
    const types = at.map((i) => mods[i].type);
    for (let i = types.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [types[i], types[j]] = [types[j], types[i]];
    }
    at.forEach((i, k) => {
      if (types[k] !== mods[i].type) changed++;
      out[i] = { ...mods[i], type: types[k] };
    });
  }
  return changed >= 2 ? out : null;
}

interface Plan {
  title: string | ((r: Draft) => string);
  why: string | ((r: Draft) => string);
  /** Plusieurs tirages, dont on garde le meilleur. */
  tries: number;
  make: (seed: string) => Placed[] | null;
}

function plansFor(project: Project, ask: Ask): Plan[] {
  const { site, modules } = project;
  const own = countTypes(modules);
  const extra = ask.kind === 'modules' ? ask.modules : {};
  const budget = ask.kind === 'budget' ? ask.budget : 0;
  const capacity = Math.max(20, computeStats(project).capacity);
  const params = (seed: string, more: Partial<GenParams> = {}): GenParams => ({ ...DEFAULT_PARAMS, audience: project.audience, capacity, budget, seed, start: site.start, ...more });

  /** Second passage : les modules restés au stock cherchent encore une place, sans rien acheter. */
  const finish = (mods: Placed[], stock: Counts, seed: string) => {
    const left = minus(stock, countTypes(mods));
    const r = sum(left) ? extendPark(site, mods, params(seed, { stock: left, budget: 0 }), 3) : null;
    return r ? [...mods, ...r.modules] : mods;
  };
  /** Une partie du parc reste en place, le reste est reposé (avec les achats éventuels). */
  const partial = (keep: number) => (seed: string) => {
    const core = coreOf(modules, keep, seed);
    const stock = add(minus(own, countTypes(core)), extra);
    if (!sum(stock) && !budget) return null;
    const r = extendPark(site, core, params(seed, { stock }), 4);
    return r && finish([...core, ...r.modules], add(own, extra), seed);
  };
  const whole = (network: boolean) => (seed: string) => {
    const stock = add(own, extra);
    const r = generatePark(site, params(seed, { stock, capacity: budget || sum(extra) ? 2000 : capacity, network }), 6);
    return r.modules.length ? finish(r.modules, stock, seed) : null;
  };
  const extend = (more: Partial<GenParams>) => (seed: string) => {
    // parc bien bouclé : marches et fins de parcours occupent les connexions. Certains tirages en décrochent une ou
    // deux et les reposent ailleurs, pour que les achats prolongent vraiment le parc au lieu de flotter à côté.
    const rng = makeRng(hashSeed(seed));
    const { adj } = buildGraph(modules);
    const ends = modules.filter((m) => adj.get(m.uid)?.size === 1 && ['terminal', 'access'].includes(spec(m.type).role));
    const off = new Set<string>();
    for (let n = Number(seed.split('-').pop()) % 3; n > 0 && off.size < ends.length; n--) off.add(rng.pick(ends.filter((m) => !off.has(m.uid))).uid);
    const kept = modules.filter((m) => !off.has(m.uid));
    const r = extendPark(site, kept, params(seed, { ...more, ...(off.size ? { stock: countTypes(modules.filter((m) => off.has(m.uid))) } : {}) }), 5);
    if (!r) return null;
    const mods = off.size ? finish([...kept, ...r.modules], own, seed) : [...kept, ...r.modules];
    return sum(minus(own, countTypes(mods))) ? null : mods;
  };
  const stays = (r: Draft) => (r.count.moved ? `${r.count.moved} module${pl(r.count.moved)} de bout ${r.count.moved > 1 ? 'changent' : 'change'} de place pour ouvrir le passage, le reste ne bouge pas.` : 'Aucun module en place ne bouge.');
  const joins = (r: Draft) => (!r.apart ? 'Les nouveaux modules prolongent le parc.' : r.apart === r.count.new ? 'Les nouveaux modules sont posés à côté du parc, à rejoindre à la nage.' : `Les nouveaux modules prolongent le parc, sauf ${r.apart} posé${pl(r.apart)} à côté, à rejoindre à la nage.`);

  if (ask.kind === 'same')
    return [
      { title: 'Obstacles échangés', why: 'Le tracé ne change pas : les modules de même taille échangent leurs places. Un parcours renouvelé, presque sans travaux.', tries: 6, make: (seed) => swapPlaces(modules, seed) },
      { title: 'Retouche légère', why: 'Les trois quarts du parc restent en place, seules les extrémités changent.', tries: 5, make: partial(0.75) },
      { title: 'Moitié du parc repensée', why: 'Le cœur près de l’accès ne bouge pas, le large est redessiné.', tries: 5, make: partial(0.5) },
      { title: (r) => (r.after.loops ? 'Nouveau parc en boucles' : 'Nouveau parc'), why: 'Tout est repris, sur un plan entièrement neuf.', tries: 4, make: whole(true) },
      { title: 'Nouveau parcours', why: 'Tout est repris : un tracé plus direct, d’un bout à l’autre.', tries: 3, make: whole(false) },
    ];
  if (ask.kind === 'budget')
    return [
      { title: (r) => (r.count.moved ? 'On ouvre, on agrandit' : 'On garde tout, on agrandit'), why: (r) => `${stays(r)} ${joins(r)}`, tries: 6, make: extend({}) },
      { title: (r) => (r.count.moved ? 'On ouvre, plus sportif' : 'On garde tout, plus sportif'), why: (r) => `Les achats vont aux modules les plus relevés pour votre public. ${stays(r)} ${joins(r)}`, tries: 6, make: extend({ intensity: 5, bigSlide: true }) },
      { title: 'Retouche et agrandissement', why: 'Les extrémités sont redessinées pour mieux accueillir les nouveaux modules.', tries: 4, make: partial(0.75) },
      { title: 'Nouveau parc complet', why: 'Vos modules et les nouveaux, sur un plan entièrement repris.', tries: 3, make: whole(true) },
    ];
  return [
    {
      title: (r) => (r.count.kept === r.before.modules ? 'On garde tout, on raccorde' : 'On raccorde, presque rien ne bouge'),
      why: 'Chaque module choisi rejoint le parc là où il reste de la place.',
      tries: 2,
      make: (seed) => {
        let mods = modules;
        for (const [id, n] of Object.entries(extra)) {
          const r = addToPark(site, mods, params(seed), spec(id).role === 'watch' ? 'watch' : id, n);
          if (r.added) mods = [...mods.filter((m) => !r.removed.includes(m.uid)), ...r.modules];
        }
        return mods === modules ? null : mods;
      },
    },
    { title: 'Retouche légère', why: 'Les trois quarts du parc restent en place, le reste s’ouvre pour accueillir vos choix.', tries: 6, make: partial(0.75) },
    { title: 'Moitié du parc repensée', why: 'Plus de liberté pour placer vos choix, sans toucher au cœur du parc.', tries: 6, make: partial(0.5) },
    { title: 'Nouveau parc complet', why: 'Vos modules et vos choix, sur un plan entièrement repris.', tries: 4, make: whole(true) },
  ];
}

/** Les tirages d'une même idée se valent plus ou moins : on préfère un parc sain, complet, puis peu à déplacer. */
export const merit = (r: Draft) =>
  (r.after.capacity - r.before.capacity) * 0.6 + (r.after.score - r.before.score) + (Math.min(4, r.after.loops) - Math.min(4, r.before.loops)) * 3 - r.after.issues * 6 - sum(r.spare) * 3 - sum(r.missing) * 12 - r.anchors.rework * 0.15 - r.apart * 5;

/**
 * Propositions pour une demande, l'une après l'autre : l'appelant peut rafraîchir l'écran entre deux calculs.
 * Au-delà de `patience` (ms) pour une même idée, on s'en tient au meilleur tirage trouvé.
 * Un parc qui enfreint une règle de plus que le parc de départ n'est jamais proposé.
 */
export function* reworks(project: Project, ask: Ask, seed: string, patience = 3500): Generator<Rework | null> {
  const base = { figures: figures(project), anchors: computeAnchors(project.modules, project.site) };
  const wanted = ask.kind === 'modules' ? ask.modules : {};
  const seen = new Set<string>();
  for (const [i, plan] of plansFor(project, ask).entries()) {
    let best: Draft | null = null;
    const from = Date.now();
    for (let k = 0; k < plan.tries && !(best && Date.now() - from > patience); k++) {
      const made = plan.make(`${seed}-${i}-${k}`);
      yield null;
      if (!made) continue;
      const mods = made.map((m, i) => ({ ...m, uid: `r${i + 1}` }));
      const r = compare(project, mods, base, wanted);
      if (r.after.errors > base.figures.errors || r.count.moved + r.count.new === 0) continue;
      if (ask.kind === 'budget' && (!r.count.new || r.cost > ask.budget * 1.001)) continue;
      if (ask.kind === 'modules' && sum(r.missing) >= sum(wanted)) continue;
      const key = mods.map((m) => `${m.type}${m.x.toFixed(1)}${m.z.toFixed(1)}`).sort().join();
      if (seen.has(key)) continue;
      if (!best || merit(r) > merit(best)) best = r;
      yield null;
    }
    if (!best) continue;
    seen.add(best.modules.map((m) => `${m.type}${m.x.toFixed(1)}${m.z.toFixed(1)}`).sort().join());
    yield { title: typeof plan.title === 'string' ? plan.title : plan.title(best), why: typeof plan.why === 'string' ? plan.why : plan.why(best), ...best };
  }
}
