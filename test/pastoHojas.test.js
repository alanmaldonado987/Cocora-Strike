// test/pastoHojas.test.js
// Prueba ?pasto=hojas: pasto de hojas sueltas (client/js/world/grassBlades.js).
import './helpers/fpRigHarness.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap, SURFACE } from '../shared/mapData.js';

const THREE = await import('three');
const { GroundCover } = await import('../client/js/world/groundCover.js');
const {
  GrassBlades, createBladeUniforms, grassBladesRadius, grassTypeAt, patchNoise, createBladeGeometry,
  GRASS_LOW, GRASS_MID, GRASS_HIGH
} = await import('../client/js/world/grassBlades.js');

test('solo se activa con ?pasto=hojas, y nunca en el móvil', () => {
  assert.equal(grassBladesRadius(''), 0);
  assert.equal(grassBladesRadius('?pasto=matas'), 0);
  assert.equal(grassBladesRadius('?pasto=hojas'), 45);
  assert.equal(grassBladesRadius('?debug&pasto=hojas:60'), 60);
  assert.equal(grassBladesRadius('?pasto=hojas:500'), 90);
  assert.equal(grassBladesRadius('?pasto=hojas', true), 0);
});

test('la hoja de cerca tiene 15 puntos y la de lejos 7', () => {
  const near = createBladeGeometry(15);
  const far = createBladeGeometry(7);
  assert.equal(near.attributes.position.count, 15);
  assert.equal(far.attributes.position.count, 7);
  assert.equal(near.index.count / 3, 13);
  assert.equal(far.index.count / 3, 5);
  // Raíz abajo y una sola punta arriba
  assert.equal(near.attributes.position.getY(0), 0);
  assert.equal(near.attributes.position.getY(14), 1);
  assert.equal(near.attributes.position.getX(14), 0);
});

test('el mapa de pasto: bajo junto a caminos y en cafetales, alto solo en manchas del valle', () => {
  assert.equal(grassTypeAt(SURFACE.GRASS_VALLEY, 0.2, 0.9), GRASS_LOW);
  assert.equal(grassTypeAt(SURFACE.COFFEE_TERRACE, 0, 0.9), GRASS_LOW);
  assert.equal(grassTypeAt(SURFACE.GRASS_VALLEY, 0, 0.9), GRASS_HIGH);
  assert.equal(grassTypeAt(SURFACE.GRASS_VALLEY, 0, 0.4), GRASS_MID);
  assert.equal(grassTypeAt(SURFACE.GRASS_VALLEY, 0, 0.1), GRASS_LOW);
  assert.equal(grassTypeAt(SURFACE.GRASS_MOUNTAIN, 0, 0.9), GRASS_MID);
});

test('el ruido de las manchas es suave, va de 0 a 1 y depende de la semilla', () => {
  let min = 1;
  let max = 0;
  for (let i = 0; i < 400; i++) {
    const v = patchNoise(i * 3.7, i * 1.9, 42);
    min = Math.min(min, v);
    max = Math.max(max, v);
    assert.ok(Math.abs(v - patchNoise(i * 3.7 + 0.05, i * 1.9, 42)) < 0.03);
  }
  assert.ok(min >= 0 && max <= 1 && max - min > 0.6);
  assert.notEqual(patchNoise(10, 10, 1), patchNoise(10, 10, 2));
});

test('un bloque del valle: hojas sobre el suelo, solo donde crece pasto, e igual con la misma semilla', () => {
  const seed = 20260427;
  const map = generateCocoraMap(seed);
  const scene = new THREE.Scene();
  const mat = new THREE.MeshBasicMaterial();
  const cover = new GroundCover(scene, mat, mat);
  cover.reset(map, seed);
  const uniforms = createBladeUniforms(45);
  const blades = new GrassBlades(scene, cover, { value: 0 }, null, uniforms);
  blades.reset(seed);
  // Las matas dejan un hueco del radio de las hojas; apagadas las hojas, el hueco se cierra
  assert.equal(uniforms.uHole.value, 45);
  blades.setEnabled(false);
  assert.equal(uniforms.uHole.value, 0);
  blades.setEnabled(true);
  assert.equal(uniforms.uHole.value, 45);

  const run = (tx, tz) => {
    const it = blades.buildTile(tx, tz);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  };
  // Un bloque con pasto (se busca desde el centro del mapa hacia afuera)
  let tile = null;
  for (let d = 0; d < 30 && !tile; d++) {
    for (const [tx, tz] of [[40 + d, 40], [40, 40 + d], [40 - d, 40], [40, 40 - d]]) {
      const t = run(tx, tz);
      if (t.total > 500) {
        tile = t;
        break;
      }
    }
  }
  assert.ok(tile, 'hay algún bloque con pasto');
  const roots = tile.near.attributes.aRoot.array;
  const shapes = tile.near.attributes.aShape.array;
  for (let i = 0; i < tile.total; i += 37) {
    const x = roots[i * 3];
    const y = roots[i * 3 + 1];
    const z = roots[i * 3 + 2];
    // La raíz queda pegada al suelo (interpolado entre nudos a 50 cm) y la hoja tiene un alto razonable
    assert.ok(Math.abs(y - map.getTerrainHeightAt(x, z)) < 0.12, `raíz a ${(y - map.getTerrainHeightAt(x, z)).toFixed(3)} m del suelo`);
    assert.ok(shapes[i * 4] > 0.1 && shapes[i * 4] < 1);
  }
  // Lejos se dibuja la mitad, con los mismos datos
  assert.equal(tile.far.instanceCount, Math.ceil(tile.total / 2));
  assert.equal(tile.far.attributes.aRoot, tile.near.attributes.aRoot);

  const again = run(tile.tx, tile.tz);
  assert.equal(again.total, tile.total);
  assert.deepEqual(Array.from(again.near.attributes.aRoot.array.slice(0, 30)), Array.from(roots.slice(0, 30)));
});
