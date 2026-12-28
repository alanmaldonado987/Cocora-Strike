// test/antitanque.test.js
// Javelin y lanzacohetes contra vehículos, en la partida de verdad: cuántos hacen falta y que el misil alcance a uno en marcha.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findLockCandidate } from '../shared/javelinLock.js';
import { generateMap } from '../shared/mapData.js';

test('fijado: entre un vehículo y una persona a su lado, el vehículo; sin vehículo, la persona', () => {
  const map = generateMap(7);
  const eye = { x: 0, y: 150, z: 0 };
  const list = [{ id: 'ana', x: 1.2, y: 149, z: 80 }, { id: 'veh_1', x: 2, y: 149, z: 80, vehicle: true }];
  assert.equal(findLockCandidate(map, eye, { x: 0, y: 0, z: 1 }, list, 320, 18)?.lockId, 'veh_1');
  assert.equal(findLockCandidate(map, eye, { x: 0, y: 0, z: 1 }, list.slice(0, 1), 320, 18)?.lockId, 'ana');
});
