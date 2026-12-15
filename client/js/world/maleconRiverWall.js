// client/js/world/maleconRiverWall.js
// Muro delgado de concreto y andén de la orilla del río en el Central y el Norte del Gran Malecón: dos mallas por sector
// sobre la misma línea que choca en el servidor (shared/map/maleconRiverWall.js).

import * as THREE from 'three';
import { RIVER_WALL, riverWallCz, riverWallPolyline } from '/shared/map/maleconRiverWall.js';
import { grainTexture } from './maleconSouthIndustry.js';

const S = Math.SQRT1_2;
/** Justo bajo el adoquín del modelo (0,20): donde se solapan manda el adoquín. */
const LEDGE_Y = 0.19;

/** Malla indexada de cuadros [a, b, c, d] (puntos [cx, y, cz] en orden antihorario vistos de frente), UV en metros. */
function quadGeometry(quads, uvScale) {
  const pos = [];
  const uv = [];
  const idx = [];
  for (const q of quads) {
    const k = pos.length / 3;
    const horizontal = q.pts.every((p) => p[1] === q.pts[0][1]);
    for (const [i, [cx, y, cz]] of q.pts.entries()) {
      pos.push((cx - cz) * S, y, (cx + cz) * S);
      if (horizontal) uv.push(cx * uvScale, cz * uvScale);
      else uv.push((i === 0 || i === 3 ? q.s0 : q.s1) * uvScale, y * uvScale);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * @param {THREE.Group} parent raíz del sector (marco del sector)
 * @param {string} sectorKey
 * @param {number} from cx inicial (marco del sector)
 * @param {number} to cx final
 * @param {THREE.Material} paverMat adoquín del malecón
 */
export function buildRiverWall(parent, sectorKey, from, to, paverMat) {
  const line = riverWallPolyline(sectorKey, from, to);
  const h = RIVER_WALL.thick / 2;
  // Desfase a cada lado del eje (normal media en cada vértice: las esquinas cierran)
  const side = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return { out: [p[0] + (dz / l) * h, p[1] - (dx / l) * h], in: [p[0] - (dz / l) * h, p[1] + (dx / l) * h] };
  });
  const T = RIVER_WALL.top;
  const wall = [];
  let s0 = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const s1 = s0 + Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
    const [a, b] = [side[i], side[i + 1]];
    const v = (p, y) => [p[0], y, p[1]];
    // cara al río, cara al andén y cima
    wall.push({ pts: [v(b.out, -2.4), v(a.out, -2.4), v(a.out, T), v(b.out, T)], s0: s1, s1: s0 });
    wall.push({ pts: [v(a.in, 0), v(b.in, 0), v(b.in, T), v(a.in, T)], s0, s1 });
    wall.push({ pts: [v(a.in, T), v(b.in, T), v(b.out, T), v(a.out, T)], s0, s1 });
    s0 = s1;
  }
  const concrete = new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#b3aea2', ['#a49f93', '#c0bbb0', '#98938a'], 47), roughness: 0.94 });
  const wallMesh = new THREE.Mesh(quadGeometry(wall, 1 / 4), concrete);
  wallMesh.name = 'MaleconRiverWall';

  // Andén: del muro hasta pasada la baranda (bajo el adoquín del modelo)
  const ledge = [];
  const reach = RIVER_WALL.ledge + 0.6;
  const STEP = 0.5;
  const n = Math.ceil((to - from) / STEP);
  const inner = (cx) => {
    let m = -Infinity;
    for (let d = -reach; d <= reach; d += 0.3) m = Math.max(m, /** @type {number} */ (riverWallCz(sectorKey, Math.max(from, Math.min(to, cx + d)))));
    return m + reach;
  };
  for (let i = 0; i < n; i++) {
    const c0 = from + ((to - from) * i) / n;
    const c1 = from + ((to - from) * (i + 1)) / n;
    ledge.push({ pts: [[c0, LEDGE_Y, inner(c0)], [c1, LEDGE_Y, inner(c1)], [c1, LEDGE_Y, riverWallCz(sectorKey, c1)], [c0, LEDGE_Y, riverWallCz(sectorKey, c0)]], s0: 0, s1: 0 });
  }
  const ledgeMat = paverMat.clone();
  ledgeMat.polygonOffset = true;
  ledgeMat.polygonOffsetFactor = 1;
  ledgeMat.polygonOffsetUnits = 2;
  const ledgeMesh = new THREE.Mesh(quadGeometry(ledge, 1 / 4), ledgeMat);
  ledgeMesh.name = 'MaleconRiverLedge';
  for (const m of [wallMesh, ledgeMesh]) {
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    parent.add(m);
  }
}
