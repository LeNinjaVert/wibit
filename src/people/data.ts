/*
 * Lecture de public/people/people.bin (fabriqué par scripts/people/bake.mjs) : corps réalistes en
 * trois niveaux de détail et mouvements captés. Chargé seulement au lancement de la visite.
 */

export interface Lod {
  verts: number;
  tris: number;
  index: Uint16Array;
  ref: Int16Array;
  info: Uint8Array;
  bi: Uint8Array;
  bw: Uint8Array;
  pos: Int16Array;
  nor: Int8Array;
}
export interface Clip {
  name: string;
  kind: 'cycle' | 'loop' | 'once';
  n: number;
  dur: number;
  /** Avance et montée par seconde, en longueurs de jambe (cycles de déplacement). */
  speed: number;
  rise: number;
  phase: number;
  /** Inclinaison moyenne de la tête vers le bas (rad), corrigée quand la personne regarde quelque chose. */
  tilt: number;
  q: Int16Array;
  hip: Int16Array;
}
export interface PeopleData {
  fps: number;
  posScale: number;
  bones: { name: string; parent: number }[];
  parts: Record<string, number>;
  face: { eye: number[]; mouth: number[]; hc: number[] };
  land: { hips: number; neck: number; shoulder: number[]; neckZ: number };
  bodies: { id: string; height: number; joints: number[][] }[];
  lods: Lod[];
  clips: Record<string, Clip>;
}

export function parsePeople(buf: ArrayBuffer): PeopleData {
  const hl = new DataView(buf).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const o = 4 + hl;
  type Ref = [number, number];
  const i16 = (r: Ref) => new Int16Array(buf, o + r[0], r[1]);
  const u16 = (r: Ref) => new Uint16Array(buf, o + r[0], r[1]);
  const u8 = (r: Ref) => new Uint8Array(buf, o + r[0], r[1]);
  const i8 = (r: Ref) => new Int8Array(buf, o + r[0], r[1]);
  return {
    ...meta,
    lods: meta.lods.map((l: Record<string, Ref> & { verts: number; tris: number }) => ({ verts: l.verts, tris: l.tris, index: u16(l.index), ref: i16(l.ref), info: u8(l.info), bi: u8(l.bi), bw: u8(l.bw), pos: i16(l.pos), nor: i8(l.nor) })),
    clips: Object.fromEntries(
      meta.clips.map((c: Omit<Clip, 'q' | 'hip' | 'dur'> & { q: Ref; hip: Ref }) => [c.name, { ...c, dur: c.kind === 'once' ? (c.n - 1) / meta.fps : c.n / meta.fps, q: i16(c.q), hip: i16(c.hip) }]),
    ),
  };
}

let loading: Promise<PeopleData> | null = null;
export function loadPeople(): Promise<PeopleData> {
  loading ??= fetch('/people/people.bin')
    .then((r) => {
      if (!r.ok) throw new Error(`people.bin : ${r.status}`);
      return r.arrayBuffer();
    })
    .then(parsePeople)
    .catch((e) => {
      loading = null; // nouvel essai au prochain lancement
      throw e;
    });
  return loading;
}
