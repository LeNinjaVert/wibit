import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MODULES } from '../src/catalog/modules';
import { postOf } from '../src/catalog/posts';
import { HANDMADE } from '../src/models/handmade';
import { setYaw } from '../src/scene/pose';

describe('modèles 3D', () => {
  it('chaque module du catalogue a son modèle dessiné dans le projet', () => {
    expect(MODULES.filter((m) => !HANDMADE[m.id]).map((m) => m.id)).toEqual([]);
  });
  it('un module garde son orientation après le balancement d’une visite', () => {
    for (let k = 0; k < 16; k++) {
      const yaw = (k * Math.PI) / 8 - Math.PI;
      const o = new THREE.Object3D();
      o.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0.3).normalize(), 0.05).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + 2));
      setYaw(o, yaw);
      const v = new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion);
      expect(v.x).toBeCloseTo(Math.cos(yaw));
      expect(v.z).toBeCloseTo(-Math.sin(yaw));
      expect(new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion).y).toBeCloseTo(1);
    }
  });
  it('sur la GuardTower, le maître-nageur est sous le toit, pas dessus', () => {
    const p = postOf('guardtower')!;
    expect(p.y).toBeGreaterThan(1.4);
    expect(p.y + 1.8).toBeLessThan(3.58);
  });
});
