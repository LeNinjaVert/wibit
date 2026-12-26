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
import { B } from '../people/rig';
import { Director, type Subject } from './film/director';
import { Film, filmSupported } from './film/film';
import { buildHorizon } from './film/horizon';
import { Spray } from './film/spray';
import { VisitSound } from './film/sound';
import { Mode, Nav, type Step } from './nav';
import { reboard, swimRoute, type Reboard } from '../core/reboard';
import { along, makeRoute, type Route, type Spot } from './route';
import { buildField, buildSolid, distance } from './solid';
import type { Viewport } from './viewport';
import { icon } from '../ui/icons';

/*
 * Mode Play : le parc un jour d'été, filmé.
 *
 * - Personnes réalistes (src/people) animées par des mouvements captés : marche, course, équilibre,
 *   escalade, glissades, nage, conversations, fous rires. Groupes d'amis et familles restent ensemble.
 * - Le volume de chaque module est relevé sur le modèle 3D affiché (solid.ts), GLB compris. On y circule par
 *   des chemins calculés (nav.ts) qui contournent parois et poteaux, grimpent, enjambent, se suspendent ;
 *   le corps est ensuite repoussé hors de la matière, membre par membre (people/actor.ts).
 * - Aucun à-coup : ce que l'on voit suit la position calculée avec inertie (`settle`).
 * - Chacun suit le graphe des connexions en tenant sa droite, attend quand quelqu'un le précède, fait
 *   la queue en haut des toboggans (un seul à la fois), glisse assis le long de la pente réelle puis
 *   tombe dans la zone de réception, saute depuis les zones de saut, rebondit sur les trampolines,
 *   s'assoit au bord des plateformes, perd parfois l'équilibre sur les passages étroits.
 * - Aucun saut ni plongeon sur un module : les réceptions se font en eau libre. Dans l'eau, le gilet
 *   les maintient à la surface ; ils nagent en contournant les modules jusqu'à la marche la plus proche.
 * - Les postes de surveillance sont occupés par un sauveteur ; les baigneurs n'y montent pas.
 * - L'image passe par src/scene/film (eau, ciel, objectif, montage) ; la conception n'en dépend pas.
 */

type State = 'walk' | 'idle' | 'sit' | 'queue' | 'bounce' | 'jump' | 'slide' | 'fall' | 'float' | 'swim' | 'climbout' | 'guard' | 'wobble' | 'extra';

interface Agent {
  rng: Rng;
  state: State;
  /** Allure imposée par le terrain. */
  mode: Mode;
  /** Temps restant pendant lequel on ne cède plus le passage. */
  pass: number;
  /** Trampoline : hauteur du bond précédent, du bond en cours, et rang où l'on s'arrête de pousser. */
  drop: number;
  top: number;
  fade: number;
  pos: THREE.Vector3;
  /** Cap : le personnage regarde vers (sin yaw, cos yaw). */
  yaw: number;
  pitch: number;
  mod: ModInfo | null;
  route: Route | null;
  /** Distance parcourue sur le trajet, indice courant, vitesse le long du tracé. */
  s: number;
  i: number;
  pace: number;
  speed: number;
  timer: number;
  outPort: string | null;
  /** Fin de chemin : toboggan, saut dans une zone, glissade latérale. */
  plan: 'slide' | 'jump' | 'bounce' | 'sit' | null;
  /** Cap à prendre en fin de trajet (assise). */
  face: number;
  slidePts: THREE.Vector3[];
  slideS: number;
  slideV: number;
  landing: THREE.Vector3;
  swimTo: Access | null;
  /** Trajet à la nage jusqu'à la marche visée, et rang du prochain point. */
  course: Vec2[];
  leg: number;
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
  /** Vitesse de nage. */
  vx: number;
  vz: number;
  emit: number;
  careful: boolean;
  /** Écart pris pour ne pas se marcher dessus. */
  ox: number;
  oz: number;
  gone: boolean;
  /** Ce que l'on voit : position calculée + écart amorti, pour ne jamais sauter d'un état à l'autre. */
  show: THREE.Vector3;
  last: THREE.Vector3;
  vel: THREE.Vector3;
  off: THREE.Vector3;
  offV: THREE.Vector3;
  aim: number;
  turnV: number;
  kin: number;
  /** Sons : distance depuis le dernier pas, temps avant le prochain bruit d'effort, dernier appui en l'air. */
  tread: number;
  effort: number;
  aloft: boolean;
}

/** Point de remontée : dans l'eau (x, z), puis sur le module (ex, ey, ez). */
interface Access {
  x: number;
  z: number;
  ex: number;
  ey: number;
  ez: number;
  uid: string;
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
  nav: Nav | null;
  /** Modules reliés, pour lire le sol et les parois de part et d'autre d'une jonction. */
  near: ModInfo[];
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
  private navs = new Map<string, { of: string; nav: Nav }>();
  /** Marches de remontée, et bords bas où l'on se hisse quand aucune marche n'est accessible. */
  private access: Access[] = [];
  private stairs = new Map<string, Access>();
  private water: Reboard | null = null;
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
  sound: VisitSound | null = null;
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
    this.viewport.endIntro();
    this.savedCam = { pos: this.viewport.camera.position.clone(), target: this.viewport.controls.target.clone() };
    // pendant le clic : sans geste de l'utilisateur, le navigateur garde le silence
    this.sound = VisitSound.open(this.store.project.site.kind === 'pool');
    void this.sound?.load();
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
    Object.assign(viewport.opts, { grid: false, ports: false, zones: false, steps: false, swim: false, anchors: false, buoys: false, decor: true, watch: false });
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
    this.sound?.close();
    this.sound = null;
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
      this.mods.set(p.uid, { p, s, ports, links: new Map(), obb: moduleOBB(p, s), r: Math.hypot(s.L, s.W) / 2, watch: s.role === 'watch', nav: null, near: [] });
    }
    for (const l of graph.links) {
      this.mods.get(l.a)!.links.set(l.aPort, [l.b, l.bPort]);
      this.mods.get(l.b)!.links.set(l.bPort, [l.a, l.aPort]);
    }
    for (const mi of this.mods.values()) {
      mi.nav = this.navOf(mi);
      mi.near = [...new Set([...mi.links.values()].map((l) => this.mods.get(l[0])!))];
    }
    this.buildAccess();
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

  /** Volume et chemins d'un module, lus sur son modèle affiché ; un seul relevé par type. */
  private navOf(mi: ModInfo): Nav | null {
    const { p, s } = mi;
    const obj = this.viewport.moduleModel(p.uid);
    if (!obj) return null;
    // le même type peut changer de modèle (GLB chargé entre deux visites)
    let of = s.id;
    obj.traverse((o) => ((o as THREE.Mesh).isMesh ? (of += (o as THREE.Mesh).geometry.id) : 0));
    const known = this.navs.get(s.id);
    if (known?.of === of) return known.nav;
    const solid = buildSolid(obj, s.L, s.W);
    const nav = new Nav(solid, buildField(solid, s.H), s.L, s.W, s.role, s.id);
    this.navs.set(s.id, { of, nav });
    return nav;
  }

  private local(mi: ModInfo, x: number, z: number): Vec2 {
    return rotate(x - mi.p.x, z - mi.p.z, -mi.p.rot);
  }
  private toWorld(mi: ModInfo, q: Step): Step {
    const w = rotate(q.x, q.z, mi.p.rot);
    return { x: mi.p.x + w.x, y: q.y, z: mi.p.z + w.z, m: q.m };
  }

  /** Modules à moins de `r` mètres d'un point. */
  private around(x: number, z: number, r: number): ModInfo[] {
    const out: ModInfo[] = [];
    for (const mi of this.mods.values()) if (Math.hypot(x - mi.p.x, z - mi.p.z) < mi.r + r) out.push(mi);
    return out;
  }
  private wall(list: ModInfo[], x: number, y: number, z: number): number {
    let d = 1.27;
    for (const m of list) {
      if (!m.nav) continue;
      const l = this.local(m, x, z);
      d = Math.min(d, distance(m.nav.field, l.x, y, l.z));
    }
    return d;
  }
  /** Rien entre un nageur et le point visé, sur `far` mètres. */
  private openWater(x: number, z: number, to: { x: number; z: number }, far: number, list: ModInfo[]): boolean {
    const d = Math.hypot(to.x - x, to.z - z) || 1;
    for (let s = 0.25; s < far; s += 0.25) if (this.wall(list, x + ((to.x - x) * s) / d, 0.08, z + ((to.z - z) * s) / d) < 0.27) return false;
    return true;
  }
  /** Tient un nageur à distance des coques. */
  private keepOff(p: THREE.Vector3, list: ModInfo[], r: number, dt: number) {
    // à fleur d'eau et à hauteur de tête : les lobes des marches débordent au-dessus de l'eau
    const at = (x: number, z: number) => Math.min(this.wall(list, x, 0.08, z), this.wall(list, x, 0.32, z));
    const d = at(p.x, p.z);
    if (d >= r) return;
    const h = 0.1;
    const gx = at(p.x + h, p.z) - at(p.x - h, p.z),
      gz = at(p.x, p.z + h) - at(p.x, p.z - h);
    const l = Math.hypot(gx, gz);
    if (l < 1e-4) return;
    const k = Math.min(r - d, dt * 1.6);
    p.x += (gx / l) * k;
    p.z += (gz / l) * k;
  }

  /** Points d'accès depuis l'eau : là où un bord bas et dégagé permet de remonter (jamais un poste de surveillance). */
  private buildAccess() {
    this.access = [];
    this.stairs.clear();
    const add = (mi: ModInfo, x: number, z: number, to?: Vec2): Access | undefined => {
      const nav = mi.nav;
      if (!nav) return;
      const l = this.local(mi, x, z);
      const d = Math.hypot(l.x, l.z) || 1;
      const ux = to ? to.x : -l.x / d,
        uz = to ? to.z : -l.z / d;
      for (let k = -0.4; k < 1.6; k += 0.08) {
        const h = nav.floor(l.x + ux * k, l.z + uz * k, 0.55, 0);
        if (h === null) continue;
        const n = nav.nearest(l.x + ux * (k + 0.34), l.z + uz * (k + 0.34), h, 0.3);
        if (n < 0) return;
        const e = this.toWorld(mi, nav.at(n));
        let o = 0.36;
        while (o < 1.2 && distance(nav.field, l.x + ux * (k - o), 0.08, l.z + uz * (k - o)) < 0.36) o += 0.06;
        const w = this.toWorld(mi, { x: l.x + ux * (k - o), y: 0, z: l.z + uz * (k - o), m: Mode.Walk });
        if (e.y < 0.6 && e.m === Mode.Walk && this.free(w.x, w.z, 0.2, mi.p.uid)) return { x: w.x, z: w.z, ex: e.x, ey: e.y, ez: e.z, uid: mi.p.uid };
        return;
      }
    };
    const edge = (mi: ModInfo, x: number, z: number) => {
      const a = add(mi, x, z);
      if (a) this.access.push(a);
    };
    // les marches d'abord : c'est par là que l'on remonte
    this.water = reboard(this.store.project.modules, this.store.project.site);
    for (const s of this.water.steps) {
      const mi = this.mods.get(s.uid);
      if (!mi || !s.open || !s.public) continue;
      const a = add(mi, s.x - s.dx * (s.step.out + 0.35), s.z - s.dz * (s.step.out + 0.35), { x: -Math.cos(s.step.a), z: -Math.sin(s.step.a) });
      if (a) this.stairs.set(`${s.uid}/${s.i}`, a);
    }
    for (const mi of this.mods.values()) {
      const { p, s } = mi;
      if (mi.watch) continue;
      if (s.role === 'entry' || s.stepUp || (s.role === 'standalone' && s.L * s.W > 4)) {
        const c = obbCorners(moduleOBB(p, s, 0.1));
        for (let i = 0; i < 4; i++) edge(mi, (c[i].x + c[(i + 1) % 4].x) / 2, (c[i].z + c[(i + 1) % 4].z) / 2);
      }
      for (const [id, w] of mi.ports) if (!mi.links.has(id) && s.role !== 'terminal') edge(mi, w.x + w.dx * 0.1, w.z + w.dz * 0.1);
    }
    // aucun accès prévu : n'importe quel bord bas
    if (!this.access.length)
      for (const mi of this.mods.values()) {
        if (mi.watch) continue;
        const c = obbCorners(moduleOBB(mi.p, mi.s, 0.1));
        for (let i = 0; i < 4; i++) edge(mi, (c[i].x + c[(i + 1) % 4].x) / 2, (c[i].z + c[(i + 1) % 4].z) / 2);
      }
  }

  /** Hauteur des pieds sur un module : le sol le plus haut à portée de pas de `y`. */
  private ground(mi: ModInfo, x: number, z: number, y = 9): number {
    const l = this.local(mi, x, z);
    return mi.nav?.floor(l.x, l.z, y) ?? surface(mi.s, l.x);
  }

  /** Sol sous un pied, y compris sur les modules voisins ; `y` si l'on est au-dessus de l'eau. */
  private under(mi: ModInfo, x: number, z: number, y: number): number {
    let best = -9;
    const look = (m: ModInfo) => {
      const l = this.local(m, x, z);
      if (Math.abs(l.x) > m.s.L / 2 + 0.3 || Math.abs(l.z) > m.s.W / 2 + 0.3) return;
      const h = m.nav?.floor(l.x, l.z, y, 0.3);
      if (h !== null && h !== undefined && h > best) best = h;
    };
    look(mi);
    for (const m of mi.near) look(m);
    return best > y - 0.6 ? best : y;
  }

  /** Distance signée à la matière la plus proche (module courant et voisins). */
  private gap(mi: ModInfo, x: number, y: number, z: number): number {
    let d = 1.27;
    const look = (m: ModInfo) => {
      if (!m.nav) return;
      const l = this.local(m, x, z);
      if (Math.abs(l.x) > m.s.L / 2 + 0.4 || Math.abs(l.z) > m.s.W / 2 + 0.4) return;
      d = Math.min(d, distance(m.nav.field, l.x, y, l.z));
    };
    look(mi);
    for (const m of mi.near) look(m);
    return d;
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
      mode: Mode.Walk,
      pass: 0,
      drop: 0,
      top: 0,
      fade: -1,
      pos: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      mod: null,
      route: null,
      s: 0,
      i: 0,
      pace: 0,
      face: 0,
      show: new THREE.Vector3(),
      last: new THREE.Vector3(NaN),
      vel: new THREE.Vector3(),
      off: new THREE.Vector3(),
      offV: new THREE.Vector3(),
      aim: 0,
      turnV: 0,
      kin: -1,
      tread: 0,
      effort: Math.random(),
      aloft: false,
      speed: (child ? 1.05 : who.startsWith('ado') ? 1.15 : 0.95) + r() * 0.4,
      timer: 0,
      outPort: null,
      plan: null,
      slidePts: [],
      slideS: 0,
      slideV: 0,
      landing: new THREE.Vector3(),
      swimTo: null,
      course: [],
      leg: 0,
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
      vx: 0,
      vz: 0,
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
      this.postAt(mi, a.pos);
      a.yaw = Math.atan2(this.center.x - mi.p.x, this.center.z - mi.p.z);
      a.timer = this.rng.next() * 10;
      this.guards.push(a);
    }
  }

  /** Place du sauveteur : debout sur le plateau, sous le parasol, dos au mât et face au parc. */
  private postAt(mi: ModInfo, out: THREE.Vector3) {
    const p = mi.s.post;
    if (!p) return out.set(mi.p.x, this.ground(mi, mi.p.x, mi.p.z), mi.p.z);
    const c = rotate(this.center.x - mi.p.x, this.center.z - mi.p.z, -mi.p.rot);
    const face = Math.atan2(c.z - p.z, c.x - p.x);
    const obj = this.viewport.moduleModel(mi.p.uid);
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const world = (x: number, z: number) => {
      const q = rotate(x, z, mi.p.rot);
      return { x: mi.p.x + q.x, z: mi.p.z + q.z };
    };
    // rien sous les pieds ni à hauteur du corps (le banc du WatchRaft)
    const clear = (x: number, z: number) => {
      if (!obj) return true;
      for (const [dx, dz] of [[0, 0], [0.24, 0], [-0.24, 0], [0, 0.24], [0, -0.24]]) {
        const w = world(x + dx, z + dz);
        ray.set(new THREE.Vector3(w.x, p.y + 1.9, w.z), down);
        const h = ray.intersectObject(obj, true)[0];
        if (!h || Math.abs(h.point.y - p.y) > 0.12) return false;
      }
      return true;
    };
    let x = p.x + Math.cos(face) * p.r,
      z = p.z + Math.sin(face) * p.r;
    if (p.r)
      for (let k = 0; k < 16; k++) {
        const a = face + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
        const u = p.x + Math.cos(a) * p.r,
          v = p.z + Math.sin(a) * p.r;
        if (!clear(u, v)) continue;
        [x, z] = [u, v];
        break;
      }
    const w = world(x, z);
    return out.set(w.x, p.y, w.z);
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
    const open = mods.filter((m) => !this.single(m));
    let made = 0;
    while (made < n) {
      // groupes de 1 à 4 amis (même graine = mêmes choix d'itinéraire)
      const size = Math.min(n - made, this.slots.length, this.rng.next() < 0.22 ? 1 : this.rng.int(2, 4));
      if (size < 1) return;
      const seed = Math.floor(this.rng.next() * 1e9);
      const gid = ++this.groups;
      const cast = this.rng.pick(size === 1 ? CAST[0] : CAST[1]);
      // jamais de départ groupé au milieu d'un passage à une file
      const start = this.rng.pick(open.length ? open : mods);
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
          const l = { x: (this.rng.next() - 0.5) * start.s.L * 0.6, z: (k - (size - 1) / 2) * 0.55 };
          // place libre : on n'apparaît pas dans quelqu'un
          for (let tries = 0; tries < 10; tries++) {
            this.putOn(a, start, l.x, l.z);
            if (!this.agents.some((b) => b.pos.distanceTo(a.pos) < 0.6)) break;
            l.x = (this.rng.next() - 0.5) * (start.s.L - 0.8);
            l.z = (this.rng.next() - 0.5) * (start.s.W - 0.8);
          }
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

  /** Pose un baigneur sur le point praticable le plus proche (repère du module). */
  private putOn(a: Agent, mi: ModInfo, x: number, z: number) {
    const n = mi.nav ? mi.nav.nearest(x, z, 0.2, 4, (k) => mi.nav!.at(k).m === Mode.Walk) : -1;
    const q = this.toWorld(mi, n >= 0 ? mi.nav!.at(n) : { x, y: surface(mi.s, x), z, m: Mode.Walk });
    a.pos.set(q.x, q.y, q.z);
  }

  private go(a: Agent, mi: ModInfo, steps: Step[], plan: Agent['plan'] = null) {
    a.mod = mi;
    a.route = makeRoute(a.pos, steps.map((q) => this.toWorld(mi, q)), a.yaw);
    a.s = 0;
    a.i = 0;
    a.state = 'walk';
    a.plan = plan;
  }

  /** Chemin sur le module jusqu'au point local (x, z) ; `y` départage les étages. */
  private walkTo(a: Agent, mi: ModInfo, x: number, z: number, y: number, plan: Agent['plan'] = null, reach = 1, near = 9): boolean {
    const nav = mi.nav;
    if (!nav) return false;
    const l = this.local(mi, a.pos.x, a.pos.z);
    const from = nav.nearest(l.x, l.z, a.pos.y, 1.4),
      to = nav.nearest(x, z, y, reach, near < 9 ? (k) => Math.abs(nav.at(k).y - y) < near : undefined);
    const steps = nav.hang(from, to) ?? nav.path(from, to, l, { x, z });
    if (!steps) return false;
    this.go(a, mi, steps, plan);
    return true;
  }

  /** Traverse le module jusqu'au port `port` en tenant sa droite. */
  private walkToPort(a: Agent, mi: ModInfo, port: string | null) {
    a.outPort = port;
    a.careful = NARROW.has(mi.s.model.kind) || (mi.s.W < 1.25 && mi.s.role !== 'connector');
    // les enfants et les ados partent souvent en courant
    a.rush = !a.careful && a.rng.next() < (a.child ? 0.4 : a.speed > 1.15 ? 0.2 : 0.06) ? 1 : 0;
    const tp = port ? mi.s.ports.find((q) => q.id === port) : undefined;
    let ok = false;
    if (tp) {
      const lim = Math.max(0, Math.min(tp.w / 2, mi.s.W / 2) - 0.35);
      const lane = clamp(a.lane, -lim, lim);
      // à droite dans le sens de la marche
      ok = this.walkTo(a, mi, tp.x - tp.dx * 0.1 - tp.dz * lane, tp.z - tp.dz * 0.1 + tp.dx * lane, 0.2);
    } else ok = this.walkTo(a, mi, (a.rng.next() - 0.5) * mi.s.L * 0.4, (a.rng.next() - 0.5) * mi.s.W * 0.4, 0.3, null, 3);
    if (ok) return;
    // pas de passage à pied (balançoires, barres) : on se lance dans l'eau
    if (this.planLeap(a, mi)) return;
    a.mod = mi;
    a.state = 'idle';
    a.mood = 'stand';
    a.timer = 2 + a.rng.next() * 3;
    a.outPort = this.pickPort(a, mi, port);
  }

  /** Vide sur la trajectoire d'un saut ? Le corps ne doit frôler aucun module. */
  private clearArc(mi: ModInfo, from: THREE.Vector3 | Step, to: { x: number; z: number }): boolean {
    for (let i = 1; i <= 7; i++) {
      const t = i / 8;
      const x = from.x + (to.x - from.x) * t,
        z = from.z + (to.z - from.z) * t,
        y = from.y + (-1.25 - from.y) * t + (1.2 + from.y * 0.5) * 4 * t * (1 - t) * 0.5;
      for (const h of [0.15, 0.6, 1.05, 1.5]) if (y + h > 0.05 && this.gap(mi, x, y + h, z) < 0.14) return false;
    }
    return true;
  }

  /** TargetJump : on s'élance du tapis jaune et l'on plonge dans l'eau à travers la cible. */
  private planTarget(a: Agent, mi: ModInfo): boolean {
    if (mi.s.model.kind !== 'targetjump') return false;
    const out = this.toWorld(mi, { x: 2.9, y: 0, z: 0, m: Mode.Walk });
    if (!this.free(out.x, out.z, 0.4, mi.p.uid) || !this.walkTo(a, mi, -0.42, 0, 0.2, 'jump', 0.5, 0.4)) return false;
    a.landing.set(out.x, -1.25, out.z);
    return true;
  }

  /** Va jusqu'à un bord d'où l'eau est libre, puis saute. */
  private planLeap(a: Agent, mi: ModInfo): boolean {
    const nav = mi.nav;
    if (!nav) return false;
    const l = this.local(mi, a.pos.x, a.pos.z);
    const from = nav.nearest(l.x, l.z, a.pos.y, 1.4);
    const t0 = a.rng.next() * 6.28;
    for (let k = 0; k < 8; k++) {
      const dx = Math.cos(t0 + k * 0.785),
        dz = Math.sin(t0 + k * 0.785);
      const e = nav.edge(l.x, l.z, dx, dz, a.pos.y + 0.3);
      if (!e) continue;
      const n = nav.nearest(e.x - dx * 0.22, e.z - dz * 0.22, e.y, 0.4);
      if (n < 0) continue;
      const q = this.toWorld(mi, nav.at(n)),
        out = this.toWorld(mi, { x: e.x + dx * 1.5, y: 0, z: e.z + dz * 1.5, m: Mode.Walk });
      if (!this.free(out.x, out.z, 0.5) || !this.clearArc(mi, q, out)) continue;
      const steps = nav.path(from, n, l);
      if (!steps) continue;
      this.go(a, mi, steps, 'jump');
      a.landing.set(out.x, -1.25, out.z);
      return true;
    }
    return false;
  }

  /** Couloir d'une zone de glisse, du sommet vers l'eau (repère du module). */
  private lane(mi: ModInfo, zone: ZoneSpec | undefined, r: number): Step[] {
    // le couloir n'est pas toujours en face du milieu de la zone : on garde celui qui part du plus haut
    let best: Step[] = [];
    for (const o of [r, r * 0.5, 0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
      const l = this.laneAt(mi, zone, o);
      if (l.length > 8 && l[0].y > (best[0]?.y ?? 0) + 0.25) best = l;
    }
    return best;
  }
  private laneAt(mi: ModInfo, zone: ZoneSpec | undefined, r: number): Step[] {
    const nav = mi.nav!;
    const { L, W } = mi.s;
    const Z = zone ?? ({ x: L / 2 + 2, z: 0, hx: 1, hz: 0.5 } as ZoneSpec);
    const alongX = Math.abs(Z.x) > L / 2 - 0.1;
    const dx = alongX ? Math.sign(Z.x) || 1 : 0,
      dz = alongX ? 0 : Math.sign(Z.z) || 1;
    const side = alongX ? clamp(Z.z + r, -W / 2 + 0.45, W / 2 - 0.45) : clamp(Z.x + r, -L / 2 + 0.45, L / 2 - 0.45);
    const far = (alongX ? L : W) / 2 + 0.3;
    const pts: Step[] = [];
    let y = 0.2,
      top = 0;
    for (let s = far; s > -far; s -= 0.1) {
      const x = alongX ? dx * s : side,
        z = alongX ? side : dz * s;
      const h = pts.length ? nav.floor(x, z, y, 0.35) : nav.floor(x, z);
      if (h === null) {
        if (pts.length > 2) break;
        pts.length = 0;
        top = 0;
        continue;
      }
      if (pts.length && h < pts[top].y - 0.15) break; // passé le sommet
      pts.push({ x, y: h, z, m: Mode.Walk });
      if (h > pts[top].y + 0.015) top = pts.length - 1;
      y = h;
    }
    const run = pts.slice(0, top + 1).reverse();
    const ys = run.map((q) => q.y);
    run.forEach((q, i) => {
      const w = ys.slice(Math.max(0, i - 2), i + 3);
      q.y = Math.max(ys[i], w.reduce((p, v) => p + v, 0) / w.length);
    });
    return run;
  }

  /** Toboggan : on rejoint le sommet du couloir, puis on glisse assis sur la pente réelle. */
  private planSlide(a: Agent, mi: ModInfo, zone: ZoneSpec | undefined) {
    const run = mi.nav ? this.lane(mi, zone, (a.rng.next() - 0.5) * 0.7) : [];
    if (run.length < 5 || run[0].y < 0.5 || !this.walkTo(a, mi, run[0].x, run[0].z, run[0].y, 'slide', 0.7, 0.3)) return false;
    a.slidePts = run.map((q) => {
      const w = this.toWorld(mi, q);
      return new THREE.Vector3(w.x, w.y, w.z);
    });
    const n = a.slidePts.length;
    const e = a.slidePts[n - 1],
      b = a.slidePts[Math.max(0, n - 4)];
    const d = Math.hypot(e.x - b.x, e.z - b.z) || 1;
    a.landing.set(e.x + ((e.x - b.x) / d) * 1.8, -1.25, e.z + ((e.z - b.z) / d) * 1.8);
    return true;
  }

  /** Zone de saut : on va au bord, côté zone, au niveau le plus haut que l'on puisse atteindre. */
  private planZone(a: Agent, mi: ModInfo, zone: ZoneSpec): boolean {
    // pas de pente jusqu'à l'eau : on saute du sommet
    if (zone.kind !== 'jump' && this.planSlide(a, mi, zone)) return true;
    if (mi.s.model.kind === 'targetjump') return false; // on ne grimpe pas sur la cible
    const nav = mi.nav;
    if (!nav) return false;
    const { L, W } = mi.s;
    const alongX = Math.abs(zone.x) > L / 2 - 0.1;
    const dx = alongX ? Math.sign(zone.x) || 1 : 0,
      dz = alongX ? 0 : Math.sign(zone.z) || 1;
    const far = (alongX ? L : W) / 2,
      half = (alongX ? W : L) / 2 - 0.4;
    const l = this.local(mi, a.pos.x, a.pos.z);
    const from = nav.nearest(l.x, l.z, a.pos.y, 1.4);
    let best: { n: number; o: Step } | null = null,
      top = -1;
    const r0 = (a.rng.next() - 0.5) * (alongX ? zone.hz : zone.hx);
    // TripleJump : chacun sa rampe ; ailleurs, on vise le bord le plus haut
    const lanes = mi.s.model.kind === 'humps' && mi.s.model.style === 'triple' ? a.rng.shuffle([0, -0.68, 0.68]) : null;
    for (const r of lanes ?? [r0, 0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
      if (lanes && best) break;
      const c = clamp((alongX ? zone.z : zone.x) + r, -half, half);
      // du dehors vers le dedans : premier appui dégagé
      for (let q = far; q > 0; q -= 0.12) {
        const x = alongX ? dx * q : c,
          z = alongX ? c : dz * q;
        const h = nav.floor(x, z);
        if (h === null) continue;
        if (h < top + 0.3) break;
        const n = nav.nearest(x - dx * 0.2, z - dz * 0.2, h, 0.45, (k) => nav.at(k).m === Mode.Walk);
        if (n < 0 || !nav.reachable(from, n)) continue;
        const p = this.toWorld(mi, nav.at(n));
        const o = this.toWorld(mi, { x: x + dx * (1.3 + h * 0.25), y: 0, z: z + dz * (1.3 + h * 0.25), m: Mode.Walk });
        if (!this.free(o.x, o.z, 0.3, mi.p.uid) || this.gap(mi, o.x, 0.1, o.z) < 0.5 || !this.clearArc(mi, p, o)) continue;
        best = { n, o };
        top = h;
        break;
      }
    }
    if (!best) return false;
    const steps = nav.path(from, best.n, l);
    if (!steps) return false;
    this.go(a, mi, steps, 'jump');
    a.landing.set(best.o.x, -1.25, best.o.z);
    return true;
  }

  private toSwim(a: Agent) {
    a.state = 'swim';
    a.mod = null;
    a.plan = null;
    a.course = [];
    a.leg = 0;
    const way = this.water && swimRoute(this.water, a.pos.x, a.pos.z);
    const stair = way && this.stairs.get(`${way.step.uid}/${way.step.i}`);
    const near = [...this.access].sort((p, q) => Math.hypot(p.x - a.pos.x, p.z - a.pos.z) - Math.hypot(q.x - a.pos.x, q.z - a.pos.z)).slice(0, 4);
    a.swimTo = stair ?? (near.length ? a.rng.pick(near) : null);
    if (stair) a.course = way!.path;
    a.timer = stair ? 20 + way!.path.length * 1.6 : 40;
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
      const up = Math.min(arc, style === 6 ? 0.06 : style === 4 ? 0.1 : style === 0 ? 0.28 : 0.4);
      dur = Math.sqrt((2 * up) / 9.81) + Math.sqrt((2 * (up + Math.max(0.2, a.pos.y - to.y))) / 9.81);
      arc = (9.81 * dur * dur) / 8;
    }
    a.arc = arc;
    a.dur = dur;
    // élan : on s'accroupit avant de sauter (temps négatif), sauf glissade ou chute
    a.t = state === 'jump' && (style === 0 || style === 1 || style === 5 || style === 6) ? -0.5 / dur : 0;
    a.style = style;
  }

  private splash(a: Agent, force: number) {
    this.spray.splash(a.pos.x, a.pos.z, force * (0.55 + 0.45 * a.scale), a.to.x - a.from.x, a.to.z - a.from.z);
    this.event = { x: a.pos.x, y: 0.6, z: a.pos.z, t: 0, big: force > 1 };
    const { x, z } = a.pos;
    if (force > 0.6) this.sound?.play('plouf', x, 0, z, { gain: Math.min(1.25, 0.55 + force * 0.45), rate: (a.child ? 1.14 : 1) * (1.12 - Math.min(0.22, force * 0.11)) });
    else this.sound?.play('eclat', x, 0, z, { gain: 0.55 });
    // les copains rient, juste après
    if (force > 0.6 && Math.random() < 0.3) this.sound?.play('rire', x, 1, z, { gain: 0.55, delay: 0.7 + Math.random() * 0.5, rate: a.child ? 1.05 : 0.94 });
  }

  private waterAt(x: number, z: number): number {
    return this.film ? this.film.waveAt(x, z) : 0;
  }

  /** Chute ou saut immédiat, quand le bord est à moins d'un pas (jamais sur un autre module). */
  private sideJump(a: Agent): boolean {
    const mi = a.mod;
    if (!mi?.nav) return false;
    const fx = Math.sin(a.yaw),
      fz = Math.cos(a.yaw);
    const l = this.local(mi, a.pos.x, a.pos.z);
    for (const side of a.rng.next() < 0.5 ? [1, -1] : [-1, 1]) {
      const nx = -fz * side,
        nz = fx * side;
      const d = rotate(nx, nz, -mi.p.rot);
      const e = mi.nav.edge(l.x, l.z, d.x, d.z, a.pos.y + 0.2);
      const near = e ? Math.hypot(e.x - l.x, e.z - l.z) : 0;
      if (near > 0.75) continue;
      const x = a.pos.x + nx * (near + 1.2),
        z = a.pos.z + nz * (near + 1.2);
      if (!this.free(x, z, 0.5) || !this.landingClear(a, { x, z }) || !this.clearArc(mi, a.pos, { x, z })) continue;
      a.yaw = Math.atan2(nx, nz);
      this.jumpTo(a, new THREE.Vector3(x, -1.25, z), 0.9 + a.pos.y * 0.3, 0.75 + a.pos.y * 0.12, 'jump', a.rng.pick([0, 0, 1, 1, 5]));
      return true;
    }
    return false;
  }

  /** Personne d'installé, ni en route pour s'installer, à moins de `r` mètres. */
  private vacant(a: Agent, plan: 'sit' | 'bounce', x: number, z: number, r: number): boolean {
    return !this.agents.some((b) => {
      if (b === a) return false;
      if (b.state === plan) return Math.hypot(b.pos.x - x, b.pos.z - z) < r;
      const e = b.state === 'walk' && b.plan === plan ? b.route?.p[b.route.p.length - 1] : null;
      return !!e && Math.hypot(e.x - x, e.z - z) < r;
    });
  }

  /** Module où l'on ne se croise pas. */
  private single(mi: ModInfo): boolean {
    return (mi.s.role === 'obstacle' || mi.s.role === 'tower') && mi.s.model.kind !== 'tramp';
  }

  /** Arrivé au port de sortie : module voisin, toboggan, trampoline, pause, ou plongeon en bout de parcours. */
  private arrive(a: Agent) {
    const mi = a.mod;
    if (!mi) return this.toSwim(a);
    const link = a.outPort ? mi.links.get(a.outPort) : undefined;
    if (link) {
      const next = this.mods.get(link[0])!;
      if (next.watch) return this.walkToPort(a, mi, this.pickPort(a, mi, a.outPort));
      // passage à une seule file occupé en sens inverse : on prend un autre chemin, ou l'on attend un peu plus loin
      if (this.single(next) && this.agents.some((b) => b !== a && b.mod === next && b.outPort === link[1] && b.state !== 'swim' && b.state !== 'float')) {
        const other = this.pickPort(a, mi, a.outPort);
        if (other && other !== a.outPort && a.rng.next() < 0.6) return this.walkToPort(a, mi, other);
        const keep = a.outPort;
        this.walkToPort(a, mi, null);
        a.afterPause = keep;
        return;
      }
      if (next.s.role === 'terminal') {
        if (this.planTarget(a, next) || this.planZone(a, next, a.rng.pick(next.s.zones)) || this.planLeap(a, next)) return;
        return this.walkToPort(a, mi, this.pickPort(a, mi, a.outPort));
      }
      const zones = next.s.zones.filter((z) => z.kind === 'jump' || next.s.role === 'tower');
      if (zones.length && a.rng.next() < 0.45 && this.planZone(a, next, a.rng.pick(zones))) return;
      if (next.s.model.kind === 'tramp' && a.rng.next() < 0.7) {
        a.outPort = this.pickPort(a, next, link[1]);
        for (let k = 0; k < 6; k++) {
          const x = (a.rng.next() - 0.5) * (next.s.L - 1.4),
            z = (a.rng.next() - 0.5) * (next.s.W - 1.4);
          const w = this.toWorld(next, { x, y: 0, z, m: Mode.Walk });
          if (this.vacant(a, 'bounce', w.x, w.z, 1.3) && this.walkTo(a, next, x, z, 0.6, 'bounce', 0.4)) return;
        }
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
      a.mood = a.rng.next() < 0.22 && this.level(mi, a.pos) ? 'rest' : 'stand';
      return;
    }
    // extrémité libre : plongeon si l'eau est libre devant, sinon demi-tour
    const w = a.outPort ? mi.ports.get(a.outPort) : null;
    if (w) {
      const x = w.x + w.dx * 2.4,
        z = w.z + w.dz * 2.4;
      if (this.free(x, z, 0.4, mi.p.uid) && this.clearArc(mi, a.pos, { x, z })) {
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

  /** Sol plat tout autour : on peut s'y asseoir jambes allongées. */
  private level(mi: ModInfo, p: { x: number; y: number; z: number }): boolean {
    for (let k = 0; k < 8; k++) {
      const x = p.x + Math.cos(k * 0.785) * 0.8,
        z = p.z + Math.sin(k * 0.785) * 0.8;
      if (Math.abs(this.under(mi, x, z, p.y) - p.y) > 0.07 || this.gap(mi, x, p.y + 0.3, z) < 0.15) return false;
    }
    return true;
  }

  /** Rejoint un bord bas du module, puis s'y assoit face à l'eau libre. */
  private sitAtEdge(a: Agent): boolean {
    const mi = a.mod!;
    const nav = mi.nav;
    if (!nav) return false;
    const l = this.local(mi, a.pos.x, a.pos.z);
    const R = a.actor.body.rest;
    const thigh = Math.hypot(R[B.shinL * 3 + 1] - R[B.thighL * 3 + 1], R[B.shinL * 3 + 2] - R[B.thighL * 3 + 2]);
    for (const k of a.rng.shuffle([0, 1, 2, 3])) {
      const dx = [0, 0, 1, -1][k],
        dz = [1, -1, 0, 0][k];
      const j = (a.rng.next() - 0.5) * 0.8;
      const ox = clamp(l.x, -mi.s.L / 2 + 0.5, mi.s.L / 2 - 0.5) * (dx ? 0 : 1) + (dx ? 0 : j),
        oz = clamp(l.z, -mi.s.W / 2 + 0.5, mi.s.W / 2 - 0.5) * (dz ? 0 : 1) + (dz ? 0 : j);
      const e = nav.edge(ox, oz, dx, dz, a.pos.y + 0.2);
      if (!e || e.y > 1.1 || Math.abs(e.y - a.pos.y) > 0.3) continue;
      const out = this.toWorld(mi, { x: e.x + dx * 1, y: 0, z: e.z + dz * 1, m: Mode.Walk });
      if (!this.free(out.x, out.z, 0.2, mi.p.uid) || this.gap(mi, out.x, 0.1, out.z) < 0.35) continue;
      const x = e.x - dx * thigh * 0.42,
        z = e.z - dz * thigh * 0.42;
      const w = rotate(dx, dz, mi.p.rot);
      const at = this.toWorld(mi, { x, y: 0, z, m: Mode.Walk });
      if (!this.vacant(a, 'sit', at.x, at.z, 0.75)) continue;
      if (!this.walkTo(a, mi, x, z, e.y, 'sit', 0.6)) continue;
      a.face = Math.atan2(w.x, w.z);
      return true;
    }
    return false;
  }

  /** Inertie : la personne affichée rattrape la position calculée sans jamais sauter ni changer brutalement de vitesse. */
  private settle(a: Agent, dt: number) {
    if (dt <= 0) return;
    const free = a.state === 'jump' || a.state === 'fall' || a.state === 'slide' || a.state === 'bounce' || (a.state === 'walk' && a.mode === Mode.Leap);
    const kin = free ? 1 : a.state === 'float' || a.state === 'swim' ? 2 : 0;
    const x = a.pos.x + a.ox,
      y = a.pos.y,
      z = a.pos.z + a.oz;
    if (Number.isNaN(a.last.x)) {
      a.last.set(x, y, z);
      a.show.copy(a.last);
      a.aim = a.yaw;
      a.kin = kin;
      return;
    }
    let vx = (x - a.last.x) / dt,
      vy = (y - a.last.y) / dt,
      vz = (z - a.last.z) / dt;
    if (Math.hypot(vx, vy, vz) > 12) {
      a.off.x += a.last.x - x;
      a.off.y += a.last.y - y;
      a.off.z += a.last.z - z;
      vx = a.vel.x;
      vy = a.vel.y;
      vz = a.vel.z;
    }
    if (kin !== 1 || a.kin !== 1) {
      // l'entrée dans l'eau freine d'un coup : c'est vrai, on ne l'adoucit qu'à moitié
      const k = kin === 2 && a.kin === 1 ? 0.35 : 1;
      a.offV.x -= (vx - a.vel.x) * k;
      a.offV.y -= (vy - a.vel.y) * k;
      a.offV.z -= (vz - a.vel.z) * k;
    }
    a.vel.set(vx, vy, vz);
    a.last.set(x, y, z);
    a.kin = kin;
    const w = 11;
    const n = Math.ceil(dt / 0.02),
      h = dt / n;
    for (let i = 0; i < n; i++)
      for (const c of ['x', 'y', 'z'] as const) {
        a.offV[c] += (-w * w * a.off[c] - 2 * w * a.offV[c]) * h;
        a.off[c] += a.offV[c] * h;
      }
    a.show.set(x + a.off.x, y + a.off.y, z + a.off.z);
    // cap : même principe, vitesse de rotation bornée
    const e = Math.atan2(Math.sin(a.yaw - a.aim), Math.cos(a.yaw - a.aim));
    const q = a.state === 'slide' ? 16 : 11;
    for (let i = 0; i < n; i++) a.turnV += (e * q * q - 2 * q * a.turnV) * h * (i ? 0.5 : 1);
    a.turnV = clamp(a.turnV, -5.5, 5.5);
    a.aim += a.turnV * dt;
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
      const x = a.show.x,
        z = a.show.z;
      this.step(a, dt);
      this.social(a, dt);
      this.spread(a, dt);
      this.settle(a, dt);
      // vitesse vue : c'est elle qui rythme les pas
      const v = dt > 0 ? Math.hypot(a.show.x - x, a.show.z - z) / dt : 0;
      a.v += (Math.min(v, 8) - a.v) * Math.min(1, dt * 12);
      this.foley(a, dt);
    }
    for (const g of this.guards) {
      g.moodT -= dt;
      if (g.moodT <= 0) {
        // balayage du regard, de temps en temps un signe à un baigneur
        g.mood = this.rng.next() < 0.2 ? 'signal' : 'stand';
        g.moodT = g.mood === 'signal' ? 5 : 4 + this.rng.next() * 7;
        // le bras se lève, le sifflet suit
        if (g.mood === 'signal' && this.time > 6) this.sound?.play('sifflet', g.pos.x, g.pos.y + 1.6, g.pos.z, { gain: 0.5, delay: 0.5 });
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
    this.sound?.update(this.viewport.camera, this.center, this.radius, this.agents.length);
    this.hideUI += dt;
    document.body.classList.toggle('play-idle', this.cinematic && this.hideUI > 3.2);
  }

  /** Petits bruits du corps : pas mouillés, réception d'un bond, mains sur la bâche, brasses. On ne les entend que de près. */
  private foley(a: Agent, dt: number) {
    const { sound } = this;
    if (!sound || a.delay > 0) return;
    const { x, y, z } = a.show;
    a.effort -= dt;
    if (a.state === 'swim') {
      if (a.effort > 0) return;
      a.effort = 0.95 + Math.random() * 0.5;
      sound.play('brasse', x, 0, z, { gain: a.mood === 'back' ? 0.4 : 0.3 });
      return;
    }
    if (a.state !== 'walk') return;
    if (a.mode === Mode.Leap) {
      a.aloft = true;
      return;
    }
    if (a.aloft) {
      a.aloft = false;
      a.tread = 0;
      sound.play('rebond', x, y, z, { gain: 0.42, rate: 1.05 });
      return;
    }
    if (a.mode === Mode.Walk || a.mode === Mode.Duck) {
      a.tread += a.v * dt;
      if (a.tread < 0.58 * a.scale) return;
      a.tread = 0;
      sound.play('pas', x, y, z, { gain: 0.2 + Math.min(0.25, a.v * 0.12) });
    } else if (a.effort <= 0 && a.pace > 0.1) {
      a.effort = 0.8 + Math.random() * 0.5;
      sound.play('prise', x, y + 0.8, z, { gain: 0.35 });
    }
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
    if (calm && a.mod && (ox || oz)) {
      const gx = a.pos.x + ox * 1.35,
        gz = a.pos.z + oz * 1.35;
      const l = this.local(a.mod, gx, gz);
      const h = a.mode === Mode.Walk ? a.mod.nav?.floor(l.x, l.z, a.pos.y) : null;
      // vide, marche ou paroi de ce côté : on reste sur son chemin
      if (h === null || h === undefined || Math.abs(h - a.pos.y) > 0.14 || this.gap(a.mod, gx, a.pos.y + 0.9, gz) < 0.22) [ox, oz] = [a.ox * (1 - k), a.oz * (1 - k)];
    }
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
    const wrap = (a: Agent, score: number): Subject => ({ pos: a.state === 'guard' ? a.pos : a.show, get yaw() { return a.state === 'guard' ? a.yaw : a.aim; }, get v() { return a.v; }, h: a.actor.body.height * 0.92, score, next: () => this.comingUp(a), alive: () => !a.gone && a.state !== 'swim' } as Subject);
    for (const a of this.agents) {
      if (a.delay > 0) continue;
      const near = this.friend(a, 3) ? 1.3 : 1;
      const s =
        a.state === 'queue' ? 2.6 : a.state === 'walk' ? (a.plan === 'slide' ? 3 : a.plan === 'jump' ? 2.8 : a.mode !== Mode.Walk ? 2.4 : a.careful ? 2 : 1) : a.state === 'bounce' ? 2.6 : a.state === 'wobble' ? 3 : a.state === 'idle' && a.mood !== 'rest' ? 1.5 : a.state === 'sit' ? 1.3 : a.state === 'float' ? 0.7 : a.state === 'climbout' ? 1.6 : 0;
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
    const narrow = a.careful || a.mode !== Mode.Walk;
    for (const b of this.neighbors(a)) {
      if (b === a) continue;
      // même file : on garde ses distances le long du parcours, paroi comprise
      if (b.mod === a.mod && a.route && b.route && b.state === 'walk' && b.outPort === a.outPort && b.plan === a.plan) {
        const ahead = a.route.end - a.s - (b.route.end - b.s);
        if ((ahead > 0.02 || (ahead > -0.02 && a.slot > b.slot)) && a.pos.distanceTo(b.pos) < (narrow || this.single(a.mod!) ? 1.05 : 0.6) * a.scale) return true;
        continue;
      }
      if (Math.abs(b.pos.y - a.pos.y) > 0.8) continue;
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
        const r = a.route;
        if (!r || a.s >= r.end - 1e-4) {
          a.mode = Mode.Walk;
          if (a.plan === 'slide') {
            const uid = a.mod!.p.uid;
            if ((this.slideBusy.get(uid) ?? 0) > this.time || !this.landingClear(a)) {
              a.state = 'queue';
              a.wait = 0;
              return;
            }
            // on se tourne vers la pente avant de s'asseoir
            const p = a.slidePts;
            const q = p[Math.min(p.length - 1, 4)];
            a.yaw = Math.atan2(q.x - p[0].x, q.z - p[0].z);
            if (Math.abs(Math.atan2(Math.sin(a.yaw - a.aim), Math.cos(a.yaw - a.aim))) > 0.35) return;
            this.slideBusy.set(uid, this.time + 1.4 + a.rng.next() * 0.6);
            a.state = 'slide';
            a.slideS = 0;
            a.slideV = 0.15;
            if (Math.random() < 0.45) this.sound?.play('joie', a.pos.x, a.pos.y + 1, a.pos.z, { gain: 0.5, delay: 0.5, dur: 2.2 });
            return;
          }
          if (a.plan === 'jump') {
            a.yaw = Math.atan2(a.landing.x - a.pos.x, a.landing.z - a.pos.z);
            if (!this.landingClear(a)) {
              a.state = 'queue';
              a.wait = 0;
              return;
            }
            const l = this.local(a.mod!, a.landing.x, a.landing.z);
            const through = a.mod!.s.model.kind === 'targetjump' && l.x > 2.5 && Math.abs(l.z) < 0.1;
            // face à la cible avant de s'élancer
            if (through && Math.abs(Math.atan2(Math.sin(a.yaw - a.aim), Math.cos(a.yaw - a.aim))) > 0.08) return;
            this.jumpTo(a, a.landing.clone(), 1 + a.pos.y * 0.35, 0.8 + a.pos.y * 0.14, 'jump', through ? 6 : a.rng.pick([0, 0, 1, 1, 5]));
            return;
          }
          if (a.plan === 'sit') {
            a.yaw = a.face;
            if (Math.abs(Math.atan2(Math.sin(a.yaw - a.aim), Math.cos(a.yaw - a.aim))) > 0.25) return;
            a.state = 'sit';
            return;
          }
          if (a.plan === 'bounce') {
            a.state = 'bounce';
            a.timer = 2.5 + a.rng.next() * 4;
            a.t = 0;
            a.to.y = a.pos.y;
            a.style = 0;
            a.drop = a.top = 0;
            a.fade = -1;
            return;
          }
          this.arrive(a);
          return;
        }
        const q = along(r, a.s, a.i, this.spot);
        a.i = q.i;
        a.mode = q.m;
        a.t = q.k;
        const free = q.m === Mode.Leap || q.m === Mode.Hang;
        // patience épuisée : on passe quand même pendant deux secondes, sinon deux files se figeraient
        if (a.pass > 0) a.pass -= dt;
        const held = !free && a.pass <= 0 && this.blocked(a);
        if (held) {
          a.wait += dt;
          if (a.wait > (a.careful || a.mode !== Mode.Walk || this.single(a.mod!) ? 9 : 3)) {
            a.wait = 0;
            a.pass = 2;
          }
        }
        else if (a.wait > 0) a.wait = Math.max(0, a.wait - dt * 4);
        // pente réelle devant soi : on grimpe (lent, penché), on redescend prudemment
        const f = along(r, Math.min(r.end, a.s + 0.35), a.i, this.ahead);
        const run = Math.hypot(f.x - q.x, f.z - q.z);
        const slope = q.m === Mode.Walk && f.m === Mode.Walk && run > 0.08 ? (f.y - q.y) / run : 0;
        a.slope += ((q.m === Mode.Up || q.m === Mode.Down ? 1.35 : Math.atan(slope)) - a.slope) * Math.min(1, dt * 7);
        // passage étroit : on ralentit, et parfois l'équilibre se perd
        if (a.careful && q.m === Mode.Walk && Math.abs(slope) < 0.6 && a.pos.y > 0.15 && a.rng.next() < dt * 0.045) {
          a.state = 'wobble';
          a.t = 0;
          a.pace = 0;
          return;
        }
        const k = a.child ? 0.9 : 1;
        // demi-tour ou virage serré : on tourne d'abord
        // (sur une paroi, seul compte le cap de cette paroi : celui d'après ne doit pas freiner la descente)
        const wall = q.m === Mode.Up || q.m === Mode.Down || f.m === Mode.Up || f.m === Mode.Down;
        const cap = wall ? q.h : f.h;
        const veer = Math.abs(Math.atan2(Math.sin(cap - a.aim), Math.cos(cap - a.aim)));
        const bend = veer > 1.1 ? 0.12 : Math.max(0.3, Math.cos(veer * 1.1));
        let want: number;
        if (q.m === Mode.Leap) want = Math.max(2.1, a.pace);
        else if (q.m === Mode.Hang) want = 0.62;
        else if (q.m === Mode.Up) want = 0.62 * k * (veer > 1 ? 0.1 : 1);
        else if (q.m === Mode.Down) want = 0.7 * k * (veer > 1 ? 0.1 : 1);
        else if (q.m === Mode.Crawl) want = 0.4;
        else if (q.m === Mode.Duck) want = 0.6 * k * bend;
        else {
          const base = a.speed * k * (slope > 0.75 ? 0.42 : slope < -0.75 ? 0.6 : a.careful ? 0.55 : a.rush && Math.abs(slope) < 0.3 ? 1.85 : 1 - Math.min(0.35, Math.abs(slope) * 0.4));
          want = base * bend;
          // on ralentit avant une paroi, on prend son élan avant un vide
          if (f.m === Mode.Up || f.m === Mode.Down || f.m === Mode.Hang) want = Math.min(want, 0.55);
          else if (f.m === Mode.Leap) want = Math.max(want, 1.5);
          if (r.end - a.s < 0.5 && a.plan) want = Math.min(want, 0.35 + (r.end - a.s) * 1.3);
        }
        if (held) want = 0;
        a.pace += clamp(want - a.pace, -dt * 5, dt * (free ? 9 : 2.6));
        a.s = Math.min(r.end, a.s + a.pace * dt);
        along(r, a.s, a.i, this.spot);
        a.pos.set(this.spot.x, this.spot.y, this.spot.z);
        a.yaw = held && veer > 1 ? a.yaw : this.spot.h;
        a.phase += dt * a.pace * 5.6;
        // envie de sauter à l'eau depuis un module en hauteur (seulement vers de l'eau libre)
        if (a.plan === null && q.m === Mode.Walk && a.pos.y > 0.6 && a.rng.next() < dt * 0.03) this.sideJump(a);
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
          this.walkToPort(a, mi, a.outPort);
        }
        return;
      }
      case 'bounce': {
        a.timer -= dt;
        a.t += dt;
        const base = a.to.y;
        // hauteur du bond : on prend de l'élan, puis on laisse mourir les derniers rebonds
        const full = a.child ? 0.7 : 0.95;
        const height = (n: number) => full * Math.min(1, 0.3 + n * 0.23);
        const last = a.timer <= 0;
        if (last && a.fade < 0) a.fade = a.style;
        const up = last ? height(a.fade) * Math.pow(0.3, a.style - a.fade) : height(a.style);
        // ce bond-ci garde la hauteur décidée en quittant la toile
        if (!a.top) a.top = up;
        const V0 = Math.sqrt(2 * 9.81 * a.drop),
          V1 = Math.sqrt(2 * 9.81 * a.top);
        const mat = a.drop ? 0.36 : 0.55;
        const air = (2 * V1) / 9.81;
        const u = Math.min(1, a.t / mat);
        const k = a.t > mat ? Math.min(1, (a.t - mat) / air) : 0;
        // toile : courbe raccordée à la vitesse de chute et à celle de l'envol
        const end = last && a.style - a.fade > 1;
        a.pos.y = base + (a.t > mat ? 4 * a.top * k * (1 - k) : mat * (-V0 * u * (1 - u) * (1 - u) - (end ? 0 : V1) * u * u * (1 - u)));
        a.arc = 4 * k * (1 - k) * Math.min(1, a.top / 0.4);
        if (end && u >= 1) {
          a.pos.y = base;
          this.walkToPort(a, a.mod!, a.outPort);
        } else if (a.t >= air + mat) {
          a.t -= air + mat;
          a.style++;
          this.sound?.play('rebond', a.pos.x, base, a.pos.z, { gain: 0.3 + 0.55 * Math.min(1, a.top), rate: a.child ? 1.12 : 0.96 });
          a.drop = a.top;
          a.top = 0;
        }
        return;
      }
      case 'slide': {
        // assis, le long de la pente relevée ; accélère dans la descente
        const pts = a.slidePts;
        a.slideV = Math.min(6, a.slideV + dt * (1.2 + 7 * Math.max(0, Math.sin(a.pitch))));
        a.slideS += a.slideV * dt;
        this.sound?.follow(a, 'glisse', a.pos.x, a.pos.y, a.pos.z, 0.12 + 0.5 * Math.min(1, a.slideV / 5), 0.8 + 0.09 * a.slideV);
        let s = a.slideS,
          i = 0;
        while (i < pts.length - 1 && s > pts[i].distanceTo(pts[i + 1])) {
          s -= pts[i].distanceTo(pts[i + 1]);
          i++;
        }
        if (i >= pts.length - 1) {
          // chute libre avec la vitesse acquise sur la pente
          const last = pts[pts.length - 1],
            b = pts[Math.max(0, pts.length - 4)];
          const d = last.distanceTo(b) || 1;
          const v = Math.min(a.slideV, 5);
          const vy = ((last.y - b.y) / d) * v,
            vh = (Math.hypot(last.x - b.x, last.z - b.z) / d) * v;
          a.pos.copy(last);
          const fall = last.y + 1.25;
          const T = (vy + Math.sqrt(vy * vy + 2 * 9.81 * fall)) / 9.81;
          const dir = Math.atan2(last.x - b.x, last.z - b.z);
          const go = Math.max(0.7, vh * T);
          this.jumpTo(a, new THREE.Vector3(last.x + Math.sin(dir) * go, -1.25, last.z + Math.cos(dir) * go), (9.81 * T * T) / 8, T, 'jump', 3);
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
        const before = a.t;
        a.t += dt / a.dur;
        if (a.t < 0) return; // élan
        if (a.state === 'jump' && before <= 0 && a.style !== 3) {
          // l'appel : la bâche rend l'impulsion, et parfois un cri de joie part avec
          this.sound?.play('rebond', a.pos.x, a.pos.y, a.pos.z, { gain: 0.32, rate: 1.1 });
          if (Math.random() < 0.4) this.sound?.play('joie', a.pos.x, a.pos.y + 1.4, a.pos.z, { gain: 0.5, dur: 1 + a.dur + Math.random() * 0.8 });
        }
        const t = Math.min(1, a.t);
        if (a.state === 'climbout') {
          // on se hisse en basculant sur le bord
          // le buste passe au-dessus du bord avant que les jambes ne sortent de l'eau : jamais debout dans le vide
          const up = clamp(t / 0.86, 0, 1),
            on = clamp((t - 0.12) / 0.7, 0, 1);
          const e = on * on * (3 - 2 * on);
          a.pos.set(a.from.x + (a.to.x - a.from.x) * e, a.from.y + (a.to.y - a.from.y) * up * up * (3 - 2 * up), a.from.z + (a.to.z - a.from.z) * e);
          a.phase = t;
        } else {
          a.pos.lerpVectors(a.from, a.to, t);
          a.pos.y = a.style === 2 ? a.from.y + (a.to.y - a.from.y) * t * t + Math.sin(Math.PI * Math.min(1, t * 1.15)) * a.arc : a.from.y + (a.to.y - a.from.y) * t + 4 * a.arc * t * (1 - t);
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
          a.vx = a.vz = 0;
          this.keepOff(a.pos, this.around(a.pos.x, a.pos.z, 1.5), 0.45, dt);
          if (a.timer <= 0) this.toSwim(a);
          return;
        }
        const tg = a.swimTo;
        if (!tg || a.timer < 0) return this.toSwim(a);
        const dx = tg.x - a.pos.x,
          dz = tg.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.25 && this.agents.some((b) => b !== a && ((b.state === 'climbout' && Math.hypot(b.to.x - tg.ex, b.to.z - tg.ez) < 0.7) || (b.mod?.p.uid === tg.uid && b.state !== 'climbout' && Math.hypot(b.pos.x - tg.ex, b.pos.z - tg.ez) < 0.45)))) {
          // l'accès est pris : on attend son tour dans l'eau
          a.state = 'float';
          a.timer = 1 + a.rng.next();
          return;
        }
        if (d < 0.22) {
          // remontée sur le module : appui des bras, genou sur le bord
          const mi = this.mods.get(tg.uid)!;
          a.mod = mi;
          a.mode = Mode.Walk;
          a.yaw = Math.atan2(tg.ex - a.pos.x, tg.ez - a.pos.z);
          a.state = 'climbout';
          a.from.copy(a.pos);
          a.to.set(tg.ex, tg.ey, tg.ez);
          a.t = 0;
          a.dur = 2.1;
          this.sound?.play('sortie', a.pos.x, 0.2, a.pos.z, { gain: 0.6 });
          this.sound?.play('prise', a.pos.x, 0.4, a.pos.z, { gain: 0.45, delay: 0.35 });
          return;
        }
        const close = this.around(a.pos.x, a.pos.z, 2.5);
        // suivre le trajet : viser le point le plus lointain que rien ne masque
        const way = a.course;
        while (a.leg < way.length - 1 && (Math.hypot(way[a.leg].x - a.pos.x, way[a.leg].z - a.pos.z) < 0.5 || this.openWater(a.pos.x, a.pos.z, way[a.leg + 1], Math.min(3, Math.hypot(way[a.leg + 1].x - a.pos.x, way[a.leg + 1].z - a.pos.z)), close))) {
          if (Math.hypot(way[a.leg + 1].x - a.pos.x, way[a.leg + 1].z - a.pos.z) > 3) break;
          a.leg++;
        }
        const on = way.length && a.leg < way.length - 1 && d > 1 ? way[a.leg] : null;
        const gx = on ? on.x - a.pos.x : dx,
          gz = on ? on.z - a.pos.z : dz,
          gl = Math.hypot(gx, gz) || 1;
        let vx = gx / gl,
          vz = gz / gl;
        // contourner les modules, sauf si la voie est libre jusqu'à l'accès
        if (!on && !this.openWater(a.pos.x, a.pos.z, tg, Math.min(d, 3), close))
          for (const mi of close) {
            const l = this.local(mi, a.pos.x, a.pos.z);
            const cx = clamp(l.x, -mi.s.L / 2, mi.s.L / 2),
              cz = clamp(l.z, -mi.s.W / 2, mi.s.W / 2);
            let ox = l.x - cx,
              oz = l.z - cz;
            let od = Math.hypot(ox, oz);
            if (od < 1e-3) {
              // dans l'emprise : sortie par le bord le plus proche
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
        // la direction change en douceur
        const ease = Math.min(1, dt * 3.5);
        a.vx += ((vx / vl) * a.speed - a.vx) * ease;
        a.vz += ((vz / vl) * a.speed - a.vz) * ease;
        a.pos.x += a.vx * dt;
        a.pos.z += a.vz * dt;
        this.keepOff(a.pos, close, 0.34, dt);
        a.yaw = turn(a.yaw, Math.atan2(a.vx, a.vz), dt * 3);
        return;
      }
    }
  }

  // ------------------------------------------------------------ jeu et affichage

  private spot: Spot = { i: 0, x: 0, y: 0, z: 0, m: Mode.Walk, h: 0, k: 0 };
  private ahead: Spot = { i: 0, x: 0, y: 0, z: 0, m: Mode.Walk, h: 0, k: 0 };

  /** Direction du déplacement (et non du regard) : on descend une paroi à reculons. */
  private heading(a: Agent): number {
    const p = a.route!.p;
    let i = a.i;
    while (i < p.length - 1 && p[i + 1].m === Mode.Down) i++;
    return Math.atan2(p[i].x - a.pos.x, p[i].z - a.pos.z);
  }

  private act(a: Agent): Act {
    switch (a.state) {
      case 'walk':
        switch (a.mode) {
          case Mode.Leap:
            return 'leap';
          case Mode.Hang:
            return 'hang';
          case Mode.Up:
            return 'climb';
          case Mode.Down:
            return a.route && a.route.p[a.i].m === Mode.Down && Math.cos(a.aim - this.heading(a)) < 0 ? 'climb' : 'down';
          case Mode.Crawl:
            return 'crawl';
          case Mode.Duck:
            return 'duck';
        }
        if (a.v < 0.12 && a.pace < 0.2) return 'stand';
        return a.slope > 0.95 ? 'climb' : a.slope > 0.62 ? 'stairs' : a.slope < -0.62 ? 'down' : 'walk';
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
        return a.style === 1 ? 'tuck' : a.style === 2 ? 'slipin' : a.style === 3 ? 'slide' : a.style === 4 ? 'tumble' : a.style === 5 ? 'star' : a.style === 6 ? 'dive' : 'jump';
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
        if (Number.isNaN(a.last.x)) this.settle(a, 1 / 60);
        if (a.state === 'guard' || a.state === 'extra') a.show.copy(a.pos);
        const P = a.show;
        ball.center.set(P.x, Math.max(0.5, P.y + 1), P.z);
        const d = cam.position.distanceTo(ball.center);
        const seen = this.frustum.intersectsSphere(ball);
        // part de la hauteur d'image occupée par la personne
        const share = (a.actor.body.height * zoom) / (2 * Math.max(0.5, d));
        c.act = a.delay > 0 && a.state === 'walk' ? 'stand' : this.act(a);
        const water = this.waterAt(P.x, P.z);
        const wet = a.state === 'swim' || a.state === 'float' || a.state === 'climbout';
        const ride = a.state === 'extra' || wet || a.state === 'jump' || a.state === 'fall' ? 0 : water * 0.45;
        c.x = P.x;
        c.y = P.y + ride;
        c.z = P.z;
        c.yaw = a.state === 'guard' || a.state === 'extra' ? a.yaw : a.aim;
        c.v = a.state === 'walk' ? (a.mode === Mode.Walk || a.mode === Mode.Duck ? a.v : a.pace) : 0;
        c.slope = a.state === 'slide' ? -a.pitch : a.state === 'jump' && a.style === 3 ? 0.25 : a.slope;
        c.k = a.state === 'walk' ? a.t : a.state === 'bounce' ? a.arc : a.t < 0 ? 1 + (a.t * a.dur) / 0.5 : Math.min(1, a.t);
        c.look = a.gaze;
        c.water = water;
        c.near = seen && share > 0.06;
        const mi = a.mod;
        const on = mi && !(a.state === 'swim' || a.state === 'float' || a.state === 'extra');
        const y0 = P.y;
        c.ground = on ? (x, z) => this.under(mi, x, z, y0) + ride : undefined;
        c.gap = on ? (x, y, z) => this.gap(mi, x, y - ride, z) : undefined;
        c.bar = a.mode === Mode.Hang && a.state === 'walk' ? mi!.nav!.hint.hang! + ride : undefined;
        c.s = a.s;
        a.actor.update(c, dt, a.careful);
        if (!wet) a.actor.wet = Math.max(0, a.actor.wet - dt / 80);
        if (!seen) continue;
        a.actor.matrices(crowd.bones, a.slot * 63 * 4);
        const lod = share > 0.2 && detailed < 26 ? 0 : share > 0.05 ? 1 : 2;
        if (lod === 0) detailed++;
        crowd.push(a.slot, lod, a.actor.wet);
        // on ruisselle en sortant de l'eau
        if (share > 0.1 && a.actor.wet > 0.82 && !wet && a.state !== 'extra' && Math.random() < dt * 5)
          this.spray.drip(P.x + (Math.random() - 0.5) * 0.4, P.y + 0.3 + Math.random() * a.actor.body.height * 0.55, P.z + (Math.random() - 0.5) * 0.4);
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
      <div class="seg"><button data-cam="1" class="${this.cinematic ? 'on' : ''}">Cinématique</button><button data-cam="0" class="${this.cinematic ? '' : 'on'}">Caméra libre</button></div>
      ${this.sound ? '<button class="btn play-sound" data-a="sound"></button>' : ''}`;
    const s = this.ui.querySelector<HTMLElement>('[data-a=sound]');
    const label = () => {
      const on = this.sound!.on;
      s!.innerHTML = `${icon(on ? 'sound' : 'mute', 17)}<span>${on ? 'Son' : 'Muet'}</span>`;
      s!.title = on ? 'Couper le son' : 'Remettre le son';
      s!.setAttribute('aria-label', s!.title);
      s!.setAttribute('aria-pressed', String(on));
    };
    if (s) {
      label();
      s.onclick = () => {
        this.sound?.toggle();
        label();
      };
    }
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
