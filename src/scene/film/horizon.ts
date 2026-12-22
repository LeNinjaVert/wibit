import * as THREE from 'three';
import { bounds, offsetPolygon, pointInPolygon, siteOutline } from '../../core/region';
import type { Site } from '../../core/types';

/*
 * Lointains de la visite : lisières d'arbres, buissons et collines boisées. Rien de tout cela n'existe
 * en conception, où le site reste dégagé.
 */

/** Arbre peint : masses de feuillage éclairées par le haut, tronc visible par endroits. */
function treeAtlas(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S * 4;
  c.height = S;
  const x = c.getContext('2d')!;
  let s = 91;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 4; k++) {
    const ox = k * S;
    const tall = k === 3;
    // tronc et charpentières
    x.strokeStyle = '#4a3d30';
    for (let i = 0; i < 9; i++) {
      x.lineWidth = i ? 5 - i * 0.35 : 17;
      x.beginPath();
      x.moveTo(ox + S / 2, S);
      const a = i ? (r() - 0.5) * 2 : 0;
      x.quadraticCurveTo(ox + S / 2, S * 0.7, ox + S / 2 + a * S * 0.3, S * (0.3 + r() * 0.3));
      x.stroke();
    }
    // rameaux : petits amas de feuilles, plus serrés vers le cœur, contour déchiqueté
    const W = tall ? 0.15 : 0.4;
    const lobes = Array.from({ length: tall ? 7 : 9 }, (_, i) => {
      const v = tall ? 0.1 + (i / 7) * 0.72 : 0.12 + r() * 0.5;
      const w = tall ? W * Math.sin(Math.PI * (0.12 + v * 0.95)) : W * Math.sqrt(Math.max(0.05, 1 - Math.pow((v - 0.42) / 0.42, 2)));
      return { x: (r() * 2 - 1) * w * 0.72, y: v, r: (tall ? 0.09 : 0.13) * (0.75 + r() * 0.6) };
    });
    const twigs: { x: number; y: number; d: number; l: number }[] = [];
    for (const b of lobes)
      for (let i = 0; i < (tall ? 70 : 105); i++) {
        const a = r() * 6.283,
          d = Math.pow(r(), 0.6);
        const e = 1 + 0.35 * Math.sin(a * 5 + b.x * 40) * r();
        twigs.push({ x: b.x + Math.cos(a) * d * b.r * e, y: b.y + Math.sin(a) * d * b.r * 0.85 * e, d: r(), l: -Math.sin(a) * d });
      }
    twigs.sort((p, q) => p.d - q.d);
    const hue = [82, 92, 76, 98][k];
    for (const t of twigs) {
      const X = ox + S / 2 + t.x * S,
        Y = t.y * S;
      // lumière : dessus du rameau, haut de l'arbre, profondeur dans la couronne
      const l = 9 + t.d * 11 + t.l * 5.5 + (0.45 - t.y) * 9;
      const n = 26 + Math.floor(r() * 16);
      for (let i = 0; i < n; i++) {
        const a = r() * 6.283,
          d = Math.pow(r(), 0.7) * S * 0.034;
        x.fillStyle = `hsl(${hue + (r() - 0.5) * 18} ${26 + r() * 12}% ${Math.max(5, l + (r() - 0.5) * 9 - (Math.sin(a) * d) / S * 90)}%)`;
        x.beginPath();
        x.ellipse(X + Math.cos(a) * d, Y + Math.sin(a) * d * 0.8, 1.2 + r() * 2.3, 0.8 + r() * 1.3, r() * 3.14, 0, 6.283);
        x.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildHorizon(site: Site): THREE.Group {
  const g = new THREE.Group();
  const pool = site.kind === 'pool';
  const P = site.shore && site.shore.length >= 3 ? site.shore : siteOutline(site);
  const b = bounds(P);
  const cx = (b.minX + b.maxX) / 2,
    cz = (b.minZ + b.maxZ) / 2;
  const R = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2;
  let s = 4711;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);

  // arbres : trois panneaux croisés, normales tournées vers le ciel pour un éclairage doux
  const card = new THREE.BufferGeometry();
  const pos: number[] = [],
    uv: number[] = [],
    nor: number[] = [],
    idx: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    const n = pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      pos.push(Math.cos(a) * (u - 0.5), v, Math.sin(a) * (u - 0.5));
      uv.push(u, v);
      nor.push(Math.cos(a) * (u - 0.5) * 1.2, 0.75, Math.sin(a) * (u - 0.5) * 1.2);
    }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  card.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  card.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  card.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  card.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({ map: treeAtlas(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.75 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv=vec2((vMapUv.x+aKind)*0.25,vMapUv.y);');
    // face arrière éclairée comme l'avant : la lumière traverse le feuillage
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
  };
  const spots: { x: number; z: number; h: number; k: number }[] = [];
  const near = offsetPolygon(P, pool ? 26 : 21);
  // bosquets : on tire des centres, puis des arbres serrés autour, avec des clairières
  const groves = pool ? 26 : 34;
  for (let i = 0; i < groves; i++) {
    const a = ((i + r() * 0.8) / groves) * 6.283;
    const d = R * 1.05 + (pool ? 30 : 32) + r() * 60;
    const n = 7 + Math.floor(r() * 13);
    for (let j = 0; j < n; j++) {
      const e = r() * 6.283,
        q = Math.sqrt(r()) * 17;
      const x = cx + Math.cos(a) * d + Math.cos(e) * q,
        z = cz + Math.sin(a) * d + Math.sin(e) * q;
      if (pointInPolygon({ x, z }, near)) continue;
      spots.push({ x, z, h: 7 + r() * 8, k: r() < 0.16 ? 3 : Math.floor(r() * 3) });
    }
  }
  // lisière continue au loin
  for (let i = 0; i < 560; i++) {
    const a = r() * 6.283,
      d = R + 120 + r() * r() * 150;
    spots.push({ x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, h: 11 + r() * 10, k: r() < 0.2 ? 3 : Math.floor(r() * 3) });
  }
  const trees = new THREE.InstancedMesh(card, mat, spots.length);
  const kinds = new Float32Array(spots.length);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  spots.forEach((p, i) => {
    const w = p.h * (p.k === 3 ? 0.8 : 1.02) * (0.9 + r() * 0.25);
    m.compose(new THREE.Vector3(p.x, 0.05 - p.h * 0.03, p.z), q.setFromAxisAngle(up, r() * 6.283), new THREE.Vector3(w, p.h, w));
    trees.setMatrixAt(i, m);
    trees.setColorAt(i, col.setHSL(0.2 + r() * 0.07, 0.12, 0.78 + r() * 0.2));
    kinds[i] = p.k;
  });
  card.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1));
  trees.frustumCulled = false;
  g.add(trees);

  // collines boisées
  const seg = 180;
  for (const [d, h, c] of [[620, 46, 0x4d6249], [1050, 105, 0x566a5c]] as const) {
    const vp: number[] = [],
      vi: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * 6.283185;
      const y = h * (0.42 + 0.3 * Math.sin(a * 3 + d) + 0.18 * Math.sin(a * 7 + d * 2) + 0.07 * Math.sin(a * 17) + 0.035 * Math.sin(a * 43 + 1));
      for (const [f, v] of [[1, -4], [1.12, Math.max(4, y) * 0.75], [1.3, Math.max(5, y)]]) vp.push(cx + Math.cos(a) * d * f, v, cz + Math.sin(a) * d * f);
      if (i < seg)
        for (let j = 0; j < 2; j++) {
          const o = i * 3 + j;
          vi.push(o, o + 1, o + 3, o + 1, o + 4, o + 3);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3));
    geo.setIndex(vi);
    geo.computeVertexNormals();
    const hill = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: c, roughness: 1, side: THREE.DoubleSide }));
    hill.frustumCulled = false;
    g.add(hill);
  }
  return g;
}
