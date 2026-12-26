import { applyOverrides, type CatalogOverride } from '../catalog/modules';
import type { Project } from '../core/types';
import { reworks, type Ask } from './rework';

/** Calcul des propositions à part, pour que la fenêtre reste fluide. Reçoit le catalogue tel que la page le connaît. */
export interface Job {
  project: Project;
  ask: Ask;
  seed: string;
  catalog: Record<string, CatalogOverride>;
}

self.onmessage = (e: MessageEvent<Job>) => {
  const { project, ask, seed, catalog } = e.data;
  applyOverrides(catalog);
  for (const r of reworks(project, ask, seed)) if (r) self.postMessage(r);
  self.postMessage(null);
};
