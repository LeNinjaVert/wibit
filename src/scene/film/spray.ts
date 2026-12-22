import type { Drop, Ripple } from './film';

/* Éclaboussures, sillages et gouttes : positions calculées ici, dessinées par le rendu de la visite. */

const G = 9.81;
interface P extends Drop {
  life: number;
  age: number;
  a0: number;
  drag: number;
}

export class Spray {
  readonly drops: P[] = [];
  readonly ripples: Ripple[] = [];

  /** Entrée dans l'eau : couronne de gouttes, gerbe centrale, remous et écume. force ≈ 0,3 (pied) à 1,6 (bombe). */
  splash(x: number, z: number, force: number, vx = 0, vz = 0) {
    const n = Math.round(46 + force * 95);
    for (let i = 0; i < n && this.drops.length < 3400; i++) {
      const a = Math.random() * 6.283,
        r = 0.12 + Math.random() * 0.22 * (0.6 + force * 0.5);
      const up = (1.3 + Math.random() * 2.7) * Math.sqrt(force) * (Math.random() < 0.18 ? 1.35 : 1),
        out = (0.5 + Math.random() * 1.7) * Math.sqrt(force);
      this.add(x + Math.cos(a) * r, 0.02, z + Math.sin(a) * r, Math.cos(a) * out + vx * 0.25, up, Math.sin(a) * out + vz * 0.25, 0.006 + Math.pow(Math.random(), 3) * 0.026 * (0.6 + force * 0.4), 1.6, 0.85, 0.4);
    }
    // brume d'eau : quelques voiles larges et légers
    for (let i = 0; i < 6 + force * 9; i++) {
      const a = Math.random() * 6.283;
      this.add(x + Math.cos(a) * 0.2, 0.1 + Math.random() * 0.25, z + Math.sin(a) * 0.2, Math.cos(a) * 0.7 * force, (0.9 + Math.random() * 1.6) * Math.sqrt(force), Math.sin(a) * 0.7 * force, 0.12 + Math.random() * 0.2 * force, 0.75, 0.75, 1.6);
    }
    this.ripple(x, z, 0.055 * force + 0.03, 0.85 * Math.min(1, force), 4.6, 2.6 + force * 0.6);
    this.ripple(x, z, 0.04 * force, 0, 3.4, 3.2, -0.35);
    for (let i = 0; i < 3 * force; i++) {
      const a = Math.random() * 6.283,
        d = 0.3 + Math.random() * 0.6;
      this.ripple(x + Math.cos(a) * d, z + Math.sin(a) * d, 0, 0.5, 4 + Math.random() * 3, 0.55 + Math.random() * 0.5, -0.1);
    }
  }

  /** Remous d'un nageur, d'une jambe qui trempe. */
  ripple(x: number, z: number, amp: number, foam: number, life: number, r: number, age = 0) {
    this.ripples.push({ x, z, r, age, life, amp, foam });
    if (this.ripples.length > 420) this.ripples.shift();
  }

  /** Quelques gouttes qui tombent d'un corps mouillé ou d'un bras qui sort de l'eau. */
  drip(x: number, y: number, z: number, vx = 0, vz = 0) {
    this.add(x, y, z, vx + (Math.random() - 0.5) * 0.3, 0.1, vz + (Math.random() - 0.5) * 0.3, 0.003 + Math.random() * 0.003, 0.9, 0.4, 0.1);
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, a0: number, drag: number) {
    this.drops.push({ x, y, z, vx, vy, vz, size, alpha: a0, a0, life: life * (0.7 + Math.random() * 0.5), age: 0, drag });
  }

  step(dt: number) {
    let n = 0;
    for (const p of this.drops) {
      p.age += dt;
      if (p.age > p.life || (p.y < -0.02 && p.vy < 0)) {
        if (p.size > 0.017 && p.size < 0.09 && p.y < 0 && Math.random() < 0.22) this.ripple(p.x, p.z, 0.012, 0, 0.9, 0.4);
        continue;
      }
      const mist = p.size >= 0.09;
      p.vy -= G * dt * (mist ? 0.55 : 1);
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vz *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (mist) p.size += dt * 0.35;
      p.alpha = p.a0 * (1 - Math.pow(p.age / p.life, 2));
      this.drops[n++] = p;
    }
    this.drops.length = n;
    n = 0;
    for (const r of this.ripples) {
      r.age += dt;
      if (r.age < r.life) this.ripples[n++] = r;
    }
    this.ripples.length = n;
  }
}
