// Drones fundidos (client/js/world/drones.js): piezas fijas por material, cada grupo que se mueve (hélices, misiles)
// aparte bajo su pivote; las hélices siguen girando y el Halcón sigue escondiendo lo que disparó
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { countMeshes } from '../client/js/world/modelMerge.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { prepareDroneTemplate, droneGroups, droneMethods } = await import('../client/js/world/drones.js');

const metal = new THREE.MeshToonMaterial({ name: 'metal', color: 0x8a8f96 });
const black = new THREE.MeshToonMaterial({ name: 'negro', color: 0x1b1b1d });
const blade = new THREE.MeshToonMaterial({ name: 'pala', color: 0x2f3a44 });

/** Dron de prueba: 30 piezas fijas (2 materiales), 2 hélices de 4 piezas y un misil de 3. */
function sampleDrone() {
  const root = new THREE.Group();
  const scene = new THREE.Group();
  scene.scale.setScalar(0.5);
  root.add(scene);
  for (let i = 0; i < 30; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.3), i % 3 ? metal : black);
    m.position.set((i % 6) * 0.3 - 0.8, Math.floor(i / 6) * 0.1, 0);
    scene.add(m);
  }
  for (const [g, x] of [['Hélice_DI', -1], ['Hélice_DD', 1]]) {
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.06), i < 2 ? blade : metal);
      p.name = `${g}__pieza_${i}`;
      p.position.set(x, 0.6, 0);
      p.rotation.y = (i * Math.PI) / 2;
      scene.add(p);
    }
  }
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.8), i ? metal : black);
    p.name = `misil_1__parte_${i}`;
    p.position.set(0, -0.3, i * 0.01);
    scene.add(p);
  }
  return root;
}

test('plantilla del dron: menos mallas, cada grupo que se mueve aparte con su eje', () => {
  const model = sampleDrone();
  assert.equal(countMeshes(model), 41);
  prepareDroneTemplate(model);
  // Los materiales solo se distinguen por el color (va a los vértices): 1 fija + 1 por hélice + 1 del misil
  assert.equal(countMeshes(model), 4);
  const fixed = model.children.find((o) => o.isMesh);
  assert.equal(fixed.material.vertexColors, true);
  assert.ok(fixed.geometry.attributes.color, 'color por vértice');
  const groups = droneGroups(model.clone(true));
  assert.deepEqual([...groups.keys()].sort(), ['Hélice_DD', 'Hélice_DI', 'misil_1']);
  assert.equal(groups.get('Hélice_DI').axis, 'y', 'el disco de la hélice es delgado en Y');
});

test('las hélices giran, lo fijo no se mueve; el Halcón esconde lo que disparó', () => {
  const model = sampleDrone();
  prepareDroneTemplate(model);
  const copy = model.clone(true);
  const groups = droneGroups(copy);
  const rotors = [...groups].filter(([n]) => n.startsWith('Hélice_')).map(([, g]) => g);
  const w = Object.assign(Object.create(null), droneMethods);
  const root = new THREE.Group();
  const holder = new THREE.Group();
  holder.add(copy);
  root.add(holder);
  w.dronesById = new Map([['d', { id: 'd', type: 'halcon', root, holder, model: copy, groups, rotors, cur: new THREE.Vector3(), target: new THREE.Vector3(0, 10, 0), yaw: 0, targetYaw: 0, vel: new THREE.Vector3() }]]);
  const fixed = copy.children.find((o) => o.isMesh);
  const before = fixed.matrix.clone();
  const r0 = groups.get('Hélice_DI').pivot.rotation.y;
  w.updateDrones(1 / 30);
  assert.ok(groups.get('Hélice_DI').pivot.rotation.y !== r0, 'la hélice gira');
  assert.equal(groups.get('misil_1').pivot.rotation.y, 0, 'el misil no gira');
  assert.ok(fixed.matrix.equals(before), 'las piezas fijas no se mueven respecto del dron');
  assert.ok(root.position.y > 0, 'se acerca a su posición');
  // El servidor dice que disparó el misil: se esconde su grupo
  w.scene = new THREE.Scene();
  const e = w.dronesById.get('d');
  e.state = null;
  const fired = { id: 'd', type: 'halcon', x: 0, y: 10, z: 0, yaw: 0, fired: ['misil_1'] };
  // syncDrones con el dron ya creado: solo actualiza estado y lo disparado
  w.syncDrones([fired]);
  assert.equal(groups.get('misil_1').pivot.visible, false);
});
