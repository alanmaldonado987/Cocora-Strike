// test/armadoPorTramos.test.js
// Armar el mapa sin dejar el juego parado: los tramos ceden con una tarea normal (deja pintar) cada cierto tiempo, las
// casas se levantan una por paso y la búsqueda de sitios dentro de ellas da lo mismo que antes, más rápido.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSlicer, yieldForPaint, yieldToMain } from '../client/js/core/yieldToMain.js';
import { generateCocoraMap, generateCocoraMapSteps } from '../shared/mapData.js';
import { SpatialCollisionIndex } from '../shared/spatial.js';

test('tramos: solo se cede cuando el tramo gastó su tiempo, y el reloj arranca de nuevo', async () => {
  let t = 0;
  const slicer = createSlicer(12, () => t);
  assert.equal(await slicer.tick(), false, 'recién empezado no cede');
  t = 11;
  assert.equal(await slicer.tick(), false);
  t = 13;
  assert.equal(await slicer.tick(), true, 'pasados 12 ms cede');
  t = 20;
  assert.equal(await slicer.tick(), false, 'el tramo siguiente cuenta desde la cesión');
  t = 26;
  assert.equal(await slicer.tick(), true);
});

test('tramos: las dos formas de ceder terminan, y el armado del mapa usa la que deja pintar', async () => {
  await yieldForPaint();
  await yieldToMain();
  const world = fs.readFileSync(new URL('../client/js/world/world.js', import.meta.url), 'utf8');
  assert.match(world, /const slicer = createSlicer\(12\)/);
  assert.match(world, /await slicer\.tick\(\)/);
  // scheduler.yield() encadenado no deja pintar: yieldForPaint no lo usa
  const src = fs.readFileSync(new URL('../client/js/core/yieldToMain.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export function yieldForPaint'), src.indexOf('export function createSlicer'));
  assert.doesNotMatch(fn, /sched\.yield|scheduler\.yield\(\)/);
  assert.match(fn, /postMessage/);
});

test('mapa por pasos: cede entre casa y casa y da el mismo mapa que de una vez', () => {
  const seed = 12345;
  let steps = 0;
  const it = generateCocoraMapSteps(seed);
  let r = it.next();
  while (!r.done) {
    steps++;
    r = it.next();
  }
  const a = r.value;
  const b = generateCocoraMap(seed);
  assert.ok(steps >= 40 + a.destructibleHouses.length, `${steps} pasos: uno por casa además de los del terreno`);
  const pick = (m) => JSON.stringify({
    houses: m.destructibleHouses.map((h) => [h.key, h.x, h.z, h.tree, h.treeGift, h.chests]),
    loot: m.lootSpawns.map((l) => [l.x, l.y, l.z]),
    colliders: m.colliders.allColliders.length
  });
  assert.equal(pick(a), pick(b));
  // Cada casa tiene sus sitios: botín suelto, arbolito con regalo y, las grandes, cofres
  assert.ok(a.destructibleHouses.every((h) => h.tree && h.treeGift), 'todas con arbolito');
  assert.ok(a.destructibleHouses.some((h) => (h.chests?.length || 0) >= 3), 'los edificios grandes traen cofres');
});

test('consulta de choques: lo que cae en la rejilla fina se filtra por distancia y lo general llega por celda', () => {
  // (lo que supone la rejilla propia de las casas: pedir un radio que cubra el cuadrado devuelve todo lo de adentro)
  const idx = new SpatialCollisionIndex();
  const far = idx.addBox(40, 41, 0, 1, 40, 41, false, 'x', null, true);
  const near = idx.addBox(1, 2, 0, 1, 1, 2, false, 'x', null, true);
  const corner = idx.addBox(9.5, 10, 0, 1, 9.5, 10, false, 'x', null, true);
  const got = idx.queryNear(0, 0, 10 * Math.SQRT2 + 1, []);
  assert.ok(got.includes(near) && got.includes(corner), 'la esquina del cuadrado de 10 m entra');
  assert.ok(!got.includes(far));
});

test('arranque: crear el mundo y armar los aviones van en tareas separadas, con una cesión entre medias', () => {
  const main = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  // (el orden importa: ceder, crear el mundo sin aviones, ceder, armar los aviones, ceder)
  assert.match(main, /await yieldForPaint\(\);\nconst world = new VoxelWorld\(scene, \{ deferAircraft: true \}\);[^\n]*\n[^\n]*\nawait yieldForPaint\(\);\nworld\.initAircraft\(\);\nawait yieldForPaint\(\);/);
  assert.match(main, /boot\.mundo = world\.initTimings/);
  const world = fs.readFileSync(new URL('../client/js/world/world.js', import.meta.url), 'utf8');
  assert.match(world, /constructor\(scene, \{ deferAircraft = false \} = \{\}\)/, 'por defecto (pruebas, herramientas) los aviones van en el constructor');
  assert.match(world, /if \(!deferAircraft\) this\.initAircraft\(\);/);
  assert.match(world, /initAircraft\(\) \{\s+if \(this\.planeMesh\) return;/, 'llamarlo dos veces no arma otros');
});
