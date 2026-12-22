import * as THREE from 'three';
import { MODULES } from '../../src/catalog/modules';
import { buildModel } from '../../src/models/builders';

/*
 * Studio de contrôle des modèles (serveur de développement) : rend un module en image, sous le même
 * angle que les rendus officiels, pour comparer les deux côte à côte. Utilisé par scripts/model3d/compare.cjs.
 */
let r: THREE.WebGLRenderer | null = null;
export function shoot(id: string, az = 36, el = 28, W = 560, H = 420) {
  const s = MODULES.find((m) => m.id === id)!;
  r ??= new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.shadowMap.enabled = true;
  r.setClearColor(0xffffff);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.9));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  const m = buildModel(s);
  let tris = 0;
  m.traverse((o) => {
    const g = (o as THREE.Mesh).geometry;
    if (g) tris += (g.index?.count ?? g.getAttribute('position').count) / 3;
  });
  scene.add(m);
  const box = new THREE.Box3().setFromObject(m);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const rad = size.length() / 2;
  sun.position.set(c.x + rad * 1.2, c.y + rad * 2.4, c.z + rad * 1.6);
  sun.target.position.copy(c);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -rad, right: rad, top: rad, bottom: -rad, near: 0.1, far: rad * 6 });
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const cam = new THREE.PerspectiveCamera(28, W / H, 0.1, 300);
  const a = (az * Math.PI) / 180,
    e = (el * Math.PI) / 180,
    d = (rad / Math.sin((14 * Math.PI) / 180)) * 0.92;
  cam.position.set(c.x + d * Math.cos(e) * Math.cos(a), c.y + d * Math.sin(e), c.z + d * Math.cos(e) * Math.sin(a));
  cam.lookAt(c);
  r.render(scene, cam);
  return { url: r.domElement.toDataURL('image/png'), tris: Math.round(tris), size: [size.x, size.y, size.z].map((v) => +v.toFixed(2)), spec: [s.L, s.H, s.W], min: +box.min.y.toFixed(2) };
}
