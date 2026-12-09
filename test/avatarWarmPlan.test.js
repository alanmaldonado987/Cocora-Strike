// test/avatarWarmPlan.test.js
// Calentamiento de los avatares de muestra en la sala (client/js/player/avatarWarmPlan.js): crear cada avatar en su
// propio tramo, dibujar una pieza por tramo y solo las que traen un programa nuevo, subir cada textura una vez, poder
// pararse y seguir (al empezar la partida se acaba lo que falte con la pantalla de transición).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { partProgramKey, createAvatarWarmWorker } from '../client/js/player/avatarWarmPlan.js';

const tex = () => new THREE.Texture();
/** Avatar de prueba: cuerpo con piel y textura propia, guantes, un arma y una placa. */
function fakeAvatar(bodyMap, opts = {}) {
  const root = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry();
  const body = new THREE.SkinnedMesh(bodyGeo, new THREE.MeshToonMaterial({ map: bodyMap, transparent: !!opts.local }));
  const gloves = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ transparent: !!opts.local }));
  const gun = new THREE.Mesh(new THREE.BoxGeometry(), opts.gunMat);
  const plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex() }));
  root.add(body, gloves, gun, plate);
  return root;
}

test('firma de programa: igual para piezas que comparten programa, distinta si cambia algo que lo cambia', () => {
  const a = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial({ map: tex() }));
  const b = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial({ map: tex() }));
  assert.equal(partProgramKey(a), partProgramKey(b), 'otro personaje, otra textura: mismo programa');
  const transp = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial({ map: tex(), transparent: true }));
  assert.notEqual(partProgramKey(a), partProgramKey(transp), 'transparente (avatar local)');
  const rigid = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial({ map: tex() }));
  assert.notEqual(partProgramKey(a), partProgramKey(rigid), 'sin piel');
  const noMap = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
  assert.notEqual(partProgramKey(a), partProgramKey(noMap), 'sin textura');
  const std = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: tex() }));
  assert.notEqual(partProgramKey(a), partProgramKey(std), 'otro tipo de material');
  const two = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial({ map: tex(), side: THREE.DoubleSide }));
  assert.notEqual(partProgramKey(a), partProgramKey(two), 'dos caras');
});

test('trabajador: un avatar por tramo, una pieza nueva por tramo, cada textura una vez; nada repetido', () => {
  const gunMat = new THREE.MeshToonMaterial({ map: tex() }); // arma compartida por todos (plantilla)
  const specs = [['a', true], ['b', false], ['c', false]];
  const log = [];
  let clock = 0;
  const w = createAvatarWarmWorker({
    specs,
    now: () => (clock += 1000), // la espera a la compilación en paralelo se agota enseguida
    createAvatar: (id, local) => { log.push(['create', id]); return fakeAvatar(tex(), { local, gunMat }); },
    compilePart: (p) => { log.push(['compile', p.type]); return new Promise(() => {}); },
    drawPart: (p) => log.push(['draw', p.type]),
    uploadTexture: () => log.push(['texture'])
  });
  let steps = 0;
  while (!w.done()) {
    const kind = w.step();
    assert.ok(kind && kind !== 'wait', 'siempre hay algo que hacer hasta acabar');
    steps++;
  }
  // Cada avatar creado en su propio tramo
  assert.deepEqual(log.filter((e) => e[0] === 'create').map((e) => e[1]), ['a', 'b', 'c']);
  // Programas: local (cuerpo y guantes transparentes), rival (cuerpo y guantes opacos), arma, placa = 6 dibujos
  assert.equal(log.filter((e) => e[0] === 'draw').length, 6);
  // Texturas: 3 cuerpos + 3 placas + el arma compartida = 7, cada una una vez
  assert.equal(log.filter((e) => e[0] === 'texture').length, 7);
  // Un paso = una sola cosa
  assert.equal(steps, log.filter((e) => e[0] !== 'compile').length, 'un paso = crear, dibujar o subir una textura');
  // Los programas nuevos de cada avatar se compilan en paralelo al crearlo (antes de dibujarlos)
  assert.equal(log.filter((e) => e[0] === 'compile').length, 6);
  assert.equal(w.step(), null, 'acabado: nada más');
});

test('trabajador: se puede parar a medias y seguir; acabar de golpe hace lo que falta', async () => {
  const log = [];
  const w = createAvatarWarmWorker({
    specs: [['a', false], ['b', false]],
    createAvatar: (id) => { log.push(id); return fakeAvatar(tex(), { gunMat: new THREE.MeshToonMaterial() }); },
    drawPart: () => log.push('draw'),
    uploadTexture: () => log.push('tex')
  });
  w.step();
  w.step();
  const before = log.length;
  assert.ok(!w.done());
  // Sin hacer nada en un rato (partida en curso): el estado se conserva
  assert.equal(log.length, before);
  let yields = 0;
  await w.finish(async () => { yields++; });
  assert.ok(w.done());
  assert.ok(log.includes('b'));
  assert.ok(yields > 0, 'cede entre pasos al acabar de golpe');
});

test('trabajador: una pieza no se dibuja hasta que acaba su compilación en paralelo (o se agota la espera)', async () => {
  let clock = 0;
  let release = null;
  const drawn = [];
  const w = createAvatarWarmWorker({
    specs: [['a', false]],
    now: () => clock,
    maxCompileWaitMs: 3000,
    createAvatar: () => fakeAvatar(null, { gunMat: new THREE.MeshToonMaterial() }),
    compilePart: () => new Promise((r) => { release = r; }),
    drawPart: (p) => drawn.push(p),
    uploadTexture: () => {}
  });
  assert.equal(w.step(), 'create');
  while (w.step() === 'texture');
  assert.equal(w.step(), 'wait', 'compilando: nada que dibujar todavía');
  assert.equal(drawn.length, 0);
  release();
  await Promise.resolve();
  await Promise.resolve();
  // La última compilación pedida ya acabó, las otras siguen: cuando se agota la espera se dibujan igual
  clock = 5000;
  while (!w.done()) assert.notEqual(w.step(), null);
  assert.ok(drawn.length > 0);
});

test('trabajador: las tareas del avatar (warmTasks) van una por tramo, antes que sus texturas', () => {
  const log = [];
  const w = createAvatarWarmWorker({
    specs: [['a', false]],
    createAvatar: () => {
      const root = fakeAvatar(tex(), { gunMat: new THREE.MeshToonMaterial() });
      root.userData.warmTasks = [() => log.push('t1'), () => log.push('t2'), 'no es función'];
      return root;
    },
    drawPart: () => log.push('draw'),
    uploadTexture: () => log.push('texture')
  });
  const kinds = [];
  while (!w.done()) kinds.push(w.step());
  assert.deepEqual(kinds.slice(0, 3), ['create', 'task', 'task']);
  assert.deepEqual(log.slice(0, 2), ['t1', 't2']);
  assert.ok(log.indexOf('texture') > 1 && log.includes('draw'));
});

test('trabajador: una tarea que falla no para el calentamiento ni finish()', async () => {
  const log = [];
  const warn = console.warn;
  console.warn = () => {};
  try {
    const w = createAvatarWarmWorker({
      specs: [['a', false], ['b', false]],
      createAvatar: (id) => {
        const root = fakeAvatar(tex(), { gunMat: new THREE.MeshToonMaterial() });
        root.userData.warmTasks = [() => { throw new Error('rayos rotos ' + id); }, () => log.push('ok ' + id)];
        return root;
      },
      drawPart: () => {},
      uploadTexture: () => {}
    });
    w.step();
    w.step(); // la que falla
    await w.finish(async () => {});
    assert.ok(w.done());
    assert.deepEqual(log, ['ok a', 'ok b']);
  } finally {
    console.warn = warn;
  }
});
