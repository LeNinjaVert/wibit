/* Exécute la visite hors navigateur : modèles 3D réels, sans affichage. */
// @ts-expect-error module Node, absent des types du projet
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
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

let ready = false;
export async function loadModels() {
  if (ready) return;
  ready = true;
  const real = globalThis.fetch;
  g.fetch = async (u: string | Request, o?: RequestInit) => {
    const url = String((u as Request).url ?? u);
    const m = url.match(/\/(people)\/(.+)$/);
    if (!m) return real(u, o);
    return new Response(buf(`public/${m[1]}/${m[2]}`));
  };
  g.location ??= { href: 'http://localhost/' };
}

export async function modelOf(id: string): Promise<THREE.Group> {
  await loadModels();
  const { buildModel } = await import('../../src/models/builders');
  return buildModel(spec(id));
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
