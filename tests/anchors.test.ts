import { describe, expect, it } from 'vitest';
import { anchorConflicts, computeAnchors, toLatLon } from '../src/core/anchors';
import { DEFAULT_PARAMS, generatePark } from '../src/generator/generator';
import { buildGPX, buildKML } from '../src/io/anchorplan';
import { spec } from '../src/catalog/modules';
import { footprint, pointInOBB } from '../src/core/geometry';
import { siteOutline, insideSite } from '../src/core/region';
import type { Project } from '../src/core/types';

describe("plan d'ancrage", () => {
  it('convertit le repère local en WGS84 selon l’azimut du large', () => {
    const geo = { lat: 45.9, lon: 6.13, bearing: 0 };
    const north = toLatLon(geo, 0, -111.32); // 111 m vers le large = nord
    expect(north.lat).toBeCloseTo(45.901, 4);
    expect(north.lon).toBeCloseTo(6.13, 6);
    const east = toLatLon({ ...geo, bearing: 90 }, 0, -100); // large = est
    expect(east.lat).toBeCloseTo(45.9, 6);
    expect(east.lon).toBeGreaterThan(6.13);
  });

  it('produit un GPX et un KML avec une ancre par point', () => {
    const site = { length: 80, width: 60, depth: 3.5, geo: { lat: 45.9, lon: 6.13, bearing: 300 } };
    const r = generatePark(site, { ...DEFAULT_PARAMS, seed: 'ancres' });
    const p: Project = { version: 1, name: 'Test & co', site, audience: 'mixed', modules: r.modules };
    const anchors = computeAnchors(p.modules, site);
    expect(anchors.length).toBeGreaterThan(p.modules.length);
    const gpx = buildGPX(p, site.geo);
    expect((gpx.match(/<wpt /g) ?? []).length).toBe(anchors.length);
    expect(gpx).toContain('<sym>Anchor</sym>');
    expect(gpx).toContain('Test &amp; co');
    expect((buildKML(p, site.geo).match(/<Point>/g) ?? []).length).toBe(anchors.length);
    // numérotation continue
    expect(anchors.map((a) => a.n)).toEqual(anchors.map((_, i) => i + 1));
  });

  it('ne croise aucun câble et n’en fait passer aucun sous un autre module', () => {
    for (let i = 0; i < 12; i++) {
      const site = { length: 80, width: 60, depth: 3.5 };
      const mods = generatePark(site, { ...DEFAULT_PARAMS, seed: `câbles ${i}`, capacity: 60 + i * 15 }).modules;
      const anchors = computeAnchors(mods, site);
      expect(anchorConflicts(anchors, mods)).toEqual({ crossings: 0, under: 0 });
      // une ancre posée hors d'un module reste à 30 cm au moins des autres
      const far = anchors.filter((a) => a.cables.every((c) => Math.hypot(c.x - a.x, c.z - a.z) > 0.05));
      for (const a of far) for (const m of mods) if (!a.uids.includes(m.uid)) for (const o of footprint(m, spec(m.type))) expect(pointInOBB(a, { ...o, hx: o.hx + 0.3, hz: o.hz + 0.3 })).toBe(false);
      // chaque module garde toutes ses ancres, et toutes sont dans l'eau
      for (const m of mods) expect(anchors.filter((a) => a.uids.includes(m.uid)).length, m.type).toBe(spec(m.type).anchors);
      expect(anchors.every((a) => insideSite({ x: a.x, z: a.z }, siteOutline(site)))).toBe(true);
    }
  });

  it('repère un croisement', () => {
    const a = (n: number, x: number, z: number, cx: number, cz: number) => ({ n, x, z, uids: [`m${n}`], modules: ['M'], cables: [{ uid: `m${n}`, x: cx, z: cz }] });
    expect(anchorConflicts([a(1, 2, 2, 0, 0), a(2, 0, 2, 2, 0)], []).crossings).toBe(1);
    expect(anchorConflicts([a(1, 2, 0, 0, 0), a(2, 2, 2, 0, 2)], []).crossings).toBe(0);
  });
});
