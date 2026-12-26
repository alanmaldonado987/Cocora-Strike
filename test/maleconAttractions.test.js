// test/maleconAttractions.test.js
// Atracciones del Gran Malecón que se usan: el puente levadizo manejado desde su caseta (sube con aviso, cierra el paso,
// baja solo o desde la caseta) y la rueda Luna del Río (subir abajo, dar la vuelta, bajar al llegar abajo).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ferrisLocalToWorld, FERRIS_PLATFORM } from '../shared/mapData.js';
import { generateMap } from '../shared/mapData.js';
import * as L from '../shared/map/maleconSouthLayout.js';

test('puente levadizo: mando con aviso, sube, se queda arriba y baja solo tras un rato (o desde la caseta)', () => {
  const C = L.BASCULE_CONTROL;
  const ctrl = L.createBasculeControl();
  assert.equal(L.basculeControlState(ctrl, 500).passable, true, 'sin orden queda abajo para siempre');
  assert.equal(L.commandBascule(ctrl, 10, 'lower'), false, 'bajarlo abajo no hace nada');
  assert.equal(L.commandBascule(ctrl, 10, 'raise'), true);
  let st = L.basculeControlState(ctrl, 12);
  assert.equal(st.phase, L.BASCULE_PHASE.WARNING);
  assert.equal(st.barriersDown, true, 'las plumas bajan antes de subir');
  assert.equal(st.passable, true, 'durante el aviso aún se pasa');
  st = L.basculeControlState(ctrl, 10 + C.warning + C.raising / 2);
  assert.equal(st.phase, L.BASCULE_PHASE.RAISING);
  assert.ok(st.angle > 0.1 && st.angle < C.maxAngle);
  st = L.basculeControlState(ctrl, 10 + C.warning + C.raising + 1);
  assert.equal(st.phase, L.BASCULE_PHASE.OPEN);
  assert.equal(st.passable, false);
  // Nadie lo maneja: baja solo
  st = L.basculeControlState(ctrl, 10 + C.warning + C.raising + C.autoLowerSec + C.lowering + 0.5);
  assert.equal(st.phase, L.BASCULE_PHASE.CLOSED);
  assert.equal(st.passable, true);
  // Bajarlo a medio subir parte del ángulo actual (sin saltos)
  const c2 = L.createBasculeControl();
  L.commandBascule(c2, 0, 'raise');
  const t = C.warning + C.raising * 0.6;
  const before = L.basculeControlState(c2, t).angle;
  assert.equal(L.commandBascule(c2, t, 'lower'), true);
  assert.ok(Math.abs(L.basculeControlState(c2, t).angle - before) < 1e-9);
  assert.equal(L.basculeControlState(c2, t + C.lowering + 0.1).phase, L.BASCULE_PHASE.CLOSED);
  // Cancelar durante el aviso: vuelve abajo de una
  const c3 = L.createBasculeControl();
  L.commandBascule(c3, 0, 'raise');
  L.commandBascule(c3, 2, 'lower');
  assert.equal(L.basculeControlState(c3, 2.1).phase, L.BASCULE_PHASE.CLOSED);
});

test('Luna del Río: las cabinas pasan por encima de la losa y la losa es piso', () => {
  const map = generateMap(7, 'malecon_rio');
  const { ferris } = map.attractions;
  const bottom = ferris.pivotWorld[1] - ferris.radius - 2.51; // fondo del marco del piso en el GLB
  assert.ok(bottom > FERRIS_PLATFORM.top + 0.03, `el fondo de la cabina (${bottom.toFixed(2)}) no toca la losa`);
  const c = { x: ferris.pivotWorld[0], z: ferris.pivotWorld[2] };
  for (const [a, b] of [[0, 0], [2.4, 1.9], [-2.4, 1.9], [2.4, -1.9], [0, 1.75]]) {
    const w = ferrisLocalToWorld(ferris, c, a, b);
    assert.equal(map.getGroundHeightAt(w.x, w.z, 1), FERRIS_PLATFORM.top, `losa en ${a}, ${b}`);
  }
  for (const [a, b] of [[0, 2.9], [3.4, 0], [-2.9, -2.6]]) {
    const w = ferrisLocalToWorld(ferris, c, a, b);
    assert.ok(map.getGroundHeightAt(w.x, w.z, 1) < 0.3, 'fuera de la losa no hay piso invisible');
  }
});
