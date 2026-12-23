import { buildBeach, type Standee } from './beach';
import * as THREE from 'three';
import { spec } from '../catalog/modules';
import { moduleOBB, obbCorners, rotate, worldPorts, type OBB } from '../core/geometry';
import { buildGraph } from '../core/graph';
import { pointInPolygon, siteOutline } from '../core/region';
import type { ModuleSpec, Placed, Vec2, ZoneSpec } from '../core/types';
import type { Store } from '../editor/store';
import { makeRng, type Rng } from '../generator/rng';
import { Actor, type Act, type Cue } from '../people/actor';
import { Crowd, MAX_PEOPLE } from '../people/crowd';
import { loadPeople, type PeopleData } from '../people/data';
import { guardLook, makeLook, type Kind } from '../people/look';
import { Director, type Subject } from './film/director';
import { Film, filmSupported } from './film/film';
import { buildHorizon } from './film/horizon';
import { Spray } from './film/spray';
import type { Viewport } from './viewport';

/*
 * Mode Play : le parc un jour d'été, filmé.
 *
 * - Personnes réalistes (src/people) animées par des mouvements captés : marche, course, équilibre,
 *   escalade, glissades, nage, conversations, fous rires. Groupes d'amis et familles restent ensemble.
 * - La hauteur des pieds est lue sur la géométrie réelle des modules (relevé par rayons sur le modèle
 *   3D affiché, y compris les modèles GLB).
 * - Chacun suit le graphe des connexions en tenant sa droite, attend quand quelqu'un le précède, fait
 *   la queue en haut des toboggans (un seul à la fois), glisse assis le long de la pente réelle puis
 *   tombe dans la zone de réception, saute depuis les zones de saut, rebondit sur les trampolines,
 *   s'assoit au bord des plateformes, perd parfois l'équilibre sur les passages étroits.
 * - Aucun saut ni plongeon sur un module : les réceptions se font en eau libre. Dans l'eau, le gilet
 *   les maintient à la surface ; ils nagent en contournant les modules jusqu'à un accès.
 * - Les postes de surveillance sont occupés par un sauveteur ; les baigneurs n'y montent pas.
 * - L'image passe par src/scene/film (eau, ciel, objectif, montage) ; la conception n'en dépend pas.
 */

type State = 'walk' | 'idle' | 'sit' | 'queue' | 'bounce' | 'jump' | 'slide' | 'fall' | 'float' | 'swim' | 'climbout' | 'guard' | 'wobble' | 'extra';
type Gait = 'walk' | 'climb' | 'down';

interface Agent {
  rng: Rng;
  state: State;
  gait: Gait;
  pos: THREE.Vector3;
  /** Cap : le personnage regarde vers (sin yaw, cos yaw). */
  yaw: number;
  pitch: number;
  mod: ModInfo | null;
  path: Vec2[];
  seg: number;
  segT: number;
  speed: number;
  timer: number;
  outPort: string | null;
  /** Fin de chemin : toboggan, saut dans une zone, glissade latérale. */
  plan: 'slide' | 'jump' | null;
  slidePts: THREE.Vector3[];
  slideS: number;
  slideV: number;
  landing: THREE.Vector3;
  swimTo: { x: number; z: number; uid: string } | null;
  lane: number;
  wait: number;
  /** Pause en cours de route : port à prendre ensuite. */
  afterPause?: string | null;
  from: THREE.Vector3;
  to: THREE.Vector3;
  dur: number;
  t: number;
  arc: number;
  style: number;
  phase: number;
  scale: number;
  delay: number;
  actor: Actor;
  slot: number;
  /** Amis ou famille : même numéro. */
  group: number;
  child: boolean;
  /** Occupation pendant une pause ou dans l'eau. */
  mood: Act;
  moodT: number;
  /** Point regardé et temps restant. */
  gaze: THREE.Vector3;
  gazeT: number;
  /** Vitesse réelle, pente, course en cours, enfoncement après un plongeon. */
  v: number;
  slope: number;
  rush: number;
  vy: number;
  emit: number;
  careful: boolean;
  /** Écart pris pour ne pas se marcher dessus. */
  ox: number;
  oz: number;
  gone: boolean;
}

interface WPort {
  x: number;
  z: number;
  dx: number;
  dz: number;
  w: number;
}

interface ModInfo {
  p: Placed;
  s: ModuleSpec;
  ports: Map<string, WPort>;
  /** port -> [voisin, port du voisin] */
  links: Map<string, [string, string]>;
  obb: OBB;
  r: number;
  watch: boolean;
}

interface HMap {
  step: number;
  nx: number;
  nz: number;
  L: number;
  W: number;
  h: Float32Array;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Hauteur approchée (pieds) quand le relevé 3D ne donne rien. */
function surface(s: ModuleSpec, lx: number): number {
  const u = clamp((lx + s.L / 2) / s.L, 0, 1);
  const base = 0.2;
  const H = Math.min(s.H, 4);
  const hump = base + Math.sin(Math.PI * u) * Math.max(0, H - base);
  const plateau = base + Math.min(1, Math.min(u, 1 - u) * 5) * Math.max(0, H * 0.92 - base);
  switch (s.model.kind) {
    case 'ramp':
    case 'humps':
    case 'log':
    case 'bridge':
    case 'dome':
    case 'twist':
    case 'roller':
    case 'gapjump':
      return hump;
    case 'beam':
      return base + (H - base) * 0.9;
    case 'tower':
    case 'deck':
    case 'targetjump':
    case 'watch':
      return plateau;
    case 'bars':
      return s.model.style === 'level' ? plateau : base;
    case 'tramp':
      return 0.45;
    case 'wave':
    case 'mountain':
    case 'actionloop':
    case 'springboard':
      return base + Math.min(1, u / 0.2) * (H - base);
    case 'turn':
      return s.model.variant === 'curve' ? 0.45 : base;
    default:
      return base;
  }
}


/** Rapproche l'angle a de b d'au plus k (radians). */
function turn(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + clamp(d, -k, k);
}
/** Compositions de groupes : seuls, familles, bandes d'amis. */
const CAST: Kind[][][] = [
  [['homme'], ['femme'], ['ado'], ['adote']],
  [
    ['homme', 'fille', 'garcon', 'femme'],
    ['femme', 'garcon', 'fille'],
    ['homme', 'garcon'],
    ['ado', 'ado', 'adote', 'ado'],
    ['adote', 'adote', 'ado'],
    ['homme', 'femme'],
    ['homme', 'femme', 'homme', 'femme'],
    ['garcon', 'ado', 'garcon', 'fille'],
    ['fille', 'adote', 'fille'],
  ],
];
/** Modules où l'on avance bras écartés, en cherchant son équilibre. */
const NARROW = new Set(['beam', 'log', 'gapjump', 'roller', 'twist', 'bridge', 'roundabout']);

export class PlayMode {
  active = false;
  cinematic = true;
  ratio = 0.5;
  private agents: Agent[] = [];
  private guards: Agent[] = [];
  private mods = new Map<string, ModInfo>();
  private hmaps = new Map<string, HMap>();
  private access: { x: number; z: number; uid: string }[] = [];
  private slideBusy = new Map<string, number>();
  private time = 0;
  private group = new THREE.Group();
  private rng = makeRng(42);
  private data: PeopleData | null = null;
  private crowd: Crowd | null = null;
  private slots: number[] = [];
  private groups = 0;
  private extras: Agent[] = [];
  /** Rendu « caméra » (null si la carte graphique ne le permet pas). */
  film: Film | null = null;
  director: Director | null = null;
  private spray = new Spray();
  private leave: (() => void) | null = null;
  private event = { x: 0, y: 0, z: 0, t: 99, big: false };
  private hideUI = 0;
  /** Plage (ponton, caisse…) : point de berge et direction de la terre, pour le plan « arrivée ». */
  private beach: { shore: { x: number; z: number }; land: { x: number; z: number } } | null = null;
  private center = new THREE.Vector3();
  private radius = 30;
  private ui: HTMLElement | null = null;
  private savedCam: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private savedOpts: Viewport['opts'] | null = null;
  private grid = new Map<number, Agent[]>();
  onExit?: () => void;

  constructor(
    private viewport: Viewport,
    private store: Store,
  ) {}

  get capacity() {
    return this.store.derived.stats.capacity;
  }

  start() {
    if (this.active || !this.store.project.modules.length) return false;
    this.active = true;
    this.savedCam = { pos: this.viewport.camera.position.clone(), target: this.viewport.controls.target.clone() };
    this.mountUI();
    document.body.classList.add('playing');
    void this.open();
    return true;
  }

  /** Charge les personnes puis lève le rideau ; sans elles, la visite ne démarre pas. */
  private async open() {
    const wait = document.createElement('div');
    wait.className = 'play-wait';
    wait.innerHTML = '<span>Préparation de la visite…</span>';
    document.body.appendChild(wait);
    try {
      this.data = await loadPeople();
      // laisse le voile s'afficher avant le calcul des surfaces
      await new Promise((r) => setTimeout(r, 60));
      if (!this.active) return;
      this.begin(this.data);
    } catch (e) {
      console.error(e);
      this.stop();
      wait.classList.add('error');
      wait.innerHTML = '<span>La visite n’a pas pu se charger. Vérifiez la connexion, puis réessayez.</span>';
      setTimeout(() => wait.remove(), 4000);
      return;
    } finally {
      if (!wait.classList.contains('error')) {
        wait.classList.add('out');
        setTimeout(() => wait.remove(), 900);
      }
    }
  }

  private begin(data: PeopleData) {
    const { viewport, store } = this;
    const site = store.project.site;
    this.time = 0;
    this.slideBusy.clear();
    this.buildWorld();
    this.crowd = new Crowd(data);
    this.slots = Array.from({ length: MAX_PEOPLE }, (_, i) => MAX_PEOPLE - 1 - i);
    this.group.add(this.crowd.group);
    viewport.scene.add(this.group);
    // ambiance de plage (lacs et sites réels) : ponton, caisse, file d'attente, glacier, palmiers, familles
    const beach = buildBeach(site, store.project.modules);
    this.beach = beach ? { shore: beach.shore, land: beach.land } : null;
    if (beach) this.group.add(beach.group);
    // pas de repères techniques pendant la lecture
    this.savedOpts = { ...viewport.opts };
    Object.assign(viewport.opts, { grid: false, ports: false, zones: false, anchors: false, buoys: false, decor: true, watch: false });
    viewport.refreshOverlays();
    this.group.add(buildHorizon(site));
    this.agents = [];
    this.extras = [];
    this.spawnGuards();
    for (const p of beach?.people ?? this.poolside()) this.addExtra(p);
    this.spawn(Math.max(1, Math.round(this.capacity * this.ratio)));

    const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(51), THREE.MathUtils.degToRad(214));
    if (filmSupported(viewport.renderer)) {
      this.film = new Film(viewport.renderer, viewport.scene, viewport.camera, site, sun);
      const show = viewport.enterShow(sun, this.film.env);
      this.leave = show.restore;
      this.film.hidden = show.hidden;
      this.film.drops = this.spray.drops;
      this.film.ripples = this.spray.ripples;
      this.film.onLevel = (l) => l === 0 && show.plain();
      this.film.fade = 0;
      viewport.renderWith = (dt) => this.film!.render(dt);
    }
    this.director = new Director(viewport.camera, this.film, {
      center: this.center,
      radius: this.radius,
      beach: this.beach,
      sun,
      subjects: () => this.subjects(),
      height: (x, z) => this.topAt(x, z),
      hides: (a, b) => this.hides(a, b),
      floor: (x, z) => this.camFloor(x, z),
    });
    this.setCinematic(true);
    viewport.onFrame = (dt) => this.update(Math.min(dt, 0.05));
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    const { viewport } = this;
    viewport.onFrame = undefined;
    this.leave?.();
    this.leave = null;
    this.film?.dispose();
    this.film = null;
    this.director = null;
    viewport.scene.remove(this.group);
    // arbres, plage : ressources propres à la visite
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const t of Array.isArray(m.material) ? m.material : [m.material]) {
        (t as THREE.MeshStandardMaterial).map?.dispose();
        t.dispose();
      }
    });
    this.crowd?.dispose();
    this.crowd = null;
    this.group.clear();
    this.agents = [];
    this.guards = [];
    this.extras = [];
    this.spray = new Spray();
    document.body.classList.remove('playing', 'play-idle');
    window.removeEventListener('pointermove', this.wake);
    this.ui?.remove();
    this.ui = null;
    viewport.controls.enabled = true;
    if (this.savedOpts) {
      Object.assign(viewport.opts, this.savedOpts);
      this.savedOpts = null;
      viewport.refreshOverlays();
    }
    if (this.savedCam) {
      viewport.camera.position.copy(this.savedCam.pos);
      viewport.controls.target.copy(this.savedCam.target);
    }
    viewport.controls.update();
    this.onExit?.();
  }

  // ------------------------------------------------------------ monde

  private buildWorld() {
    const mods = this.store.project.modules;
    const graph = buildGraph(mods);
    this.mods.clear();
    for (const p of mods) {
      const s = spec(p.type);
      const ports = new Map(worldPorts(p, s).map((w) => [w.port.id, { x: w.x, z: w.z, dx: w.dx, dz: w.dz, w: w.port.w }]));
      this.mods.set(p.uid, { p, s, ports, links: new Map(), obb: moduleOBB(p, s), r: Math.hypot(s.L, s.W) / 2, watch: s.role === 'watch' });
    }
    for (const l of graph.links) {
      this.mods.get(l.a)!.links.set(l.aPort, [l.b, l.bPort]);
      this.mods.get(l.b)!.links.set(l.bPort, [l.a, l.aPort]);
    }
    this.buildHeightmaps();
    // points d'accès depuis l'eau : modules d'entrée / step-up, modules autonomes et extrémités libres (jamais un poste de surveillance)
    this.access = [];
    for (const mi of this.mods.values()) {
      const { p, s } = mi;
      if (mi.watch) continue;
      if (s.role === 'entry' || s.stepUp || (s.role === 'standalone' && s.L * s.W > 4)) {
        const c = obbCorners(moduleOBB(p, s, 0.55));
        for (let i = 0; i < 4; i++) this.access.push({ x: (c[i].x + c[(i + 1) % 4].x) / 2, z: (c[i].z + c[(i + 1) % 4].z) / 2, uid: p.uid });
      }
      for (const [id, w] of mi.ports) if (!mi.links.has(id) && s.role !== 'terminal') this.access.push({ x: w.x + w.dx * 0.55, z: w.z + w.dz * 0.55, uid: p.uid });
    }
    this.access = this.access.filter((q) => this.free(q.x, q.z, 0.2, q.uid));
    if (!this.access.length) for (const mi of this.mods.values()) if (!mi.watch) this.access.push({ x: mi.p.x + mi.s.L / 2 + 0.5, z: mi.p.z, uid: mi.p.uid });
    // cadrage
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const mi of this.mods.values())
      for (const c of obbCorners(mi.obb)) {
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minZ = Math.min(minZ, c.z);
        maxZ = Math.max(maxZ, c.z);
      }
    this.center.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
    this.radius = Math.max(12, Math.hypot(maxX - minX, maxZ - minZ) / 2);
  }

  /** Relevé des surfaces praticables : rayons verticaux sur le modèle 3D affiché de chaque module. */
  private buildHeightmaps() {
    this.hmaps.clear();
    const ray = new THREE.Raycaster();
    ray.params.Line = { threshold: 0 };
    ray.params.Points = { threshold: 0 };
    const down = new THREE.Vector3(0, -1, 0);
    const o = new THREE.Vector3();
    const cache = new Map<string, HMap>(); // même type et même rotation de modèle : même relevé
    for (const mi of this.mods.values()) {
      const { p, s } = mi;
      const obj = this.viewport.moduleModel(p.uid);
      if (!obj) continue;
      const key = s.id;
      const known = cache.get(key);
      if (known) {
        this.hmaps.set(p.uid, known);
        continue;
      }
      obj.updateWorldMatrix(true, true);
      const step = Math.max(0.25, Math.sqrt((s.L * s.W) / 1400));
      const nx = Math.ceil(s.L / step) + 1,
        nz = Math.ceil(s.W / step) + 1;
      const h = new Float32Array(nx * nz).fill(NaN);
      const cap = Math.max(1, s.H) + 0.45;
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
          const lx = Math.min(s.L / 2, -s.L / 2 + i * step),
            lz = Math.min(s.W / 2, -s.W / 2 + j * step);
          const w = rotate(lx, lz, p.rot);
          o.set(p.x + w.x, cap + 3, p.z + w.z);
          ray.set(o, down);
          ray.far = cap + 4;
          for (const hit of ray.intersectObject(obj, true)) {
            if (!(hit.object as THREE.Mesh).isMesh || hit.point.y > cap) continue;
            if (hit.point.y > 0.03) h[j * nx + i] = hit.point.y;
            break;
          }
        }
      // paroi percée d'une cible : on passe par le trou, à quatre pattes
      if (s.id === 'targetjump')
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (Math.abs(-s.W / 2 + j * step) < 0.5 && -s.L / 2 + i * step > 0.6) h[j * nx + i] = 0.4;
      const hm = { step, nx, nz, L: s.L, W: s.W, h };
      cache.set(key, hm);
      this.hmaps.set(p.uid, hm);
    }
  }

  /** Hauteur des pieds sur un module au point (x, z) : relevé 3D, sinon profil approché. */
  private ground(mi: ModInfo, x: number, z: number): number {
    const l = rotate(x - mi.p.x, z - mi.p.z, -mi.p.rot);
    const hm = this.hmaps.get(mi.p.uid);
    if (hm) {
      const fi = clamp((l.x + hm.L / 2) / hm.step, 0, hm.nx - 1),
        fj = clamp((l.z + hm.W / 2) / hm.step, 0, hm.nz - 1);
      const i0 = Math.floor(fi),
        j0 = Math.floor(fj);
      let sum = 0,
        wsum = 0;
      for (const [di, dj] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const i = Math.min(hm.nx - 1, i0 + di),
          j = Math.min(hm.nz - 1, j0 + dj);
        const v = hm.h[j * hm.nx + i];
        if (Number.isNaN(v)) continue;
        const w = (di ? fi - i0 : 1 - (fi - i0)) * (dj ? fj - j0 : 1 - (fj - j0)) + 1e-4;
        sum += v * w;
        wsum += w;
      }
      if (wsum > 0) return sum / wsum;
    }
    return surface(mi.s, l.x);
  }

  /** Plancher le plus haut avec assez de hauteur sous plafond pour se tenir debout (poste couvert d'un toit). */
  private standHeight(mi: ModInfo, x: number, z: number): number {
    const obj = this.viewport.moduleModel(mi.p.uid);
    if (!obj) return this.ground(mi, x, z);
    const ray = new THREE.Raycaster(new THREE.Vector3(x, mi.s.H + 6, z), new THREE.Vector3(0, -1, 0));
    const ys = ray
      .intersectObject(obj, true)
      .filter((h) => (h.object as THREE.Mesh).isMesh && h.point.y > 0.03)
      .map((h) => h.point.y);
    // place libre autour du corps ? (le centre d'un poste peut être occupé par son mât)
    const clear = (y: number) => {
      for (let k = 0; k < 6; k++) {
        const d = new THREE.Vector3(Math.cos(k * 1.047), 0, Math.sin(k * 1.047));
        ray.set(new THREE.Vector3(x + d.x * 1.4, y + 1, z + d.z * 1.4), d.negate());
        ray.far = 1.4;
        if (ray.intersectObject(obj, true).some((h) => h.distance > 1.05)) return false;
      }
      return true;
    };
    for (let i = 1; i < ys.length; i++) if (ys[i - 1] - ys[i] > 1.9 && ys[i] > 0.8 && clear(ys[i])) return ys[i];
    return ys.length && ys[0] < mi.s.H + 0.45 ? ys[0] : this.ground(mi, x, z);
  }

  /** Point d'eau libre : hors de tout module (marge), sauf `ignore`. */
  private free(x: number, z: number, margin = 0.6, ignore?: string): boolean {
    for (const mi of this.mods.values()) {
      if (mi.p.uid === ignore) continue;
      if (Math.hypot(x - mi.p.x, z - mi.p.z) > mi.r + margin) continue;
      const l = rotate(x - mi.p.x, z - mi.p.z, -mi.p.rot);
      if (Math.abs(l.x) <= mi.s.L / 2 + margin && Math.abs(l.z) <= mi.s.W / 2 + margin) return false;
    }
    return true;
  }

  /** Point le plus haut à cet endroit : module, sinon l'eau (pour les lignes de visée). */
  private topAt(x: number, z: number): number {
    for (const mi of this.mods.values()) {
      if (Math.hypot(x - mi.p.x, z - mi.p.z) > mi.r) continue;
      const l = rotate(x - mi.p.x, z - mi.p.z, -mi.p.rot);
      if (Math.abs(l.x) <= mi.s.L / 2 && Math.abs(l.z) <= mi.s.W / 2) return Math.max(this.ground(mi, x, z), mi.watch || mi.s.model.kind === 'bars' ? mi.s.H * 0.8 : 0);
    }
    return 0;
  }

  private ray = new THREE.Raycaster();
  private hides(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const d = b.clone().sub(a);
    const far = d.length();
    this.ray.set(a, d.divideScalar(far));
    this.ray.near = 0.2;
    this.ray.far = far - 0.45;
    for (const mi of this.mods.values()) {
      // modules éloignés du segment : inutile de les tester
      const t = clamp((mi.p.x - a.x) * d.x + (mi.p.z - a.z) * d.z, 0, far);
      if (Math.hypot(a.x + d.x * t - mi.p.x, a.z + d.z * t - mi.p.z) > mi.r + 0.3) continue;
      const m = this.viewport.moduleModel(mi.p.uid);
      if (m && this.ray.intersectObject(m, true).length) return true;
    }
    // une personne au premier plan gêne autant qu'un module
    for (const p of this.agents) {
      const t = (p.pos.x - a.x) * d.x + (p.pos.z - a.z) * d.z;
      if (t < 0.5 || t > far - 0.7 || Math.hypot(a.x + d.x * t - p.pos.x, a.z + d.z * t - p.pos.z) > 0.36) continue;
      const y = a.y + d.y * t - p.pos.y;
      if (y > 0 && y < p.actor.body.height + 0.1) return true;
    }
    return false;
  }

  /** Hauteur minimale de la caméra : au-dessus des aménagements d'une piscine, de la plage ou de l'eau. */
  private camFloor(x: number, z: number): number {
    const site = this.store.project.site;
    if (site.kind === 'pool') {
      if (site.outline && site.outline.length >= 3) return pointInPolygon({ x, z }, site.outline) ? 0.3 : 6;
      return Math.abs(x) > site.length / 2 - 0.5 || Math.abs(z) > site.width / 2 - 0.5 ? 6 : 0.3;
    }
    const shore = site.shore && site.shore.length >= 3 ? site.shore : siteOutline(site);
    return pointInPolygon({ x, z }, shore) ? 0.3 : 1.5;
  }

  /** Piscine : quelques personnes assises sur la margelle, les pieds dans l'eau. */
  private poolside(): Standee[] {
    const site = this.store.project.site;
    if (site.kind !== 'pool') return [];
    const P = siteOutline(site);
    const out: Standee[] = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[i],
        b = P[(i + 1) % P.length];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      let nx = -(b.z - a.z) / L,
        nz = (b.x - a.x) / L;
      const mid = { x: (a.x + b.x) / 2 + nx * 0.3, z: (a.z + b.z) / 2 + nz * 0.3 };
      if (!pointInPolygon(mid, P)) [nx, nz] = [-nx, -nz];
      for (let d = 3 + this.rng.next() * 3; d < L - 3 && out.length < 22; d += 3 + this.rng.next() * 9) {
        const n = this.rng.int(1, 3);
        for (let k = 0; k < n; k++) {
          const t = (d + k * 0.75) / L;
          if (t > 0.97) break;
          const x = a.x + (b.x - a.x) * t,
            z = a.z + (b.z - a.z) * t;
          out.push({ x: x - nx * 0.02, y: 0.34, z: z - nz * 0.02, yaw: Math.atan2(nx, nz) + (this.rng.next() - 0.5) * 0.3, act: 'sit' });
        }
      }
    }
    return out;
  }

  // ------------------------------------------------------------ baigneurs

  setCount(n: number) {
    n = Math.max(0, Math.min(600, n));
    if (!this.crowd) return;
    if (n > this.agents.length) this.spawn(n - this.agents.length);
    else for (const a of this.agents.splice(n)) this.free_(a);
  }

  setRatio(r: number) {
    this.ratio = r;
    this.setCount(Math.round(this.capacity * r));
    this.refreshUI();
  }

  private free_(a: Agent) {
    a.gone = true;
    this.slots.push(a.slot);
  }

  private newAgent(seed: number, k: number, kind?: Kind, guard = false): Agent {
    const d = this.data!;
    const r = () => this.rng.next();
    const who: Kind = kind ?? this.rng.pick(['homme', 'femme', 'ado', 'adote', 'garcon', 'fille'] as Kind[]);
    const child = who === 'garcon' || who === 'fille';
    const look = guard ? guardLook(d, r) : makeLook(d, who, r);
    const slot = this.slots.pop() ?? 0;
    this.crowd!.setLook(slot, look);
    const scale = 0.96 + r() * 0.075;
    const actor = new Actor(d, look, scale, child, r() * 100);
    const rng = makeRng(seed);
    return {
      rng,
      state: 'idle',
      gait: 'walk',
      pos: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      mod: null,
      path: [],
      seg: 0,
      segT: 0,
      speed: (child ? 1.05 : who.startsWith('ado') ? 1.15 : 0.95) + r() * 0.4,
      timer: 0,
      outPort: null,
      plan: null,
      slidePts: [],
      slideS: 0,
      slideV: 0,
      landing: new THREE.Vector3(),
      swimTo: null,
      lane: 0.3 + r() * 0.25,
      wait: 0,
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      dur: 1,
      t: 0,
      arc: 0,
      style: 0,
      phase: r() * 6,
      scale: actor.body.height / 1.72,
      delay: k * (1 + r() * 0.8),
      actor,
      slot,
      group: 0,
      child,
      mood: 'stand',
      moodT: 0,
      gaze: new THREE.Vector3(),
      gazeT: 0,
      v: 0,
      slope: 0,
      rush: 0,
      vy: 0,
      emit: r(),
      careful: false,
      ox: 0,
      oz: 0,
      gone: false,
    };
  }

  /** Un sauveteur debout sur chaque poste de surveillance. */
  private spawnGuards() {
    this.guards = [];
    for (const mi of this.mods.values()) {
      if (!mi.watch) continue;
      const a = this.newAgent(1, 0, undefined, true);
      a.state = 'guard';
      a.delay = 0;
      a.mod = mi;
      a.pos.set(mi.p.x, this.standHeight(mi, mi.p.x, mi.p.z), mi.p.z);
      a.yaw = Math.atan2(this.center.x - mi.p.x, this.center.z - mi.p.z);
      a.timer = this.rng.next() * 10;
      this.guards.push(a);
    }
  }

  /** Figurant de plage ou de bord de bassin : sans gilet, il ne se baigne pas. */
  private addExtra(p: Standee) {
    if (!this.slots.length) return;
    const kinds: Kind[] = p.act === 'rest' ? ['homme', 'femme', 'femme', 'ado', 'adote'] : ['homme', 'femme', 'homme', 'femme', 'ado', 'adote', 'garcon', 'fille'];
    const a = this.newAgent(1, 0, this.rng.pick(kinds));
    const P = this.data!.parts;
    a.actor.look.parts = a.actor.look.parts.filter((x) => x !== P.vest && x !== P.trim);
    if (a.actor.look.outfit === 3) a.actor.look.outfit = 2;
    this.crowd!.setLook(a.slot, a.actor.look);
    a.state = 'extra';
    a.delay = 0;
    a.pos.set(p.x, p.y, p.z);
    a.yaw = p.yaw;
    a.mood = p.act;
    a.gaze.copy(this.center);
    this.extras.push(a);
  }

  private spawn(n: number) {
    const mods = [...this.mods.values()].filter((m) => !m.watch && m.s.role !== 'terminal' && (m.s.ports.length > 0 || m.s.role === 'standalone'));
    if (!mods.length) return;
    let made = 0;
    while (made < n) {
      // groupes de 1 à 4 amis (même graine = mêmes choix d'itinéraire)
      const size = Math.min(n - made, this.slots.length, this.rng.next() < 0.22 ? 1 : this.rng.int(2, 4));
      if (size < 1) return;
      const seed = Math.floor(this.rng.next() * 1e9);
      const gid = ++this.groups;
      const cast = this.rng.pick(size === 1 ? CAST[0] : CAST[1]);
      const start = this.rng.pick(mods);
      const inWater = this.rng.next() < 0.3 || !start.s.ports.length;
      const ang = this.rng.next() * Math.PI * 2;
      for (let k = 0; k < size; k++) {
        const a = this.newAgent(seed, k, cast[k % cast.length]);
        a.group = gid;
        if (inWater) {
          let x = 0,
            z = 0;
          for (let tries = 0; tries < 12; tries++) {
            const d = start.r + 1.5 + this.rng.next() * 4;
            x = start.p.x + Math.cos(ang + tries * 0.5) * d + k * 0.9;
            z = start.p.z + Math.sin(ang + tries * 0.5) * d;
            if (this.free(x, z, 0.5)) break;
          }
          a.pos.set(x, -1.25, z);
          a.yaw = this.rng.next() * 6;
          this.toSwim(a);
          if (this.rng.next() < 0.5) {
            a.state = 'float';
            a.timer = 2 + this.rng.next() * 7;
          }
        } else {
          const l = rotate((this.rng.next() - 0.5) * start.s.L * 0.5, (k - (size - 1) / 2) * 0.5, start.p.rot);
          a.pos.set(start.p.x + l.x, 0, start.p.z + l.z);
          a.pos.y = this.ground(start, a.pos.x, a.pos.z);
          this.walkToPort(a, start, this.pickPort(a, start, null));
        }
        this.agents.push(a);
        made++;
      }
    }
  }

  private pickPort(a: Agent, mi: ModInfo, exclude: string | null): string | null {
    const ok = (id: string) => {
      const l = mi.links.get(id);
      return !l || !this.mods.get(l[0])!.watch; // on ne monte pas sur un poste de surveillance
    };
    let ids = [...mi.ports.keys()].filter((id) => id !== exclude && ok(id));
    if (!ids.length) ids = [...mi.ports.keys()].filter(ok); // demi-tour
    if (!ids.length) return null;
    // les ports reliés sont plus attractifs (on continue le parcours)
    const linked = ids.filter((id) => mi.links.has(id));
    const pool = linked.length && a.rng.next() < 0.85 ? linked : ids;
    return a.rng.pick(pool);
  }

  /** Traverse le module jusqu'au port `port` en tenant sa droite. */
  private walkToPort(a: Agent, mi: ModInfo, port: string | null) {
    a.mod = mi;
    a.outPort = port;
    a.plan = null;
    const tp = port ? mi.ports.get(port)! : null;
    const target = tp ?? { x: mi.p.x, z: mi.p.z, dx: 0, dz: 0, w: 1 };
    const dx = target.x - mi.p.x,
      dz = target.z - mi.p.z;
    const d = Math.hypot(dx, dz) || 1;
    const lim = Math.max(0, Math.min(target.w / 2, mi.s.W / 2) - 0.3);
    const lane = mi.s.id === 'targetjump' ? 0 : clamp(a.lane, -lim, lim);
    // à droite dans le sens de la marche (regard vers d : droite = (−dz, dx) tourné)
    const px = (dz / d) * lane,
      pz = (-dx / d) * lane;
    a.path = [{ x: a.pos.x, z: a.pos.z }];
    if (Math.hypot(a.pos.x - mi.p.x, a.pos.z - mi.p.z) > 0.8) a.path.push({ x: mi.p.x + px, z: mi.p.z + pz });
    a.path.push({ x: target.x + px, z: target.z + pz });
    a.seg = 0;
    a.segT = 0;
    a.state = 'walk';
    a.careful = NARROW.has(mi.s.model.kind) || (mi.s.W < 1.25 && mi.s.role !== 'connector');
    // les enfants et les ados partent souvent en courant
    a.rush = !a.careful && a.rng.next() < (a.child ? 0.4 : a.speed > 1.15 ? 0.2 : 0.06) ? 1 : 0;
  }

  /** Toboggan (module de fin) : on grimpe jusqu'au point le plus haut, puis on glisse assis sur la pente réelle. */
  private planSlide(a: Agent, mi: ModInfo, inPort: string) {
    const ip = mi.ports.get(inPort)!;
    const zone: ZoneSpec | undefined = mi.s.zones[0];
    const lt = zone ? { x: zone.x, z: zone.z + (a.rng.next() - 0.5) * zone.hz * 0.6 } : { x: mi.s.L / 2 + 2, z: 0 };
    const tw = rotate(lt.x, lt.z, mi.p.rot);
    const T = { x: mi.p.x + tw.x, z: mi.p.z + tw.z };
    const dist = Math.hypot(T.x - ip.x, T.z - ip.z);
    const n = Math.max(2, Math.ceil(dist / 0.25));
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const x = ip.x + ((T.x - ip.x) * i) / n,
        z = ip.z + ((T.z - ip.z) * i) / n;
      const l = rotate(x - mi.p.x, z - mi.p.z, -mi.p.rot);
      if (Math.abs(l.x) > mi.s.L / 2 - 0.05 || Math.abs(l.z) > mi.s.W / 2 - 0.05) {
        if (pts.length) break;
        continue;
      }
      pts.push(new THREE.Vector3(x, this.ground(mi, x, z), z));
    }
    if (!pts.length) return this.walkToPort(a, mi, null);
    let top = 0;
    pts.forEach((p, i) => p.y > pts[top].y + 0.02 && (top = i));
    a.mod = mi;
    a.path = [{ x: a.pos.x, z: a.pos.z }, ...pts.slice(0, top + 1).map((p) => ({ x: p.x, z: p.z }))];
    a.seg = 0;
    a.segT = 0;
    a.state = 'walk';
    a.plan = 'slide';
    a.slidePts = pts.slice(top);
    const last = pts[pts.length - 1];
    a.landing.set(last.x + (T.x - last.x) * 0.6, -1.25, last.z + (T.z - last.z) * 0.6);
    if (!this.free(a.landing.x, a.landing.z, 0.2, mi.p.uid)) a.landing.set(T.x, -1.25, T.z);
  }

  /** Zone de saut ou de glisse latérale d'une tour : on va au bord, côté zone. */
  private planZone(a: Agent, mi: ModInfo, zone: ZoneSpec) {
    const ex = clamp(zone.x + (a.rng.next() - 0.5) * zone.hx, -mi.s.L / 2 + 0.4, mi.s.L / 2 - 0.4);
    const sz = Math.sign(zone.z) || 1;
    const edge = rotate(ex, sz * (mi.s.W / 2 - 0.3), mi.p.rot);
    const land = rotate(ex, zone.z + (a.rng.next() - 0.5) * zone.hz * 0.5, mi.p.rot);
    a.mod = mi;
    a.path = [{ x: a.pos.x, z: a.pos.z }, { x: mi.p.x, z: mi.p.z }, { x: mi.p.x + edge.x, z: mi.p.z + edge.z }];
    a.seg = 0;
    a.segT = 0;
    a.state = 'walk';
    a.landing.set(mi.p.x + land.x, -1.25, mi.p.z + land.z);
    a.plan = zone.kind === 'jump' ? 'jump' : 'slide';
    if (a.plan === 'slide') {
      const e = new THREE.Vector3(mi.p.x + edge.x, 0, mi.p.z + edge.z);
      e.y = this.ground(mi, e.x, e.z);
      const out = rotate(ex, sz * (mi.s.W / 2 + 0.4), mi.p.rot);
      a.slidePts = [e, new THREE.Vector3(mi.p.x + out.x, Math.max(0.1, e.y * 0.25), mi.p.z + out.z)];
    }
  }

  private toSwim(a: Agent) {
    a.state = 'swim';
    a.mod = null;
    a.plan = null;
    const near = [...this.access].sort((p, q) => Math.hypot(p.x - a.pos.x, p.z - a.pos.z) - Math.hypot(q.x - a.pos.x, q.z - a.pos.z)).slice(0, 4);
    a.swimTo = near.length ? a.rng.pick(near) : null;
    a.timer = 40;
    a.mood = a.rng.next() < 0.24 ? 'back' : 'swim';
    a.style = 0;
    a.speed = a.speed > 0.92 || a.speed < 0.4 ? 0.45 + a.rng.next() * 0.35 : a.speed;
  }

  private jumpTo(a: Agent, to: THREE.Vector3, arc: number, dur: number, state: 'jump' | 'fall', style = 0) {
    a.state = state;
    a.from.copy(a.pos);
    a.to.copy(to);
    // chute libre : la durée du vol découle de l'impulsion et de la hauteur
    if (style !== 2 && style !== 3) {
      const up = Math.min(arc, style === 4 ? 0.1 : style === 0 ? 0.28 : 0.4);
      dur = Math.sqrt((2 * up) / 9.81) + Math.sqrt((2 * (up + Math.max(0.2, a.pos.y - to.y))) / 9.81);
      arc = (9.81 * dur * dur) / 8;
    }
    a.arc = arc;
    a.dur = dur;
    // élan : on s'accroupit avant de sauter (temps négatif), sauf glissade ou chute
    a.t = state === 'jump' && (style === 0 || style === 1 || style === 5) ? -0.5 / dur : 0;
    a.style = style;
  }

  private splash(a: Agent, force: number) {
    this.spray.splash(a.pos.x, a.pos.z, force * (0.55 + 0.45 * a.scale), a.to.x - a.from.x, a.to.z - a.from.z);
    this.event = { x: a.pos.x, y: 0.6, z: a.pos.z, t: 0, big: force > 1 };
  }

  private waterAt(x: number, z: number): number {
    return this.film ? this.film.waveAt(x, z) : 0;
  }

  /** Saut depuis le module courant vers l'eau libre la plus proche sur le côté (jamais sur un autre module). */
  private sideJump(a: Agent): boolean {
    const mi = a.mod;
    if (!mi) return false;
    const fx = Math.sin(a.yaw),
      fz = Math.cos(a.yaw);
    for (const side of a.rng.next() < 0.5 ? [1, -1] : [-1, 1]) {
      const nx = -fz * side,
        nz = fx * side;
      for (const d of [1.8, 2.4, 3]) {
        const x = a.pos.x + nx * (d + mi.s.W / 2 - Math.abs(a.lane)),
          z = a.pos.z + nz * (d + mi.s.W / 2 - Math.abs(a.lane));
        if (!this.free(x, z, 0.5) || !this.landingClear(a, { x, z })) continue;
        a.yaw = Math.atan2(nx, nz);
        this.jumpTo(a, new THREE.Vector3(x, -1.25, z), 0.9 + a.pos.y * 0.3, 0.75 + a.pos.y * 0.12, 'jump', a.rng.pick([0, 0, 1, 1, 5]));
        return true;
      }
    }
    return false;
  }

  /** Arrivé au port de sortie : module voisin, toboggan, trampoline, pause, ou plongeon en bout de parcours. */
  private arrive(a: Agent) {
    const mi = a.mod;
    if (!mi) return this.toSwim(a);
    const link = a.outPort ? mi.links.get(a.outPort) : undefined;
    if (link) {
      const next = this.mods.get(link[0])!;
      if (next.watch) return this.walkToPort(a, mi, this.pickPort(a, mi, a.outPort));
      if (next.s.role === 'terminal') return this.planSlide(a, next, link[1]);
      const zone = next.s.zones.find((z) => z.kind === 'jump' || next.s.role === 'tower');
      if (zone && a.rng.next() < 0.45) return this.planZone(a, next, zone);
      if (next.s.model.kind === 'tramp' && a.rng.next() < 0.7) {
        a.mod = next;
        a.state = 'bounce';
        a.timer = 2.5 + a.rng.next() * 4;
        a.t = 0;
        a.outPort = this.pickPort(a, next, link[1]);
        return;
      }
      if ((next.s.role === 'connector' || next.s.model.kind === 'deck') && a.rng.next() < 0.3) {
        // pause : debout ou assis au bord, jambes dans l'eau
        this.walkToPort(a, next, null);
        a.afterPause = this.pickPort(a, next, link[1]);
        return;
      }
      this.walkToPort(a, next, this.pickPort(a, next, link[1]));
      return;
    }
    if (a.afterPause !== undefined) {
      // pause au centre d'une plateforme
      a.outPort = a.afterPause;
      a.afterPause = undefined;
      a.timer = 4 + a.rng.next() * 8;
      a.moodT = 0;
      if (a.rng.next() < 0.45 && this.sitAtEdge(a)) return;
      a.state = 'idle';
      a.mood = a.rng.next() < 0.22 ? 'rest' : 'stand';
      return;
    }
    // extrémité libre : plongeon si l'eau est libre devant, sinon demi-tour
    const w = a.outPort ? mi.ports.get(a.outPort) : null;
    if (w) {
      const x = w.x + w.dx * 2.4,
        z = w.z + w.dz * 2.4;
      if (this.free(x, z, 0.4, mi.p.uid)) {
        a.yaw = Math.atan2(w.dx, w.dz);
        a.landing.set(x, -1.25, z);
        if (!this.landingClear(a)) {
          a.state = 'queue';
          a.wait = 0;
          return;
        }
        this.jumpTo(a, new THREE.Vector3(x, -1.25, z), 1 + a.pos.y * 0.3, 0.8 + a.pos.y * 0.1, 'jump', a.rng.pick([0, 0, 1, 1, 5]));
        return;
      }
    }
    if (this.sideJump(a)) return;
    this.walkToPort(a, mi, this.pickPort(a, mi, a.outPort));
  }

  /** S'asseoir au bord du module, face à l'eau libre. */
  private sitAtEdge(a: Agent): boolean {
    const mi = a.mod!;
    for (const k of a.rng.shuffle([0, 1, 2, 3])) {
      const lx = [0, 0, mi.s.L / 2 - 0.25, -mi.s.L / 2 + 0.25][k],
        lz = [mi.s.W / 2 - 0.25, -mi.s.W / 2 + 0.25, 0, 0][k];
      const out = rotate(lx * 1.6 + Math.sign(lx) * 0.8, lz * 1.6 + Math.sign(lz) * 0.8, mi.p.rot);
      if (!this.free(mi.p.x + out.x, mi.p.z + out.z, 0.2, mi.p.uid)) continue;
      const e = rotate(lx, lz, mi.p.rot);
      a.pos.set(mi.p.x + e.x, 0, mi.p.z + e.z);
      a.pos.y = this.ground(mi, a.pos.x, a.pos.z);
      a.yaw = Math.atan2(out.x - e.x, out.z - e.z);
      a.state = 'sit';
      return true;
    }
    return false;
  }

  private update(dt: number) {
    this.time += dt;
    this.event.t += dt;
    this.grid.clear();
    for (const a of this.agents) {
      const key = Math.floor(a.pos.x) * 4099 + Math.floor(a.pos.z);
      const l = this.grid.get(key);
      if (l) l.push(a);
      else this.grid.set(key, [a]);
    }
    for (const a of this.agents) {
      const x = a.pos.x,
        z = a.pos.z;
      this.step(a, dt);
      const v = dt > 0 ? Math.hypot(a.pos.x - x, a.pos.z - z) / dt : 0;
      a.v += (Math.min(v, 8) - a.v) * Math.min(1, dt * 8);
      this.social(a, dt);
      this.spread(a, dt);
    }
    for (const g of this.guards) {
      g.moodT -= dt;
      if (g.moodT <= 0) {
        // balayage du regard, de temps en temps un signe à un baigneur
        g.mood = this.rng.next() < 0.2 ? 'signal' : 'stand';
        g.moodT = g.mood === 'signal' ? 5 : 4 + this.rng.next() * 7;
        const t = this.agents.length ? this.rng.pick(this.agents) : null;
        if (t) g.gaze.copy(t.pos).setY(0.4);
      }
      g.yaw = turn(g.yaw, Math.atan2(g.gaze.x - g.pos.x, g.gaze.z - g.pos.z), dt * 0.35);
    }
    for (const e of this.extras) {
      e.moodT -= dt;
      if (e.moodT <= 0) {
        e.moodT = 3 + this.rng.next() * 7;
        const t = this.agents.length ? this.rng.pick(this.agents) : null;
        if (t) e.gaze.copy(t.pos).setY(0.5);
        if (e.mood !== 'rest' && e.mood !== 'sit') e.mood = this.rng.pick(['stand', 'stand', 'talk', 'wave', 'stand', 'laugh'] as Act[]);
      }
    }
    this.spray.step(dt);
    if (this.film) this.viewport.sway((x, z) => this.film!.waveAt(x, z) * 0.45);
    // caméra d'abord : le niveau de détail dépend du cadrage
    if (this.cinematic) {
      this.director?.update(dt);
      this.viewport.controls.target.copy(this.director!.target);
    }
    if (this.film) {
      const cam = this.viewport.camera;
      const t = this.viewport.controls.target;
      if (!this.cinematic) {
        this.film.focus = cam.position.distanceTo(t);
        this.film.aperture = 0;
      }
      this.film.ripCenter.copy(t);
      this.film.fade = Math.min(1, this.film.fade + dt / 1.4);
      // ombres serrées sur ce que l'on cadre
      const w = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.position.distanceTo(t) * cam.aspect;
      this.viewport.shadowHalf = Math.round(clamp(w * 1.5 + 5, 14, 130) / 4) * 4;
    }
    this.render(dt);
    this.hideUI += dt;
    document.body.classList.toggle('play-idle', this.cinematic && this.hideUI > 3.2);
  }

  /** Chacun garde son espace : léger écart de côté tant que le sol reste le même. */
  private spread(a: Agent, dt: number) {
    let px = 0,
      pz = 0;
    const calm = a.state === 'walk' || a.state === 'idle' || a.state === 'queue';
    if (calm && a.mod) {
      for (const b of this.neighbors(a)) {
        if (b === a || (b.state !== 'walk' && b.state !== 'idle' && b.state !== 'queue' && b.state !== 'sit') || Math.abs(b.pos.y - a.pos.y) > 0.5) continue;
        let dx = a.pos.x + a.ox - b.pos.x - b.ox,
          dz = a.pos.z + a.oz - b.pos.z - b.oz;
        let d = Math.hypot(dx, dz);
        const need = 0.36 * (a.scale + b.scale);
        if (d >= need) continue;
        if (d < 0.02) [dx, dz, d] = [Math.cos(a.phase * 9), Math.sin(a.phase * 9), 1];
        px += (dx / d) * (need - d);
        pz += (dz / d) * (need - d);
      }
    }
    const k = Math.min(1, dt * 5);
    const back = calm ? (px || pz ? 0 : dt * (a.state === 'walk' ? 0.8 : 0)) : Math.min(1, dt * 4);
    let ox = (a.ox + px * k) * (1 - back),
      oz = (a.oz + pz * k) * (1 - back);
    const l = Math.hypot(ox, oz),
      max = a.careful ? 0.12 : 0.7;
    if (l > max) [ox, oz] = [(ox / l) * max, (oz / l) * max];
    if (calm && a.mod && Math.abs(this.ground(a.mod, a.pos.x + ox * 1.35, a.pos.z + oz * 1.35) - this.ground(a.mod, a.pos.x, a.pos.z)) > 0.14) [ox, oz] = [a.ox * (1 - k * 0.5), a.oz * (1 - k * 0.5)];
    a.ox = ox;
    a.oz = oz;
  }

  /** Ami le plus proche du même groupe. */
  private friend(a: Agent, r: number): Agent | null {
    let best: Agent | null = null,
      d = r;
    if (!a.group) return null;
    for (const b of this.agents) {
      if (b === a || b.group !== a.group) continue;
      const e = a.pos.distanceTo(b.pos);
      if (e < d) {
        d = e;
        best = b;
      }
    }
    return best;
  }

  /** Vie de groupe : à qui l'on parle, ce que l'on regarde, les rires après une chute. */
  private social(a: Agent, dt: number) {
    a.gazeT -= dt;
    a.moodT -= dt;
    const calm = a.state === 'idle' || a.state === 'sit' || a.state === 'queue' || a.state === 'float';
    // un plongeon tout près attire l'œil
    if (this.event.t < dt * 1.5 && calm) {
      const d = Math.hypot(this.event.x - a.pos.x, this.event.z - a.pos.z);
      if (d < 13 && d > 1 && a.rng.next() < 0.75) {
        a.gaze.set(this.event.x, this.event.y, this.event.z);
        a.gazeT = 1.6 + a.rng.next() * 1.6;
        if (a.state === 'idle' && a.mood !== 'rest' && a.rng.next() < (this.event.big ? 0.5 : 0.22)) {
          a.mood = a.rng.next() < 0.6 ? 'laugh' : a.child ? 'cheer' : 'wave';
          a.moodT = a.mood === 'laugh' ? 4.2 : 2.4;
          a.timer = Math.max(a.timer, a.moodT);
        }
      }
    }
    if (a.gazeT > 0) return;
    const f = calm || a.v < 0.3 ? this.friend(a, 9) : null;
    if (f) {
      a.gaze.copy(f.actor.head as THREE.Vector3);
      a.gazeT = 0.25;
      if (a.state === 'idle' && a.mood !== 'rest') {
        const near = a.pos.distanceTo(f.pos) < 3.2;
        if (near) a.yaw = turn(a.yaw, Math.atan2(f.pos.x - a.pos.x, f.pos.z - a.pos.z), dt * 2.2);
        if (a.moodT <= 0) {
          // chacun son tour : l'un parle, l'autre écoute
          a.mood = !near ? (a.rng.next() < 0.35 ? 'wave' : 'stand') : f.mood === 'talk' ? (a.rng.next() < 0.2 ? 'laugh' : 'stand') : 'talk';
          a.moodT = a.mood === 'wave' ? 2.4 : a.mood === 'laugh' ? 4.4 : 3 + a.rng.next() * 4;
        }
      }
      return;
    }
    if (a.state === 'idle' && a.moodT <= 0 && a.mood !== 'rest') {
      a.mood = 'stand';
      a.moodT = 4;
    }
    // sinon : le chemin devant soi (plus près des pieds quand c'est étroit), ou le large
    const dist = a.careful ? 1.7 : calm ? 14 : 5;
    const s = calm ? Math.sin(this.time * 0.23 + a.phase) * 0.7 : 0;
    a.gaze.set(a.pos.x + Math.sin(a.yaw + s) * dist, a.careful ? a.pos.y : Math.max(a.pos.y, 0) + a.actor.body.height * 0.82, a.pos.z + Math.cos(a.yaw + s) * dist);
    a.gazeT = a.careful ? 0.1 : 0.12;
  }

  /** Suite prévisible de l'action : milieu et bas de la glissade, ou envol et point de chute. */
  private comingUp(a: Agent): THREE.Vector3[] {
    if (a.plan === 'slide' && a.slidePts.length > 1) return [0.35, 0.95].map((k) => a.slidePts[Math.round((a.slidePts.length - 1) * k)].clone().add(new THREE.Vector3(0, 0.6, 0)));
    if (a.plan === 'jump') return [a.landing.clone().setY(0.4)];
    return [];
  }

  /** Sujets possibles pour la caméra, notés selon l'action. */
  private subjects(): Subject[] {
    const out: Subject[] = [];
    const wrap = (a: Agent, score: number): Subject => ({ pos: a.pos, get yaw() { return a.yaw; }, get v() { return a.v; }, h: a.actor.body.height * 0.92, score, next: () => this.comingUp(a), alive: () => !a.gone && a.state !== 'swim' } as Subject);
    for (const a of this.agents) {
      if (a.delay > 0) continue;
      const near = this.friend(a, 3) ? 1.3 : 1;
      const s =
        a.state === 'queue' ? 2.6 : a.state === 'walk' ? (a.plan === 'slide' ? 3 : a.plan === 'jump' ? 2.8 : a.gait === 'climb' ? 2.2 : a.careful ? 2 : 1) : a.state === 'bounce' ? 2.6 : a.state === 'wobble' ? 3 : a.state === 'idle' && a.mood !== 'rest' ? 1.5 : a.state === 'sit' ? 1.3 : a.state === 'float' ? 0.7 : a.state === 'climbout' ? 1.6 : 0;
      if (s) out.push(wrap(a, s * near));
    }
    for (const g of this.guards) out.push(wrap(g, 0.8));
    return out;
  }

  private neighbors(a: Agent): Agent[] {
    const out: Agent[] = [];
    const ix = Math.floor(a.pos.x),
      iz = Math.floor(a.pos.z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(this.grid.get((ix + i) * 4099 + iz + j) ?? []));
    return out;
  }

  /** On ne s'élance que si la zone d'arrivée est libre : personne dans l'eau ni en train d'y tomber. */
  private landingClear(a: Agent, L: { x: number; z: number } = a.landing): boolean {
    return !this.agents.some((b) => {
      if (b === a) return false;
      if (b.state === 'float' || b.state === 'swim') return Math.hypot(b.pos.x - L.x, b.pos.z - L.z) < 1.9;
      if (b.state === 'slide' || b.state === 'jump' || b.state === 'fall') {
        const to = b.state === 'slide' ? b.landing : b.to;
        return Math.hypot(to.x - L.x, to.z - L.z) < 1.9;
      }
      return false;
    });
  }

  /** Quelqu'un juste devant, dans le même sens ou arrêté ? */
  private blocked(a: Agent): boolean {
    const fx = Math.sin(a.yaw),
      fz = Math.cos(a.yaw);
    for (const b of this.neighbors(a)) {
      if (b === a || Math.abs(b.pos.y - a.pos.y) > 0.8) continue;
      if (b.state === 'swim' || b.state === 'float' || b.state === 'jump' || b.state === 'fall' || b.state === 'slide') continue;
      const dx = b.pos.x - a.pos.x,
        dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > (a.careful ? 1.05 : 0.72) * a.scale + 0.05 || (dx * fx + dz * fz) / (d || 1) < 0.5) continue;
      const moving = b.state === 'walk';
      if (moving && Math.sin(b.yaw) * fx + Math.cos(b.yaw) * fz < -0.3) continue; // on se croise
      return true;
    }
    return false;
  }

  private step(a: Agent, dt: number) {
    if (a.delay > 0) {
      a.delay -= dt;
      return;
    }
    switch (a.state) {
      case 'walk': {
        const p0 = a.path[a.seg],
          p1 = a.path[a.seg + 1];
        if (!p1) {
          if (a.plan === 'slide') {
            const uid = a.mod!.p.uid;
            if ((this.slideBusy.get(uid) ?? 0) > this.time || !this.landingClear(a)) {
              a.state = 'queue';
              a.wait = 0;
              return;
            }
            this.slideBusy.set(uid, this.time + 1.4 + a.rng.next() * 0.6);
            a.state = 'slide';
            a.slideS = 0;
            a.slideV = 0.8;
            return;
          }
          if (a.plan === 'jump') {
            if (!this.landingClear(a)) {
              a.state = 'queue';
              a.wait = 0;
              return;
            }
            a.yaw = Math.atan2(a.landing.x - a.pos.x, a.landing.z - a.pos.z);
            this.jumpTo(a, a.landing.clone(), 1 + a.pos.y * 0.35, 0.8 + a.pos.y * 0.14, 'jump', a.rng.pick([0, 0, 1, 1, 5]));
            return;
          }
          this.arrive(a);
          return;
        }
        if (this.blocked(a) && a.wait < 3) {
          a.wait += dt;
          a.phase += dt * 0.5;
          return;
        }
        a.wait = 0;
        const len = Math.hypot(p1.x - p0.x, p1.z - p0.z) || 0.01;
        const tx = (p1.x - p0.x) / len,
          tz = (p1.z - p0.z) / len;
        const mi = a.mod!;
        // pente réelle devant soi : on grimpe (lent, penché), on redescend prudemment
        const gy = this.ground(mi, a.pos.x, a.pos.z);
        const ahead = this.ground(mi, a.pos.x + tx * 0.3, a.pos.z + tz * 0.3);
        const slope = (ahead - gy) / 0.3;
        a.gait = slope > 0.75 ? 'climb' : slope < -0.75 ? 'down' : 'walk';
        a.slope += (Math.atan(slope) - a.slope) * Math.min(1, dt * 7);
        // passage étroit : on ralentit, et parfois l'équilibre se perd
        if (a.careful && a.gait === 'walk' && a.pos.y > 0.15 && a.rng.next() < dt * 0.045) {
          a.state = 'wobble';
          a.t = 0;
          return;
        }
        const pace = this.inHole(a) ? 0.4 : a.careful ? 0.55 : a.rush && Math.abs(slope) < 0.3 ? 1.85 : 1;
        const v = a.speed * (a.gait === 'climb' ? 0.4 : a.gait === 'down' ? 0.6 : pace) * (a.child ? 0.9 : 1);
        a.segT += (v * dt) / len;
        if (a.segT >= 1) {
          a.seg++;
          a.segT = 0;
        }
        const t = Math.min(1, a.segT);
        a.pos.x = p0.x + (p1.x - p0.x) * t;
        a.pos.z = p0.z + (p1.z - p0.z) * t;
        a.yaw = turn(a.yaw, Math.atan2(tx, tz), dt * 8);
        a.pos.y += (this.ground(mi, a.pos.x, a.pos.z) - a.pos.y) * Math.min(1, dt * 12);
        a.phase += dt * v * (a.gait === 'climb' ? 5 : 5.6);
        // envie de sauter à l'eau depuis un module en hauteur (seulement vers de l'eau libre)
        if (a.plan === null && a.pos.y > 0.6 && a.rng.next() < dt * 0.03) this.sideJump(a);
        return;
      }
      case 'wobble': {
        a.t += dt / 1.3;
        if (a.t < 1) return;
        // une fois sur deux on se rattrape ; sinon, à l'eau (jamais sur un module)
        if (a.rng.next() < 0.5 && this.sideJump(a)) {
          a.style = 4;
          a.t = 0;
          a.dur = Math.sqrt(0.02) + Math.sqrt((2 * (0.1 + a.from.y - a.to.y)) / 9.81);
          a.arc = (9.81 * a.dur * a.dur) / 8;
          return;
        }
        a.state = 'walk';
        return;
      }
      case 'guard':
      case 'extra':
        return;
      case 'queue': {
        a.phase += dt;
        a.wait += dt;
        // l'arrivée ne se libère pas : on renonce et on repart ailleurs
        if (a.wait > 14) {
          a.wait = 0;
          this.walkToPort(a, a.mod!, this.pickPort(a, a.mod!, null));
          return;
        }
        if ((this.slideBusy.get(a.mod!.p.uid) ?? 0) <= this.time && this.landingClear(a)) {
          a.wait = 0;
          a.state = 'walk';
        }
        return;
      }
      case 'idle':
      case 'sit': {
        a.timer -= dt;
        a.phase += dt;
        if (a.timer <= 0) {
          const mi = a.mod!;
          if (a.state === 'sit' && a.rng.next() < 0.5 && this.landingClear(a, { x: a.pos.x + Math.sin(a.yaw) * 0.9, z: a.pos.z + Math.cos(a.yaw) * 0.9 })) {
            // on se laisse glisser dans l'eau depuis le bord
            const fx = Math.sin(a.yaw),
              fz = Math.cos(a.yaw);
            this.jumpTo(a, new THREE.Vector3(a.pos.x + fx * 0.9, -1.25, a.pos.z + fz * 0.9), 0.1, 0.75, 'fall', 2);
            return;
          }
          a.pos.y = this.ground(mi, a.pos.x, a.pos.z);
          this.walkToPort(a, mi, a.outPort);
        }
        return;
      }
      case 'bounce': {
        a.timer -= dt;
        a.t += dt;
        const base = this.ground(a.mod!, a.pos.x, a.pos.z);
        // vol parabolique, puis la toile s'enfonce et relance
        const top = a.child ? 0.75 : 1.0;
        const air = 2 * Math.sqrt((2 * top) / 9.81),
          mat = 0.26;
        const u = a.t % (air + mat);
        const k = u < air ? u / air : 0;
        a.pos.y = base + (u < air ? 4 * top * k * (1 - k) : -0.2 * Math.sin((Math.PI * (u - air)) / mat));
        a.arc = 4 * k * (1 - k);
        if (a.timer <= 0 && u > air) {
          a.pos.y = base;
          this.walkToPort(a, a.mod!, a.outPort);
        }
        return;
      }
      case 'slide': {
        // assis, le long de la pente relevée ; accélère dans la descente
        const pts = a.slidePts;
        a.slideV = Math.min(7, a.slideV + dt * 4.5);
        a.slideS += a.slideV * dt;
        let s = a.slideS,
          i = 0;
        while (i < pts.length - 1 && s > pts[i].distanceTo(pts[i + 1])) {
          s -= pts[i].distanceTo(pts[i + 1]);
          i++;
        }
        if (i >= pts.length - 1) {
          const last = pts[pts.length - 1];
          a.pos.copy(last);
          this.jumpTo(a, a.landing.clone(), 0.25 + last.y * 0.1, 0.35 + last.y * 0.08, 'jump', 3);
          return;
        }
        const q0 = pts[i],
          q1 = pts[i + 1];
        const seg = q0.distanceTo(q1) || 0.01;
        a.pos.lerpVectors(q0, q1, s / seg);
        const h = Math.hypot(q1.x - q0.x, q1.z - q0.z) || 0.01;
        a.yaw = Math.atan2(q1.x - q0.x, q1.z - q0.z);
        a.pitch = Math.atan2(q0.y - q1.y, h);
        return;
      }
      case 'jump':
      case 'fall':
      case 'climbout': {
        a.t += dt / a.dur;
        if (a.t < 0) return; // élan
        const t = Math.min(1, a.t);
        if (a.state === 'climbout') {
          const e = t * t * (3 - 2 * t);
          a.pos.lerpVectors(a.from, a.to, e);
          a.phase = t;
        } else {
          a.pos.lerpVectors(a.from, a.to, t);
          a.pos.y = a.style === 2 || a.style === 3 ? a.from.y + (a.to.y - a.from.y) * t * t + Math.sin(Math.PI * Math.min(1, t * 1.15)) * a.arc : a.from.y + (a.to.y - a.from.y) * t + 4 * a.arc * t * (1 - t);
          a.phase = t;
        }
        if (t >= 1) {
          if (a.state === 'climbout') {
            const mi = a.mod!;
            this.walkToPort(a, mi, this.pickPort(a, mi, null));
          } else {
            const h = Math.max(0, a.from.y);
            this.splash(a, a.style === 2 ? 0.35 : a.style === 1 ? 1.45 + h * 0.15 : a.style === 4 ? 1.1 : 0.85 + h * 0.12);
            // le corps s'enfonce, puis le gilet le ramène à la surface
            a.vy = a.style === 2 ? -1.1 : -2.4 - Math.min(1.2, h * 0.4);
            a.actor.wet = 1;
            this.toSwim(a);
            a.state = 'float';
            a.timer = 1.6 + a.rng.next() * (a.rng.next() < 0.4 ? 6 : 1.5);
          }
        }
        return;
      }
      case 'float':
      case 'swim': {
        a.vy += ((-1.25 - a.pos.y) * 15 - a.vy * 3.4) * dt;
        a.pos.y += a.vy * dt;
        a.actor.wet = 1;
        // sillage et petites gouttes
        a.emit -= dt * (a.state === 'swim' ? 1 : 0.55);
        if (a.emit <= 0) {
          a.emit = 0.42;
          this.spray.ripple(a.pos.x, a.pos.z, a.state === 'swim' ? 0.02 : 0.013, a.state === 'swim' ? 0.06 : 0.015, 3, 2.1);
        }
        a.phase += dt * (a.state === 'swim' ? 3 : 1.4);
        a.timer -= dt;
        if (a.state === 'float') {
          if (a.timer <= 0) this.toSwim(a);
          return;
        }
        const tg = a.swimTo;
        if (!tg || a.timer < 0) return this.toSwim(a);
        const dx = tg.x - a.pos.x,
          dz = tg.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.35) {
          // remontée sur le module : appui des bras, genou sur le bord
          const mi = this.mods.get(tg.uid)!;
          const ix = a.pos.x + (mi.p.x - a.pos.x) * Math.min(1, 0.6 / (Math.hypot(mi.p.x - a.pos.x, mi.p.z - a.pos.z) || 1)),
            iz = a.pos.z + (mi.p.z - a.pos.z) * Math.min(1, 0.6 / (Math.hypot(mi.p.x - a.pos.x, mi.p.z - a.pos.z) || 1));
          a.mod = mi;
          a.yaw = Math.atan2(mi.p.x - a.pos.x, mi.p.z - a.pos.z);
          a.state = 'climbout';
          a.from.copy(a.pos);
          a.to.set(ix, this.ground(mi, ix, iz), iz);
          a.t = 0;
          a.dur = 1.9;
          return;
        }
        let vx = dx / d,
          vz = dz / d;
        // contourner les modules (sauf celui où l'on remonte, une fois tout près)
        for (const mi of this.mods.values()) {
          if (Math.hypot(a.pos.x - mi.p.x, a.pos.z - mi.p.z) > mi.r + 2) continue;
          if (mi.p.uid === tg.uid && d < 2.5) continue;
          const l = rotate(a.pos.x - mi.p.x, a.pos.z - mi.p.z, -mi.p.rot);
          const cx = clamp(l.x, -mi.s.L / 2, mi.s.L / 2),
            cz = clamp(l.z, -mi.s.W / 2, mi.s.W / 2);
          let ox = l.x - cx,
            oz = l.z - cz;
          let od = Math.hypot(ox, oz);
          if (od < 1e-3) {
            // dedans : sortie par le bord le plus proche
            const ex = mi.s.L / 2 - Math.abs(l.x),
              ez = mi.s.W / 2 - Math.abs(l.z);
            ox = ex < ez ? Math.sign(l.x) || 1 : 0;
            oz = ex < ez ? 0 : Math.sign(l.z) || 1;
            od = 0.01;
          }
          if (od > 1.4) continue;
          const w = rotate(ox / od, oz / od, mi.p.rot);
          const k = (1.4 - od) * 2.2;
          // pousser dehors et longer le bord (tangente du côté de la cible)
          const tx = -w.z,
            tz = w.x;
          const sgn = tx * vx + tz * vz >= 0 ? 1 : -1;
          vx += w.x * k + tx * sgn * k * 0.8;
          vz += w.z * k + tz * sgn * k * 0.8;
        }
        for (const b of this.neighbors(a)) {
          if (b === a || (b.state !== 'swim' && b.state !== 'float')) continue;
          const ex = a.pos.x - b.pos.x,
            ez = a.pos.z - b.pos.z;
          const e = Math.hypot(ex, ez);
          if (e < 0.75 && e > 1e-3) {
            vx += (ex / e) * (0.75 - e) * 3;
            vz += (ez / e) * (0.75 - e) * 3;
          }
        }
        const vl = Math.hypot(vx, vz) || 1;
        a.pos.x += (vx / vl) * a.speed * dt;
        a.pos.z += (vz / vl) * a.speed * dt;
        a.yaw = turn(a.yaw, Math.atan2(vx, vz), dt * 3);
        return;
      }
    }
  }

  // ------------------------------------------------------------ jeu et affichage

  /** Dans l'ouverture de la paroi-cible ? */
  private inHole(a: Agent): boolean {
    if (a.mod?.s.id !== 'targetjump') return false;
    const l = rotate(a.pos.x - a.mod.p.x, a.pos.z - a.mod.p.z, -a.mod.p.rot);
    return l.x > 0.25 && Math.abs(l.z) < 0.6;
  }

  private act(a: Agent): Act {
    switch (a.state) {
      case 'walk':
        if (a.wait > 0.15 && a.v < 0.15) return 'stand';
        if (this.inHole(a)) return 'crawl';
        return a.gait === 'climb' ? (a.slope > 0.95 ? 'climb' : 'stairs') : a.gait === 'down' ? 'down' : 'walk';
      case 'queue':
        return a.moodT > 0 && a.mood === 'talk' ? 'talk' : 'stand';
      case 'idle':
      case 'guard':
      case 'extra':
        return a.mood;
      case 'sit':
        return 'sit';
      case 'bounce':
        return 'bounce';
      case 'slide':
        return 'slide';
      case 'wobble':
        return 'wobble';
      case 'climbout':
        return 'climbout';
      case 'float':
        return 'tread';
      case 'swim':
        return a.mood === 'back' ? 'back' : 'swim';
      case 'jump':
      case 'fall':
        if (a.t < 0) return 'ready';
        return a.style === 1 ? 'tuck' : a.style === 2 ? 'slipin' : a.style === 3 ? 'slide' : a.style === 4 ? 'tumble' : a.style === 5 ? 'star' : 'jump';
    }
  }

  private cue: Cue = { act: 'stand', x: 0, y: 0, z: 0, yaw: 0, v: 0, k: 0, slope: 0, look: null, water: 0, near: false };
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();

  private render(dt: number) {
    const crowd = this.crowd;
    if (!crowd) return;
    const cam = this.viewport.camera;
    cam.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const zoom = 1 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const ball = new THREE.Sphere(undefined, 4.5);
    crowd.begin();
    let detailed = 0;
    for (const list of [this.agents, this.guards, this.extras])
      for (const a of list) {
        const c = this.cue;
        ball.center.set(a.pos.x, Math.max(0.5, a.pos.y + 1), a.pos.z);
        const d = cam.position.distanceTo(ball.center);
        const seen = this.frustum.intersectsSphere(ball);
        // part de la hauteur d'image occupée par la personne
        const share = (a.actor.body.height * zoom) / (2 * Math.max(0.5, d));
        c.act = a.delay > 0 && a.state === 'walk' ? 'stand' : this.act(a);
        const water = this.waterAt(a.pos.x, a.pos.z);
        const wet = a.state === 'swim' || a.state === 'float' || a.state === 'climbout';
        const ride = a.state === 'extra' || wet || a.state === 'jump' || a.state === 'fall' ? 0 : water * 0.45;
        c.x = a.pos.x + a.ox;
        c.y = a.pos.y + ride;
        c.z = a.pos.z + a.oz;
        c.yaw = a.yaw;
        c.v = a.state === 'walk' ? a.v : 0;
        c.slope = a.state === 'slide' ? -a.pitch : a.state === 'jump' && a.style === 3 ? 0.25 : a.slope;
        c.k = a.state === 'bounce' ? a.arc : a.t < 0 ? 1 + (a.t * a.dur) / 0.5 : Math.min(1, a.t);
        c.look = a.gaze;
        c.water = water;
        c.near = seen && share > 0.06;
        const mi = a.mod;
        c.ground = mi && a.state !== 'extra' ? (x, z) => this.ground(mi, x, z) + ride : undefined;
        a.actor.update(c, dt, a.careful);
        if (!wet) a.actor.wet = Math.max(0, a.actor.wet - dt / 80);
        if (!seen) continue;
        a.actor.matrices(crowd.bones, a.slot * 63 * 4);
        const lod = share > 0.2 && detailed < 26 ? 0 : share > 0.05 ? 1 : 2;
        if (lod === 0) detailed++;
        crowd.push(a.slot, lod, a.actor.wet);
        // on ruisselle en sortant de l'eau
        if (share > 0.1 && a.actor.wet > 0.82 && !wet && a.state !== 'extra' && Math.random() < dt * 5)
          this.spray.drip(a.pos.x + (Math.random() - 0.5) * 0.4, a.pos.y + 0.3 + Math.random() * a.actor.body.height * 0.55, a.pos.z + (Math.random() - 0.5) * 0.4);
      }
    crowd.end(MAX_PEOPLE);
  }

  setCinematic(on: boolean) {
    this.cinematic = on;
    this.viewport.controls.enabled = !on;
    const cam = this.viewport.camera;
    if (on) this.director?.next();
    else {
      cam.fov = 40;
      cam.updateProjectionMatrix();
      this.film?.jump();
      // on reprend la main sur une vue d'ensemble, pas sur un gros plan
      cam.position.set(this.center.x + this.radius * 0.9, this.radius * 0.6 + 4, this.center.z + this.radius * 1.3);
      this.viewport.controls.target.copy(this.center);
      this.viewport.controls.update();
    }
    this.refreshUI();
  }

  // ------------------------------------------------------------ interface

  /** La barre s'efface pendant la lecture et revient au premier mouvement de souris. */
  private wake = () => {
    this.hideUI = 0;
    document.body.classList.remove('play-idle');
  };

  private mountUI() {
    this.ui = document.createElement('div');
    this.ui.className = 'play-bar glass';
    document.body.appendChild(this.ui);
    this.hideUI = 0;
    window.addEventListener('pointermove', this.wake);
    this.refreshUI();
  }

  private refreshUI() {
    if (!this.ui) return;
    const n = this.agents.length;
    const pct = Math.round(this.ratio * 100);
    this.ui.innerHTML = `
      <button class="btn" data-a="exit">Quitter</button>
      <div class="play-occ"><span>Fréquentation <b>${pct} %</b> · ${n} baigneurs sur ${this.capacity}</span>
        <input type="range" min="0.1" max="1" step="0.05" value="${this.ratio}"></div>
      <div class="seg"><button data-cam="1" class="${this.cinematic ? 'on' : ''}">Cinématique</button><button data-cam="0" class="${this.cinematic ? '' : 'on'}">Caméra libre</button></div>`;
    this.ui.querySelector<HTMLElement>('[data-a=exit]')!.onclick = () => this.stop();
    const r = this.ui.querySelector<HTMLInputElement>('input')!;
    r.oninput = () => {
      this.ratio = Number(r.value);
      this.setCount(Math.round(this.capacity * this.ratio));
      const label = this.ui!.querySelector('.play-occ span')!;
      label.innerHTML = `Fréquentation <b>${Math.round(this.ratio * 100)} %</b> · ${this.agents.length} baigneurs sur ${this.capacity}`;
    };
    this.ui.querySelectorAll<HTMLElement>('[data-cam]').forEach((b) => (b.onclick = () => this.setCinematic(b.dataset.cam === '1')));
  }
}
