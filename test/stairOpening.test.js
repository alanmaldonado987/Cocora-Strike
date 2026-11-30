// Regresión: en las casas de 2-3 pisos nada debe tapar el hueco de la escalera (ni la física ni la cornisa visual)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DEFAULT_MAP_SEED,
  SIM_DT,
  generateCocoraMap,
  createPlayerKinematicState,
  stepPlayer
} from '../shared/mapData.js';
import { buildCorniceRingGeometry, CORNICE_INSET } from '../client/js/world/corniceGeometry.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);
const withStairs = map.buildings.filter((b) => (b.stairs || []).length > 0);

test('escaleras: todas se pueden subir hasta el piso superior', () => {
  assert.ok(withStairs.length > 0);
  for (const b of withStairs) {
    for (const st of b.stairs) {
      const cx = (st.minX + st.maxX) / 2;
      const dir = Math.sign(st.zEnd - st.zStart);
      const s = createPlayerKinematicState({ x: cx, y: st.y0 + 0.05, z: st.zStart - dir * 0.9, onGround: true, yaw: dir > 0 ? 0 : Math.PI });
      for (let i = 0; i < 60 * 6; i++) stepPlayer(s, { moveX: 0, moveZ: dir, yaw: s.yaw, pitch: 0, buttons: 0 }, SIM_DT, map);
      assert.ok(s.y > st.y1 - 0.3, `escalera de (${b.x.toFixed(0)}, ${b.z.toFixed(0)}) bloqueada: y=${s.y.toFixed(2)} < ${st.y1.toFixed(2)}`);
    }
  }
});

test('escaleras: el hueco cae dentro del agujero de la cornisa (no queda ninguna losa visual encima)', () => {
  for (const b of withStairs) {
    const geo = buildCorniceRingGeometry(b.w, b.d);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.position.set(b.x, 0, b.z);
    mesh.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    for (const st of b.stairs) {
      for (const [x, z] of [[st.hole.minX + 0.05, st.hole.minZ + 0.05], [st.hole.maxX - 0.05, st.hole.maxZ - 0.05], [(st.minX + st.maxX) / 2, (st.zStart + st.zEnd) / 2]]) {
        ray.set(new THREE.Vector3(x, -5, z), new THREE.Vector3(0, 1, 0));
        assert.equal(ray.intersectObject(mesh).length, 0, `la cornisa tapa la escalera en (${x.toFixed(2)}, ${z.toFixed(2)})`);
      }
    }
    // El marco sigue existiendo sobre los muros (no se eliminó la cornisa)
    ray.set(new THREE.Vector3(b.x + b.w * 0.5 - CORNICE_INSET * 0.5, -5, b.z), new THREE.Vector3(0, 1, 0));
    assert.ok(ray.intersectObject(mesh).length > 0, 'la cornisa debe cubrir el borde de los muros');
  }
});
