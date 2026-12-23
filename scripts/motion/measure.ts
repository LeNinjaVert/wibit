/*
 * Banc de mesure de la visite : fait vivre un parc sans affichage et mesure, os par os,
 *  - les traversées : profondeur du corps dans la matière des modules ;
 *  - les à-coups : déplacement brusque du bassin, rotation instantanée, membre qui saute ;
 *  - le glissement des pieds au sol pendant la marche.
 */
import * as THREE from 'three';
import { spec } from '../../src/catalog/modules';
import { rotate } from '../../src/core/geometry';
import type { Project } from '../../src/core/types';
import { Actor } from '../../src/people/actor';
import { MAX_PEOPLE } from '../../src/people/crowd';
import { parsePeople } from '../../src/people/data';
import { B, NB, world } from '../../src/people/rig';
import { buildField, buildSolid, distance, type Field } from '../../src/scene/solid';
import { buf, modelOf, stage } from './node';
import { zero, type Tally } from './tally';

const { PlayMode } = await import('../../src/scene/play');

/** Points du corps : [os, os suivant, position sur le segment, rayon toléré]. Rayons un peu réduits : la toile et la peau cèdent. */
const BODY: [number, number, number, number, string][] = [
  [B.hips, B.spine, 0, 0.08, 'bassin'],
  [B.spine, B.chest, 0.5, 0.09, 'buste'],
  [B.chest, B.neck, 0.6, 0.09, 'buste'],
  [B.head, B.head, 0, 0.08, 'tete'],
  [B.armL, B.foreL, 0.6, 0.025, 'bras'],
  [B.armR, B.foreR, 0.6, 0.025, 'bras'],
  [B.foreL, B.handL, 0.4, 0.02, 'bras'],
  [B.foreR, B.handR, 0.4, 0.02, 'bras'],
  [B.handL, B.handL, 0, 0.0, 'bras'],
  [B.handR, B.handR, 0, 0.0, 'bras'],
  [B.thighL, B.shinL, 0.6, 0.045, 'jambe'],
  [B.thighR, B.shinR, 0.6, 0.045, 'jambe'],
  [B.shinL, B.footL, 0.1, 0.035, 'jambe'],
  [B.shinR, B.footR, 0.1, 0.035, 'jambe'],
  [B.shinL, B.footL, 0.55, 0.03, 'jambe'],
  [B.shinR, B.footR, 0.55, 0.03, 'jambe'],
  [B.footL, B.footL, 0, 0.0, 'pied'],
  [B.footR, B.footR, 0, 0.0, 'pied'],
];

const fields = new Map<string, Field>();
async function field(type: string): Promise<Field> {
  let f = fields.get(type);
  if (!f) {
    const s = spec(type);
    fields.set(type, (f = buildField(buildSolid(await modelOf(type), s.L, s.W, 0.05), s.H)));
  }
  return f;
}

/** Visite d'un parc lancée hors navigateur, avec ses baigneurs. */
export async function visit(project: Project) {
  const data = parsePeople(buf('public/people/people.bin'));
  const st = await stage(project);
  for (const m of project.modules) await field(m.type);
  const store = { project, derived: { stats: { capacity: 100 } } };
  const play = new PlayMode(st as never, store as never) as any;
  play.data = data;
  play.crowd = { setLook() {}, begin() {}, push() {}, end() {}, bones: new Float32Array(MAX_PEOPLE * 63 * 4) };
  play.slots = Array.from({ length: MAX_PEOPLE }, (_, i) => MAX_PEOPLE - 1 - i);
  play.viewport.controls = { target: new THREE.Vector3() };
  play.cinematic = false;
  play.buildWorld();
  play.spawnGuards();
  play.spawn(Math.min(90, 8 + project.modules.length * 2));
  return play;
}

export async function run(project: Project, seconds: number, stats: Map<string, Tally>) {
  const play = await visit(project);
  const who = new Map<Actor, any>();
  for (const a of [...play.agents, ...play.guards]) who.set(a.actor, a);
  const mods = project.modules.map((m) => ({ m, s: spec(m.type), f: fields.get(m.type)!, r: Math.hypot(spec(m.type).L, spec(m.type).W) / 2 + 1 }));
  const last = new Map<Actor, { w: Float32Array; v: Float32Array; yaw: number; act: string }>();
  let dt = 1 / 30,
    warm = true;
  const update = Actor.prototype.update;
  Actor.prototype.update = function (this: Actor, c, d, careful) {
    c.near = true;
    update.call(this, c, d, careful);
    if (warm) return;
    const a = who.get(this);
    const near = mods.filter((o) => Math.hypot(o.m.x - c.x, o.m.z - c.z) < o.r);
    let deep = 0,
      core = 0,
      type = '-',
      part = '';
    for (const [i, j, t, r, name] of BODY) {
      const x = world[i * 3] * (1 - t) + world[j * 3] * t,
        y = world[i * 3 + 1] * (1 - t) + world[j * 3 + 1] * t,
        z = world[i * 3 + 2] * (1 - t) + world[j * 3 + 2] * t;
      if (y < 0.02 || (c.act === 'hang' && name === 'bras')) continue; // les mains tiennent la barre
      for (const o of near) {
        const l = rotate(x - o.m.x, z - o.m.z, -o.m.rot);
        const e = r - distance(o.f, l.x, y, l.z);
        if (e > deep) {
          deep = e;
          type = o.m.type;
          part = name;
        }
        if (e > core && (name === 'buste' || name === 'bassin' || name === 'tete')) core = e;
      }
    }
    const add = (k: string) => {
      let s = stats.get(k);
      if (!s) stats.set(k, (s = zero()));
      return s;
    };
    const on = a.mod?.p.type ?? 'eau';
    // une autre personne au même endroit, à la même hauteur ?
    let pair = false;
    for (const [o, l] of last) if (o !== this && Math.hypot(l.w[0] - world[0], l.w[2] - world[2]) < 0.27 * ((this.body.height + o.body.height) / 3.4) && Math.abs(l.w[1] - world[1]) < 0.7) pair = true;
    const keys = [add('tout'), add(`acte ${c.act}`), add(`module ${on}`)];
    const L = last.get(this);
    let jolt = false,
      spin = false,
      limb = false,
      skate = -1;
    const w = Float32Array.from(world);
    const v = new Float32Array(NB * 3);
    if (L) {
      for (let i = 0; i < NB * 3; i++) v[i] = (w[i] - L.w[i]) / d;
      const dv = (j: number) => Math.hypot(v[j * 3] - L.v[j * 3], v[j * 3 + 1] - L.v[j * 3 + 1], v[j * 3 + 2] - L.v[j * 3 + 2]);
      jolt = dv(0) > 2.6;
      for (const j of [B.head, B.handL, B.handR, B.footL, B.footR]) if (Math.hypot(v[j * 3] - v[0], v[j * 3 + 1] - v[1], v[j * 3 + 2] - v[2]) > 9) limb = true;
      const dy = Math.abs(Math.atan2(Math.sin(c.yaw - L.yaw), Math.cos(c.yaw - L.yaw)));
      spin = dy / d > 8;
      if (c.act === 'walk') {
        // pied d'appui : le plus bas des deux
        const f = w[B.footL * 3 + 1] < w[B.footR * 3 + 1] ? B.footL : B.footR;
        if (w[f * 3 + 1] - this.body.rest[f * 3 + 1] - (c.ground?.(w[f * 3], w[f * 3 + 2]) ?? c.y) < 0.03) skate = Math.hypot(v[f * 3], v[f * 3 + 2]);
      }
      if (jolt || spin || limb) {
        const k = `${jolt ? 'à-coup' : spin ? 'rotation' : 'membre'} ${L.act}>${c.act}`;
        const s = add(k);
        s.frames++;
        s.jolts += jolt ? 1 : 0;
      }
    }
    last.set(this, { w, v, yaw: c.yaw, act: c.act });
    for (const s of keys) {
      s.frames++;
      if (deep > 0.04) s.p4++;
      if (deep > 0.1) s.p10++;
      if (core > 0.05) s.core++;
      if (pair) s.pair++;
      if (jolt) s.jolts++;
      if (spin) s.spins++;
      if (limb) s.limbs++;
      if (skate >= 0) {
        s.skate += skate;
        s.skateN++;
      }
    }
    if (deep > 0.1) {
      const s = add(`choc ${type} ${c.act} ${part}`);
      s.frames++;
      s.p10++;
    }
  };
  try {
    for (let t = 0; t < seconds + 4; t += dt) {
      warm = t < 4;
      play.update(dt);
    }
  } finally {
    Actor.prototype.update = update;
  }
  return play;
}
