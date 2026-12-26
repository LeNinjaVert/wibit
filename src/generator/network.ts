import { spec } from '../catalog/modules';
import type { Vec2 } from '../core/types';
import type { Builder, OpenPort } from './generator';
import { step, straights } from './shapes';

/*
 * Parcs « en réseau », comme les vrais parcs aquatiques (Wibit Infinity Loops / RouteFinder, parcs
 * « Circuit » et « Ring » des fabricants) : on peut faire le tour sans retomber à l'eau et choisir
 * entre plusieurs chemins.
 *
 * Construction : une grande boucle part de l'accès (T-Connect sur la berge) et fait le tour avec des
 * virages courbes. Sur deux côtés opposés, des plateformes carrefour (Junction, RoundAbout,
 * Trampoline 4) sont posées exactement face à face ; des traverses d'obstacles les relient ensuite,
 * ce qui découpe la boucle en 2 à 4 boucles côte à côte. Le port extérieur des carrefours reste libre
 * pour des branches vers le large (toboggans, tours, sauts).
 *
 * Repère local : u = le long de la berge, v = vers le large. Avec des virages 5,5 × 5,5 m identiques,
 * deux côtés opposés sont à « longueur du côté + 9 m » l'un de l'autre : une traverse entre deux
 * carrefours mesure donc toujours un multiple de 3 m.
 */

type Tok = number | { hub: string };

const r3 = (x: number) => Math.max(0, Math.round(x / 3) * 3);

/** Relie deux connexions libres alignées et face à face par une suite d'obstacles droits. */
export function bridgePorts(b: Builder, a: OpenPort, c: OpenPort): boolean {
  const t = (c.x - a.x) * a.dx + (c.z - a.z) * a.dz;
  const perp = Math.abs((c.x - a.x) * a.dz - (c.z - a.z) * a.dx);
  if (a.dx * c.dx + a.dz * c.dz > -0.99 || perp > 0.08 || t < 2.9) return false;
  const len = Math.round(t / 3) * 3;
  if (Math.abs(len - t) > 0.08) return false;
  const mark = b.mods.length;
  // chaque liaison est un secteur ; bien droite et assez longue, c'est la place idéale d'une ligne de vitesse
  const hasSpeed = b.zonesDone.some((z) => z.zone === 'vitesse' && z.from < b.mods.length);
  const zone = len >= 9 && !hasSpeed && !b.p.course ? 'vitesse' : b.nextZone();
  return b.inZone(zone, () => fillBridge(b, a, c, len, mark));
}

function fillBridge(b: Builder, a: OpenPort, c: OpenPort, len: number, mark: number): boolean {
  for (let k = 0; k < 4; k++) {
    const seq = straights(b, len);
    if (!seq) return false;
    let cur: OpenPort | null = a;
    let ok = true;
    const h = { x: a.dx, z: a.dz };
    for (const type of seq) {
      if (!cur) {
        ok = false;
        break;
      }
      const n = step(b, type, cur, h);
      if (n === undefined) {
        ok = false;
        break;
      }
      cur = n;
    }
    if (ok && !b.isFree(c)) return true;
    b.truncate(mark);
  }
  return false;
}

/** Ferme des boucles supplémentaires : paires de connexions libres alignées face à face (≤ maxLen m). */
export function linkFacing(b: Builder, maxLen = 24, maxLinks = 2): number {
  let made = 0;
  const ok = (f: OpenPort) => {
    const s = spec(b.mods.find((m) => m.uid === f.uid)!.type);
    return s.role !== 'terminal' && s.role !== 'watch' && s.role !== 'entry';
  };
  for (let guard = 0; guard < 6 && made < maxLinks; guard++) {
    const ports = b.free.filter(ok);
    let found = false;
    outer: for (let i = 0; i < ports.length; i++)
      for (let j = 0; j < ports.length; j++) {
        if (i === j || ports[i].uid === ports[j].uid) continue;
        const a = ports[i],
          c = ports[j];
        const t = (c.x - a.x) * a.dx + (c.z - a.z) * a.dz;
        if (t < 2.9 || t > maxLen) continue;
        if (bridgePorts(b, a, c)) {
          made++;
          found = true;
          break outer;
        }
      }
    if (!found) break;
  }
  if (made) b.log.push(`${made} liaison${made > 1 ? 's' : ''} ajoutée${made > 1 ? 's' : ''} entre deux parcours : boucle${made > 1 ? 's' : ''} supplémentaire${made > 1 ? 's' : ''}.`);
  return made;
}

/**
 * Réseau de `cells` boucles côte à côte depuis l'accès `op`. Renvoie la connexion à partir de laquelle
 * continuer (branche vers le large), ou null si le réseau n'a pas pu être posé (rien n'est alors posé).
 */
export function tryNetwork(b: Builder, op: OpenPort, capGoal: number): OpenPort | null {
  const corners = b.usable().filter((s) => s.loopCorner && s.L === 5.5 && s.W === 5.5 && s.diff <= b.targetDiff + 1 && s.H < 2.6).map((s) => s.id);
  const hubs = b.usable().filter((s) => s.role === 'connector' && s.ports.length === 4 && s.L === s.W && s.ports.every((p) => Math.abs(Math.abs(p.x) + Math.abs(p.z) - s.L / 2) < 0.01) && s.diff <= b.targetDiff + 1).map((s) => s.id);
  if (!corners.length || !hubs.length || !b.canUse('t-connect-sus')) return null;
  const mark = b.mods.length;
  // longueur de parcours visée pour le réseau : ~75 % de la capacité, 0,7 place par mètre
  const target = Math.max(40, (capGoal * 0.75) / 0.7);
  type Plan = { cells: number; spans: number[]; ends: [number, number]; H: number; orient: 'u' | 'v'; len: number };
  const plans: Plan[] = [];
  for (const cells of [2, 3, 4])
    for (const s of [6, 9, 12])
      for (const H of [6, 9, 12, 15])
        for (const e of [3, 6])
          for (const orient of ['v', 'u'] as const) {
            const spans = Array.from({ length: cells - 1 }, () => s);
            // côtés « porteurs » (carrefours) : e + (cells−1)·carrefour + (cells−2)·s + e ; l'autre direction : H
            const carrier = 2 * e + (cells - 1) * 3 + (cells - 2) * s;
            const len = 2 * carrier + 2 * H + 36 + (cells - 1) * (H + 6);
            plans.push({ cells, spans, ends: [e, e], H, orient, len });
          }
  const ranked = b.rng
    .shuffle(plans)
    .map((p) => ({ p, d: Math.abs(p.len - target) / target }))
    .filter((x) => x.d < (capGoal < 75 ? 0.85 : 0.45))
    .sort((x, y) => x.d - y.d)
    .slice(0, b.p.stock ? 40 : 10);
  for (const { p } of ranked) {
    b.truncate(mark);
    // variété des longueurs entre carrefours, symétrique entre les deux côtés porteurs
    const spans = p.spans.map((s) => Math.max(6, s + b.rng.pick([-3, 0, 0, 3])));
    // surtout des Junction, au plus un grand carrefour (RoundAbout, Trampoline 4) par paire de côtés
    const hubTypes: string[] = [];
    for (let i = 0; i < p.cells - 1; i++) {
      const big = hubTypes.some((h) => h !== 'junction');
      const opts = hubs.map((id) => ({ item: id, w: (id === 'junction' ? 3 : big ? 0.05 : 1.2) * b.novelty(id) }));
      hubTypes.push(b.rng.weightedOrder(opts)[0]);
    }
    const carrier: Tok[] = [p.ends[0]];
    hubTypes.forEach((h, i) => {
      carrier.push({ hub: h });
      carrier.push(i < hubTypes.length - 1 ? spans[i] : p.ends[1]);
    });
    const corner = b.rng.pick(corners);
    // côtés dans l'ordre de parcours : bas (droite du T) → droite (+v) → haut (−u) → gauche (−v) → bas (gauche du T)
    if (p.orient === 'v') {
      // carrefours en bas et en haut ; le T s'insère dans la portée du bas la plus centrale
      const mid = (carrier.length - 1) / 2;
      const idx = carrier
        .map((t, i) => (typeof t === 'number' && t >= 3 ? i : -1))
        .filter((i) => i >= 0)
        .sort((i, j) => Math.abs(i - mid) - Math.abs(j - mid))[0];
      if (idx === undefined) continue;
      const top = [...carrier].reverse();
      const s = carrier[idx] as number;
      const x = r3(b.rng.next() * (s - 3));
      const before = [...carrier.slice(0, idx), x],
        after = [s - 3 - x, ...carrier.slice(idx + 1)];
      if (!ring(b, op, after, [[p.H], top, [p.H]], before, corner)) continue;
    } else {
      // carrefours à droite et à gauche ; le bas ne porte que le T
      const Wb = Math.max(6, r3(p.H));
      const x = r3(b.rng.next() * (Wb - 3));
      if (!ring(b, op, [Wb - 3 - x], [carrier, [Wb], [...carrier].reverse()], [x], corner)) continue;
    }
    // traverses entre carrefours face à face
    const hubMods = b.mods.slice(mark).filter((m) => hubs.includes(m.type));
    let links = 0;
    for (const h of hubMods) {
      for (const a of b.portsOf(h.uid)) {
        const mate = b.free.find((c) => c.uid !== h.uid && hubMods.some((m) => m.uid === c.uid) && a.dx * c.dx + a.dz * c.dz < -0.99 && (c.x - a.x) * a.dx + (c.z - a.z) * a.dz > 2.9 && Math.abs((c.x - a.x) * a.dz - (c.z - a.z) * a.dx) < 0.08);
        if (mate && bridgePorts(b, a, mate)) links++;
      }
    }
    if (links < Math.max(1, p.cells - 2)) continue;
    b.log.push(`Réseau de ${links + 1} boucles reliées (${hubMods.length} carrefours, virages ${spec(corner).name}) : plusieurs chemins, on fait le tour sans retourner à l'eau.`);
    // ports extérieurs des carrefours : branches vers le large ; le plus éloigné de la berge d'abord
    const outs = hubMods.flatMap((m) => b.portsOf(m.uid));
    const away = (q: OpenPort) => (q.x - op.x) * op.dx + (q.z - op.z) * op.dz;
    outs.sort((x, y) => away(y) - away(x));
    for (const o of outs.slice(1)) b.branchQueue.push(o);
    return outs[0] ?? b.free.find((f) => b.mods.slice(mark).some((m) => m.uid === f.uid)) ?? null;
  }
  b.truncate(mark);
  return null;
}

/** Relie deux connexions libres perpendiculaires par deux côtés droits et un angle (« fenêtre » entre deux pétales). */
export function bridgeCorner(b: Builder, a: OpenPort, c: OpenPort): boolean {
  if (Math.abs(a.dx * c.dx + a.dz * c.dz) > 0.02) return false;
  // point de rencontre des deux axes
  const fa = (c.x - a.x) * a.dx + (c.z - a.z) * a.dz;
  const fc = (a.x - c.x) * c.dx + (a.z - c.z) * c.dz;
  if (fa < 4 || fc < 4 || fa > 34 || fc > 34) return false;
  // demi-emprise de l'angle : virage 4,5 m, grand carrefour 3 m, Junction 1,5 m
  const kinds: [string, number][] = [...b.usable().filter((s) => s.loopCorner && s.L === 5.5 && s.W === 5.5 && s.diff <= b.targetDiff + 1 && s.H < 2.6).map((s): [string, number] => [s.id, 4.5]), ['roundabout', 3], ['trampoline-4', 3], ['junction', 1.5]];
  const mult = (x: number) => x > -0.05 && Math.abs(x - Math.round(x / 3) * 3) < 0.08;
  const fit = b.rng.shuffle(kinds.filter(([id, k]) => b.canUse(id) && b.allowed.some((s) => s.id === id) && mult(fa - k) && mult(fc - k)));
  const mark = b.mods.length;
  const back = { x: -c.dx, z: -c.dz };
  for (const [id, k] of fit.slice(0, 3)) {
    for (let t = 0; t < 2; t++) {
      const go = (len: number, from: OpenPort | null, h: Vec2): OpenPort | null | undefined => {
        let cur = from;
        for (const type of straights(b, len) ?? ['?']) {
          if (!cur || type === '?') return undefined;
          const n = step(b, type, cur, h);
          if (n === undefined) return undefined;
          cur = n;
        }
        return cur;
      };
      const mid = b.inZone(b.nextZone(), () => go(Math.round((fa - k) / 3) * 3, a, { x: a.dx, z: a.dz }));
      const turned = mid ? step(b, id, mid, back) : undefined;
      if (turned !== undefined) {
        const end = b.inZone(b.nextZone(), () => go(Math.round((fc - k) / 3) * 3, turned, back));
        if (end !== undefined && !b.isFree(c)) return true;
      }
      b.truncate(mark);
    }
  }
  return false;
}

/**
 * Parc en pétales, comme les plans SportsPark S, M, L et XL : un grand carrefour, 2 ou 3 boucles autour,
 * puis des « fenêtres » qui relient les pétales voisins. Chaque côté de pétale est un secteur.
 */
export function tryFlower(b: Builder, op: OpenPort, capGoal: number): OpenPort | null {
  const corners = b.usable().filter((s) => s.loopCorner && s.L === 5.5 && s.W === 5.5 && s.diff <= b.targetDiff + 1 && s.H < 2.6).map((s) => s.id);
  const centers = ['roundabout', 'roundabout', 'trampoline-4', 'junction'].filter((id) => b.canUse(id) && b.allowed.some((s) => s.id === id));
  if (!corners.length || !centers.length || !b.canUse('t-connect-sus')) return null;
  const mark = b.mods.length;
  const zones = b.zonesDone.length;
  for (let k = 0; k < 5; k++) {
    b.truncate(mark);
    b.zonesDone.length = zones;
    // l'accès s'éloigne un peu de la berge pour laisser la place aux pétales latéraux
    let cur: OpenPort | null | undefined = op;
    const V: Vec2 = { x: op.dx, z: op.dz };
    const lead = b.inZone('detente', () => straights(b, b.rng.pick([3, 6]))) ?? [];
    for (const t of lead) cur = cur ? step(b, t, cur, V) : undefined;
    if (!cur) continue;
    const hub = b.attach(b.rng.pick(centers), cur);
    if (!hub) continue;
    const ports = b.portsOf(hub.uid);
    // pétales : à gauche et à droite d'abord, puis vers le large
    const lateral = b.rng.shuffle(ports.filter((q) => Math.abs(q.dx * V.x + q.dz * V.z) < 0.1));
    const front = ports.filter((q) => q.dx * V.x + q.dz * V.z > 0.9);
    const three = capGoal >= 140;
    const want = three ? [...lateral, ...front] : lateral;
    let petals = 0;
    const owner = new Map<string, number>(); // module → pétale
    for (const q of want) {
      const from = b.mods.length;
      if (!petal(b, q, three, corners)) continue;
      petals++;
      for (const m of b.mods.slice(from)) owner.set(m.uid, petals);
    }
    // les dernières tentatives acceptent deux pétales (plan d'eau étroit)
    if (petals < (three && k < 3 ? 3 : 2)) continue;
    const made = windows(b, owner, capGoal);
    b.log.push(`Parc en pétales autour d'un ${spec(hub.type).name} : ${petals} boucles${made ? ` et ${made} fenêtre${made > 1 ? 's' : ''} entre elles` : ''}, comme les plans SportsPark.`);
    const outs = b.free.filter((f) => b.mods.slice(mark).some((m) => m.uid === f.uid) && spec(b.mods.find((m) => m.uid === f.uid)!.type).role === 'connector');
    const far = (q: OpenPort) => (q.x - op.x) * op.dx + (q.z - op.z) * op.dz;
    outs.sort((x, y) => far(y) - far(x));
    for (const o of outs.slice(1, 5)) b.branchQueue.push(o);
    return outs[0] ?? null;
  }
  b.truncate(mark);
  b.zonesDone.length = zones;
  return null;
}

/** Un pétale : liaison courte depuis le carrefour, puis une boucle avec des plateformes sur ses côtés. */
function petal(b: Builder, q: OpenPort, spaced: boolean, corners: string[]): boolean {
  const mark = b.mods.length;
  const zones = b.zonesDone.length;
  const J: Tok = { hub: 'junction' };
  const tries: { stem: number; a: number; c: number; side: number }[] = [];
  for (const stem of spaced ? [6] : [0, 3])
    for (const [a, c] of [[0, 0], [3, 0], [0, 3], [3, 3]])
      for (const side of [9, 12, 6]) tries.push({ stem, a, c, side });
  // deux pétales voisins ne tiennent que s'ils sont étroits ou écartés du carrefour
  const order = b.rng.shuffle(tries).sort((x, y) => (spaced ? x.a + x.c - (y.a + y.c) : 0));
  for (const t of order.slice(0, 9)) {
    b.truncate(mark);
    b.zonesDone.length = zones;
    const h = { x: q.dx, z: q.dz };
    let cur: OpenPort | null | undefined = q;
    if (t.stem) for (const type of straights(b, t.stem) ?? ['?']) cur = cur && type !== '?' ? step(b, type, cur, h) : undefined;
    if (!cur) continue;
    const s1 = t.side - 3;
    const k1 = b.rng.pick([0, 3, s1].filter((x) => x <= s1));
    const top = t.a + t.c;
    // plateforme sur chaque long côté (fenêtres, remontées) et au sommet (sortie vers le large)
    const up: Tok[] = [k1, J, s1 - k1];
    const down: Tok[] = [s1 - k1, J, k1];
    if (ring(b, cur, [t.a], [up, [t.a, J, top - t.a], down], [t.c], b.rng.pick(corners))) return true;
  }
  b.truncate(mark);
  b.zonesDone.length = zones;
  return false;
}

/** Relie les pétales voisins par des angles, tant qu'il reste de la capacité. */
function windows(b: Builder, owner: Map<string, number>, capGoal: number, max = 4): number {
  let made = 0;
  for (let guard = 0; guard < 6 && made < max && b.cap < capGoal * 0.85; guard++) {
    const ports = b.free.filter((f) => owner.has(f.uid) && b.mods.find((m) => m.uid === f.uid)!.type === 'junction');
    const pairs: { a: OpenPort; c: OpenPort; d: number }[] = [];
    for (const a of ports) for (const c of ports) if (owner.get(a.uid)! < owner.get(c.uid)!) pairs.push({ a, c, d: Math.hypot(a.x - c.x, a.z - c.z) });
    pairs.sort((x, y) => x.d - y.d);
    if (!pairs.slice(0, 60).some((x) => x.d > 6 && bridgeCorner(b, x.a, x.c))) break;
    made++;
  }
  return made;
}

/**
 * Pose la boucle : T sur l'accès, `first` vers la droite, les trois autres côtés avec un virage avant
 * chacun, puis un dernier virage et `last` qui revient sur le T. Vrai si la boucle est fermée.
 */
function ring(b: Builder, op: OpenPort, first: Tok[], sides: Tok[][], last: Tok[], corner: string): boolean {
  const tee = b.attach('t-connect-sus', op);
  if (!tee) return false;
  const tp = b.rng.shuffle(b.portsOf(tee.uid));
  if (tp.length < 2) return false;
  let cur: OpenPort | null = tp[0];
  let h: Vec2 = { x: tp[0].dx, z: tp[0].dz };
  const V: Vec2 = { x: op.dx, z: op.dz };
  // sens de rotation : on tourne vers le large
  const turnSign = h.x * V.z - h.z * V.x > 0 ? 1 : -1;
  const rot90 = (d: Vec2): Vec2 => (turnSign > 0 ? { x: -d.z, z: d.x } : { x: d.z, z: -d.x });
  const run = (toks: Tok[]): boolean => {
    for (const t of toks) {
      if (typeof t === 'number') {
        if (t === 0) continue;
        const seq = straights(b, t);
        if (!seq) return false;
        for (const type of seq) {
          if (!cur) return false;
          const n = step(b, type, cur, h);
          if (n === undefined) return false;
          cur = n;
        }
      } else {
        if (!cur) return false;
        const n = step(b, t.hub, cur, h);
        if (n === undefined) return false;
        cur = n;
      }
    }
    return true;
  };
  if (!b.inZone(b.nextZone(), () => run(first))) return false;
  for (const side of [...sides, last]) {
    // virage de 90° vers le côté suivant
    const nh = rot90(h);
    if (!cur) return false;
    const n = step(b, corner, cur, nh);
    if (n === undefined) return false;
    cur = n;
    h = nh;
    if (!b.inZone(b.nextZone(), () => run(side))) return false;
  }
  return b.portsOf(tee.uid).length === 0;
}
