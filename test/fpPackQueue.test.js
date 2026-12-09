// test/fpPackQueue.test.js
// Cola de construcción de los rigs de primera persona (client/js/player/fpPackQueue.js): qué rig se construye antes
// (el del arma en mano, después los del inventario del más nuevo al más viejo, después los de repuesto del suelo),
// cuándo puede empezar otro, qué se guarda y qué repuesto sobra. Lógica pura: viewmodel.js la aplica.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILD_PRIO,
  FP_SPARE_MAX,
  FP_SPARE_KEEP_MS,
  buildPriority,
  pickBuild,
  canStartBuild,
  keepPack,
  spareToEvict,
  retryDue,
  buildStuck,
  FP_BUILD_PHASE_MAX_MS,
  FP_BUILD_TOTAL_MAX_MS
} from '../client/js/player/fpPackQueue.js';

test('prioridad: el arma en mano antes que las del inventario, y estas antes que las de repuesto', () => {
  assert.equal(buildPriority(true, true), BUILD_PRIO.CURRENT);
  assert.equal(buildPriority(true, false), BUILD_PRIO.CURRENT);
  assert.equal(buildPriority(false, true), BUILD_PRIO.OWNED);
  assert.equal(buildPriority(false, false), BUILD_PRIO.SPARE);
  assert.ok(BUILD_PRIO.CURRENT < BUILD_PRIO.OWNED && BUILD_PRIO.OWNED < BUILD_PRIO.SPARE);
});

test('siguiente en la cola: menor prioridad y, a igualdad, el pedido más reciente (la última recogida)', () => {
  const prio = (e) => e.p;
  assert.equal(pickBuild([], prio), -1);
  const q = [
    { k: 'pistol', p: 1, at: 10 },
    { k: 'smg', p: 1, at: 30 },
    { k: 'rifle', p: 2, at: 50 },
    { k: 'sniper', p: 1, at: 20 }
  ];
  assert.equal(q[pickBuild(q, prio)].k, 'smg', 'del inventario, el más nuevo');
  q.push({ k: 'shotgun', p: 0, at: 1 });
  assert.equal(q[pickBuild(q, prio)].k, 'shotgun', 'el arma en mano primero aunque se pidiera antes');
  // Los liberados (evicted) no cuentan
  assert.equal(pickBuild([{ k: 'a', p: 0, at: 5, evicted: true }, { k: 'b', p: 2, at: 1 }], prio), 1);
  assert.equal(pickBuild([{ k: 'a', p: 0, at: 5, evicted: true }], prio), -1);
});

test('una construcción a la vez; la del arma en mano puede adelantarse a una de fondo (que espera)', () => {
  assert.equal(canStartBuild(BUILD_PRIO.SPARE, 0, false), true, 'nada en curso');
  assert.equal(canStartBuild(BUILD_PRIO.OWNED, 1, false), false, 'una de fondo en curso: las demás esperan (sin ráfaga)');
  assert.equal(canStartBuild(BUILD_PRIO.CURRENT, 1, false), true, 'el arma en mano no espera a una de fondo');
  assert.equal(canStartBuild(BUILD_PRIO.CURRENT, 1, true), false, 'ni dos del arma en mano a la vez');
  assert.equal(canStartBuild(BUILD_PRIO.CURRENT, 2, false), false);
});

test('se guarda el rig de las armas que se tienen (se cambiará a ellas), el de la mano y los repuestos sin caducar', () => {
  assert.equal(keepPack(true, false, 0, 1000), true);
  assert.equal(keepPack(false, true, 0, 1000), true);
  assert.equal(keepPack(false, false, 1500, 1000), true, 'repuesto aún cerca');
  assert.equal(keepPack(false, false, 900, 1000), false, 'repuesto caducado (el jugador se alejó)');
  assert.ok(FP_SPARE_KEEP_MS >= 3000 && FP_SPARE_KEEP_MS <= 20000);
});

test('repuestos: como mucho FP_SPARE_MAX; con uno más sobra el que caduca antes', () => {
  assert.ok(FP_SPARE_MAX >= 1 && FP_SPARE_MAX <= 2);
  const spares = [{ spareUntil: 500 }, { spareUntil: 200 }, { spareUntil: 900 }].slice(0, FP_SPARE_MAX);
  assert.equal(spareToEvict(spares, FP_SPARE_MAX), FP_SPARE_MAX === 1 ? 0 : 1, 'al límite: se libera uno para el nuevo');
  assert.equal(spareToEvict([], FP_SPARE_MAX), -1);
  assert.equal(spareToEvict([{ spareUntil: 5 }], 2), -1, 'por debajo del límite: ninguno');
  assert.equal(spareToEvict([{ spareUntil: 5 }, { spareUntil: 3 }, { spareUntil: 9 }], 2), 1);
});

test('reintento: un pack fallido se vuelve a pedir pasada su espera, también con la ranura en la mano', () => {
  assert.equal(retryDue(null, 0), true, 'sin entrada: se pide');
  assert.equal(retryDue({ failed: false, retryAt: 0 }, 99), false, 'cargando o listo: no');
  assert.equal(retryDue({ failed: true, retryAt: 100 }, 99), false);
  assert.equal(retryDue({ failed: true, retryAt: 100 }, 100), true);
});

test('vigilante: atascada por fase (20 s sin avanzar) o por total (60 s); a tiempo, null', () => {
  assert.equal(FP_BUILD_PHASE_MAX_MS, 20000);
  assert.equal(FP_BUILD_TOTAL_MAX_MS, 60000);
  assert.equal(buildStuck(0, 0, 19000), null);
  assert.equal(buildStuck(0, 0, 20001), 'fase');
  assert.equal(buildStuck(0, 50000, 60001), 'total', 'avanza, pero lleva demasiado en total');
  assert.equal(buildStuck(0, 50000, 59000), null);
  assert.equal(buildStuck(0, 0, 500, 400, 1000), 'fase', 'límites a medida (pruebas)');
});
