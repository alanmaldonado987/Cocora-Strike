// Árboles del Gran Malecón sobre las vías de unión entre sectores (maleconTreeHidden / SECTOR_LINK_ROADS)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTOR_LINK_ROADS } from '../shared/map/maleconMap.js';
import { UNIFIED_ROAD_LINKS, UNIFIED_SEGMENTS, generateUnifiedMaleconMap, segmentToLocalCx } from '../shared/map/maleconUnified.js';

test('SECTOR_LINK_ROADS coincide con UNIFIED_ROAD_LINKS en el marco de cada sector', () => {
  const seg = (k) => UNIFIED_SEGMENTS.find((s) => s.key === k);
  const toLocal = (k, [cx, cz]) => [segmentToLocalCx(seg(k), cx), cz - seg(k).shift[1]];
  const near = (a, b) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;
  // Entrada del Central: sus extremos
  const entry = UNIFIED_ROAD_LINKS[1].points;
  const c1 = SECTOR_LINK_ROADS.central[0].points;
  assert.ok(near(toLocal('central', entry[0]), c1[0]));
  assert.ok(near(toLocal('central', entry[entry.length - 1]), c1[c1.length - 1]));
  // Calle de atrás Central → Norte: todos sus puntos, en los dos marcos
  const back = UNIFIED_ROAD_LINKS[0].points;
  back.forEach((p, i) => {
    assert.ok(near(toLocal('central', p), SECTOR_LINK_ROADS.central[1].points[i]));
    assert.ok(near(toLocal('north', p), SECTOR_LINK_ROADS.north[0].points[i]));
  });
});

test('ningún árbol vivo del mapa unido queda sobre las vías de unión', () => {
  const map = generateUnifiedMaleconMap();
  const S = Math.SQRT1_2;
  for (const link of UNIFIED_ROAD_LINKS) {
    for (const t of map.maleconTrees) {
      if (t.destroyed) continue;
      const cx = (t.x + t.z) * S;
      const cz = (-t.x + t.z) * S;
      for (let i = 0; i + 1 < link.points.length; i++) {
        const [ax, az] = link.points[i];
        const [bx, bz] = link.points[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const k = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot(cx - ax - dx * k, cz - az - dz * k);
        assert.ok(d >= link.width / 2, `árbol ${t.id} (${t.kind}) a ${d.toFixed(2)} m del eje de la vía`);
      }
    }
  }
  // El oculto no deja colisión invisible
  for (const t of map.maleconTrees) if (t.destroyed && t.collider) assert.equal(t.collider.enabled, false);
});
