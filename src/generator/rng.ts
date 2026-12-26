/** Générateur pseudo-aléatoire déterministe (mulberry32) : même graine => même parc. */
export interface Rng {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(arr: readonly T[]): T;
  shuffle<T>(arr: T[]): T[];
  /** Ordre aléatoire pondéré (tirage sans remise). */
  weightedOrder<T>(items: { item: T; w: number }[]): T[];
}

export function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    },
    weightedOrder: (items) => {
      // Efraimidis–Spirakis : clé = u^(1/w)
      return items
        .filter((i) => i.w > 0)
        .map((i) => ({ i, k: Math.pow(next(), 1 / i.w) }))
        .sort((x, y) => y.k - x.k)
        .map((x) => x.i.item);
    },
  };
  return rng;
}

/** Noms donnés aux parcs proposés, selon le mot du tirage. */
const NAMES: Record<string, string[]> = {
  lagon: ['Lagon bleu', 'Grand lagon', 'Lagon des îles'],
  vague: ['Belle vague', 'Vague d’été', 'La grande vague'],
  corail: ['Baie de corail', 'Jardin de corail', 'Corail vif'],
  dune: ['Dune blanche', 'Plage des dunes', 'Dune bleue'],
  rivage: ['Beau rivage', 'Rivage d’or', 'Rivage bleu'],
  atoll: ['Atoll secret', 'Petit atoll', 'Atoll du large'],
  ressac: ['Baie du ressac', 'Ressac', 'Pointe du ressac'],
  marée: ['Marée haute', 'Marée d’été', 'Grande marée'],
  embrun: ['Les embruns', 'Embruns du large', 'Baie des embruns'],
  galet: ['Plage des galets', 'Galet bleu', 'Pointe des galets'],
  crique: ['Crique bleue', 'Crique secrète', 'Belle crique'],
  récif: ['Récif bleu', 'Grand récif', 'Récif des îles'],
};
/** Nom lisible d'un parc généré : « galet-5205 » donne « Galet bleu ». */
export function parkName(seed: string): string {
  const [word, n] = seed.split('-');
  const list = NAMES[word];
  return list ? list[Number(n) % list.length || 0] : `Parc ${seed}`;
}

export function randomSeed(): string {
  const words = Object.keys(NAMES);
  const w = words[Math.floor(Math.random() * words.length)];
  return `${w}-${Math.floor(Math.random() * 9000 + 1000)}`;
}
