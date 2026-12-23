import { spec } from '../catalog/modules';
import type { Audience, ModuleSpec, Placed } from '../core/types';
import { buildGraph } from '../core/graph';

/*
 * Ce que l'on apprend des vrais parcs.
 *
 * Sources relevées :
 *  - les quatre plans standards Wibit SportsPark S, M, L et XL (Wibit Business Success Handbook) ;
 *  - une photo aérienne de parc en service en Hongrie (même document, « Success stories ») ;
 *  - un parc livré par CDLD en France, photographié au drone (cdld.fr, juin 2016) ;
 *  - les parcours de piscine distribués par CDLD (FastTrack, WiggleTrack, AquaTrack, FitnessTrack, BalanceTrack) ;
 *  - les textes CDLD : quatre niveaux de parcours (débutant, intermédiaire, sportif, expert), parcours en
 *    boucle contre les bouchons, sortie pensée en même temps que le parcours.
 *
 * Schémas communs à tous ces parcs :
 *  1. un grand carrefour central (RoundAbout ou trampoline) d'où partent 2 à 4 boucles, les « pétales » ;
 *  2. des « fenêtres » entre pétales voisins : à chaque carrefour on peut continuer sans retomber à l'eau ;
 *  3. un rythme obstacle(s) puis plateforme de repos : 1 ou 2 obstacles, rarement 3, puis on souffle ;
 *  4. sur presque chaque plateforme de repos, des marches pour remonter à bord ;
 *  5. un niveau par secteur : on choisit son parcours, les modules hauts sont vers l'extérieur ;
 *  6. des lignes de vitesse : modules bas enchaînés tout droit ;
 *  7. des sorties courtes (toboggan, saut) qui partent des plateformes, à l'intérieur des boucles ou vers le large.
 *
 * Les plans sont relevés à l'œil, module par module : « . » = plateforme de repos ou virage plat.
 * Les modules non identifiables avec certitude sont omis.
 */

export interface RealPark {
  name: string;
  /** Nombre de boucles fermées. */
  loops: number;
  /** Parcours entre carrefours ; « . » = repos. */
  runs: string[];
  /** Modules en bout de bras (sorties, sauts, surveillance). */
  spurs: string[];
}

export const REAL_PARKS: RealPark[] = [
  {
    name: 'SportsPark S',
    loops: 2,
    runs: ['. dome . springboard . . logroll target .', '. monkeybars . actiontower-xxl . . hop slide peak .'],
    spurs: ['slope', 'takeoff'],
  },
  {
    name: 'SportsPark M',
    loops: 3,
    runs: ['. peak . springboard . . hop . spin .', '. monkeybars . actiontower-xxl . . dipbars . quarterpipe .', '. dome . . target slide . twist . . balancebar-s .'],
    spurs: ['guardtower', 'slope', 'slope', 'actiontower-xl'],
  },
  {
    name: 'SportsPark L',
    loops: 5,
    runs: [
      '. monkeybars . springboard . . spin .',
      '. quarterpipe . actiontower-xxl . . dipbars . swing .',
      '. target balancebar-s . . bridge logroll .',
      '. plank . slide . . wigglebridge .',
      '. highroller . . dome .',
    ],
    spurs: ['guardtower', 'slope', 'targetjump', 'slope'],
  },
  {
    name: 'SportsPark XL',
    loops: 8,
    runs: [
      '. swing . . bridge . highroller .',
      '. hop . actiontower-xxl . monkeybars .',
      '. balancebar-s . springboard . quarterpipe .',
      '. peak . . logroll .',
      '. dipbars . . wigglebridge .',
      '. slide spin . . bridge twist .',
      '. dome target . . hurdle .',
      '. plank . . balancebeam .',
    ],
    spurs: ['guardtower', 'actiontower-xl', 'targetjump', 'slope', 'slope'],
  },
  {
    name: 'Parc en service, Hongrie',
    loops: 5,
    runs: [
      '. slide hurdle . cliff . . monkeybars .',
      '. balancebeam . trampoline-4 . dome .',
      '. bridge hop . v-connect . swing .',
      '. target . . bridge . slide .',
      '. balancebeam . wigglebridge .',
      '. hurdle . . v-connect .',
    ],
    spurs: ['guardtower', 'slope', 'cliff', 'flip'],
  },
  {
    name: 'Parc livré par CDLD, France (2016)',
    loops: 3,
    runs: ['. slide . bridge . v-connect .', '. swing . actiontower-xl . v-connect .', '. cliff . v-connect .', '. slide . monkeybars .'],
    spurs: ['guardtower', 'actiontower-xl', 'flip', 'takeoff'],
  },
];

/** Parcours de piscine distribués par CDLD : enchaînements courts, bas, qui finissent par un saut ou une glissade. */
export const REAL_TRACKS: Record<string, string[]> = {
  FastTrack: ['wigglebridge', 'hurdle'],
  WiggleTrack: ['wigglebridge'],
  AquaDuel: ['balancebeam', 'slope'],
  AquaTrack: ['hurdle', 'bridge', 'slope'],
  FitnessTrack: ['balancebeam', 'bridge', 'slope'],
  BalanceTrack: ['balancebar-s', 'zigzag', 'targetjump'],
};

// ---------------------------------------------------------------- apprentissage

export interface Learned {
  /** Part de chaque module dans les parcs relevés, 1 = moyenne. */
  share: Map<string, number>;
  /** Nombre de fois où b suit a (ou a suit b) sans repos entre les deux. */
  pairs: Map<string, number>;
  /** Probabilité de poser une plateforme de repos après k obstacles d'affilée. */
  rest: number[];
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function learn(): Learned {
  const count = new Map<string, number>();
  const pairs = new Map<string, number>();
  const runLengths: number[] = [];
  const seqs = [...REAL_PARKS.flatMap((p) => p.runs), ...Object.values(REAL_TRACKS).map((t) => t.join(' '))];
  for (const seq of seqs) {
    let run: string[] = [];
    const close = () => {
      if (run.length) runLengths.push(run.length);
      run = [];
    };
    for (const id of seq.split(' ')) {
      if (id === '.') {
        close();
        continue;
      }
      count.set(id, (count.get(id) ?? 0) + 1);
      if (run.length) {
        const k = pairKey(run[run.length - 1], id);
        pairs.set(k, (pairs.get(k) ?? 0) + 1);
      }
      run.push(id);
    }
    close();
  }
  const mean = [...count.values()].reduce((a, n) => a + n, 0) / count.size;
  const share = new Map([...count].map(([id, n]) => [id, n / mean]));
  // P(repos après k obstacles) = séries de longueur k / séries de longueur ≥ k
  const rest = [0];
  for (let k = 1; k <= 4; k++) {
    const atLeast = runLengths.filter((n) => n >= k).length;
    rest.push(atLeast ? runLengths.filter((n) => n === k).length / atLeast : 1);
  }
  return { share, pairs, rest };
}

export const LEARNED = learn();

/** Module courant dans les vrais parcs : jusqu'à ×1,8 ; jamais vu : ×0,6 (il reste possible). */
export function learnedWeight(id: string, prev?: string): number {
  const s = LEARNED.share.get(id);
  const base = s === undefined ? 0.6 : Math.min(1.8, 0.8 + 0.4 * s);
  return prev && LEARNED.pairs.has(pairKey(prev, id)) ? base * 1.6 : base;
}

/** Faut-il une plateforme de repos après `run` obstacles ? */
export function wantsRest(run: number, zone: Zone | null, rnd: number): boolean {
  if (run <= 0) return false;
  // ligne de vitesse : on enchaîne au moins trois modules bas avant de souffler
  if (zone === 'vitesse') return run >= 3;
  return rnd < (LEARNED.rest[Math.min(run, LEARNED.rest.length - 1)] ?? 1);
}

// ---------------------------------------------------------------- zones

/** Secteurs d'un parc : les quatre niveaux CDLD / Wibit, plus la ligne de vitesse. */
export type Zone = 'detente' | 'vitesse' | 'equilibre' | 'escalade' | 'sensations';

export const ZONES: Record<Zone, { label: string; level: number; note: string; ids: string[] }> = {
  detente: {
    label: 'Détente',
    level: 1,
    note: 'modules bas et larges, pour les débutants et les familles',
    ids: ['target', 'dome', 'trampoline-2', 'slide', 'hop', 'triplejump', 'v-connect', 'hurdle', 'bridge'],
  },
  vitesse: {
    label: 'Ligne de vitesse',
    level: 2,
    note: 'modules bas enchaînés tout droit, pour courir et se chronométrer',
    ids: ['hurdle', 'wigglebridge', 'quickjump', 'quickjump-l', 'v-connect', 'powerhurdle', 'hop', 'balancebar-s', 'zigzag'],
  },
  equilibre: {
    label: 'Équilibre',
    level: 2,
    note: 'poutres, planches et modules instables',
    ids: ['balancebeam', 'balancebar-s', 'balancebar-l', 'plank', 'wiggleboard', 'wigglebridge', 'logroll', 'twist', 'zigzag'],
  },
  escalade: {
    label: "Parcours d'obstacles",
    level: 3,
    note: 'grimper, franchir, se suspendre',
    ids: ['cliff', 'bridge', 'dipbars', 'quarterpipe', 'levelpass', 'highroller', 'swing', 'monkeybars', 'ledge', 'flip', 'matchball', 'actiontower-xl', 'targetjump'],
  },
  sensations: {
    label: 'Sensations',
    level: 4,
    note: 'modules hauts et physiques, pour les plus à l’aise',
    ids: ['actiontower-xxl', 'actiontower-xl', 'peak', 'spin', 'monkeybars', 'highbars', 'ledge', 'overclimb', 'battlelogs', 'gapjump', 'hangshake', 'swing', 'levelpass'],
  },
};

const ORDER: Record<Audience, Zone[]> = {
  kids: ['detente', 'vitesse', 'equilibre', 'detente'],
  family: ['detente', 'vitesse', 'equilibre', 'escalade'],
  mixed: ['detente', 'vitesse', 'equilibre', 'escalade', 'sensations'],
  sport: ['vitesse', 'equilibre', 'escalade', 'sensations', 'escalade'],
};

/** Zones d'un parc, de la plus facile (près de l'accès) à la plus relevée (vers le large). */
export function zoneOrder(audience: Audience, intensity: number): Zone[] {
  const z = [...(ORDER[audience] ?? ORDER.mixed)];
  if (intensity <= 2) return z.filter((k) => ZONES[k].level <= 3).length ? z.filter((k) => ZONES[k].level <= 3) : z;
  return z;
}

/** Affinité d'un module avec une zone. */
export function zoneFit(zone: Zone | null, s: ModuleSpec): number {
  if (!zone) return 1;
  if (ZONES[zone].ids.includes(s.id)) return 6;
  // hors zone : possible en dépannage, sauf un module haut sur une ligne de vitesse ou en zone détente
  if ((zone === 'vitesse' || zone === 'detente') && (s.H > 1.4 || s.diff >= 3)) return 0.04;
  return 0.5;
}

// ---------------------------------------------------------------- lecture d'un parc

export interface ParkPatterns {
  /** Longueur moyenne et maximale des séries d'obstacles sans repos. */
  meanRun: number;
  maxRun: number;
  /** Plus longue ligne de vitesse (modules bas alignés, à la suite), en modules et en mètres. */
  speedLine: { modules: number; length: number };
  /** Zones présentes (au moins deux modules caractéristiques). */
  zones: Zone[];
  /** Plateformes de repos, et parmi elles celles où l'on peut remonter à bord. */
  rests: number;
  reboard: number;
  /** Sorties à l'eau (toboggans, sauts, départs). */
  exits: number;
  /** Présence d'un grand carrefour (4 connexions, 6 m) relié à au moins trois modules. */
  hub: boolean;
}

const isObstacle = (s: ModuleSpec) => s.role === 'obstacle' || s.role === 'tower';
/** Plateforme de repos : connecteur, ou Base posée au milieu d'un parcours (les SportsPark en ont). */
const isRest = (m: Placed) => spec(m.type).role === 'connector' || m.type === 'base-sus' || m.type === 'base';
const FAST = new Set(ZONES.vitesse.ids);

export function readPatterns(modules: Placed[]): ParkPatterns {
  const { adj } = buildGraph(modules);
  const byId = new Map(modules.map((m) => [m.uid, m]));
  const nb = (uid: string) => [...(adj.get(uid) ?? [])].map((u) => byId.get(u)!);
  const group = (keep: (m: Placed) => boolean, link: (a: Placed, b: Placed) => boolean): Placed[][] => {
    const seen = new Set<string>();
    const out: Placed[][] = [];
    for (const m of modules) {
      if (seen.has(m.uid) || !keep(m)) continue;
      const g: Placed[] = [];
      const st = [m];
      seen.add(m.uid);
      while (st.length) {
        const u = st.pop()!;
        g.push(u);
        for (const v of nb(u.uid))
          if (!seen.has(v.uid) && keep(v) && link(u, v)) {
            seen.add(v.uid);
            st.push(v);
          }
      }
      out.push(g);
    }
    return out;
  };
  const runs = group((m) => isObstacle(spec(m.type)), () => true).map((g) => g.length);
  const parallel = (a: Placed, b: Placed) => Math.abs(Math.sin(a.rot - b.rot)) < 0.05 && Math.abs((b.x - a.x) * Math.sin(a.rot) + (b.z - a.z) * Math.cos(a.rot)) < 0.3;
  let speedLine = { modules: 0, length: 0 };
  // les plateformes plates traversées tout droit ne coupent pas une ligne de vitesse
  const flat = (m: Placed) => isRest(m) && spec(m.type).H <= 0.3 && spec(m.type).L <= 3;
  for (const g of group((m) => FAST.has(m.type) || flat(m), (a, b) => alongX(a, b) && (flat(a) || flat(b) || parallel(a, b)))) {
    const fast = g.filter((m) => FAST.has(m.type));
    const length = fast.reduce((a, m) => a + spec(m.type).L, 0);
    if (fast.length > speedLine.modules || (fast.length === speedLine.modules && length > speedLine.length)) speedLine = { modules: fast.length, length };
  }
  const zones = (Object.keys(ZONES) as Zone[]).filter((z) => modules.filter((m) => ZONES[z].ids.includes(m.type)).length >= 2);
  const restMods = modules.filter((m) => isRest(m) && spec(m.type).H <= 1.2);
  const reboard = restMods.filter((m) => spec(m.type).stepUp || nb(m.uid).some((v) => spec(v.type).stepUp)).length;
  return {
    meanRun: runs.length ? runs.reduce((a, n) => a + n, 0) / runs.length : 0,
    maxRun: runs.length ? Math.max(...runs) : 0,
    speedLine,
    zones,
    rests: restMods.length,
    reboard,
    exits: modules.filter((m) => spec(m.type).role === 'terminal').length,
    hub: modules.some((m) => (m.type === 'roundabout' || m.type === 'trampoline-4') && nb(m.uid).length >= 3),
  };
}

/** Modules reliés et alignés (même axe horizontal ou vertical du plan). */
function alongX(a: Placed, b: Placed): boolean {
  const dx = Math.abs(a.x - b.x),
    dz = Math.abs(a.z - b.z);
  const ref = FAST.has(a.type) ? a : b;
  const c = Math.abs(Math.cos(ref.rot)),
    s = Math.abs(Math.sin(ref.rot));
  // écart perpendiculaire à l'axe du module rapide
  return Math.abs(dx * s - dz * c) < 0.3;
}

/** Ressemblance avec les vrais parcs, 0 à 100 : rythme, lignes de vitesse, zones, remontées, sorties, carrefour. */
export function realism(modules: Placed[]): number {
  if (modules.length < 6) return 0;
  const p = readPatterns(modules);
  const near = (v: number, lo: number, hi: number, tol: number) => (v >= lo && v <= hi ? 1 : Math.max(0, 1 - Math.min(Math.abs(v - lo), Math.abs(v - hi)) / tol));
  let s = 0;
  s += 25 * near(p.meanRun, 1, 1.9, 1.5) * (p.maxRun > 4 ? 0.5 : 1);
  s += 20 * Math.min(1, p.speedLine.modules / 3);
  s += 20 * Math.min(1, p.zones.length / 4);
  s += 15 * (p.rests ? Math.min(1, p.reboard / p.rests / 0.4) : 0);
  s += 10 * Math.min(1, p.exits / 3);
  s += 10 * (p.hub ? 1 : 0);
  return Math.round(s);
}
