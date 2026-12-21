// Textos del modo Resurgimiento en la interfaz (client/js/ui/resurgenceText.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatCountdown, resurgenceBanner, boundsDistance, resurgenceMapCards, mapDisplayName, boundsWarningDistance } from '../client/js/ui/resurgenceText.js';
import { generateMap } from '../shared/map/mapRegistry.js';
import fs from 'node:fs';
import { RESURGENCE_MAP_IDS } from '../shared/resurgenceMode.js';

test('resurgenceUi: reloj m:ss que nunca baja de 0:00', () => {
  assert.equal(formatCountdown(600000), '10:00');
  assert.equal(formatCountdown(599001), '10:00');
  assert.equal(formatCountdown(599000), '9:59');
  assert.equal(formatCountdown(61000), '1:01');
  assert.equal(formatCountdown(0), '0:00');
  assert.equal(formatCountdown(-5), '0:00');
});

test('resurgenceUi: aviso del marcador según tu escuadra', () => {
  assert.equal(resurgenceBanner({ A: 5, B: 3 }, 'A'), 'Vas ganando 5 – 3');
  assert.equal(resurgenceBanner({ A: 5, B: 3 }, 'B'), 'Vas perdiendo 3 – 5');
  assert.equal(resurgenceBanner({ A: 4, B: 4 }, 'B'), 'Empate 4 – 4');
  assert.equal(resurgenceBanner({ A: 4, B: 2 }, null), 'Amarillo 4 – 2 Azul');
});

test('resurgenceUi: distancia al borde del escenario', () => {
  const b = { minX: -80, maxX: 80, minZ: -80, maxZ: 80 };
  assert.equal(boundsDistance(b, 0, 0), 80);
  assert.equal(boundsDistance(b, 75, 0), 5);
  assert.equal(boundsDistance(b, 10, -78), 2);
  assert.equal(boundsDistance(null, 0, 0), Infinity);
});

test('resurgenceUi: selector de mapa con una tarjeta por escenario (imagen, nombre y descripción)', () => {
  const cards = resurgenceMapCards(RESURGENCE_MAP_IDS, 'pueblo_atomico', true);
  assert.equal(cards.length, RESURGENCE_MAP_IDS.length);
  for (const c of cards) {
    assert.ok(c.label && c.blurb, `${c.id} sin nombre o descripción`);
    assert.ok(fs.existsSync(new URL(`../client${c.thumb}`, import.meta.url)), `falta la imagen ${c.thumb}`);
  }
  assert.deepEqual(cards.map((c) => c.selected), RESURGENCE_MAP_IDS.map((id) => id === 'pueblo_atomico'));
  assert.ok(cards.every((c) => !c.disabled), 'el anfitrión puede elegir');
  assert.ok(resurgenceMapCards(['pueblo_atomico', 'otro'], 'otro', false).every((c) => c.disabled), 'los demás solo miran');
  assert.equal(resurgenceMapCards(['otro'], 'otro', true)[0].label, 'otro', 'un mapa sin ficha muestra su id');
});

test('resurgenceUi: nombre del mapa para el minimapa', () => {
  assert.equal(mapDisplayName('cocora'), 'COCORA');
  assert.equal(mapDisplayName('pueblo_atomico'), 'PUEBLO');
  // Cabe bajo el minimapa redondo, como COCORA
  for (const id of RESURGENCE_MAP_IDS) assert.ok(mapDisplayName(id).length <= 8, `${id}: ${mapDisplayName(id)}`);
  assert.equal(mapDisplayName(undefined), 'COCORA');
});

test('resurgenceUi: aviso de borde solo donde hace falta (en el barco nadie se cae: no avisa)', () => {
  const pueblo = generateMap(7, 'pueblo_atomico');
  const barco = generateMap(7, 'carguero');
  assert.equal(boundsWarningDistance(pueblo, 77, 0), 3);
  assert.equal(boundsWarningDistance(barco, 15, 0), Infinity);
  assert.equal(boundsWarningDistance(null, 0, 0), Infinity);
});

test('resurgenceUi: al reaparecer, el jugador local vuelve a estar vivo, de pie y en el punto nuevo', async () => {
  await import('./helpers/fpRigHarness.js'); // resuelve los imports /shared/ del cliente
  const { respawnOnFoot } = await import('../client/js/player/respawn.js');
  const { PLAYER_STATE } = await import('../shared/mapData.js');
  const calls = [];
  const me = {
    alive: false, state: PLAYER_STATE.DEAD, x: 1, y: 2, z: 3, yaw: 0, vx: 4, vy: -5, vz: 6, isProne: true, isSwimming: true,
    resetPredictionBuffers: () => calls.push('prediccion'),
    resetSpectator: () => calls.push('espectador')
  };
  respawnOnFoot(me, { x: 30, y: 7, z: -12, yaw: 1.5 });
  assert.equal(me.alive, true, 'sin esto no se envían entradas y el jugador se queda mirando');
  assert.equal(me.state, PLAYER_STATE.GROUND);
  assert.deepEqual([me.x, me.y, me.z, me.yaw], [30, 7, -12, 1.5]);
  assert.deepEqual([me.vx, me.vy, me.vz], [0, 0, 0]);
  assert.equal(me.isProne || me.isSwimming, false);
  assert.deepEqual(calls.sort(), ['espectador', 'prediccion']);
});
