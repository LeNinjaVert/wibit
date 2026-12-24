import * as THREE from 'three';

/*
 * Son de la visite. Tout part de ce qui est à l'image : une entrée dans l'eau, un rebond, une glissade sont joués
 * à l'instant et à l'endroit où ils se voient (volume, côté et sourdeur selon la caméra). Dessous, une ambiance
 * continue : clapotis, enfants qui jouent, et au lac la rive et les oiseaux. Fichiers : scripts/sounds/build.py.
 */

/** Variantes de chaque bruit : on ne rejoue jamais deux fois de suite la même. */
const SETS = { plouf: 5, eclat: 4, brasse: 6, sortie: 0, pas: 6, prise: 0, rire: 2, joie: 5, rebond: 3, sifflet: 2 } as const;
export type Noise = keyof typeof SETS;
/** Boucles : durée utile, entourée d'une demi-seconde de marge (le mp3 ajoute un blanc aux extrémités). */
const LOOPS = { clapotis: 16, enfants: 18.6, rive: 13.6, oiseaux: 19, glisse: 3 } as const;
type Loop = keyof typeof LOOPS;
/** Temps mort entre deux bruits de la même famille, en secondes : une foule reste lisible. */
const REST: Record<Noise, number> = { plouf: 0.05, eclat: 0.06, brasse: 0.35, sortie: 0.3, pas: 0.16, prise: 0.25, rire: 4.5, joie: 2.6, rebond: 0.05, sifflet: 24 };

/** Portée des petits bruits, en mètres : au-delà, ils se perdent dans l'ambiance (5 m pour les autres). */
const NEAR: Partial<Record<Noise, number>> = { pas: 1.8, prise: 2.2, brasse: 3 };
const VOICES = 22;
const KEY = 'parkcraft:son';

export interface NoiseOpts {
  gain?: number;
  rate?: number;
  /** Coupe le son au bout de tant de secondes, en fondu. */
  dur?: number;
  delay?: number;
}

interface Follow {
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  tone: BiquadFilterNode;
  seen: number;
}
interface Bed {
  gain: GainNode;
  tone: BiquadFilterNode;
}

let files: Promise<Map<string, ArrayBuffer>> | null = null;
/** Tous les fichiers attendus dans public/sounds. */
export const soundNames = () => [...Object.keys(LOOPS), ...Object.entries(SETS).flatMap(([n, k]) => (k ? Array.from({ length: k }, (_, i) => `${n}${i + 1}`) : [n]))];

/** Les fichiers ne sont demandés qu'à la première visite ; un son manquant n'empêche rien. */
function loadFiles() {
  return (files ??= Promise.all(
    soundNames().map(async (n): Promise<[string, ArrayBuffer] | null> => {
      try {
        const r = await fetch(`/sounds/${n}.mp3`);
        return r.ok ? [n, await r.arrayBuffer()] : null;
      } catch {
        return null;
      }
    }),
  ).then((l) => {
    const got = l.filter((x) => x !== null);
    // hors connexion : on réessaiera à la prochaine visite
    if (!got.length) files = null;
    return new Map(got);
  }));
}

export const soundWanted = () => {
  try {
    return localStorage.getItem(KEY) !== 'non';
  } catch {
    return true;
  }
};

/** Force à l'oreille selon la distance : 1 jusqu'à `near`, puis décroissance naturelle. */
export const falloff = (d: number, near = 5) => (d <= near ? 1 : near / (near + (d - near) * 1.15));

export class VisitSound {
  on = soundWanted();
  private out: GainNode;
  private dry: GainNode;
  private echo: GainNode;
  private bank = new Map<string, AudioBuffer>();
  private last = new Map<Noise, { t: number; k: number }>();
  private follows = new Map<object, Follow>();
  private beds = new Map<Loop, Bed>();
  private live = 0;
  private ready = false;
  private closed = false;
  private eye = new THREE.Vector3();
  private right = new THREE.Vector3(1, 0, 0);
  private zoom = 1;

  /** À créer pendant le clic qui lance la visite : le navigateur refuse le son sans geste de l'utilisateur. */
  static open(pool: boolean): VisitSound | null {
    try {
      return new VisitSound(new AudioContext({ latencyHint: 'interactive' }), pool);
    } catch {
      return null;
    }
  }

  constructor(
    private ctx: BaseAudioContext,
    private pool: boolean,
  ) {
    // sortie : volume général, puis limiteur (vingt plongeons d'un coup ne saturent pas)
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -10;
    lim.knee.value = 8;
    lim.ratio.value = 12;
    lim.attack.value = 0.003;
    lim.release.value = 0.18;
    this.out.connect(lim).connect(ctx.destination);
    this.dry = ctx.createGain();
    this.dry.connect(this.out);
    // l'eau et les parois renvoient le son : nettement en piscine, à peine au lac
    const room = ctx.createConvolver();
    room.buffer = this.impulse(pool ? 1.5 : 0.7);
    this.echo = ctx.createGain();
    this.echo.gain.value = pool ? 0.34 : 0.07;
    this.echo.connect(room).connect(this.out);
    if (ctx instanceof AudioContext) {
      document.addEventListener('visibilitychange', this.watch);
      addEventListener('pointerdown', this.watch);
      addEventListener('keydown', this.watch);
      this.watch();
    }
  }

  /** Onglet caché ou son coupé : on suspend. Au retour (ou au premier geste, si le navigateur l'exigeait) : on reprend. */
  private watch = () => {
    if (this.closed || !(this.ctx instanceof AudioContext)) return;
    if (document.hidden) void this.ctx.suspend();
    else if (this.on) void this.ctx.resume();
  };

  async load() {
    const got = await loadFiles();
    await Promise.all(
      [...got].map(async ([n, data]) => {
        try {
          // decodeAudioData vide le tampon reçu : on lui donne une copie
          this.bank.set(n, await this.ctx.decodeAudioData(data.slice(0)));
        } catch {
          /* format refusé : ce bruit-là manquera */
        }
      }),
    );
    if (this.closed) return;
    for (const n of this.pool ? (['clapotis', 'enfants'] as Loop[]) : (['clapotis', 'enfants', 'rive', 'oiseaux'] as Loop[])) {
      const src = this.loop(n);
      if (!src) continue;
      const tone = this.ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 12000;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(tone).connect(gain).connect(this.dry);
      if (n === 'enfants' || this.pool) gain.connect(this.echo);
      src.start(0, 0.5 + Math.random() * LOOPS[n]);
      this.beds.set(n, { gain, tone });
    }
    this.ready = true;
    this.fade(this.on ? 1 : 0, 1.4);
  }

  toggle() {
    this.on = !this.on;
    try {
      localStorage.setItem(KEY, this.on ? 'oui' : 'non');
    } catch {
      /* stockage indisponible */
    }
    this.watch();
    this.fade(this.on ? 1 : 0, 0.25);
    // coupé : plus aucun calcul
    if (!this.on) setTimeout(() => !this.on && !this.closed && this.ctx instanceof AudioContext && void this.ctx.suspend(), 400);
    return this.on;
  }

  private fade(v: number, sec: number) {
    this.out.gain.setTargetAtTime(v, this.ctx.currentTime, sec / 3);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    document.removeEventListener('visibilitychange', this.watch);
    removeEventListener('pointerdown', this.watch);
    removeEventListener('keydown', this.watch);
    this.fade(0, 0.45);
    const { ctx } = this;
    if (ctx instanceof AudioContext) setTimeout(() => void ctx.close(), 700);
  }

  /** Réponse du lieu : souffle décroissant, de plus en plus sourd. */
  private impulse(sec: number): AudioBuffer {
    const { sampleRate } = this.ctx;
    const n = Math.round(sampleRate * sec);
    const b = this.ctx.createBuffer(2, n, sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let y = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const k = 0.55 - 0.45 * Math.min(1, t * 2);
        y += ((Math.random() * 2 - 1) * Math.pow(1 - t, 3.2) - y) * k;
        d[i] = i < sampleRate * 0.012 ? 0 : y;
      }
    }
    return b;
  }

  private loop(n: Loop) {
    const buffer = this.bank.get(n);
    if (!buffer) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = 0.5;
    src.loopEnd = 0.5 + LOOPS[n];
    return src;
  }

  /** Place d'un bruit dans l'image. Un téléobjectif rapproche aussi l'oreille. */
  private place(x: number, y: number, z: number, near?: number) {
    const dx = x - this.eye.x,
      dy = y - this.eye.y,
      dz = z - this.eye.z;
    const real = Math.hypot(dx, dy, dz) || 0.01;
    const d = real * this.zoom;
    const side = (dx * this.right.x + dy * this.right.y + dz * this.right.z) / real;
    return { d, gain: falloff(d, near), pan: Math.max(-0.8, Math.min(0.8, (side / Math.max(0.3, this.zoom)) * 0.9)), tone: Math.max(1100, 15000 * Math.exp(-d / 48)) };
  }

  /** Bruit bref, à l'endroit donné. Trop loin, trop tôt ou trop de monde : il est laissé de côté. */
  play(name: Noise, x: number, y: number, z: number, o: NoiseOpts = {}) {
    if (!this.ready || !this.on) return false;
    const { ctx } = this;
    const now = ctx.currentTime + (o.delay ?? 0);
    const was = this.last.get(name);
    if (was && now - was.t < REST[name]) return false;
    const at = this.place(x, y, z, NEAR[name]);
    const gain = at.gain * (o.gain ?? 1);
    if (gain < 0.035 || this.live >= (gain > 0.35 ? VOICES + 8 : VOICES)) return false;
    const k = SETS[name] as number;
    const pick = k ? 1 + (was ? (was.k + Math.floor(Math.random() * (k - 1))) % k : Math.floor(Math.random() * k)) : 0;
    const buffer = this.bank.get(pick ? `${name}${pick}` : name);
    if (!buffer) return false;
    this.last.set(name, { t: now, k: pick });
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = (o.rate ?? 1) * (0.94 + Math.random() * 0.12);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = at.tone;
    const g = ctx.createGain();
    g.gain.value = gain;
    const pan = ctx.createStereoPanner();
    pan.pan.value = at.pan;
    src.connect(tone).connect(g).connect(pan);
    pan.connect(this.dry);
    // plus c'est loin, plus on entend le lieu
    const send = ctx.createGain();
    send.gain.value = 0.5 + Math.min(1, at.d / 25);
    pan.connect(send).connect(this.echo);
    this.live++;
    src.onended = () => {
      this.live--;
      pan.disconnect();
      send.disconnect();
    };
    src.start(now);
    if (o.dur && o.dur < buffer.duration) {
      g.gain.setValueAtTime(gain, now + o.dur * 0.55);
      g.gain.linearRampToValueAtTime(0, now + o.dur);
      src.stop(now + o.dur + 0.02);
    }
    return true;
  }

  /** Bruit continu attaché à quelqu'un (glissade) : à rappeler à chaque image ; il s'éteint dès qu'on l'oublie. */
  follow(who: object, name: Loop, x: number, y: number, z: number, gain: number, rate: number) {
    if (!this.ready || !this.on) return;
    const now = this.ctx.currentTime;
    const at = this.place(x, y, z);
    let f = this.follows.get(who);
    if (!f) {
      if (this.follows.size >= 5 || at.gain * gain < 0.02) return;
      const src = this.loop(name);
      if (!src) return;
      f = { src, gain: this.ctx.createGain(), pan: this.ctx.createStereoPanner(), tone: this.ctx.createBiquadFilter(), seen: now };
      f.gain.gain.value = 0;
      f.tone.type = 'lowpass';
      f.pan.pan.value = at.pan;
      src.connect(f.tone).connect(f.gain).connect(f.pan).connect(this.dry);
      src.start(0, 0.5 + Math.random() * 2);
      this.follows.set(who, f);
    }
    f.seen = now;
    f.gain.gain.setTargetAtTime(at.gain * gain, now, 0.06);
    f.pan.pan.setTargetAtTime(at.pan, now, 0.05);
    f.tone.frequency.setTargetAtTime(at.tone, now, 0.05);
    f.src.playbackRate.setTargetAtTime(rate, now, 0.08);
  }

  /** À chaque image : l'oreille suit la caméra, l'ambiance suit le cadre et l'affluence. */
  update(cam: THREE.PerspectiveCamera, center: THREE.Vector3, radius: number, people: number) {
    this.eye.copy(cam.position);
    this.right.setFromMatrixColumn(cam.matrixWorld, 0);
    this.zoom = Math.max(0.3, Math.min(1.15, Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) / 0.36));
    const now = this.ctx.currentTime;
    for (const [who, f] of this.follows)
      if (now - f.seen > 0.12) {
        f.gain.gain.setTargetAtTime(0, now, 0.05);
        f.src.stop(now + 0.3);
        f.src.onended = () => f.pan.disconnect();
        this.follows.delete(who);
      }
    if (!this.ready) return;
    const high = Math.max(0, cam.position.y);
    const off = Math.max(0, Math.hypot(cam.position.x - center.x, cam.position.z - center.z) - radius) * this.zoom + high * 0.5;
    const near = falloff(off, 14);
    const crowd = Math.min(1, 0.3 + Math.sqrt(people / 90) * 0.75);
    const set = (n: Loop, v: number, tone = 12000) => {
      const b = this.beds.get(n);
      if (!b) return;
      b.gain.gain.setTargetAtTime(v, now, 0.45);
      b.tone.frequency.setTargetAtTime(tone, now, 0.45);
    };
    set('clapotis', 0.52 * falloff(high * this.zoom, 3) + 0.06);
    set('enfants', 0.62 * crowd * near, 2200 + 8500 * near);
    set('rive', 0.28);
    set('oiseaux', 0.4);
  }
}
