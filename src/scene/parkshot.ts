import * as THREE from 'three';
import { spec } from '../catalog/modules';
import { footprint, obbCorners } from '../core/geometry';
import type { Placed, Vec2 } from '../core/types';
import { buildModel } from '../models/builders';

/*
 * Photo d'un parc entier, vue de trois quarts et hors écran : le fond est transparent, l'eau vient de la page.
 * Un liseré sous les modules dit ce qui arrive (jaune) et ce qui a bougé (bleu) ; un repère rouge, une ancre à poser.
 */

export interface ShotExtra {
  state?: Map<string, 'kept' | 'moved' | 'new'>;
  /** Emplacements d'avant, en pointillé. */
  was?: Placed[];
  anchors?: Vec2[];
}

const HALO = { moved: 0x1d7bff, new: 0xffd21f };
const ELEVATION = 0.72; // radians au-dessus de l'eau
const models = new Map<string, THREE.Group>();
const model = (id: string) => {
  if (!models.has(id)) models.set(id, buildModel(spec(id)));
  return models.get(id)!.clone(true);
};

let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; sun: THREE.DirectionalLight; camera: THREE.OrthographicCamera } | null = null;
function open() {
  if (studio) return studio;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x5b8fb5, 1.7));
  const sun = new THREE.DirectionalLight(0xffffff, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: 0x00305c, opacity: 0.28 }));
  sea.receiveShadow = true;
  scene.add(sea);
  return (studio = { renderer, scene, sun, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000) });
}

const direction = (azimuth: number) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(azimuth) * Math.cos(ELEVATION));
const points = (mods: Placed[]) =>
  mods.flatMap((m) => {
    const s = spec(m.type);
    return footprint(m, s).flatMap((o) => obbCorners(o).flatMap((c) => [new THREE.Vector3(c.x, 0, c.z), new THREE.Vector3(c.x, s.H, c.z)]));
  });

/** Cadre exact de ces points, vus sous cet angle. */
function frame(pts: THREE.Vector3[], azimuth: number) {
  const m = new THREE.Matrix4().lookAt(direction(azimuth), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).invert();
  const b = new THREE.Box2();
  for (const p of pts) {
    const v = p.clone().applyMatrix4(m);
    b.expandByPoint(new THREE.Vector2(v.x, v.y));
  }
  return b;
}

/** L'angle sous lequel ce parc remplit le mieux l'image, côté rivage de préférence. */
export function bestAngle(mods: Placed[], aspect: number): number {
  const pts = points(mods);
  let best = 0.6,
    low = Infinity;
  for (let a = -1.3; a <= 1.31; a += 0.2) {
    const s = frame(pts, a).getSize(new THREE.Vector2());
    const need = Math.max(s.x / aspect, s.y);
    if (need < low) (low = need), (best = a);
  }
  return best;
}

export function parkShot(mods: Placed[], w: number, h: number, azimuth: number, extra: ShotExtra = {}): string {
  const { renderer, scene, sun, camera } = open();
  const set = new THREE.Group();
  const spent: { dispose(): void }[] = [];
  const pts = points([...mods, ...(extra.was ?? [])]).concat((extra.anchors ?? []).map((a) => new THREE.Vector3(a.x, 0, a.z)));
  const box = frame(pts, azimuth);
  const size = box.getSize(new THREE.Vector2()),
    mid = box.getCenter(new THREE.Vector2());
  const half = (Math.max(size.x / (w / h), size.y) / 2) * 1.07 + 0.5;

  for (const m of mods) {
    const g = new THREE.Group();
    g.add(model(m.type));
    g.position.set(m.x, 0, m.z);
    g.rotation.y = m.rot;
    g.traverse((o) => ((o.castShadow = true), (o.receiveShadow = true)));
    set.add(g);
    const st = extra.state?.get(m.uid);
    if (st !== 'moved' && st !== 'new') continue;
    // liseré : l'emprise du module, débordant un peu sur l'eau
    const mat = new THREE.MeshBasicMaterial({ color: HALO[st], toneMapped: false });
    spent.push(mat);
    for (const o of footprint(m, spec(m.type))) {
      const edge = Math.max(0.6, half / 26);
      const geo = new THREE.PlaneGeometry((o.hx + edge) * 2, (o.hz + edge) * 2).rotateX(-Math.PI / 2);
      const halo = new THREE.Mesh(geo, mat);
      const c = obbCorners(o);
      halo.position.set((c[0].x + c[2].x) / 2, 0.03, (c[0].z + c[2].z) / 2);
      halo.rotation.y = m.rot;
      spent.push(geo);
      set.add(halo);
    }
  }
  if (extra.was?.length) {
    const at = extra.was.flatMap((m) => footprint(m, spec(m.type)).flatMap((o) => obbCorners(o).flatMap((c, i, a) => [c, a[(i + 1) % 4]]).map((c) => new THREE.Vector3(c.x, 0.02, c.z))));
    const geo = new THREE.BufferGeometry().setFromPoints(at);
    const mat = new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.7, gapSize: 0.45, toneMapped: false });
    const lines = new THREE.LineSegments(geo, mat);
    lines.computeLineDistances();
    spent.push(geo, mat);
    set.add(lines);
  }
  if (extra.anchors?.length) {
    const geo = new THREE.SphereGeometry(half / 42, 16, 12);
    const mat = new THREE.MeshBasicMaterial({ color: 0xe02424, toneMapped: false });
    spent.push(geo, mat);
    for (const a of extra.anchors) {
      const ball = new THREE.Mesh(geo, mat);
      ball.position.set(a.x, 0.1, a.z);
      set.add(ball);
    }
  }
  scene.add(set);

  const dir = direction(azimuth);
  camera.position.copy(dir).multiplyScalar(900);
  camera.lookAt(0, 0, 0);
  Object.assign(camera, { left: mid.x - half * (w / h), right: mid.x + half * (w / h), top: mid.y + half, bottom: mid.y - half });
  camera.updateProjectionMatrix();
  const c = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3());
  sun.target.position.copy(c);
  sun.position.set(c.x - 60, 130, c.z + 40);
  const reach = half * (w / h) + 12;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 400 });
  sun.shadow.camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/webp', 0.9);
  scene.remove(set);
  spent.forEach((s) => s.dispose());
  return url;
}

/** Rend la mémoire graphique une fois l'atelier refermé. */
export function closeStudio() {
  studio?.renderer.dispose();
  studio?.renderer.forceContextLoss();
  studio = null;
}
