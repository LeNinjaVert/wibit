import type * as THREE from 'three';

/**
 * Oriente un objet à plat, d'un angle autour de la verticale. Les trois axes sont remis d'aplomb : après la houle
 * d'une visite, three.js décrit la même orientation avec des demi-tours sur x et z, et ne changer que y
 * retournerait le module.
 */
export const setYaw = (o: THREE.Object3D, yaw: number) => void o.rotation.set(0, yaw, 0);
