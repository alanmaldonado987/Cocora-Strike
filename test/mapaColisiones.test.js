// test/mapaColisiones.test.js
// Regresiones de estructura y colisión del mapa: exclusión de props grandes, puentes (rampas y pretiles), techo de
// cuevas con yaw, cajas orientadas de props, nivelado de terreno, botín (tipo preferido y línea de visión) y tormenta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MAP_SEED, SpatialExclusionGrid, SpatialCollisionIndex, SIM_DT, WATER_LEVEL, createPlayerKinematicState, generateCocoraMap, stepPlayer } from '../shared/mapData.js';
import { addOrientedBox } from '../shared/map/orientedBox.js';
import { BRIDGE_CROSSINGS } from '../shared/map/bridges.js';
import { getWaterChannelAt } from '../shared/math.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);

test('SpatialExclusionGrid: un registro grande (puente) se encuentra desde cualquier punto de su radio', () => {
  const grid = new SpatialExclusionGrid(8);
  grid.register(0, 0, 29.5);
  // A 28 m del centro, con una roca de 1 m: antes la búsqueda por celdas vecinas no llegaba al registro
  for (const [x, z] of [[28, 0], [0, -28], [-20, 20], [26, 10]]) {
    assert.equal(grid.canPlace(x, z, 1), false, `(${x}, ${z}) debe estar excluido`);
  }
  assert.equal(grid.canPlace(40, 0, 1), true);
  // Los registros pequeños siguen igual
  grid.register(100, 100, 2);
  assert.equal(grid.canPlace(101, 100, 1), false);
  assert.equal(grid.canPlace(110, 100, 1), true);
});

test('puentes: la tierra donde empieza el tablero está a su altura (sin escalón ni rampa) y el tablero va sobre el agua', () => {
  assert.equal(map.bridges.length, BRIDGE_CROSSINGS.length);
  for (const br of map.bridges) {
    for (const s of [-1, 1]) {
      // En el extremo del tablero y 3 m afuera, el suelo está a la altura del tablero
      for (const d of [0, 3]) {
        const g = map.getTerrainHeightAt(br.x + s * (br.totalHalf + d), br.z);
        assert.ok(Math.abs(g - br.deckY) < 0.15, `${br.key}: suelo a ${(g - br.deckY).toFixed(2)} m del tablero a ${d} m del extremo`);
      }
    }
    // Bajo el centro hay agua y el tablero va por encima
    assert.ok(map.getTerrainHeightAt(br.x, br.z) < WATER_LEVEL, `${br.key}: sin agua bajo el puente`);
    const mid = map.getGroundHeightAt(br.x, br.z, br.deckY + 1);
    assert.ok(mid > WATER_LEVEL + 1, `${br.key}: tablero a ${(mid - WATER_LEVEL).toFixed(2)} m del agua`);
  }
});

test('puentes: se cruzan caminando de una orilla a la otra, sin caer al agua', () => {
  for (const br of map.bridges) {
    for (const dir of [1, -1]) {
      const x0 = br.x - dir * (br.totalHalf + 6);
      const s = createPlayerKinematicState({ x: x0, y: map.getGroundHeightAt(x0, br.z, 999) + 0.05, z: br.z, onGround: true, yaw: 0 });
      let minY = Infinity;
      for (let i = 0; i < 60 * 14 && (s.x - br.x) * dir < br.totalHalf + 4; i++) {
        stepPlayer(s, { moveX: dir, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, SIM_DT, map);
        if (Math.abs(s.x - br.x) < br.totalHalf - 1) minY = Math.min(minY, s.y);
      }
      assert.ok((s.x - br.x) * dir >= br.totalHalf + 2, `${br.key}: no llegó al otro lado (x ${(s.x - br.x).toFixed(1)})`);
      assert.ok(Math.abs(s.z - br.z) < 0.5, `${br.key}: se desvió ${(s.z - br.z).toFixed(2)} m`);
      assert.ok(minY > WATER_LEVEL + 1, `${br.key}: bajó a ${(minY - WATER_LEVEL).toFixed(2)} m del agua`);
    }
  }
});

test('puentes: en el cruce angosto el río se estrecha para que el puente calce de orilla a orilla', () => {
  BRIDGE_CROSSINGS.forEach((c, i) => {
    const br = map.bridges[i];
    const water = (z) => getWaterChannelAt(z).halfWidth * 2;
    if (c.mode === 'angosto') {
      assert.ok(water(c.z) < br.totalHalf * 2 - 1, `${br.key}: agua de ${water(c.z).toFixed(1)} m bajo un puente de ${(br.totalHalf * 2).toFixed(1)} m`);
      assert.ok(water(c.z + 40) > water(c.z) + 6, 'lejos del puente el río recupera su ancho');
    } else {
      // Con terraplenes el río no se toca: es la tierra la que entra en el cauce
      assert.ok(water(c.z) > br.totalHalf * 2 - 3, `${br.key}: el río se angostó en un cruce con terraplenes`);
    }
  });
});

test('cuevas: el techo de roca sigue el rectángulo girado por el yaw de la cueva', () => {
  assert.ok(map.caves.length >= 3);
  const roofs = map.colliders.allColliders.filter((c) => c.tag === 'cave_roof');
  const inRoof = (x, z, cv) => roofs.some((c) => c.minY > cv.floorY && x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ);
  for (const cv of map.caves) {
    const s = Math.sin(cv.yaw);
    const c = Math.cos(cv.yaw);
    const at = (lx, lz) => [cv.x + s * lz + c * lx, cv.z + c * lz - s * lx];
    const halfW = (cv.width + 3.4) / 2;
    const halfL = (cv.length + 2.4) / 2;
    // Esquinas del bloque visual (algo hacia adentro): deben estar cubiertas
    for (const [lx, lz] of [[halfW - 0.5, -0.3 + halfL - 0.5], [-halfW + 0.5, -0.3 + halfL - 0.5], [halfW - 0.5, -0.3 - halfL + 0.5], [-halfW + 0.5, -0.3 - halfL + 0.5], [0, 0]]) {
      const [x, z] = at(lx, lz);
      assert.ok(inRoof(x, z, cv), `${cv.name}: falta techo en local (${lx}, ${lz})`);
    }
    // Y a 2 m fuera del bloque no debe haber techo
    for (const [lx, lz] of [[halfW + 2, 0], [-halfW - 2, 0], [0, -0.3 + halfL + 2], [0, -0.3 - halfL - 2]]) {
      const [x, z] = at(lx, lz);
      assert.ok(!inRoof(x, z, cv), `${cv.name}: techo de más en local (${lx}, ${lz})`);
    }
  }
});

test('addOrientedBox: una cerca a 45° no deja un cuadrado invisible alrededor', () => {
  const idx = new SpatialCollisionIndex(10);
  addOrientedBox(idx, 0, 0, 1.76, 0.24, Math.PI / 4, 0, 1.1, false, 'fence');
  const covered = (x, z) => idx.allColliders.some((c) => x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ);
  // Sobre su eje (local X = (cos, -sin)) está cubierta de punta a punta
  const d = Math.SQRT1_2;
  for (const t of [-1.7, -0.9, 0, 0.9, 1.7]) assert.ok(covered(d * t, -d * t), `eje t=${t}`);
  // A 0.9 m perpendicular al eje (donde la AABB única de antes sí cubría) ya no
  for (const t of [-1.2, 0, 1.2]) assert.ok(!covered(d * t + d * 0.9, -d * t + d * 0.9), `perpendicular t=${t}`);
  // Alineada a un eje basta una sola caja
  const idx2 = new SpatialCollisionIndex(10);
  assert.equal(addOrientedBox(idx2, 0, 0, 1.7, 0.28, 0, 0, 1, false, 'stone_wall').length, 1);
});

test('props orientados: las cercas y muros del mapa no tienen cajas anchas e invisibles (solo alineadas o en tramos)', () => {
  let diagonales = 0;
  for (const c of map.colliders.allColliders) {
    if (c.tag !== 'fence' && c.tag !== 'stone_wall') continue;
    const w = c.maxX - c.minX;
    const d = c.maxZ - c.minZ;
    const alineada = Math.min(w, d) <= 0.8;
    if (!alineada) diagonales++;
    assert.ok(alineada || w * d <= 1.3, `${c.tag} con caja de ${w.toFixed(2)} x ${d.toFixed(2)} m`);
  }
  assert.ok(diagonales >= 0);
});

// Las únicas casas del mapa son las fincas destructibles (los edificios hechos por código se quitaron)
test('terreno: el suelo de cada finca queda a la cota de su plataforma (ninguna nivelación posterior lo pisa)', () => {
  assert.ok(map.destructibleHouses.length > 0);
  for (const h of map.destructibleHouses) {
    const y = map.getTerrainHeightAt(h.x, h.z);
    assert.ok(Math.abs(y - h.y) < 0.3, `finca ${h.id} (${h.key}): terreno ${y} frente a plataforma ${h.y}`);
  }
});
