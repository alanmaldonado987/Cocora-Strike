// test/natureColliders.test.js
// La colisión de la vegetación va donde está el tronco del modelo (que no siempre es su centro) y gira con él.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { generateCocoraMap } from '../shared/mapData.js';
import { NATURE_TRUNKS, natureTrunk, modelToWorldXZ, fallenLogBoxes, FALLEN_LOG } from '../shared/map/natureColliders.js';

test('vegetación: el punto del modelo gira y escala igual que la instancia que dibuja el cliente', () => {
  for (const rotY of [0, 0.7, 2.1, 4.4]) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(10, 0, -5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)), new THREE.Vector3(1.3, 1.3, 1.3));
    const v = new THREE.Vector3(-0.39, 1, 0.58).applyMatrix4(m);
    const p = modelToWorldXZ(-0.39, 0.58, 10, -5, 1.3, rotY);
    assert.ok(Math.abs(p.x - v.x) < 1e-9 && Math.abs(p.z - v.z) < 1e-9, `rotY ${rotY}`);
  }
});

test('vegetación: cada árbol, palma, guadua y plátano del mapa tiene su tronco donde está en el modelo', () => {
  const map = generateCocoraMap(7);
  const cyl = map.colliders.allColliders.filter((c) => c.type === 'cylinder' && (c.tag === 'tree_trunk' || c.tag === 'palm_trunk'));
  for (const key of Object.keys(NATURE_TRUNKS)) {
    const list = map.props[key];
    assert.ok(list.length > 0, key);
    for (const p of list) {
      const t = natureTrunk(key, p.x, p.z, p.scale, p.rotY);
      const hit = cyl.find((c) => Math.hypot(c.x - t.x, c.z - t.z) < 1e-6 && Math.abs(c.r - t.r) < 1e-6);
      assert.ok(hit, `${key} en (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
    }
  }
  // El plátano: su tallo no está en el centro del modelo (antes la colisión iba ahí y el tallo se atravesaba)
  const pl = map.props.plantains[0];
  const t = natureTrunk('plantains', pl.x, pl.z, pl.scale, pl.rotY);
  assert.ok(Math.hypot(t.x - pl.x, t.z - pl.z) > 0.5);
});

test('vegetación: el tronco caído se cubre con cajas que siguen su eje, sin paredes anchas a los lados', () => {
  const boxes = fallenLogBoxes(0, 0, 1, 0);
  assert.equal(boxes.length, FALLEN_LOG.segments);
  // Puntos del eje dentro de alguna caja
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    const x = FALLEN_LOG.ax + (FALLEN_LOG.bx - FALLEN_LOG.ax) * t;
    const z = FALLEN_LOG.az + (FALLEN_LOG.bz - FALLEN_LOG.az) * t;
    assert.ok(boxes.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ), `t=${t}`);
  }
  // Cada caja es mucho más angosta que la caja única de antes (1.2 m de ancho en todo el largo)
  for (const b of boxes) assert.ok(b.maxZ - b.minZ < 1.0, `ancho ${(b.maxZ - b.minZ).toFixed(2)}`);
});
