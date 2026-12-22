import * as THREE from 'three';
import type { Film } from './film';

/*
 * Réalisation : enchaîne des plans comme un film tourné sur place (drone, téléobjectif à l'épaule,
 * caméra au ras de l'eau), choisit ses sujets dans l'action, fait le point sur eux et coupe franc.
 */

export interface Subject {
  pos: THREE.Vector3;
  yaw: number;
  /** Vitesse de déplacement (m/s) dans l'axe du regard. */
  readonly v: number;
  /** Où l'action va se passer (bas du toboggan, point de chute), si on le sait. */
  next?: () => THREE.Vector3[];
  /** Hauteur du regard au-dessus de pos. */
  h: number;
  /** Intérêt de l'action en cours (0 = rien). */
  score: number;
  /** Encore présent dans la scène ? */
  alive: () => boolean;
}
export interface Stage {
  center: THREE.Vector3;
  radius: number;
  beach: { shore: { x: number; z: number }; land: { x: number; z: number } } | null;
  subjects: () => Subject[];
  /** Hauteur de ce qui se trouve à cet endroit (module, sol, eau). */
  height: (x: number, z: number) => number;
  /** Hauteur minimale de caméra à cet endroit (aménagements de piscine, plage). */
  floor: (x: number, z: number) => number;
  sun: THREE.Vector3;
  /** Un module masque-t-il b depuis a ? (rayon sur les modèles réels) */
  hides: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
}

type Kind = 'drone' | 'approche' | 'suivi' | 'eau' | 'grue' | 'plage' | 'zenith';
interface Shot {
  kind: Kind;
  dur: number;
  a: number;
  dir: number;
  dist: number;
  h: number;
  fov: number;
  sub: Subject | null;
  from: THREE.Vector3;
  drift: THREE.Vector3;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const V = new THREE.Vector3();
/** Bruit lisse : tremblé d'une caméra portée, dérive d'un drone. */
const wob = (t: number, s: number) => Math.sin(t * 1.13 + s) * 0.5 + Math.sin(t * 2.37 + s * 2.1) * 0.28 + Math.sin(t * 4.9 + s * 3.7) * 0.12 + Math.sin(t * 9.3 + s * 5.3) * 0.04;

export class Director {
  private shot: Shot | null = null;
  private t = 0;
  private time = 0;
  private i = 0;
  private aim = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private was = new THREE.Vector3();
  private lead = new THREE.Vector3();
  private focus = 20;
  private seenT = 0;
  private masked = 0;

  constructor(
    private cam: THREE.PerspectiveCamera,
    private film: Film | null,
    private stage: Stage,
  ) {}

  /** Plan demandé au prochain passage (essais et captures). */
  force: Kind | null = null;
  get current() {
    return this.shot?.kind;
  }
  next() {
    this.t = 1e9;
  }

  /** La ligne de visée passe-t-elle au-dessus des modules ? */
  private clear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.6);
    for (let i = 1; i < n - 1; i++) {
      const k = i / n;
      if (this.stage.height(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k) > a.y + (b.y - a.y) * k - 0.25) return false;
    }
    return true;
  }

  private pickSubject(): Subject | null {
    const l = this.stage.subjects().filter((s) => s.score > 0);
    if (!l.length) return null;
    // les plus intéressants d'abord, avec un peu de hasard
    return l.map((s) => ({ s, k: s.score * (0.5 + Math.random()) })).sort((a, b) => b.k - a.k)[0].s;
  }

  private choose(): Shot {
    const st = this.stage;
    const seq: Kind[] = ['drone', 'suivi', 'eau', 'suivi', 'approche', 'suivi', 'plage', 'suivi', 'grue', 'suivi', 'eau', 'zenith', 'suivi'];
    let kind = this.force ?? seq[this.i++ % seq.length];
    if (kind === 'plage' && !st.beach) kind = 'suivi';
    const R = st.radius;
    // soleil plutôt de côté ou de trois quarts arrière : visages éclairés, reflets sur l'eau
    const sunA = Math.atan2(st.sun.z, st.sun.x);
    const side = Math.random() < 0.5 ? 1 : -1;
    const base: Shot = { kind, dur: 8, a: sunA + side * (0.5 + Math.random() * 1.1), dir: side, dist: R * 1.5, h: R * 0.4 + 5, fov: 34, sub: null, from: new THREE.Vector3(), drift: new THREE.Vector3() };
    switch (kind) {
      case 'drone':
        return { ...base, dur: 10, dist: R * (1.45 + Math.random() * 0.35), h: 7 + R * 0.34, fov: 32 };
      case 'approche':
        return { ...base, dur: 9, dist: R * 1.7, h: 3.2 + R * 0.12, fov: 28 };
      case 'zenith':
        return { ...base, dur: 7, h: R * 1.9 + 8, fov: 34 };
      case 'grue':
        return { ...base, dur: 9, dist: R * 1.05, h: 1.1, fov: 32 };
      case 'plage':
        return { ...base, dur: 9, fov: 30 };
      case 'eau':
      case 'suivi': {
        for (let n = 0; n < 6; n++) {
          const sub = this.pickSubject();
          if (!sub) break;
          const low = kind === 'eau';
          const opts: { v: number; p: THREE.Vector3; a: number; d: number; h: number }[] = [];
          for (let k = 0; k < 22; k++) {
            const a = Math.random() * 6.283;
            const d = low ? 6 + Math.random() * 7 : 9 + Math.random() * 13;
            const h = low ? 0.42 + Math.random() * 0.4 : 1.5 + Math.random() * 2.6 + Math.max(0, sub.pos.y) * 0.8;
            const p = new THREE.Vector3(sub.pos.x + Math.cos(a) * d, h, sub.pos.z + Math.sin(a) * d);
            if (p.y < st.floor(p.x, p.z) || st.height(p.x, p.z) > p.y - 0.7) continue;
            V.set(sub.pos.x, Math.max(sub.pos.y, -0.2) + sub.h * 0.8, sub.pos.z);
            if (!this.clear(p, V)) continue;
            // de face ou de trois quarts, soleil dans le dos de la caméra, parc à l'arrière-plan
            const face = Math.cos(Math.atan2(p.x - sub.pos.x, p.z - sub.pos.z) - sub.yaw);
            const light = Math.cos(a - sunA);
            const bg = Math.cos(a - Math.atan2(sub.pos.z - st.center.z, sub.pos.x - st.center.x));
            const v = face * 0.8 + light * 0.45 + bg * 0.55 - Math.abs(d - (low ? 8 : 14)) * 0.03 + Math.random() * 0.3;
            opts.push({ v, p, a, d, h });
          }
          // le sujet doit rester visible maintenant et là où il sera dans deux secondes
          const ahead = sub.next?.() ?? [];
          const then = new THREE.Vector3(sub.pos.x + Math.sin(sub.yaw) * sub.v * 2, Math.max(sub.pos.y, -0.2) + sub.h * 0.8, sub.pos.z + Math.cos(sub.yaw) * sub.v * 2);
          V.set(sub.pos.x, Math.max(sub.pos.y, -0.2) + sub.h * 0.55, sub.pos.z);
          const best = opts.sort((a, b) => b.v - a.v).slice(0, 5).find((o) => !st.hides(o.p, V) && (ahead.length ? ahead.every((q) => !st.hides(o.p, q)) : sub.v < 0.3 || !st.hides(o.p, then)));
          if (!best) continue;
          // focale : la personne occupe environ la moitié de l'image (plus large au ras de l'eau)
          const frame = low ? 3.6 : 2.5 + Math.random() * 1.6;
          const fov = clamp(((2 * Math.atan(frame / 2 / best.d)) * 180) / Math.PI, 9, 36);
          const s = (Math.random() < 0.5 ? 1 : -1) * (low ? 0.28 : 0.16);
          return { ...base, sub, a: best.a, dist: best.d, h: best.h, fov, dur: 5.5 + Math.random() * 3, from: best.p, drift: new THREE.Vector3(-Math.sin(best.a) * s, low ? 0 : 0.03, Math.cos(best.a) * s) };
        }
        return { ...base, kind: 'drone', dur: 9, dist: R * 1.4, h: 6 + R * 0.3, fov: 30 };
      }
    }
  }

  update(dt: number) {
    const { cam, stage: st } = this;
    this.time += dt;
    this.t += dt;
    const sb = this.shot?.sub;
    if (sb && this.t - this.seenT > 0.35) {
      this.seenT = this.t;
      V.set(sb.pos.x, Math.max(sb.pos.y, -0.2) + sb.h * 0.8, sb.pos.z);
      this.masked = this.stage.hides(this.cam.position, V) ? this.masked + 1 : 0;
    }
    const lost = sb && (!sb.alive() || this.masked >= 3);
    if (!this.shot || this.t > this.shot.dur || (lost && this.t > 2.5)) {
      this.shot = this.choose();
      this.t = 0;
      this.seenT = 0;
      this.masked = 0;
      this.film?.jump();
      cam.fov = this.shot.fov;
      cam.updateProjectionMatrix();
    }
    const s = this.shot!;
    const first = this.t === 0;
    const u = this.t / s.dur;
    const R = st.radius,
      c = st.center;
    const look = V;
    let shake = 0.0016,
      aperture = 0;
    const pos = cam.position;
    switch (s.kind) {
      case 'drone': {
        const a = s.a + s.dir * u * 0.34;
        const d = s.dist * (1 - u * 0.1);
        pos.set(c.x + Math.cos(a) * d, s.h - u * 1.2, c.z + Math.sin(a) * d);
        look.set(c.x, 0.4, c.z);
        break;
      }
      case 'approche': {
        const d = s.dist - u * R * 0.55;
        pos.set(c.x + Math.cos(s.a) * d, s.h, c.z + Math.sin(s.a) * d);
        look.set(c.x + Math.cos(s.a) * R * 0.15, 1.2, c.z + Math.sin(s.a) * R * 0.15);
        break;
      }
      case 'zenith': {
        const a = s.a + s.dir * u * 0.22;
        pos.set(c.x + Math.cos(a) * R * 0.35, s.h * (1 - u * 0.12), c.z + Math.sin(a) * R * 0.35);
        look.copy(c);
        break;
      }
      case 'grue': {
        const e = u * u * (3 - 2 * u);
        pos.set(c.x + Math.cos(s.a) * s.dist, 0.9 + e * (4 + R * 0.35), c.z + Math.sin(s.a) * s.dist);
        look.set(c.x, 1.3 - e * 0.8, c.z);
        shake = 0.001;
        break;
      }
      case 'plage': {
        const b = st.beach!;
        const sx = -b.land.z,
          sz = b.land.x;
        const off = 17 - u * 4,
          l = s.dir * (7 - u * 9);
        pos.set(b.shore.x - b.land.x * off + sx * l, 2.3, b.shore.z - b.land.z * off + sz * l);
        look.set(b.shore.x + b.land.x * 6, 1.5, b.shore.z + b.land.z * 6);
        break;
      }
      default: {
        const p = s.sub!;
        pos.copy(s.from).addScaledVector(s.drift, this.t);
        if (s.kind === 'eau') pos.y = Math.max(0.3, s.from.y + wob(this.time * 0.6, 2) * 0.05);
        look.set(p.pos.x + Math.sin(p.yaw) * 0.35, Math.max(p.pos.y, -0.6) + p.h * 0.72, p.pos.z + Math.cos(p.yaw) * 0.35);
        shake = s.kind === 'eau' ? 0.0045 : 0.0026;
        aperture = s.kind === 'eau' ? 0.006 : 0.0085;
        // le sujet s'éloigne : le cadreur élargit ou resserre doucement
        break;
      }
    }
    pos.y = Math.max(pos.y, st.floor(pos.x, pos.z));
    // le cadreur suit avec un léger retard, sans à-coups
    if (first) {
      this.aim.copy(look);
      this.was.copy(look);
      this.vel.set(0, 0, 0);
      this.lead.set(0, 0, 0);
    } else {
      // il anticipe le mouvement du sujet
      const lk = Math.min(1, dt * 7) / Math.max(dt, 1e-3);
      const e = Math.min(1, dt * 7);
      this.lead.set(this.lead.x * (1 - e) + (look.x - this.was.x) * lk, this.lead.y * (1 - e) + (look.y - this.was.y) * lk, this.lead.z * (1 - e) + (look.z - this.was.z) * lk).clampLength(0, 5);
      this.was.copy(look);
      const k = s.sub ? 26 : 12,
        damp = 2 * Math.sqrt(k);
      const h = Math.min(dt, 0.05);
      this.vel.x += ((look.x - this.aim.x) * k + (this.lead.x - this.vel.x) * damp) * h;
      this.vel.y += ((look.y - this.aim.y) * k + (this.lead.y - this.vel.y) * damp) * h;
      this.vel.z += ((look.z - this.aim.z) * k + (this.lead.z - this.vel.z) * damp) * h;
      this.aim.addScaledVector(this.vel, h);
    }
    const dist = pos.distanceTo(this.aim);
    const sh = shake * dist * clamp(cam.fov / 26, 0.35, 1.2);
    cam.lookAt(this.aim.x + wob(this.time, 1) * sh, this.aim.y + wob(this.time, 7) * sh * 0.8, this.aim.z + wob(this.time, 4) * sh);
    cam.rotateZ(wob(this.time * 0.5, 9) * shake * 0.9);
    // mise au point : elle rattrape le sujet
    this.focus = first ? dist * (s.sub ? 1.12 : 1) : this.focus + (dist - this.focus) * Math.min(1, dt * 3.2);
    if (this.film) {
      this.film.focus = this.focus;
      this.film.aperture = aperture * clamp(14 / cam.fov, 0.5, 1.25);
    }
  }

  get target() {
    return this.aim;
  }
}
