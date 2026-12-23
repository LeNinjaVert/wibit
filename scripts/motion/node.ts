/* Exécute la visite hors navigateur : modèles 3D réels, sans affichage. */
// @ts-expect-error module Node, absent des types du projet
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { spec } from '../../src/catalog/modules';
import type { Placed, Project } from '../../src/core/types';

const any = (): any => new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : any()), apply: () => any(), set: () => true });
const g = globalThis as any;
g.document ??= { createElement: () => ({ getContext: () => any(), style: {}, classList: any(), width: 0, height: 0 }), body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} } };
g.window ??= { addEventListener() {}, removeEventListener() {} };
g.self ??= g;
g.ProgressEvent ??= class {};

const buf = (p: string): ArrayBuffer => {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
export { buf };

/** GLB sans ses images : seule la géométrie sert ici. */
function bare(b: ArrayBuffer): ArrayBuffer {
  const dv = new DataView(b);
  const jl = dv.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 20, jl)));
  delete j.textures;
  delete j.images;
  delete j.samplers;
  j.materials = (j.materials ?? []).map(() => ({}));
  j.extensionsUsed = (j.extensionsUsed ?? []).filter((e: string) => !/texture/i.test(e));
  j.extensionsRequired = (j.extensionsRequired ?? []).filter((e: string) => !/texture/i.test(e));
  let t = JSON.stringify(j);
  while (t.length % 4) t += ' ';
  const js = new TextEncoder().encode(t);
  const rest = new Uint8Array(b, 20 + jl);
  const out = new Uint8Array(20 + js.length + rest.length);
  const o = new DataView(out.buffer);
  o.setUint32(0, 0x46546c67, true);
  o.setUint32(4, 2, true);
  o.setUint32(8, out.length, true);
  o.setUint32(12, js.length, true);
  o.setUint32(16, 0x4e4f534a, true);
  out.set(js, 20);
  out.set(rest, 20 + js.length);
  return out.buffer;
}

let ready = false;
export async function loadModels() {
  if (ready) return;
  ready = true;
  const real = globalThis.fetch;
  g.fetch = async (u: string | Request, o?: RequestInit) => {
    const url = String((u as Request).url ?? u);
    const m = url.match(/\/(models|people)\/(.+)$/);
    if (!m) return real(u, o);
    const b = buf(`public/${m[1]}/${m[2]}`);
    return new Response(url.endsWith('.glb') ? bare(b) : b);
  };
  g.location ??= { href: 'http://localhost/' };
  const load = GLTFLoader.prototype.loadAsync;
  GLTFLoader.prototype.loadAsync = async function (url: string) {
    return (await this.setMeshoptDecoder(MeshoptDecoder).parseAsync(bare(buf(`public${url}`)), '')) as Awaited<ReturnType<typeof load>>;
  };
  const { loadRealModels } = await import('../../src/models/glb');
  await loadRealModels((id) => spec(id), () => {});
}

export async function modelOf(id: string): Promise<THREE.Group> {
  await loadModels();
  const { realModel } = await import('../../src/models/glb');
  const { buildModel } = await import('../../src/models/builders');
  return realModel(spec(id)) ?? buildModel(spec(id));
}

/** Fenêtre 3D minimale : ce que la visite attend de l'affichage. */
export async function stage(project: Project) {
  const models = new Map<string, THREE.Object3D>();
  for (const m of project.modules) {
    const o = await modelOf(m.type);
    o.position.set(m.x, 0, m.z);
    o.rotation.y = m.rot;
    o.updateMatrixWorld(true);
    models.set(m.uid, o);
  }
  return { models, moduleModel: (uid: string) => models.get(uid), camera: new THREE.PerspectiveCamera(40, 1.6, 0.1, 2000) };
}
export type Stage = Awaited<ReturnType<typeof stage>>;
export type { Placed };
