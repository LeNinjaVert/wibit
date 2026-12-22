/*
 * Jeu d'acteur : traduit ce que fait une personne (marcher, glisser, nager, bavarder…) en mouvement
 * capté, enchaîne les attitudes par des fondus, oriente le regard, pose les pieds sur la pente réelle.
 */
import type { Clip, PeopleData } from './data';
import type { Look } from './crowd';
import { B, NB, forward, makeBody, mix, newPose, reach, sample, setQ, turn, world, writeMatrices, type Body, type Pose, type Root } from './rig';

export type Act =
  | 'walk' | 'climb' | 'stairs' | 'down' | 'stand' | 'talk' | 'laugh' | 'wave' | 'cheer' | 'sit' | 'rest'
  | 'crawl' | 'slide' | 'bounce' | 'ready' | 'jump' | 'tuck' | 'star' | 'slipin' | 'tumble' | 'wobble' | 'tread' | 'swim' | 'back' | 'climbout' | 'signal';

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
  /** Niveau de l'eau à cet endroit. */
  water: number;
  near: boolean;
}

/** Attitudes portées par les pieds. */
const FEET = new Set<Act>(['walk', 'stairs', 'down', 'stand', 'talk', 'laugh', 'wave', 'signal', 'ready', 'wobble']);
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
        once = 0.92 + 0.42 * smooth(clamp(c.k * 1.6, 0, 1));
        break;
      case 'ready':
        this.play('ready', 'jumpFar', 0.2, 0.25);
        once = 0.3 + 0.62 * c.k;
        break;
      case 'jump':
        this.play('jump', 'jumpFar', 0.12, 0.9);
        once = 0.92 + 0.36 * c.k;
        break;
      case 'star':
        this.play('star', 'jumpUp', 0.14, 1.1);
        once = 1.16 + 0.3 * c.k;
        break;
      case 'tuck':
        this.play('tuck', 'sitGround', 0.2, 1);
        speed = 0;
        root.pitch = 0.35 + c.k * 0.3;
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
        lean = 0.75 * Math.sin(Math.PI * Math.min(1, c.k * 1.15));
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
      this.legs(p, 1.42, 1.25 + k, 1.4, 1.2 + m, 0.1);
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
    const free = act === 'swim' || act === 'back' ? 0.35 : act === 'laugh' || act === 'tuck' || act === 'tumble' ? 0 : 1;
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
    root.x = c.x;
    const wet = act === 'tread' || act === 'swim' || act === 'back';
    root.y = wet ? -1.25 : c.y + this.dip - this.sole;
    root.z = c.z;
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
    } else {
      this.hipY = NaN;
      if (FEET.has(act)) {
        let low = 9;
        for (const j of [B.footL, B.footR, B.toeL, B.toeR]) low = Math.min(low, world[j * 3 + 1] - body.rest[j * 3 + 1]);
        // la toile gonflée cède d'un bon centimètre sous le pied
        const e = clamp(low - (c.y + this.dip - this.sole) + 0.012, -0.05, 0.09);
        this.sole += (e - this.sole) * Math.min(1, dt * 5);
      } else this.sole *= 0.9;
      if (c.near && c.ground && (act === 'walk' || act === 'stand' || act === 'talk' || act === 'stairs' || act === 'down' || act === 'climb' || act === 'wave' || act === 'signal')) this.plant(c, dt);
      else this.dip *= 0.9;
    }
    this.head.x = world[B.head * 3];
    this.head.y = world[B.head * 3 + 1] + 0.05;
    this.head.z = world[B.head * 3 + 2];
  }

  /** Pose les pieds sur la surface réelle : bassin abaissé, genoux pliés d'après la pente. */
  private plant(c: Cue, dt: number) {
    const g0 = c.y;
    const lift = (ankle: number) => {
      const g = c.ground!(world[ankle * 3], world[ankle * 3 + 2]);
      return clamp(g - g0, -0.4, 0.4);
    };
    const l = lift(B.footL),
      r = lift(B.footR);
    const goal = clamp(Math.min(l, r, 0), -0.3, 0);
    this.dip += (goal - this.dip) * Math.min(1, dt * 9);
    const fx = Math.sin(c.yaw),
      fz = Math.cos(c.yaw);
    for (const [hip, knee, foot, e] of [[B.thighL, B.shinL, B.footL, l], [B.thighR, B.shinR, B.footR, r]] as const) {
      const dy = e - this.dip;
      if (Math.abs(dy) < 0.012) continue;
      const o = foot * 3;
      reach(hip, knee, foot, world[o], world[o + 1] + dy, world[o + 2], fx, 0.1, fz);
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
