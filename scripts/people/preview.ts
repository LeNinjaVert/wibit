// Studio : planche de personnes et de mouvements (vite dev, scripts/people/preview.html).
import * as THREE from 'three';
import { Crowd } from '../../src/people/crowd';
import { loadPeople } from '../../src/people/data';
import { guardLook, makeLook, type Kind } from '../../src/people/look';
import { forward, makeBody, newPose, sample, writeMatrices } from '../../src/people/rig';

export async function sheet(o: { clips?: string[]; cols?: number; w?: number; h?: number; lod?: number; cam?: number[]; look?: number[]; fov?: number; kinds?: Kind[]; seed?: number; yaw?: number; gap?: number; guard?: boolean; wet?: number }) {
  const d = await loadPeople();
  const W = o.w ?? 1400,
    H = o.h ?? 700;
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.9;
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x9fb4c4);
  s.add(new THREE.HemisphereLight(0xcfe4ff, 0x8a7a60, 1.3));
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
  sun.position.set(4, 7, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
  sun.shadow.normalBias = 0.01;
  s.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0xc9c2b2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  s.add(floor);
  const crowd = new Crowd(d);
  s.add(crowd.group);
  let seed = o.seed ?? 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  rnd();
  crowd.begin();
  const pose = newPose();
  const kinds: Kind[] = o.kinds ?? ['homme', 'femme', 'garcon', 'fille', 'ado', 'adote', 'homme', 'femme', 'homme', 'femme'];
  const clips = o.clips ?? ['standC'];
  const cols = o.cols ?? 10;
  let slot = 0;
  const gap = o.gap ?? 0.85;
  clips.forEach((cn, row) => {
    const c = d.clips[cn];
    for (let i = 0; i < cols; i++) {
      const k = kinds[(o.clips && !o.kinds ? row : i) % kinds.length];
      const st = seed;
      const l = o.guard ? guardLook(d, rnd) : makeLook(d, k, rnd);
      if (o.clips && !o.kinds && i < cols - 1) seed = st; // même personne sur toute la ligne
      crowd.setLook(slot, l);
      const b = makeBody(d, l.bodyA, l.bodyB, l.mix, 1);
      sample(c, d.fps, (c.dur * i) / cols, pose);
      forward(d, pose, b, { x: (i - (cols - 1) / 2) * gap, y: 0, z: -row * 2.4, yaw: o.yaw ?? 0, pitch: 0, roll: 0 });
      writeMatrices(b, crowd.bones, slot * 63 * 4);
      crowd.push(slot, o.lod ?? 0, o.wet ?? 0);
      slot++;
    }
  });
  crowd.end(slot);
  const cam = new THREE.PerspectiveCamera(o.fov ?? 30, W / H, 0.05, 100);
  cam.position.fromArray(o.cam ?? [0, 1.5, 9]);
  cam.lookAt(new THREE.Vector3().fromArray(o.look ?? [0, 0.9, 0]));
  r.render(s, cam);
  const url = r.domElement.toDataURL('image/jpeg', 0.92);
  r.dispose();
  r.forceContextLoss();
  return url;
}
