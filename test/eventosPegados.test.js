// test/eventosPegados.test.js
// stepPlayer crea climbedOutOfWater, diveStarted y diveLanded a medio camino, y resetStepEvents no los borra: con
// eventsOut quedan en true para siempre. El cliente reutiliza su objeto de eventos, así que los limpia antes de cada
// paso; si no, tras salir trepando del río una vez, ya no se ve el gesto de las manos al saltar en primera persona.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { SIM_DT } from '../shared/config.js';
import { createPlayerKinematicState, createStepEvents, stepPlayer } from '../shared/physics/playerController.js';
import { generateMap } from '../shared/map/mapRegistry.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { clearStickyStepEvents } = await import('../client/js/player/controller.js');

const STICKY = ['climbedOutOfWater', 'diveStarted', 'diveLanded'];

/** Un paso quieto en tierra en el Pueblo atómico (no sale del agua ni se lanza en plancha). */
function idleStep(map, state, ev) {
  return stepPlayer(state, { seq: 1, buttons: 0, moveX: 0, moveZ: 0, yaw: 0, pitch: 0 }, SIM_DT, map, { eventsOut: ev });
}

test('eventos pegados: resetStepEvents no los borra, así que el cliente tiene que limpiarlos', () => {
  const map = generateMap(7, 'pueblo_atomico');
  const state = createPlayerKinematicState({ x: 0, y: map.getGroundHeightAt(0, 0), z: 0, onGround: true });
  const ev = createStepEvents();
  for (const k of STICKY) ev[k] = true;
  idleStep(map, state, ev);
  for (const k of STICKY) assert.equal(ev[k], true, `${k} sigue en true sin limpiarlo (comportamiento de shared/)`);

  clearStickyStepEvents(ev);
  idleStep(map, state, ev);
  for (const k of STICKY) assert.equal(Boolean(ev[k]), false, `${k} no viene de un paso anterior`);
});

test('eventos pegados: el controlador limpia sus eventos justo antes de cada stepPlayer', () => {
  const src = fs.readFileSync(new URL('../client/js/player/controller.js', import.meta.url), 'utf8');
  assert.match(src, /clearStickyStepEvents\(this\._stepEvents\);\s*(?:\/\/[^\n]*\n\s*)*if \(inVehicle && this\.vehiclePred\)[^\n]*\n\s*const ev = stepPlayer\(/);
});
