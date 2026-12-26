import type { PostSpec } from '../core/types';

/*
 * Où se tient le sauveteur sur chaque poste. Les quatre « Watch » portent un parasol : un disque rouge et
 * jaune sur un mât. Le sauveteur est debout sur le plateau, à l'ombre du disque, jamais dessus.
 * Sur la GuardTower, il se tient sur la plateforme du milieu, au-dessus des rampes et sous le toit carré.
 * x, z : axe du mât (ou centre de la plateforme) ; y : hauteur du plateau ; r : distance au mât.
 */
const POSTS: Record<string, PostSpec> = {
  watchtopper: { x: 0, z: 0, y: 1.32, r: 0.74 },
  watcharound: { x: 0, z: 0, y: 1.2, r: 0.64 },
  watchspot: { x: 0.1, z: 0, y: 1.23, r: 0.66 },
  watchraft: { x: -0.75, z: 0.6, y: 0.26, r: 0.68 },
  guardtower: { x: 0, z: 0, y: 1.74, r: 0 },
  deck3: { x: 0, z: 0, y: 1.48, r: 0 },
};

export const postOf = (id: string): PostSpec | undefined => POSTS[id];
