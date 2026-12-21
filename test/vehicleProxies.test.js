// Vehículos aparcados fundidos: misma forma y sitio, menos llamadas, y el modelo de verdad en cuanto pasa algo
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';

register(new URL('../tools/perf/loader.mjs', import.meta.url));
const { createVehicleProxies } = await import('../client/js/world/vehicleProxies.js');

const paint = new THREE.MeshToonMaterial({ map: new THREE.Texture() }); // con textura: malla aparte
const rubber = new THREE.MeshToonMaterial({ color: '#111111' });
const steel = new THREE.MeshToonMaterial({ color: '#ff0000' });
const GEO = { body: new THREE.BoxGeometry(2, 1, 4), small: new THREE.BoxGeometry(0.6, 0.4, 1.6), wheel: new THREE.CylinderGeometry(0.4, 0.4, 0.3, 10) }; // como los clones de una plantilla
function car() {
  const root = new THREE.Group();
  const body = new THREE.Mesh(GEO.body, paint);
  body.position.y = 1;
  root.add(body);
  const part = new THREE.Group();
  part.position.set(0, 1.6, 0);
  part.add(new THREE.Mesh(GEO.small, paint));
  root.add(part);
  for (const [x, z] of [[-1, 1.3], [1, 1.3], [-1, -1.3], [1, -1.3]]) {
    const w = new THREE.Mesh(GEO.wheel, rubber);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.4, z);
    root.add(w);
  }
  root.userData.part = part;
  return root;
}

function setup(n) {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  scene.add(group);
  const state = (i) => ({ x: i * 6, y: 0, z: -40, heading: i, speed: 0, steer: 0, hp: 100, flags: 0 });
  const entries = Array.from({ length: n }, (_, i) => {
    const root = car();
    root.position.set(i * 6, 0, -40);
    root.rotation.y = i;
    group.add(root);
    return { id: `v${i}`, root, states: [{ t: 0, ...state(i) }], burnt: false, predicted: null };
  });
  const view = { forEach: (fn) => entries.forEach(fn) };
  const proxies = createVehicleProxies(scene);
  const cam = new THREE.PerspectiveCamera(72, 2, 0.1, 1000);
  let now = 0;
  const run = (ms) => { for (const end = now + ms; now < end; now += 33) proxies.update(view, cam, 390, now); scene.updateMatrixWorld(); };
  const drawn = () => { const l = []; scene.traverseVisible((o) => { if (o.isMesh) l.push(o); }); return l; };
  return { scene, entries, proxies, cam, run, drawn, state };
}
const boxOf = (o) => new THREE.Box3().setFromObject(o, true);

test('aparcados y a unos metros: una malla por material en el mismo sitio, compartida entre los de la misma postura', () => {
  const s = setup(5);
  s.run(1000);
  assert.equal(s.drawn().length, 30, 'recién llegados, con su modelo');
  const before = boxOf(s.entries[3].root);
  s.run(3000);
  assert.equal(s.proxies.active, 5);
  const meshes = s.drawn();
  assert.equal(meshes.length, 10, 'dos materiales por vehículo');
  assert.equal(new Set(meshes.map((m) => m.geometry)).size, 2);
  const box = boxOf(s.proxies.group.children.find((p) => Math.abs(p.matrix.elements[12] - 18) < 1e-6));
  for (const k of ['min', 'max']) for (const a of ['x', 'y', 'z']) assert.ok(Math.abs(box[k][a] - before[k][a]) < 0.02, `${k}.${a}`);
  // Otro fotograma clave con lo mismo no lo despierta
  for (const [i, e] of s.entries.entries()) e.states.push({ t: 500, ...s.state(i) });
  s.run(40);
  assert.equal(s.proxies.active, 5);
});

test('vuelve el modelo en el mismo fotograma al acercarse, moverse, pegarle algo, quemarse o en la repetición', () => {
  const s = setup(7);
  s.run(4000);
  assert.equal(s.proxies.active, 7);
  const [near, move, part, stuck, burnt, replay] = s.entries;
  s.cam.position.set(0, 1, -32);
  s.run(33);
  assert.ok(near.root.visible);
  move.states.push({ t: 900, ...s.state(1), speed: 3 });
  part.states.push({ t: 900, ...s.state(2), hp: 60 });
  stuck.root.add(new THREE.Object3D());
  burnt.burnt = true;
  s.proxies.release(replay);
  replay.root.visible = false; // lo esconde la repetición
  s.run(33);
  for (const e of [move, part, stuck, burnt]) assert.ok(e.root.visible, e.id);
  assert.equal(replay.root.visible, false, 'lo que esconde otro no se toca');
  s.entries.splice(6, 1); // se fue del mapa
  s.run(33);
  assert.ok(s.proxies.active <= 1);
});

test('lo escondido sigue escondido, cada pieza donde la dejaron, y algo a medio mover no se congela', () => {
  const s = setup(3);
  const [hidden, turned, moving] = s.entries;
  const extra = new THREE.Mesh(GEO.small, paint);
  extra.position.set(0, 3, 0);
  for (const e of s.entries) { const m = extra.clone(); e.extra = m; e.root.userData.part.add(m); }
  hidden.extra.visible = false;
  turned.root.userData.part.rotation.y = 1.2;
  let t = 0;
  const step = () => { moving.extra.position.y = 3 + Math.sin(t++ * 0.05); s.run(33); };
  for (let i = 0; i < 200; i++) step();
  assert.equal(moving.root.visible, true, 'moviéndose algo suyo, sin fundir');
  assert.equal(s.proxies.active, 2);
  const at = (e) => s.proxies.group.children.find((p) => Math.abs(p.matrix.elements[12] - e.root.position.x) < 1e-6);
  const paintVerts = (e) => at(e).children.filter((m) => m.material === paint).reduce((n, m) => n + m.geometry.attributes.position.count, 0);
  assert.equal(paintVerts(turned) - paintVerts(hidden), GEO.small.attributes.position.count, 'al primero le falta la pieza escondida');
  turned.root.updateMatrixWorld(true);
  const want = new THREE.Box3().setFromObject(turned.root.userData.part, true);
  const got = new THREE.Box3().setFromObject(at(turned).children.find((m) => m.material === paint), true);
  assert.ok(Math.abs(want.max.y - got.max.y) < 0.02);
  // Algo cambió sin estado nuevo: se nota en el siguiente repaso
  turned.root.userData.part.rotation.y = 0.2;
  s.run(400);
  assert.ok(turned.root.visible);
});

test('las piezas de color liso van en una sola malla, cada una con su color; las transparentes, aparte', () => {
  const s = setup(1);
  const root = s.entries[0].root;
  const bumper = new THREE.Mesh(GEO.small, steel);
  bumper.position.set(0, 0.6, 2.1);
  const glass = new THREE.Mesh(GEO.small, new THREE.MeshToonMaterial({ color: '#88aaff', transparent: true, opacity: 0.4 }));
  root.add(bumper, glass);
  s.run(4000);
  const meshes = s.drawn();
  assert.equal(meshes.length, 3, 'textura, lisos y cristal');
  const plain = meshes.find((m) => m.material.vertexColors);
  const c = plain.geometry.attributes.color;
  const colors = new Set(Array.from({ length: c.count }, (_, i) => [c.getX(i), c.getY(i), c.getZ(i)].map((v) => v.toFixed(3)).join()));
  assert.equal(colors.size, 2);
  assert.ok(colors.has('1.000,0.000,0.000'));
  assert.equal(steel.vertexColors, false, 'el material del modelo no se toca');
});
