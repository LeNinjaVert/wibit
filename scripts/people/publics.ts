/*
 * Vignettes « Pour qui ? » : une petite scène par public, avec les personnes et les modules de l'application.
 * Avec le serveur de développement (npx vite), dans la console d'une page :
 *   (await import('/scripts/people/publics.ts')).publics()   → { kids, family, sport, mixed } en WebP
 * Les images vont dans public/publics/.
 */
import * as THREE from 'three';
import { spec } from '../../src/catalog/modules';
import { buildModel } from '../../src/models/builders';
import { Crowd } from '../../src/people/crowd';
import { loadPeople } from '../../src/people/data';
import { makeLook, type Kind } from '../../src/people/look';
import { forward, makeBody, newPose, sample, writeMatrices } from '../../src/people/rig';

interface Who {
  kind: Kind;
  clip: string;
  /** Instant du geste (s). */
  t: number;
  x: number;
  z: number;
  yaw: number;
  /** Hauteur au-dessus du module (saut). */
  up?: number;
  /** Tirage de la personne. */
  seed: number;
  vest: number;
  suit?: number;
  hair?: number;
  skin?: number;
  scale?: number;
}
interface Scene {
  module: string;
  turn: number;
  who: Who[];
  cam: [number, number, number];
  look: [number, number, number];
  fov: number;
}
const RED = 0xe0401c,
  BLUE = 0x1a5fc0,
  YELLOW = 0xf0bc00,
  PINK = 0xe0407c,
  GREEN = 0x3f9a2c;

export const SCENES: Record<'kids' | 'family' | 'sport' | 'mixed', Scene> = {
  // deux enfants en plein saut sur le trampoline
  kids: {
    module: 'trampoline-2', turn: 0.35,
    who: [
      { kind: 'garcon', clip: 'jumpUp', t: 1.3, x: -0.6, z: 0.1, yaw: 0.35, up: 0.12, seed: 5, vest: RED, suit: 0x0f5c94 },
      { kind: 'fille', clip: 'jumpUp', t: 1.42, x: 0.6, z: 0.3, yaw: -0.3, up: 0.02, seed: 12, vest: YELLOW, suit: 0xd45a7a },
    ],
    cam: [0, 1.75, 6.2], look: [0, 1.33, 0], fov: 20,
  },
  // parents et enfants côte à côte
  family: {
    module: 'junction', turn: 0.5,
    who: [
      { kind: 'homme', clip: 'waveA', t: 1.4, x: -0.8, z: -0.15, yaw: 0.3, seed: 21, vest: BLUE, hair: 0x4a3220 },
      { kind: 'garcon', clip: 'standHips', t: 1, x: -0.27, z: 0.35, yaw: 0.95, seed: 5, vest: RED, skin: 0xe0ac88, hair: 0x5c3a22, suit: 0x0f5c94 },
      { kind: 'fille', clip: 'standA', t: 1, x: 0.32, z: 0.38, yaw: -0.1, seed: 12, vest: YELLOW, skin: 0xdda680 },
      { kind: 'femme', clip: 'waveB', t: 1.5, x: 0.85, z: -0.15, yaw: -0.25, seed: 33, vest: PINK },
    ],
    cam: [0, 1.7, 8], look: [0, 1.16, 0], fov: 15.5,
  },
  // course et saut d'obstacle
  sport: {
    module: 'junction', turn: 0.5,
    who: [
      { kind: 'femme', clip: 'run', t: 0.2, x: -0.75, z: -0.35, yaw: 1.05, seed: 40, vest: YELLOW },
      { kind: 'homme', clip: 'run', t: 0.42, x: 0.4, z: 0.3, yaw: 1.05, seed: 27, vest: RED },
    ],
    cam: [0.2, 1.5, 7], look: [-0.12, 1.2, 0], fov: 16.5,
  },
  // tous les âges : un grand-père, une enfant, un ado, une sportive
  mixed: {
    module: 'junction', turn: 0.5,
    who: [
      { kind: 'homme', clip: 'waveA', t: 1.4, x: -1, z: -0.2, yaw: 0.35, seed: 21, vest: GREEN, hair: 0xc4c2be },
      { kind: 'fille', clip: 'jumpUp', t: 1.35, x: -0.3, z: 0.4, yaw: 0.1, up: 0.05, seed: 12, vest: YELLOW },
      { kind: 'ado', clip: 'standHips', t: 1, x: 0.25, z: -0.05, yaw: 0.75, seed: 8, vest: BLUE, suit: 0xe08a2c },
      { kind: 'femme', clip: 'run', t: 0.2, x: 1.02, z: 0.1, yaw: 0.9, seed: 40, vest: RED },
    ],
    cam: [0, 1.7, 8], look: [0, 1.2, 0], fov: 16,
  },
};

export async function publics(only?: Partial<typeof SCENES>, W = 480, H = 330) {
  const d = await loadPeople();
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(2); // rendu double, réduit ensuite : contours plus doux
  r.setSize(W, H);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.12;
  const out: Record<string, string> = {};
  for (const [name, sc] of Object.entries(only ?? SCENES) as [string, Scene][]) {
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xe8f4ff, 0x9ab4c4, 1.9));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.9);
    sun.position.set(-3, 6, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
    sun.shadow.normalBias = 0.01;
    s.add(sun);
    const m = buildModel(spec(sc.module));
    m.rotation.y = sc.turn;
    m.traverse((o) => (o.receiveShadow = true));
    s.add(m);
    m.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const top = (x: number, z: number) => {
      ray.set(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObject(m, true)[0]?.point.y ?? 0;
    };
    const crowd = new Crowd(d);
    s.add(crowd.group);
    crowd.begin();
    sc.who.forEach((w, i) => {
      let seed = w.seed * 7919 + 13;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      rnd();
      const l = makeLook(d, w.kind, rnd);
      l.vest = new THREE.Color(w.vest);
      if (w.suit) l.suit = new THREE.Color(w.suit);
      if (w.hair) l.hair = new THREE.Color(w.hair);
      if (w.skin) l.skin = new THREE.Color(w.skin);
      crowd.setLook(i, l);
      const body = makeBody(d, l.bodyA, l.bodyB, l.mix, w.scale ?? 1);
      const pose = newPose();
      sample(d.clips[w.clip], d.fps, w.t, pose);
      forward(d, pose, body, { x: w.x, y: top(w.x, w.z) + (w.up ?? 0), z: w.z, yaw: w.yaw, pitch: 0, roll: 0 });
      writeMatrices(body, crowd.bones, i * 63 * 4);
      crowd.push(i, 0, 0);
    });
    crowd.end(sc.who.length);
    const cam = new THREE.PerspectiveCamera(sc.fov, W / H, 0.05, 100);
    cam.position.fromArray(sc.cam);
    cam.lookAt(new THREE.Vector3().fromArray(sc.look));
    r.render(s, cam);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(r.domElement, 0, 0, W, H);
    out[name] = c.toDataURL('image/webp', 0.9);
  }
  r.dispose();
  r.forceContextLoss();
  return out;
}
