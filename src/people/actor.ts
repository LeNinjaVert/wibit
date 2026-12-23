/*
 * Jeu d'acteur : traduit ce que fait une personne (marcher, glisser, nager, bavarder…) en mouvement
 * capté, enchaîne les attitudes par des fondus, oriente le regard, pose les pieds sur la pente réelle.
 */
import type { Clip, PeopleData } from './data';
import type { Look } from './crowd';
import { B, NB, forward, makeBody, mix, newPose, reach, sample, setQ, turn, world, writeMatrices, type Body, type Pose, type Root } from './rig';

export type Act =
  | 'walk' | 'climb' | 'stairs' | 'down' | 'stand' | 'talk' | 'laugh' | 'wave' | 'cheer' | 'sit' | 'rest'
  | 'crawl' | 'duck' | 'leap' | 'hang' | 'slide' | 'bounce' | 'ready' | 'jump' | 'tuck' | 'dive' | 'star' | 'slipin' | 'tumble' | 'wobble' | 'tread' | 'swim' | 'back' | 'climbout' | 'signal';

export interface Cue {
  act: Act;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Vitesse au sol (m/s) pour accorder les pas. */
  v: number;
  /** Avancement 0..1 des gestes bornés (saut, remontée, rebond). */
  k: number;
  /** Pente (rad, > 0 en montée) pour l'inclinaison du corps. */
  slope: number;
  /** Point regardé, ou null. */
  look: { x: number; y: number; z: number } | null;
  /** Hauteur du sol sous un point, pour poser les pieds. */
  ground?: (x: number, z: number) => number;
  /** Distance signée à la matière la plus proche (négative à l'intérieur). */
  gap?: (x: number, y: number, z: number) => number;
  /** Suspension : hauteur de la barre et distance parcourue. */
  bar?: number;
  s?: number;
  /** Niveau de l'eau à cet endroit. */
  water: number;
  near: boolean;
}

/** Attitudes portées par les pieds. */
const FEET = new Set<Act>(['walk', 'stairs', 'down', 'stand', 'talk', 'laugh', 'wave', 'signal', 'ready', 'wobble', 'duck']);
/** Attitudes où le pied d'appui reste collé au sol. */
const LOCK = new Set<Act>(['walk', 'stand', 'talk', 'laugh', 'wave', 'signal', 'duck']);
/** Attitudes qui posent les pieds sur la surface réelle. */
const PLANT = new Set<Act>(['walk', 'stand', 'talk', 'laugh', 'wave', 'signal', 'stairs', 'down', 'climb', 'duck', 'wobble', 'ready', 'bounce']);
/** Points du tronc tenus hors de la matière : os, os suivant, position, rayon. */
const CORE: [number, number, number, number][] = [
  [B.hips, B.spine, 0, 0.13],
  [B.spine, B.chest, 0.5, 0.14],
  [B.chest, B.neck, 0.7, 0.13],
  [B.head, B.head, 0, 0.12],
];
const ARMS: [number, number, number][] = [
  [B.armL, B.foreL, B.handL],
  [B.armR, B.foreR, B.handR],
];
const LEGS: [number, number, number][] = [
  [B.thighL, B.shinL, B.footL],
  [B.thighR, B.shinR, B.footR],
];
const WALKS = ['walkA', 'walkB', 'walkC', 'walkSlow', 'walkBouncy'];
const STANDS = ['standA', 'standHips', 'standB', 'standC', 'listen'];
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (x: number) => x * x * (3 - 2 * x);

const root: Root = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };

export class Actor {
  readonly body: Body;
  /** 0 sec, 1 ruisselant. */
  wet = 0;
  private pose: Pose = newPose();
  private from: Pose = newPose();
  private blend = 1;
  private blendDur = 0.3;
  private key = '';
  private clip: Clip;
  private t: number;
  private gy = 0;
  private gp = 0;
  private lean = 0;
  private roll = 0;
  private hipY = NaN;
  private dip = 0;
  /** Écart moyen entre la plante des pieds et le sol, propre à chaque captation. */
  private sole = 0;
  private yaw0 = NaN;
  /** Écart imposé au tronc par les parois, et aux mains. */
  private push = { x: 0, y: 0, z: 0 };
  private pushV = { x: 0, y: 0, z: 0 };
  private dipV = 0;
  private hands = new Float32Array(6);
  private shins = new Float32Array(6);
  /** Pieds : appui verrouillé, position, écart résiduel après un appui. */
  private feet = [
    { on: false, x: 0, z: 0, ox: 0, oz: 0, y: 0, set: false },
    { on: false, x: 0, z: 0, ox: 0, oz: 0, y: 0, set: false },
  ];
  /** Raccord d'une attitude à l'autre : écart du bassin, résorbé en douceur. */
  private act0: Act | null = null;
  private hip0 = { x: NaN, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private cue0 = { x: 0, y: 0, z: 0 };
  private join = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private hang = NaN;
  private air = 0;
  /** Prise en main progressive de la barre. */
  private grip = 0;
  private crouch = 0;
  private readonly walk: string;
  private readonly stand: string;
  private readonly seed: number;
  readonly head = { x: 0, y: 0, z: 0 };

  constructor(
    private d: PeopleData,
    readonly look: Look,
    scale: number,
    readonly child: boolean,
    seed: number,
  ) {
    this.body = makeBody(d, look.bodyA, look.bodyB, look.mix, scale);
    this.seed = seed;
    const r = (n: number) => Math.abs(Math.sin(seed * 91.7 + n * 13.1)) % 1;
    this.walk = child ? ['walkBouncy', 'walkB', 'walkA', 'walkC'][Math.floor(r(1) * 4)] : WALKS[Math.floor(r(1) * WALKS.length)];
    this.stand = STANDS[Math.floor(r(2) * STANDS.length)];
    this.clip = d.clips[this.stand];
    this.t = r(3) * 5;
  }

  private play(key: string, clip: string, dur: number, start?: number) {
    if (this.key === key) return;
    const first = !this.key;
    this.key = key;
    this.from.set(this.pose);
    this.blend = first ? 1 : 0;
    this.blendDur = dur;
    const old = this.clip;
    this.clip = this.d.clips[clip];
    // d'une allure à l'autre on garde le même pied devant
    if (start === undefined && old.kind === 'cycle' && this.clip.kind === 'cycle') this.t = (((this.t / old.dur - old.phase + this.clip.phase) % 1) + 1) * this.clip.dur;
    else this.t = start ?? (this.clip.kind === 'once' ? 0 : (this.seed * 7.3) % this.clip.dur);
  }

  /** Allure de marche adaptée à la vitesse et au support. */
  gaitClip(v: number, careful: boolean): string {
    if (careful) return 'walkArms';
    const s = v / this.body.leg;
    if (s > 3.5) return 'run';
    if (s > 2.15) return this.child ? 'jogB' : 'jogA';
    return this.walk;
  }

  update(c: Cue, dt: number, careful = false): void {
    const { d, body } = this;
    const act = c.act;
    let speed = 1;
    root.pitch = root.roll = 0;
    root.hip = undefined;
    let lean = 0;
    let once = -1; // position imposée dans le geste
    switch (act) {
      case 'walk': {
        const n = this.gaitClip(c.v, careful);
        this.play(n, n, 0.3);
        speed = clamp(c.v / (this.clip.speed * body.leg), 0.35, 1.9);
        lean = clamp(c.slope, -0.5, 0.6) * 0.45;
        break;
      }
      case 'stairs':
        this.play('stairs', 'stairs', 0.3);
        speed = clamp((c.v * 1.5) / body.leg / 0.8, 0.5, 1.7);
        lean = c.slope * 0.35;
        break;
      case 'climb':
        this.play('climb', 'climb', 0.3);
        speed = clamp((c.v * Math.sqrt(1 + Math.tan(c.slope) ** 2)) / body.leg / 0.42, 0.8, 2.4);
        lean = 0.25 + Math.max(0, 1.35 - c.slope) * 0.55;
        break;
      case 'down':
        this.play('down', 'walkArms', 0.3);
        speed = clamp(c.v / (this.clip.speed * body.leg), 0.6, 2);
        lean = -0.16;
        break;
      case 'duck': {
        const n = this.gaitClip(Math.max(c.v, 0.4), false);
        this.play(n, n, 0.35);
        speed = clamp(c.v / (this.clip.speed * body.leg), 0.35, 1.6);
        lean = 0.75;
        break;
      }
      case 'leap':
        this.play('leap', 'jumpFar', 0.24, 0.9);
        once = 0.86 + 0.42 * c.k;
        break;
      case 'hang':
        this.play('hang', 'standB', 0.4);
        break;
      case 'crawl':
        this.play('crawl', 'crawl', 0.3);
        speed = 1.6;
        break;
      case 'stand':
        this.play('stand', this.stand, 0.45);
        speed = 0.95;
        break;
      case 'talk': {
        const n = this.seed % 1 < 0.5 ? 'talkA' : 'talkB';
        this.play('talk', n, 0.45);
        break;
      }
      case 'laugh':
        this.play('laugh', this.seed % 1 < 0.5 ? 'laughA' : 'laughB', 0.4, 0);
        break;
      case 'wave':
        this.play('wave', this.seed % 1 < 0.5 ? 'waveA' : 'waveB', 0.35, 0);
        speed = 0.9;
        break;
      case 'cheer':
        this.play('cheer', 'hop', 0.3);
        break;
      case 'signal':
        this.play('signal', this.seed % 1 < 0.5 ? 'signalA' : 'signalB', 0.5);
        break;
      case 'sit':
        this.play('sit', 'sitGround', 0.55);
        break;
      case 'rest':
        this.play('rest', this.seed % 1 < 0.5 ? 'sitGround' : 'sitGroundB', 0.6);
        break;
      case 'slide':
        this.play('slide', 'sitGroundB', 0.3);
        lean = -0.25;
        root.pitch = -c.slope * 0.9;
        break;
      case 'bounce':
        this.play('bounce', 'jumpUp', 0.25, 1);
        // accroupi au contact, étendu en l'air
        this.air += (clamp(c.k * 1.3, 0, 1) - this.air) * Math.min(1, dt * 6);
        once = 1 + 0.34 * smooth(this.air);
        break;
      case 'ready':
        this.play('ready', 'jumpFar', 0.2, 0.25);
        once = 0.3 + 0.62 * c.k;
        break;
      case 'jump':
        this.play('jump', 'jumpFar', 0.3, 0.9);
        once = 0.92 + 0.36 * c.k;
        break;
      case 'star':
        this.play('star', 'jumpUp', 0.32, 1.1);
        once = 1.16 + 0.3 * c.k;
        break;
      case 'tuck':
        this.play('tuck', 'sitGround', 0.38, 1);
        speed = 0;
        root.pitch = 0.35 + c.k * 0.3;
        break;
      case 'dive':
        // plongeon à plat, bras tendus devant, qui pique vers l'eau à la fin
        this.play('dive', 'standA', 0.16);
        speed = 0;
        root.pitch = 0.45 + 0.95 * smooth(clamp(c.k / 0.24, 0, 1)) + 0.5 * smooth(clamp((c.k - 0.5) / 0.5, 0, 1));
        break;
      case 'slipin':
        this.play('slipin', 'standA', 0.35);
        lean = 0.1;
        break;
      case 'wobble':
        this.play('wobble', 'balance', 0.2);
        speed = 2.1;
        this.roll += (Math.sin(c.k * 14 + this.seed) * (0.12 + c.k * 0.3) - this.roll) * Math.min(1, dt * 9);
        break;
      case 'tumble':
        this.play('tumble', this.seed % 1 < 0.6 ? 'slip' : 'rugPull', 0.16, 0);
        once = this.clip.name === 'slip' ? 0.42 + 0.55 * c.k : 0.2 + 0.6 * c.k;
        break;
      case 'tread':
        this.play('tread', 'standB', 0.5);
        break;
      case 'swim':
        root.pitch = -0.32;
        this.play('swim', 'swimBreast', 0.5);
        speed = 0.85;
        break;
      case 'back':
        this.play('back', 'swimBack', 0.6);
        speed = 0.8;
        break;
      case 'climbout':
        this.play('climbout', 'climb', 0.3, 0);
        once = c.k * 1.9;
        lean = 1.05 * Math.sin(Math.PI * Math.min(1, c.k * 1.08));
        break;
    }
    if (act !== 'wobble') this.roll += -this.roll * Math.min(1, dt * 5);
    this.t += dt * speed * (0.94 + 0.12 * (this.seed % 1));
    if (this.clip.kind === 'once') this.t = Math.min(this.t, this.clip.dur);
    const p = this.pose;
    sample(this.clip, d.fps, once >= 0 ? once : this.t, p);

    const time = this.t,
      s0 = this.seed;
    // ---- attitudes composées
    if (act === 'sit') {
      // bord de module : cuisses à plat, jambes dans le vide qui se balancent
      const k = Math.sin(time * 1.7 + s0) * 0.22,
        m = Math.sin(time * 1.35 + s0 * 2) * 0.16;
      this.legs(p, 1.42, 1.12 + k, 1.4, 1.08 + m, 0.1);
      setQ(p, B.hips, -0.05, 0, 0, 1);
      root.hip = 0.095 * body.scale;
    } else if (act === 'rest') {
      root.hip = undefined;
    } else if (act === 'slide') {
      this.legs(p, 1.38, 0.16, 1.34, 0.2, 0.09);
      setQ(p, B.hips, -0.12, 0, 0, 0.993);
      root.hip = 0.1 * body.scale;
      if (s0 % 1 < 0.55) this.armsUp(p, 0.9, time);
      else this.armsOut(p, 0.7);
    } else if (act === 'tuck') {
      this.legs(p, 2.15, 2.2, 2.1, 2.15, 0.12);
      setQ(p, B.hips, 0, 0, 0, 1);
      // les bras serrent les genoux
      for (const [arm, fore, s] of [[B.armL, B.foreL, 1], [B.armR, B.foreR, -1]] as const) {
        this.aim(p, arm, 0.45 * s, -0.45, 0.8, 0.95);
        turn(p, fore, 0, s, 0, 0);
        this.bend(p, fore, 0.9, s);
      }
    } else if (act === 'dive') {
      this.legs(p, 0.04, 0.12, -0.06, 0.1, 0.03);
      this.aim(p, B.armL, 0.12, 1, 0.1, 1);
      this.aim(p, B.armR, -0.12, 1, 0.1, 1);
      this.bend(p, B.foreL, 0.08, 1);
      this.bend(p, B.foreR, 0.08, -1);
    } else if (act === 'star') {
      this.armsUp(p, 0.85, time);
      const o = 0.3 * Math.sin(Math.PI * c.k);
      turn(p, B.thighL, 0, 0, 1, o);
      turn(p, B.thighR, 0, 0, 1, -o);
    } else if (act === 'bounce') {
      if (s0 % 1 < 0.6) this.armsUp(p, 0.55 * c.k, time);
      root.hip = undefined;
    } else if (act === 'slipin') {
      this.legs(p, 1.3 * (1 - c.k), 1.2 * (1 - c.k), 1.25 * (1 - c.k), 1.15 * (1 - c.k), 0.06);
      root.hip = (0.1 + 0.75 * c.k) * body.scale;
    } else if (act === 'tread') {
      // surplace à la verticale : pédalage lent, mains qui balaient l'eau
      const w = this.t * 2.4 + s0;
      this.legs(p, 0.75 + 0.3 * Math.sin(w), 1.0 + 0.45 * Math.sin(w + 0.9), 0.75 - 0.3 * Math.sin(w), 1.0 - 0.45 * Math.sin(w + 0.9), 0.2);
      const h = this.t * 1.9 + s0 * 3;
      for (const [arm, fore, s] of [[B.armL, B.foreL, 1], [B.armR, B.foreR, -1]] as const) {
        this.aim(p, arm, (0.75 + 0.2 * Math.sin(h)) * s, -0.55 + 0.08 * Math.cos(h * 2), 0.35 + 0.3 * Math.cos(h), 0.92);
        this.bend(p, fore, 0.55 + 0.25 * Math.sin(h + 1), s);
      }
    } else if (act === 'back') root.pitch = 0.2;
    else if (act === 'hang') {
      // jambes repliées qui balancent au rythme des prises
      const w = ((c.s ?? 0) / 0.8) * Math.PI;
      const k = 0.16 * Math.sin(w);
      this.legs(p, 0.55 + k, 0.95 + k, 0.45 - k, 0.8 - k, 0.08);
      this.armsUp(p, 1, 0);
    }
    if (act === 'climb' && c.k > 0) turn(p, B.neck, 1, 0, 0, -0.25);

    // fondu depuis l'attitude précédente
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendDur);
      const w = 1 - smooth(this.blend);
      mix(p, this.from, w);
    }
    // gilet : les bras restent légèrement écartés du buste
    turn(p, B.armL, 0, 0, 1, 0.07);
    turn(p, B.armR, 0, 0, 1, -0.07);

    // ---- équilibre et regard
    this.lean += (lean - this.lean) * Math.min(1, dt * 6);
    if (Number.isNaN(this.yaw0)) this.yaw0 = c.yaw;
    const dy = wrap(c.yaw - this.yaw0);
    this.yaw0 = c.yaw;
    const bank = clamp(dt > 0 ? dy / dt : 0, -3, 3) * clamp(c.v, 0, 2) * 0.035;
    turn(p, B.spine, 1, 0, 0, this.lean * 0.45);
    turn(p, B.chest, 1, 0, 0, this.lean * 0.35);
    turn(p, B.spine, 0, 0, 1, -bank);
    root.roll = this.roll;
    let ty = 0,
      tp = 0;
    const free = act === 'swim' || act === 'back' ? 0.35 : act === 'laugh' || act === 'tuck' || act === 'dive' || act === 'tumble' ? 0 : 1;
    if (c.look && free) {
      const hx = c.look.x - c.x,
        hz = c.look.z - c.z;
      const dist = Math.hypot(hx, hz);
      const a = wrap(Math.atan2(hx, hz) - c.yaw);
      ty = Math.abs(a) > 2.2 ? 0 : clamp(a, -1.15, 1.15);
      tp = clamp(-Math.atan2(c.look.y - (this.head.y || c.y + body.height * 0.92), Math.max(dist, 0.4)), -0.6, 0.65);
    }
    const kg = Math.min(1, dt * 3.6);
    this.gy += (ty * free - this.gy) * kg;
    this.gp += ((c.look ? tp - this.clip.tilt : -this.clip.tilt * 0.7) * free - this.gp) * kg;
    turn(p, B.chest, 0, 1, 0, this.gy * 0.18);
    turn(p, B.neck, 0, 1, 0, this.gy * 0.38);
    turn(p, B.head, 0, 1, 0, this.gy * 0.44);
    turn(p, B.neck, 1, 0, 0, this.gp * 0.45 - this.lean * 0.3);
    turn(p, B.head, 1, 0, 0, this.gp * 0.55 - this.lean * 0.3);

    // ---- placement
    const wet = act === 'tread' || act === 'swim' || act === 'back';
    this.crouch += ((act === 'duck' ? 0.3 * body.scale : 0) - this.crouch) * Math.min(1, dt * 6);
    let y = c.y;
    if (act === 'hang' && c.bar !== undefined) {
      // le corps pend sous la barre : bras presque tendus
      const R = body.rest;
      const arm = Math.hypot(R[B.foreL * 3] - R[B.armL * 3], R[B.foreL * 3 + 1] - R[B.armL * 3 + 1], R[B.foreL * 3 + 2] - R[B.armL * 3 + 2]) + Math.hypot(R[B.handL * 3] - R[B.foreL * 3], R[B.handL * 3 + 1] - R[B.foreL * 3 + 1], R[B.handL * 3 + 2] - R[B.foreL * 3 + 2]);
      const goal = c.bar - arm * 0.93 - R[B.armL * 3 + 1];
      if (Number.isNaN(this.hang)) this.hang = c.y;
      this.hang += (goal - this.hang) * Math.min(1, dt * 5);
      y = this.hang;
    } else if (!Number.isNaN(this.hang)) {
      this.hang += (c.y - this.hang) * Math.min(1, dt * 7);
      y = this.hang;
      if (Math.abs(this.hang - c.y) < 0.01) this.hang = NaN;
    }
    const solid = c.near && c.gap && !wet;
    root.x = c.x + this.push.x;
    root.y = wet ? -1.25 : y + this.dip - this.sole - this.crouch + this.push.y;
    root.z = c.z + this.push.z;
    root.yaw = c.yaw;
    forward(d, p, body, root);
    if (wet) {
      // flottaison : le col du gilet au niveau de l'eau, quel que soit le gabarit
      const goal = c.water + (act === 'back' ? 0.03 : act === 'swim' ? 0.09 : 0.05) * body.scale;
      const off = goal - world[B.neck * 3 + 1];
      this.hipY = Number.isNaN(this.hipY) ? off : this.hipY + (off - this.hipY) * Math.min(1, dt * 2.2);
      // c.y porte l'enfoncement après un plongeon (0 = flottaison normale)
      const s = this.hipY + (c.y + 1.25);
      for (let i = 1; i < NB * 3; i += 3) world[i] += s;
      this.dip = 0;
      this.link(c, dt);
      this.push.x = this.push.y = this.push.z = 0;
      this.hands.fill(0);
      this.shins.fill(0);
      this.hang = NaN;
    } else {
      this.hipY = NaN;
      this.link(c, dt);
      if (solid) this.avoid(c, dt);
      else {
        const k = Math.exp(-dt * 6);
        this.push.x *= k;
        this.push.y *= k;
        this.push.z *= k;
      }
      if (FEET.has(act)) {
        let low = 9;
        for (const j of [B.footL, B.footR, B.toeL, B.toeR]) low = Math.min(low, world[j * 3 + 1] - body.rest[j * 3 + 1]);
        // la toile gonflée cède d'un bon centimètre sous le pied
        const e = clamp(low - (c.y + this.dip - this.sole - this.crouch + this.push.y) + 0.012, -0.05, 0.09);
        this.sole += (e - this.sole) * Math.min(1, dt * 5);
      } else this.sole *= 0.9;
      if (c.near && c.ground && PLANT.has(act)) this.plant(c, dt, LOCK.has(act));
      else {
        this.dip *= Math.exp(-dt * 6);
        this.feet[0].set = this.feet[1].set = this.feet[0].on = this.feet[1].on = false;
      }
      this.grip += ((act === 'hang' ? 1 : 0) - this.grip) * Math.min(1, dt * 7);
      if (act === 'hang' && c.bar !== undefined) this.grab(c);
      if (solid) this.limbs(c, dt, PLANT.has(act));
    }
    const H = this.hip0;
    if (dt > 0) {
      const f = Number.isNaN(H.x) ? 0 : 1;
      H.vx = (f * (world[0] - H.x)) / dt;
      H.vy = (f * (world[1] - H.y)) / dt;
      H.vz = (f * (world[2] - H.z)) / dt;
    }
    this.cue0.x = c.x;
    this.cue0.y = c.y;
    this.cue0.z = c.z;
    H.x = world[0];
    H.y = world[1];
    H.z = world[2];
    this.head.x = world[B.head * 3];
    this.head.y = world[B.head * 3 + 1] + 0.05;
    this.head.z = world[B.head * 3 + 2];
  }

  /** Au changement d'attitude, le bassin repart d'où il était, avec sa vitesse, et rejoint sa place. */
  private link(c: Cue, dt: number) {
    const act = c.act;
    const J = this.join,
      H = this.hip0;
    if (act !== this.act0) {
      if (this.act0 && !Number.isNaN(H.x) && dt > 0) {
        const far = Math.hypot(H.x - world[0], H.y - world[1], H.z - world[2]);
        if (far < 1.2) {
          J.x = H.x + H.vx * dt - world[0];
          J.y = H.y + H.vy * dt - world[1];
          J.z = H.z + H.vz * dt - world[2];
          // la nouvelle attitude avance déjà avec la personne : on ne garde que la différence de vitesse
          const C = this.cue0;
          J.vx = clamp(H.vx - (c.x - C.x) / dt, -4, 4);
          J.vy = clamp(H.vy - (c.y - C.y) / dt, -4, 4);
          J.vz = clamp(H.vz - (c.z - C.z) / dt, -4, 4);
        }
      }
      this.act0 = act;
    } else {
      const w = 9;
      const n = Math.ceil(dt / 0.02),
        h = dt / n;
      for (let i = 0; i < n; i++) {
        J.vx += (-w * w * J.x - 2 * w * J.vx) * h;
        J.vy += (-w * w * J.y - 2 * w * J.vy) * h;
        J.vz += (-w * w * J.z - 2 * w * J.vz) * h;
        J.x += J.vx * h;
        J.y += J.vy * h;
        J.z += J.vz * h;
      }
    }
    if (Math.abs(J.x) + Math.abs(J.y) + Math.abs(J.z) < 1e-4) return;
    for (let i = 0; i < NB * 3; i += 3) {
      world[i] += J.x;
      world[i + 1] += J.y;
      world[i + 2] += J.z;
    }
  }

  /** Tronc et tête hors de la matière : écart lissé, appliqué à tout le corps. */
  private avoid(c: Cue, dt: number) {
    const gap = c.gap!;
    const P = this.push;
    let gx = 0,
      gy = 0,
      gz = 0;
    for (let it = 0; it < 2; it++) {
      let worst = 0,
        ax = 0,
        ay = 0,
        az = 0;
      for (const [i, j, t, r] of CORE) {
        const x = world[i * 3] * (1 - t) + world[j * 3] * t + gx,
          y = world[i * 3 + 1] * (1 - t) + world[j * 3 + 1] * t + gy,
          z = world[i * 3 + 2] * (1 - t) + world[j * 3 + 2] * t + gz;
        const R = r * this.body.scale;
        const e = R - gap(x, y, z);
        if (e <= worst) continue;
        const h = 0.06;
        let nx = gap(x + h, y, z) - gap(x - h, y, z),
          ny = gap(x, y + h, z) - gap(x, y - h, z),
          nz = gap(x, y, z + h) - gap(x, y, z - h);
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
        worst = e;
        ax = nx * e;
        ay = ny * e;
        az = nz * e;
      }
      if (worst <= 0) break;
      gx += ax;
      gy += ay * 0.6;
      gz += az;
    }
    // l'écart s'installe vite, se relâche lentement, sans jamais changer brusquement de vitesse
    const hit = gx || gy || gz;
    const V = this.pushV;
    const w = hit ? 15 : 4;
    const next = (v: 'x' | 'y' | 'z', g: number, lim: number) => {
      const goal = hit ? clamp(P[v] + g * 1.6, -lim, lim) : 0;
      const n = Math.ceil(dt / 0.02),
        h = dt / n;
      let q = P[v];
      for (let i = 0; i < n; i++) {
        V[v] += (w * w * (goal - q) - 2 * w * V[v]) * h;
        q += V[v] * h;
      }
      return clamp(q, -lim, lim);
    };
    const nx = next('x', gx, 0.45),
      ny = next('y', gy, 0.25),
      nz = next('z', gz, 0.45);
    for (let i = 0; i < NB * 3; i += 3) {
      world[i] += nx - P.x;
      world[i + 1] += ny - P.y;
      world[i + 2] += nz - P.z;
    }
    P.x = nx;
    P.y = ny;
    P.z = nz;
  }

  /** Mains, coudes, genoux et pieds : repoussés le long de la paroi qu'ils touchent. */
  private limbs(c: Cue, dt: number, planted: boolean) {
    const gap = c.gap!;
    const fx = Math.sin(c.yaw),
      fz = Math.cos(c.yaw);
    const h = 0.05;
    const solve = (list: [number, number, number][], mem: Float32Array, rEnd: number, rMid: number, end: boolean) => {
      for (let q = 0; q < 2; q++) {
        const [a, b, e] = list[q];
        let ex = 0,
          ey = 0,
          ez = 0;
        const add = (x: number, y: number, z: number, r: number, w: number) => {
          const d = r - gap(x, y, z);
          if (d <= 0) return;
          const nx = gap(x + h, y, z) - gap(x - h, y, z),
            ny = gap(x, y + h, z) - gap(x, y - h, z),
            nz = gap(x, y, z + h) - gap(x, y, z - h);
          const l = Math.hypot(nx, ny, nz) || 1;
          ex += (nx / l) * d * w;
          ey += (ny / l) * d * w;
          ez += (nz / l) * d * w;
        };
        const o = q * 3;
        const X = world[e * 3] + mem[o],
          Y = world[e * 3 + 1] + mem[o + 1],
          Z = world[e * 3 + 2] + mem[o + 2];
        if (end) add(X, Y, Z, rEnd, 1);
        const mx = (world[b * 3] + X) / 2,
          my = (world[b * 3 + 1] + Y) / 2,
          mz = (world[b * 3 + 2] + Z) / 2;
        add(mx, my, mz, rMid, 1.3);
        if (!end) ey = 0;
        const hit = ex || ey || ez;
        const k = Math.min(1, dt * 18),
          f = hit ? 1 : Math.exp(-dt * 5);
        mem[o] = clamp((mem[o] + ex * k) * f, -0.4, 0.4);
        mem[o + 1] = clamp((mem[o + 1] + ey * k) * f, -0.4, 0.4);
        mem[o + 2] = clamp((mem[o + 2] + ez * k) * f, -0.4, 0.4);
        // coude ou genou : plié du côté libre
        const kx = world[b * 3],
          ky = world[b * 3 + 1],
          kz = world[b * 3 + 2];
        const d = rMid + 0.01 - gap(kx, ky, kz);
        let px = end ? 0 : fx,
          py = 0,
          pz = end ? 0 : fz;
        if (d > 0) {
          px = (gap(kx + h, ky, kz) - gap(kx - h, ky, kz)) * 20 * Math.min(1, d / 0.05);
          py = (gap(kx, ky + h, kz) - gap(kx, ky - h, kz)) * 20 * Math.min(1, d / 0.05);
          pz = (gap(kx, ky, kz + h) - gap(kx, ky, kz - h)) * 20 * Math.min(1, d / 0.05);
        }
        if (d > 0 || Math.abs(mem[o]) + Math.abs(mem[o + 1]) + Math.abs(mem[o + 2]) > 0.004) reach(a, b, e, world[e * 3] + mem[o], world[e * 3 + 1] + mem[o + 1], world[e * 3 + 2] + mem[o + 2], px, py, pz);
      }
    };
    if (c.act !== 'hang') solve(ARMS, this.hands, 0.045, 0.045, true);
    solve(LEGS, this.shins, planted ? 0.015 : 0.05, planted ? 0.05 : 0.06, true);
  }

  /** Suspension : les mains avancent l'une après l'autre, de prise en prise. */
  private grab(c: Cue) {
    const step = 0.8;
    const fx = Math.sin(c.yaw),
      fz = Math.cos(c.yaw);
    for (let q = 0; q < 2; q++) {
      const [a, b, e] = ARMS[q];
      const u = (c.s ?? 0) / step + q * 0.5;
      const n = Math.floor(u),
        t = u - n;
      const m = smooth(clamp((t - 0.55) / 0.45, 0, 1));
      const f = clamp((n - q * 0.5 + m) * step - (c.s ?? 0) + 0.2, -0.45, 0.45);
      const side = (q ? -1 : 1) * 0.17;
      reach(a, b, e, c.x + this.push.x + fx * f + fz * side, c.bar! - 0.02 - Math.sin(Math.PI * m) * 0.05, c.z + this.push.z + fz * f - fx * side, fx * 0.4, -1, fz * 0.4, this.grip);
    }
  }

  /** Pose les pieds sur la surface réelle ; le pied d'appui ne glisse pas, le bassin s'abaisse, les genoux plient. */
  private plant(c: Cue, dt: number, lock: boolean) {
    const base = c.y + this.push.y;
    const s = this.body.scale;
    const fx = Math.sin(c.yaw),
      fz = Math.cos(c.yaw);
    const goals: number[] = [];
    for (let q = 0; q < 2; q++) {
      const o = LEGS[q][2] * 3;
      const F = this.feet[q];
      const wx = world[o],
        wz = world[o + 2];
      // hauteur du pied dans le mouvement capté, au-dessus du sol théorique
      const up = world[o + 1] - this.body.rest[o + 1] - (base + this.dip - this.sole - this.crouch) - this.sole;
      const down = lock && up < 0.05 * s;
      if (!F.set) {
        F.set = true;
        F.on = false;
        F.ox = F.oz = 0;
        F.y = NaN;
      }
      if (F.on) {
        const far = Math.hypot(F.x - wx, F.z - wz);
        if (!down || far > (c.act === 'walk' || c.act === 'duck' ? 0.2 : 0.13) * s) {
          F.on = false;
          F.ox = F.x - wx;
          F.oz = F.z - wz;
        }
      } else if (down && Math.hypot(F.ox, F.oz) < 0.06) {
        F.on = true;
        F.x = wx + F.ox;
        F.z = wz + F.oz;
      }
      if (!F.on) {
        const k = Math.exp(-dt * 11);
        F.ox *= k;
        F.oz *= k;
      } else {
        F.ox = F.x - wx;
        F.oz = F.z - wz;
      }
      const x = wx + F.ox,
        z = wz + F.oz;
      // la semelle fait 25 cm : elle porte sur le plus haut de ses appuis
      const g = c.ground!;
      const g0 = g(x, z),
        g1 = g(x + fx * 0.13 * s, z + fz * 0.13 * s),
        g2 = g(x - fx * 0.04 * s, z - fz * 0.04 * s);
      const hi = Math.max(g0, g1, g2);
      const h = hi - Math.min(g0, g1, g2) > 0.12 ? (g0 + g1) / 2 : hi;
      // en l'air (rebond), les jambes ne cherchent pas le sol ; sous la surface, elles remontent aussitôt
      const e = clamp(h - base, c.act === 'bounce' ? 0 : -0.45, 0.45);
      F.y = Number.isNaN(F.y) ? e : F.y + (e - F.y) * Math.min(1, dt * (e > F.y ? 34 : 16));
      goals.push(F.y);
    }
    const goal = clamp(Math.min(goals[0], goals[1], 0), -0.32, 0);
    for (let i = 0, n = Math.ceil(dt / 0.02); i < n; i++) {
      this.dipV += ((goal - this.dip) * 196 - 28 * this.dipV) * (dt / n);
      this.dip += this.dipV * (dt / n);
    }
    for (let q = 0; q < 2; q++) {
      const [hip, knee, foot] = LEGS[q];
      const F = this.feet[q];
      const dy = goals[q] - this.dip + this.crouch;
      if (Math.abs(dy) < 0.004 && Math.abs(F.ox) + Math.abs(F.oz) < 0.004) continue;
      const o = foot * 3;
      reach(hip, knee, foot, world[o] + F.ox, world[o + 1] + dy, world[o + 2] + F.oz, fx, 0.1, fz);
    }
  }

  matrices(out: Float32Array, o: number) {
    writeMatrices(this.body, out, o);
  }

  // ---- petites aides de pose (angles en radians, membres décrits depuis la position debout)
  /** Cuisses fléchies de a/b vers l'avant, genoux pliés de ka/kb, jambes écartées de o. */
  private legs(p: Pose, a: number, ka: number, b: number, kb: number, o: number) {
    setQ(p, B.thighL, Math.sin(-a / 2), 0, Math.sin(o / 2), Math.cos(a / 2));
    setQ(p, B.thighR, Math.sin(-b / 2), 0, -Math.sin(o / 2), Math.cos(b / 2));
    setQ(p, B.shinL, Math.sin(ka / 2), 0, 0, Math.cos(ka / 2));
    setQ(p, B.shinR, Math.sin(kb / 2), 0, 0, Math.cos(kb / 2));
    setQ(p, B.footL, 0.12, 0, 0, 0.99);
    setQ(p, B.footR, 0.12, 0, 0, 0.99);
  }
  /** Oriente un bras (direction dans le repère du buste) ; au repos il pend à 45°. */
  private aim(p: Pose, arm: number, x: number, y: number, z: number, k: number) {
    const s = arm === B.armL ? 1 : -1;
    const R = this.body.rest;
    const e = arm + 1;
    const ax = R[e * 3] - R[arm * 3],
      ay = R[e * 3 + 1] - R[arm * 3 + 1],
      az = R[e * 3 + 2] - R[arm * 3 + 2];
    const l1 = Math.hypot(ax, ay, az),
      l2 = Math.hypot(x, y, z) || 1;
    const cx = (ay * z - az * y) / (l1 * l2),
      cy = (az * x - ax * z) / (l1 * l2),
      cz = (ax * y - ay * x) / (l1 * l2);
    const w = 1 + (ax * x + ay * y + az * z) / (l1 * l2);
    setQ(p, arm, cx, cy, cz, w, k);
    setQ(p, s > 0 ? B.clavL : B.clavR, 0, 0, 0, 1, k * 0.8);
  }
  /** Plie le coude de `a` vers l'avant et l'intérieur. */
  private bend(p: Pose, fore: number, a: number, s: number) {
    const q = Math.sin(a / 2);
    setQ(p, fore, -0.55 * q, -0.6 * s * q, 0.55 * s * q * 0.4, Math.cos(a / 2));
  }
  private armsUp(p: Pose, k: number, t: number) {
    const j = Math.sin(t * 5 + this.seed) * 0.12;
    this.aim(p, B.armL, 0.42 + j, 0.95, 0.12, k);
    this.aim(p, B.armR, -0.42 + j, 0.95, 0.12, k);
    this.bend(p, B.foreL, 0.25, 1);
    this.bend(p, B.foreR, 0.25, -1);
  }
  private armsOut(p: Pose, k: number) {
    this.aim(p, B.armL, 0.85, -0.45, -0.25, k);
    this.aim(p, B.armR, -0.85, -0.45, -0.25, k);
  }
}
